(function (root) {
  'use strict';

  var ENDPOINT = 'https://translate.googleapis.com/translate_a/single';
  var MAX_CHUNK_CHARS = 1400;
  var MAX_TEXT_CHARS = 20000;
  var REQUEST_TIMEOUT_MS = 8000;
  var MAX_ATTEMPTS = 3;
  var MAX_CACHE_ENTRIES = 250;
  var MAX_CONCURRENT_CHUNKS = 3;
  var LANG_CODE_RE = /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/;

  var cache = new Map();
  var inflight = new Map();

  function delay(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function defaultFetch(url, init) {
    if (typeof root.fetch !== 'function') {
      return Promise.reject(new Error('fetch no está disponible en este contexto'));
    }
    return root.fetch(url, init);
  }

  function normalizeLang(code) {
    return String(code || '').trim();
  }

  function validateLang(code, allowAuto) {
    var value = normalizeLang(code);
    if (allowAuto && value === 'auto') return value;
    if (!LANG_CODE_RE.test(value)) {
      if (value === 'auto') throw new Error('El idioma de destino no puede ser automático');
      throw new Error('Código de idioma no válido');
    }
    return value;
  }

  /**
   * Splits text into chunks no longer than maxLen characters, preserving every
   * whitespace character. Each chunk is { text, sepAfter } where sepAfter is
   * the exact whitespace that followed the chunk in the original string.
   * Trailing whitespace is kept out of `text` because Google Translate trims it.
   */
  function chunkText(text, maxLen) {
    var limit = typeof maxLen === 'number' && maxLen > 0 ? Math.floor(maxLen) : MAX_CHUNK_CHARS;
    if (typeof text !== 'string') return [];
    if (text.length <= limit) return [{ text: text, sepAfter: '' }];

    var tokens = text.match(/\S+|\s+/g) || [];
    var chunks = [];
    var cur = '';

    function flush() {
      if (!cur) return;
      var trailing = cur.match(/\s+$/);
      var sep = trailing ? trailing[0] : '';
      var body = sep ? cur.slice(0, cur.length - sep.length) : cur;
      if (body) {
        chunks.push({ text: body, sepAfter: sep });
      } else if (sep && chunks.length) {
        chunks[chunks.length - 1].sepAfter += sep;
      } else if (sep) {
        chunks.push({ text: '', sepAfter: sep });
      }
      cur = '';
    }

    for (var i = 0; i < tokens.length; i++) {
      var tok = tokens[i];
      if (/^\s+$/.test(tok)) {
        cur += tok;
        continue;
      }

      if (cur.length + tok.length > limit && cur.trim()) {
        flush();
      }

      if (tok.length > limit) {
        if (cur.trim()) flush();
        else if (cur && !/\S/.test(cur)) {
          if (chunks.length) chunks[chunks.length - 1].sepAfter += cur;
          cur = '';
        }
        var offset = 0;
        while (offset < tok.length) {
          var piece = tok.slice(offset, offset + limit);
          offset += limit;
          if (offset < tok.length) {
            chunks.push({ text: piece, sepAfter: '' });
          } else {
            cur = piece;
          }
        }
        continue;
      }

      cur += tok;
    }
    flush();
    return chunks.length ? chunks : [{ text: text, sepAfter: '' }];
  }

  function parseFailure(message) {
    var error = new Error(message);
    error.retryable = false;
    return error;
  }

  function parseResponse(data) {
    if (typeof data === 'string') {
      if (!data) throw parseFailure('Respuesta vacía del traductor');
      return { text: data, detected: '' };
    }
    if (!data || typeof data !== 'object') {
      throw parseFailure('Respuesta del traductor no válida');
    }

    var text = '';
    var detected = '';

    if (Array.isArray(data.sentences)) {
      for (var i = 0; i < data.sentences.length; i++) {
        var sentence = data.sentences[i];
        if (sentence && typeof sentence.trans === 'string') {
          text += sentence.trans;
        }
      }
      if (typeof data.src === 'string') detected = data.src;
    } else if (Array.isArray(data) && Array.isArray(data[0])) {
      // Legacy non-dj=1 array format: [[["trans","orig",...], ...], ..., "es", ...]
      for (var j = 0; j < data[0].length; j++) {
        var segment = data[0][j];
        if (Array.isArray(segment) && typeof segment[0] === 'string') {
          text += segment[0];
        }
      }
      if (typeof data[2] === 'string') detected = data[2];
    } else if (Array.isArray(data) && typeof data[0] === 'string') {
      text = data.join('');
    } else {
      throw parseFailure('Respuesta del traductor no válida');
    }

    if (!text) {
      throw parseFailure('El traductor devolvió una respuesta vacía');
    }

    return { text: text, detected: detected };
  }

  function parseRetryAfter(value) {
    if (!value) return 0;
    var seconds = Number(value);
    if (isFinite(seconds) && seconds > 0) return Math.min(seconds * 1000, 3000);
    var date = Date.parse(value);
    if (!isNaN(date)) return Math.min(Math.max(date - Date.now(), 0), 3000);
    return 0;
  }

  function isRetryableStatus(status) {
    return status === 408 || status === 425 || status === 429 || status >= 500;
  }

  function statusMessage(status) {
    if (status === 429) {
      return 'Demasiadas solicitudes al traductor. Espera unos segundos e inténtalo de nuevo.';
    }
    if (status === 400 || status === 403) {
      return 'El servicio de traducción rechazó la solicitud.';
    }
    if (status >= 500) {
      return 'El servicio de traducción no está disponible temporalmente.';
    }
    return 'Error del servicio de traducción (' + status + ')';
  }

  async function requestChunk(q, sl, tl, options) {
    var fetchImpl = options.fetchImpl || defaultFetch;
    var timeoutMs = options.timeoutMs || REQUEST_TIMEOUT_MS;
    var maxAttempts = options.maxAttempts || MAX_ATTEMPTS;

    var url = new URL(ENDPOINT);
    url.searchParams.set('client', 'gtx');
    url.searchParams.set('sl', sl);
    url.searchParams.set('tl', tl);
    url.searchParams.set('dt', 't');
    url.searchParams.set('dj', '1');

    var body = new URLSearchParams();
    body.set('q', q);

    var lastError = null;

    for (var attempt = 0; attempt < maxAttempts; attempt++) {
      var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var timer = controller ? setTimeout(function () { controller.abort(); }, timeoutMs) : null;
      var retryAfterMs = 0;

      try {
        var init = {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
          body: body.toString(),
          credentials: 'omit',
          cache: 'no-store'
        };
        if (controller) init.signal = controller.signal;

        var response = await fetchImpl(url.toString(), init);
        if (timer) clearTimeout(timer);

        if (response && response.ok) {
          var data = await response.json();
          return parseResponse(data);
        }

        var status = response ? response.status : 0;
        var message = statusMessage(status);
        if (!isRetryableStatus(status)) {
          var fatal = new Error(status === 429 ? statusMessage(429) : message);
          fatal.retryable = false;
          fatal.status = status;
          throw fatal;
        }

        retryAfterMs = parseRetryAfter(response && response.headers && response.headers.get
          ? response.headers.get('retry-after')
          : '');
        lastError = new Error(message);
        lastError.status = status;
        lastError.retryable = true;
      } catch (err) {
        if (timer) clearTimeout(timer);

        if (err && err.retryable === false) {
          throw err;
        }

        if (err && err.name === 'AbortError') {
          lastError = new Error('El traductor tardó demasiado en responder. Inténtalo de nuevo.');
        } else if (err && typeof err.status === 'number' && err.retryable === true) {
          lastError = err;
        } else if (err && err.name === 'SyntaxError') {
          lastError = new Error('Respuesta no válida del traductor.');
        } else {
          lastError = new Error('No se pudo conectar con el servicio de traducción. Revisa tu conexión.');
        }
        lastError.retryable = true;
      }

      if (attempt < maxAttempts - 1) {
        var backoff = Math.min(400 * Math.pow(2, attempt), 2000) + Math.floor(Math.random() * 150);
        await delay(Math.max(backoff, retryAfterMs));
      }
    }

    throw lastError || new Error('No se pudo traducir el texto');
  }

  async function mapWithConcurrency(items, limit, worker) {
    var results = new Array(items.length);
    var nextIndex = 0;

    async function runWorker() {
      while (nextIndex < items.length) {
        var current = nextIndex++;
        results[current] = await worker(items[current], current);
      }
    }

    var workers = [];
    var count = Math.min(Math.max(limit, 1), items.length || 1);
    for (var i = 0; i < count; i++) workers.push(runWorker());
    await Promise.all(workers);
    return results;
  }

  function cacheGet(key) {
    if (!cache.has(key)) return null;
    var value = cache.get(key);
    cache.delete(key);
    cache.set(key, value);
    return value;
  }

  function cacheSet(key, value) {
    if (cache.has(key)) cache.delete(key);
    cache.set(key, value);
    while (cache.size > MAX_CACHE_ENTRIES) {
      var oldest = cache.keys().next().value;
      cache.delete(oldest);
    }
  }

  function clearCache() {
    cache.clear();
  }

  async function translate(text, options) {
    var opts = options || {};
    if (typeof text !== 'string' || !text.trim()) {
      throw new Error('No hay texto para traducir');
    }
    if (text.length > MAX_TEXT_CHARS) {
      throw new Error('El texto es demasiado largo (máximo ' + MAX_TEXT_CHARS.toLocaleString('es') + ' caracteres)');
    }

    var sourceLang = validateLang(opts.sourceLang || 'es', true);
    var targetLang = validateLang(opts.targetLang || 'en', false);

    if (sourceLang === targetLang) {
      return { text: text, detected: sourceLang, unchanged: true };
    }

    var cacheKey = sourceLang + '|' + targetLang + '|' + text;
    var cached = cacheGet(cacheKey);
    if (cached) {
      return { text: cached.text, detected: cached.detected, cached: true };
    }

    var pending = inflight.get(cacheKey);
    if (pending) return pending;

    var work = (async function () {
      var chunks = chunkText(text, opts.maxChunkChars || MAX_CHUNK_CHARS);
      var fetchOptions = {
        fetchImpl: opts.fetchImpl,
        timeoutMs: opts.timeoutMs,
        maxAttempts: opts.maxAttempts
      };

      var results = await mapWithConcurrency(chunks, MAX_CONCURRENT_CHUNKS, function (chunk) {
        if (!chunk.text) {
          return Promise.resolve({ text: '', detected: '' });
        }
        return requestChunk(chunk.text, sourceLang, targetLang, fetchOptions);
      });

      var joined = '';
      var detected = '';
      for (var i = 0; i < results.length; i++) {
        var result = results[i] || { text: '', detected: '' };
        if (!detected && result.detected) detected = result.detected;
        joined += (result.text || chunks[i].text) + chunks[i].sepAfter;
      }

      if (!joined) {
        throw new Error('El traductor devolvió una respuesta vacía');
      }

      var finalResult = { text: joined, detected: detected || (sourceLang === 'auto' ? '' : sourceLang) };
      cacheSet(cacheKey, finalResult);
      return finalResult;
    })();

    inflight.set(cacheKey, work);
    try {
      return await work;
    } finally {
      if (inflight.get(cacheKey) === work) inflight.delete(cacheKey);
    }
  }

  root.ITTranslator = {
    ENDPOINT: ENDPOINT,
    MAX_TEXT_CHARS: MAX_TEXT_CHARS,
    MAX_CHUNK_CHARS: MAX_CHUNK_CHARS,
    translate: translate,
    chunkText: chunkText,
    parseResponse: parseResponse,
    clearCache: clearCache
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
