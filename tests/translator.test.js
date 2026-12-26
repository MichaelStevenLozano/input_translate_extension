'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

require('../translator.js');

const T = globalThis.ITTranslator;

test('chunkText preserves all whitespace when splitting', () => {
  const text = 'hola mundo esto es una prueba con espacios y\n\nsaltos de línea y una palabra muy larga ' +
    'abcdefghijklmnopqrstuvwxyz '.repeat(3);
  const chunks = T.chunkText(text, 30);
  assert.ok(chunks.length > 1);
  const rebuilt = chunks.map((chunk) => chunk.text + chunk.sepAfter).join('');
  assert.equal(rebuilt, text);
  for (const chunk of chunks) {
    assert.ok(chunk.text.length <= 30, 'chunk exceeds limit: ' + chunk.text.length);
    assert.equal(chunk.text, chunk.text.trimEnd());
  }
});

test('chunkText hard-splits tokens longer than the limit', () => {
  const text = 'a'.repeat(100) + ' fin';
  const chunks = T.chunkText(text, 25);
  assert.deepEqual(chunks.map((c) => c.text.length > 0), chunks.map(() => true));
  const rebuilt = chunks.map((chunk) => chunk.text + chunk.sepAfter).join('');
  assert.equal(rebuilt, text);
});

test('parseResponse supports dj=1 and legacy formats', () => {
  assert.deepEqual(
    T.parseResponse({ sentences: [{ trans: 'hello ' }, { trans: 'world' }], src: 'es' }),
    { text: 'hello world', detected: 'es' }
  );
  assert.deepEqual(
    T.parseResponse([[['hello ', 'hola ', null], ['world', 'mundo']], null, 'es']),
    { text: 'hello world', detected: 'es' }
  );
  assert.throws(() => T.parseResponse({ sentences: [] }));
});

test('translate chunks, joins separators and caches results', async () => {
  T.clearCache();
  const calls = [];
  const fetchImpl = async (url, init) => {
    const q = new URLSearchParams(init.body).get('q');
    calls.push(q);
    return {
      ok: true,
      status: 200,
      headers: new Map(),
      json: async () => ({
        sentences: [{ trans: '[' + q + ']' }],
        src: 'es'
      })
    };
  };

  const text = 'hola mundo '.repeat(20) + '\nsegunda linea';
  const expectedChunks = T.chunkText(text, 40);
  const first = await T.translate(text, {
    sourceLang: 'es',
    targetLang: 'en',
    fetchImpl,
    maxChunkChars: 40,
    maxAttempts: 1
  });
  assert.equal(calls.length, expectedChunks.length);
  const expected = expectedChunks
    .map((chunk) => (chunk.text ? '[' + chunk.text + ']' : '') + chunk.sepAfter)
    .join('');
  assert.equal(first.text, expected);
  assert.equal(first.detected, 'es');

  const countBefore = calls.length;
  const second = await T.translate(text, {
    sourceLang: 'es',
    targetLang: 'en',
    fetchImpl,
    maxChunkChars: 40,
    maxAttempts: 1
  });
  assert.equal(second.cached, true);
  assert.equal(calls.length, countBefore, 'second call should hit cache');
  assert.equal(second.text, first.text);
});

test('translate retries on 429 and then succeeds', async () => {
  T.clearCache();
  let attempts = 0;
  const fetchImpl = async () => {
    attempts++;
    if (attempts === 1) {
      return { ok: false, status: 429, headers: new Map() };
    }
    return {
      ok: true,
      status: 200,
      headers: new Map(),
      json: async () => ({ sentences: [{ trans: 'hello' }], src: 'es' })
    };
  };
  const result = await T.translate('hola', {
    sourceLang: 'es',
    targetLang: 'en',
    fetchImpl,
    maxAttempts: 3
  });
  assert.equal(result.text, 'hello');
  assert.equal(attempts, 2);
});

test('translate rejects empty and overly long input', async () => {
  await assert.rejects(() => T.translate('   ', { sourceLang: 'es', targetLang: 'en' }));
  await assert.rejects(() => T.translate('a'.repeat(T.MAX_TEXT_CHARS + 1), {
    sourceLang: 'es',
    targetLang: 'en'
  }));
});

test('translate returns input unchanged when source equals target', async () => {
  const result = await T.translate('hola', { sourceLang: 'es', targetLang: 'es' });
  assert.equal(result.text, 'hola');
  assert.equal(result.unchanged, true);
});
