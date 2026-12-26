(function (root) {
  'use strict';

  var DEFAULT_SETTINGS = Object.freeze({
    enabled: true,
    sourceLang: 'es',
    targetLang: 'en',
    autoTranslate: false
  });

  var SOURCE_LANGUAGES = Object.freeze([
    { code: 'auto', name: 'Detectar automáticamente' },
    { code: 'es', name: 'Español' },
    { code: 'en', name: 'Inglés' },
    { code: 'fr', name: 'Francés' },
    { code: 'de', name: 'Alemán' },
    { code: 'pt', name: 'Portugués' },
    { code: 'it', name: 'Italiano' },
    { code: 'nl', name: 'Neerlandés' },
    { code: 'sv', name: 'Sueco' },
    { code: 'pl', name: 'Polaco' },
    { code: 'ru', name: 'Ruso' },
    { code: 'tr', name: 'Turco' },
    { code: 'ar', name: 'Árabe' },
    { code: 'hi', name: 'Hindi' },
    { code: 'ja', name: 'Japonés' },
    { code: 'ko', name: 'Coreano' },
    { code: 'zh-CN', name: 'Chino (simplificado)' }
  ]);

  var TARGET_LANGUAGES = Object.freeze(
    SOURCE_LANGUAGES.filter(function (lang) { return lang.code !== 'auto'; })
  );

  var LANGUAGE_MAP = Object.create(null);
  SOURCE_LANGUAGES.forEach(function (lang) { LANGUAGE_MAP[lang.code] = lang.name; });

  function isValidSourceLang(code) {
    return typeof code === 'string' && Object.prototype.hasOwnProperty.call(LANGUAGE_MAP, code);
  }

  function isValidTargetLang(code) {
    return typeof code === 'string' && code !== 'auto' &&
      Object.prototype.hasOwnProperty.call(LANGUAGE_MAP, code);
  }

  function languageName(code) {
    return LANGUAGE_MAP[code] || code || '';
  }

  function sanitize(input) {
    var raw = (input && typeof input === 'object') ? input : {};
    var out = {
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_SETTINGS.enabled,
      sourceLang: isValidSourceLang(raw.sourceLang) ? raw.sourceLang : DEFAULT_SETTINGS.sourceLang,
      targetLang: isValidTargetLang(raw.targetLang) ? raw.targetLang : DEFAULT_SETTINGS.targetLang,
      autoTranslate: typeof raw.autoTranslate === 'boolean' ? raw.autoTranslate : DEFAULT_SETTINGS.autoTranslate
    };
    return out;
  }

  function getStorage() {
    try {
      if (root.chrome && root.chrome.storage && root.chrome.storage.sync) {
        return root.chrome.storage.sync;
      }
    } catch (err) {
      // chrome APIs unavailable (e.g. orphaned context)
    }
    return null;
  }

  function getSettings() {
    return new Promise(function (resolve) {
      var storage = getStorage();
      if (!storage) {
        resolve(sanitize(DEFAULT_SETTINGS));
        return;
      }
      try {
        storage.get(DEFAULT_SETTINGS, function (items) {
          var lastError = root.chrome && root.chrome.runtime && root.chrome.runtime.lastError;
          if (lastError) {
            resolve(sanitize(DEFAULT_SETTINGS));
            return;
          }
          resolve(sanitize(Object.assign({}, DEFAULT_SETTINGS, items)));
        });
      } catch (err) {
        resolve(sanitize(DEFAULT_SETTINGS));
      }
    });
  }

  function saveSettings(patch) {
    return new Promise(function (resolve, reject) {
      var storage = getStorage();
      if (!storage) {
        reject(new Error('El almacenamiento de la extensión no está disponible'));
        return;
      }
      var clean = {};
      if (patch && typeof patch === 'object') {
        if (typeof patch.enabled === 'boolean') clean.enabled = patch.enabled;
        if (typeof patch.autoTranslate === 'boolean') clean.autoTranslate = patch.autoTranslate;
        if (isValidSourceLang(patch.sourceLang)) clean.sourceLang = patch.sourceLang;
        if (isValidTargetLang(patch.targetLang)) clean.targetLang = patch.targetLang;
      }
      if (!Object.keys(clean).length) {
        resolve(getSettings());
        return;
      }
      try {
        storage.set(clean, function () {
          var lastError = root.chrome && root.chrome.runtime && root.chrome.runtime.lastError;
          if (lastError) {
            reject(new Error(lastError.message || 'No se pudo guardar la configuración'));
            return;
          }
          getSettings().then(resolve, reject);
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  function onSettingsChanged(callback) {
    if (typeof callback !== 'function') return function () {};
    try {
      if (!root.chrome || !root.chrome.storage || !root.chrome.storage.onChanged) {
        return function () {};
      }
      var listener = function (changes, areaName) {
        if (areaName !== 'sync') return;
        var relevant = Object.keys(DEFAULT_SETTINGS).some(function (key) {
          return Object.prototype.hasOwnProperty.call(changes, key);
        });
        if (!relevant) return;
        callback(changes);
      };
      root.chrome.storage.onChanged.addListener(listener);
      return function () {
        try {
          root.chrome.storage.onChanged.removeListener(listener);
        } catch (err) {
          // ignore
        }
      };
    } catch (err) {
      return function () {};
    }
  }

  root.IT = {
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    SOURCE_LANGUAGES: SOURCE_LANGUAGES,
    TARGET_LANGUAGES: TARGET_LANGUAGES,
    languageName: languageName,
    isValidSourceLang: isValidSourceLang,
    isValidTargetLang: isValidTargetLang,
    sanitize: sanitize,
    getSettings: getSettings,
    saveSettings: saveSettings,
    onSettingsChanged: onSettingsChanged
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
