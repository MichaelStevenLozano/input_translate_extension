(function () {
  'use strict';

  var IT = window.IT;
  if (!IT) return;

  var state = {
    settings: Object.assign({}, IT.DEFAULT_SETTINGS),
    contentReady: false,
    busy: false
  };
  var els = {};
  var saveQueue = Promise.resolve();

  function cacheElements() {
    els.enabled = document.getElementById('enabled');
    els.autoTranslate = document.getElementById('autoTranslate');
    els.sourceLang = document.getElementById('sourceLang');
    els.targetLang = document.getElementById('targetLang');
    els.swap = document.getElementById('swap');
    els.translateBtn = document.getElementById('translateBtn');
    els.translateLabel = els.translateBtn.querySelector('.primary-label');
    els.direction = document.getElementById('directionLabel');
    els.notice = document.getElementById('notice');
    els.status = document.getElementById('status');
    els.shortcut = document.getElementById('shortcut');
  }

  function populateSelect(select, languages) {
    select.textContent = '';
    languages.forEach(function (lang) {
      var option = document.createElement('option');
      option.value = lang.code;
      option.textContent = lang.name;
      select.appendChild(option);
    });
  }

  function render() {
    var s = state.settings;
    els.enabled.checked = !!s.enabled;
    els.autoTranslate.checked = !!s.autoTranslate;
    els.sourceLang.value = s.sourceLang;
    els.targetLang.value = s.targetLang;

    var sourceName = s.sourceLang === 'auto' ? 'Auto' : IT.languageName(s.sourceLang);
    els.direction.textContent = sourceName + ' → ' + IT.languageName(s.targetLang);

    els.swap.disabled = s.sourceLang === 'auto';
    els.swap.title = s.sourceLang === 'auto'
      ? 'Elige un idioma de origen para intercambiar'
      : 'Intercambiar idiomas';

    els.translateBtn.disabled = !s.enabled || !state.contentReady || state.busy;
    els.translateLabel.textContent = state.busy ? 'Traduciendo…' : 'Traducir campo activo';
  }

  function setStatus(text, kind) {
    els.status.textContent = text || '';
    els.status.className = 'status' + (kind === 'error' ? ' is-error' : kind === 'success' ? ' is-success' : '');
  }

  var noticeKind = '';

  function showNotice(text, kind) {
    noticeKind = kind || 'content';
    els.notice.textContent = text;
    els.notice.hidden = false;
  }

  function clearNotice(kind) {
    if (kind && noticeKind && noticeKind !== kind) return;
    noticeKind = '';
    els.notice.textContent = '';
    els.notice.hidden = true;
  }

  function sendBg(message) {
    return new Promise(function (resolve) {
      try {
        chrome.runtime.sendMessage(message, function (response) {
          var lastError = chrome.runtime.lastError;
          if (lastError) {
            resolve({ ok: false, error: lastError.message });
            return;
          }
          resolve(response || { ok: false });
        });
      } catch (err) {
        resolve({ ok: false, error: err && err.message });
      }
    });
  }

  function applyPatch(patch) {
    state.settings = IT.sanitize(Object.assign({}, state.settings, patch));
    render();
    saveQueue = saveQueue.then(function () {
      return IT.saveSettings(patch).then(function (saved) {
        state.settings = saved;
        clearNotice('save');
        render();
      });
    }).catch(function (err) {
      showNotice((err && err.message) || 'No se pudo guardar la configuración.', 'save');
      return IT.getSettings().then(function (settings) {
        state.settings = settings;
        render();
      });
    });
    return saveQueue;
  }

  function onEnabledChange() {
    applyPatch({ enabled: !!els.enabled.checked });
    setStatus('', '');
  }

  function onAutoTranslateChange() {
    applyPatch({ autoTranslate: !!els.autoTranslate.checked });
  }

  function onSourceChange() {
    var source = els.sourceLang.value;
    if (!IT.isValidSourceLang(source)) return;
    var patch = { sourceLang: source };
    if (source !== 'auto' && source === state.settings.targetLang) {
      patch.targetLang = source === 'en' ? 'es' : 'en';
    }
    applyPatch(patch);
    setStatus('', '');
  }

  function onTargetChange() {
    var target = els.targetLang.value;
    if (!IT.isValidTargetLang(target)) return;
    var patch = { targetLang: target };
    if (state.settings.sourceLang !== 'auto' && target === state.settings.sourceLang) {
      patch.sourceLang = state.settings.targetLang;
    }
    applyPatch(patch);
    setStatus('', '');
  }

  function onSwap() {
    var s = state.settings;
    if (s.sourceLang === 'auto') return;
    applyPatch({ sourceLang: s.targetLang, targetLang: s.sourceLang });
    setStatus('', '');
  }

  async function checkActiveTab() {
    var result = await sendBg({ type: 'IT_CHECK_ACTIVE_TAB' });
    state.contentReady = !!(result && result.ready);
    if (!state.contentReady) {
      showNotice('La extensión no está activa en esta página. Recarga la página (o abre una página web normal) e inténtalo de nuevo.');
    }
    render();
  }

  async function runTranslation() {
    if (state.busy) return;
    if (!state.settings.enabled) {
      setStatus('Activa la extensión primero.', 'error');
      return;
    }
    if (!state.contentReady) {
      showNotice('La extensión no está activa en esta página. Recarga la página e inténtalo de nuevo.');
      render();
      return;
    }

    state.busy = true;
    setStatus('Traduciendo…', '');
    render();

    var result = await sendBg({ type: 'IT_TRANSLATE_ACTIVE' });
    state.busy = false;
    render();

    if (result && result.ok && result.translated) {
      setStatus('Texto traducido ✓', 'success');
      setTimeout(function () {
        try { window.close(); } catch (err) { /* ignore */ }
      }, 650);
      return;
    }

    if (result && result.ok && result.skipped) {
      setStatus('El texto ya estaba en el idioma de destino.', '');
      return;
    }

    if (result && result.ok) {
      setStatus('Listo.', 'success');
      return;
    }

    var reason = result && result.reason;
    var message;
    switch (reason) {
      case 'no-field':
        message = 'Haz clic en un campo de texto de la página y vuelve a intentarlo.';
        break;
      case 'empty':
        message = 'El campo de texto está vacío.';
        break;
      case 'busy':
        message = 'Ya hay una traducción en curso.';
        break;
      case 'disabled':
        message = 'La extensión está desactivada.';
        break;
      case 'same-lang':
        message = 'Elige idiomas de origen y destino distintos.';
        break;
      case 'changed':
        message = 'El texto cambió durante la traducción; no se reemplazó.';
        break;
      case 'no-content':
        message = 'La página no tiene la extensión activa. Recárgala e inténtalo de nuevo.';
        state.contentReady = false;
        showNotice('La extensión no está activa en esta página. Recarga la página e inténtalo de nuevo.');
        render();
        break;
      case 'no-tab':
        message = 'No se encontró la pestaña activa.';
        break;
      default:
        message = (result && result.error) || 'No se pudo traducir el texto.';
    }
    setStatus(message, 'error');
  }

  function updateShortcut() {
    try {
      if (!chrome.commands || !chrome.commands.getAll) {
        els.shortcut.textContent = '—';
        return;
      }
      chrome.commands.getAll(function (commands) {
        var lastError = chrome.runtime.lastError;
        if (lastError) {
          els.shortcut.textContent = '—';
          return;
        }
        var command = (commands || []).filter(function (item) {
          return item.name === 'translate-field';
        })[0];
        if (command && command.shortcut) {
          els.shortcut.textContent = command.shortcut
            .replace(/\+/g, ' + ')
            .replace(/Shift/g, 'Mayús')
            .replace(/Command/g, '⌘');
          els.shortcut.removeAttribute('title');
        } else {
          els.shortcut.textContent = 'Sin asignar';
          els.shortcut.title = 'Puedes configurar un atajo en chrome://extensions/shortcuts';
        }
      });
    } catch (err) {
      els.shortcut.textContent = '—';
    }
  }

  function bindEvents() {
    els.enabled.addEventListener('change', onEnabledChange);
    els.autoTranslate.addEventListener('change', onAutoTranslateChange);
    els.sourceLang.addEventListener('change', onSourceChange);
    els.targetLang.addEventListener('change', onTargetChange);
    els.swap.addEventListener('click', onSwap);
    els.translateBtn.addEventListener('click', runTranslation);
  }

  async function init() {
    cacheElements();
    populateSelect(els.sourceLang, IT.SOURCE_LANGUAGES);
    populateSelect(els.targetLang, IT.TARGET_LANGUAGES);
    state.settings = await IT.getSettings();
    render();
    bindEvents();
    updateShortcut();
    checkActiveTab();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
