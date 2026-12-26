(function () {
  'use strict';

  if (window.__inputTranslateLoaded) return;
  window.__inputTranslateLoaded = true;

  var IT = window.IT;
  if (!IT) return;

  var HOST_ID = 'input-translate-root';
  var ICON_SIZE = 32;
  var SHOW_DELAY_MS = 140;
  var AUTO_TRANSLATE_DELAY_MS = 900;
  var HIDE_SUCCESS_DELAY_MS = 1100;
  var RESET_ERROR_DELAY_MS = 2200;
  var SVG_NS = 'http://www.w3.org/2000/svg';

  var EXCLUDED_INPUT_TYPES = {
    password: 1, hidden: 1, file: 1, submit: 1, button: 1, reset: 1,
    image: 1, checkbox: 1, radio: 1, color: 1, range: 1, date: 1,
    'datetime-local': 1, month: 1, time: 1, week: 1, number: 1
  };

  var ICON_PATHS = {
    idle: 'M12.87 15.07l-2.54-2.51.03-.03A17.52 17.52 0 0 0 14.07 6H17V4h-7V2H8v2H1v2h11.17C11.5 7.92 10.44 9.75 9 11.35 8.07 10.32 7.3 9.19 6.69 8h-2c.73 1.63 1.73 3.17 2.98 4.56l-5.09 5.02L4 19l5-5 3.11 3.11.76-2.04zM18.5 10h-2L12 22h2l1.12-3h4.75L21 22h2l-4.5-12zm-2.62 7l1.62-4.33L19.12 17h-3.24z',
    loading: 'M12 3a9 9 0 1 0 9 9h-2.5a6.5 6.5 0 1 1-6.5-6.5V3z',
    success: 'M9 16.17L4.83 12l-1.41 1.41L9 19 21 7l-1.41-1.41z',
    error: 'M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z'
  };

  var SHADOW_CSS = [
    '.it-icon{',
    'position:fixed;left:-100px;top:-100px;width:32px;height:32px;padding:0;margin:0;border:0;',
    'border-radius:50%;background:#1a73e8;color:#fff;display:flex;align-items:center;justify-content:center;',
    'cursor:pointer;box-shadow:0 2px 6px rgba(0,0,0,.28),inset 0 0 0 1px rgba(255,255,255,.08);',
    'opacity:0;pointer-events:none;transform:scale(.78);transform-origin:center;',
    'transition:opacity .16s ease,transform .16s ease,background-color .2s ease;',
    'visibility:hidden;box-sizing:border-box;outline:none;-webkit-tap-highlight-color:transparent;',
    'user-select:none;font:inherit;appearance:none;',
    '}',
    '.it-icon.it-visible{opacity:1;pointer-events:auto;transform:scale(1);visibility:visible;}',
    '.it-icon:hover{background:#1765cc;transform:scale(1.08);}',
    '.it-icon:active{transform:scale(.96);}',
    '.it-icon:focus-visible{box-shadow:0 0 0 3px rgba(26,115,232,.35),0 2px 6px rgba(0,0,0,.28);}',
    '.it-icon svg{width:18px;height:18px;fill:currentColor;display:block;pointer-events:none;}',
    '.it-icon.it-loading svg{animation:it-rotate .8s linear infinite;}',
    '.it-icon.it-success{background:#188038;}',
    '.it-icon.it-error{background:#d93025;}',
    '@keyframes it-rotate{to{transform:rotate(360deg);}}',
    '.it-toast{',
    'position:fixed;left:50%;bottom:24px;transform:translate(-50%,14px);',
    'max-width:min(92vw,460px);width:max-content;display:flex;align-items:center;gap:10px;',
    'padding:10px 10px 10px 14px;border-radius:10px;background:#202124;color:#f1f3f4;',
    'box-shadow:0 6px 20px rgba(0,0,0,.32);',
    'font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:13px;line-height:1.35;',
    'opacity:0;pointer-events:none;transition:opacity .2s ease,transform .2s ease;',
    'z-index:2147483647;box-sizing:border-box;visibility:hidden;',
    '}',
    '.it-toast.it-visible{opacity:1;transform:translate(-50%,0);pointer-events:auto;visibility:visible;}',
    '.it-toast-msg{min-width:0;overflow-wrap:anywhere;}',
    '.it-toast-action{',
    'flex:0 0 auto;border:1px solid rgba(255,255,255,.22);background:transparent;color:#a8c7fa;',
    'font:inherit;font-weight:600;padding:4px 10px;border-radius:6px;cursor:pointer;',
    '}',
    '.it-toast-action:hover{background:rgba(255,255,255,.1);}',
    '.it-toast-action[hidden]{display:none;}',
    '@media (prefers-reduced-motion:reduce){.it-icon,.it-toast{transition:none;}',
    '.it-icon.it-loading svg{animation-duration:1.6s;}}'
  ].join('');

  var settings = Object.assign({}, IT.DEFAULT_SETTINGS);
  var hostEl = null;
  var shadowRoot = null;
  var icon = null;
  var toast = null;
  var toastMsg = null;
  var toastAction = null;
  var iconState = 'idle';
  var currentInput = null;
  var translatingEl = null;
  var lastFocused = null;
  var isTranslating = false;
  var suppressDepth = 0;
  var composingEl = null;
  var debounceTimer = null;
  var autoTimer = null;
  var iconTimer = null;
  var toastTimer = null;
  var blurTimer = null;
  var rafId = 0;
  var observedInput = null;
  var resizeObserver = null;
  var hostObserver = null;
  var lastAuto = null;
  var lastTranslated = null;

  function boot() {
    if (!document.documentElement) {
      setTimeout(boot, 40);
      return;
    }
    createUI();
    bindEvents();
    notifyBackground({ type: 'IT_FRAME_READY' });
    IT.onSettingsChanged(function () {
      IT.getSettings().then(applySettings);
    });
    IT.getSettings().then(function (loaded) {
      applySettings(loaded);
      checkInitialFocus();
    });
  }

  function createUI() {
    var stale = document.getElementById(HOST_ID);
    if (stale && stale.parentNode) stale.parentNode.removeChild(stale);

    hostEl = document.createElement('div');
    hostEl.id = HOST_ID;
    hostEl.setAttribute('data-input-translate', '');
    hostEl.style.cssText =
      'all:initial !important;position:fixed !important;top:0 !important;left:0 !important;' +
      'width:0 !important;height:0 !important;overflow:visible !important;' +
      'pointer-events:none !important;z-index:2147483647 !important;display:block !important;';

    shadowRoot = hostEl.attachShadow({ mode: 'closed' });
    applyShadowStyles(shadowRoot);

    icon = document.createElement('button');
    icon.type = 'button';
    icon.className = 'it-icon';
    icon.tabIndex = -1;
    icon.addEventListener('mousedown', preventDefault);
    icon.addEventListener('click', onIconClick);
    renderIcon('idle');

    toast = document.createElement('div');
    toast.className = 'it-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');

    toastMsg = document.createElement('span');
    toastMsg.className = 'it-toast-msg';

    toastAction = document.createElement('button');
    toastAction.type = 'button';
    toastAction.className = 'it-toast-action';
    toastAction.hidden = true;
    toastAction.addEventListener('mousedown', preventDefault);

    toast.appendChild(toastMsg);
    toast.appendChild(toastAction);
    shadowRoot.appendChild(icon);
    shadowRoot.appendChild(toast);

    ensureHostAttached();
    updateIconLabels();

    if (typeof ResizeObserver !== 'undefined') {
      try {
        resizeObserver = new ResizeObserver(function () {
          schedulePosition();
        });
      } catch (err) {
        resizeObserver = null;
      }
    }

    if (typeof MutationObserver !== 'undefined') {
      try {
        hostObserver = new MutationObserver(function () {
          if (hostEl && !hostEl.isConnected) ensureHostAttached();
        });
        hostObserver.observe(document.documentElement, { childList: true });
      } catch (err) {
        hostObserver = null;
      }
    }
  }

  function applyShadowStyles(root) {
    try {
      if (typeof CSSStyleSheet !== 'undefined' && 'adoptedStyleSheets' in root) {
        var sheet = new CSSStyleSheet();
        sheet.replaceSync(SHADOW_CSS);
        root.adoptedStyleSheets = [sheet];
        return;
      }
    } catch (err) {
      // fall through to <style>
    }
    try {
      var styleEl = document.createElement('style');
      styleEl.textContent = SHADOW_CSS;
      root.appendChild(styleEl);
    } catch (err) {
      // no styles available
    }
  }

  function ensureHostAttached() {
    if (!hostEl || hostEl.isConnected) return;
    var parent = document.documentElement || document.body;
    if (parent) {
      try {
        parent.appendChild(hostEl);
      } catch (err) {
        // ignore
      }
    }
  }

  function preventDefault(event) {
    event.preventDefault();
  }

  function renderIcon(state) {
    if (!icon) return;
    var pathData = ICON_PATHS[state] || ICON_PATHS.idle;
    while (icon.firstChild) icon.removeChild(icon.firstChild);
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    var path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', pathData);
    svg.appendChild(path);
    icon.appendChild(svg);
  }

  function bindEvents() {
    document.addEventListener('input', onInput, true);
    document.addEventListener('focusin', onFocus, true);
    document.addEventListener('focusout', onBlur, true);
    document.addEventListener('compositionstart', onCompositionStart, true);
    document.addEventListener('compositionend', onCompositionEnd, true);

    window.addEventListener('scroll', onViewportChange, { capture: true, passive: true });
    window.addEventListener('resize', onViewportChange, { passive: true });
    if (window.visualViewport) {
      try {
        window.visualViewport.addEventListener('scroll', onViewportChange, { passive: true });
        window.visualViewport.addEventListener('resize', onViewportChange, { passive: true });
      } catch (err) {
        // ignore
      }
    }

    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
      chrome.runtime.onMessage.addListener(onRuntimeMessage);
    }
  }

  function checkInitialFocus() {
    var active = getActiveEditable();
    if (!active) return;
    lastFocused = active;
    notifyFocus();
    if (hasText(active)) showIcon(active);
  }

  function applySettings(next) {
    settings = next;
    updateIconLabels();
    if (!settings.enabled) {
      clearTimeout(debounceTimer);
      clearTimeout(autoTimer);
      autoTimer = null;
      hideIcon();
      return;
    }
    if (!settings.autoTranslate) {
      clearTimeout(autoTimer);
      autoTimer = null;
    }
    if (currentInput && currentInput.isConnected && hasText(currentInput)) {
      if (icon && icon.classList.contains('it-visible')) {
        positionIcon(currentInput);
        schedulePosition();
      }
    }
  }

  function updateIconLabels() {
    if (!icon) return;
    if (iconState === 'loading') {
      icon.setAttribute('aria-label', 'Traduciendo…');
      return;
    }
    var sourceName = IT.languageName(settings.sourceLang);
    var targetName = IT.languageName(settings.targetLang);
    var label = 'Traducir a ' + targetName + ' (' + sourceName + ' → ' + targetName + ')';
    icon.title = label + '\nMayús+clic: copiar la traducción';
    icon.setAttribute('aria-label', label);
  }

  function isEditableElement(el) {
    if (!el || el.nodeType !== 1 || !el.isConnected) return false;
    if (el === document.body || el === document.documentElement) return false;
    if (el.id === HOST_ID) return false;
    if (el.closest && el.closest('#' + HOST_ID)) return false;

    try {
      if (el.disabled || el.readOnly) return false;
    } catch (err) {
      // ignore
    }
    if (el.getAttribute) {
      if (el.getAttribute('aria-readonly') === 'true') return false;
      if (el.getAttribute('aria-disabled') === 'true') return false;
      if (el.getAttribute('aria-hidden') === 'true') return false;
    }
    try {
      if (el.matches(':disabled')) return false;
    } catch (err) {
      // ignore
    }
    if (el.closest && el.closest('[inert]')) return false;

    if (el instanceof HTMLInputElement) {
      var type = (el.type || 'text').toLowerCase();
      return !EXCLUDED_INPUT_TYPES[type];
    }
    if (el instanceof HTMLTextAreaElement) return true;
    if (el.isContentEditable) return true;

    var role = el.getAttribute && el.getAttribute('role');
    if (role === 'textbox' || role === 'searchbox') return true;
    return false;
  }

  function isElementUsable(el) {
    return isEditableElement(el);
  }

  function resolveEditable(node) {
    if (!node) return null;
    if (node.nodeType === 3) node = node.parentElement;
    else if (node.nodeType === 11 && node.host) node = node.host;
    if (!node || node.nodeType !== 1) return null;
    if (node.id === HOST_ID) return null;
    if (node.closest && node.closest('#' + HOST_ID)) return null;

    if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) {
      return isEditableElement(node) ? node : null;
    }

    if (node.closest) {
      var contentEditableNode = node.closest('[contenteditable]');
      if (contentEditableNode && contentEditableNode.isContentEditable) {
        var root = contentEditableNode;
        while (root.parentElement && root.parentElement.isContentEditable &&
               root.parentElement !== document.body &&
               root.parentElement !== document.documentElement) {
          root = root.parentElement;
        }
        if (isEditableElement(root)) return root;
      }
    }

    if (node.isContentEditable) {
      var editableRoot = node;
      while (editableRoot.parentElement && editableRoot.parentElement.isContentEditable &&
             editableRoot.parentElement !== document.body &&
             editableRoot.parentElement !== document.documentElement) {
        editableRoot = editableRoot.parentElement;
      }
      if (isEditableElement(editableRoot)) return editableRoot;
    }

    if (node.closest) {
      var roleNode = node.closest('[role="textbox"], [role="searchbox"]');
      if (roleNode && isEditableElement(roleNode)) return roleNode;
      var field = node.closest('input, textarea');
      if (field && isEditableElement(field)) return field;
    }

    return null;
  }

  function findDeepActive() {
    var el = document.activeElement;
    var guard = 0;
    while (el && el.shadowRoot && el.shadowRoot.activeElement && guard++ < 20) {
      el = el.shadowRoot.activeElement;
    }
    return el;
  }

  function getActiveEditable() {
    var el = resolveEditable(findDeepActive());
    return el && isElementUsable(el) ? el : null;
  }

  function getEditableFromEvent(event) {
    if (!event) return null;
    var raw = null;
    try {
      if (typeof event.composedPath === 'function') {
        var path = event.composedPath();
        if (path && path.length) {
          if (path.indexOf(hostEl) !== -1) return null;
          raw = path[0];
        }
      }
    } catch (err) {
      raw = null;
    }
    if (!raw) raw = event.target;
    return resolveEditable(raw);
  }

  function getText(el) {
    if (!el) return '';
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      return typeof el.value === 'string' ? el.value : '';
    }
    if (typeof el.value === 'string') return el.value;
    if (typeof el.innerText === 'string' && el.innerText.length) return el.innerText;
    return el.textContent || '';
  }

  function hasText(el) {
    var text = getText(el);
    return !!(text && text.trim().length);
  }

  function editableComparable(el) {
    var raw = typeof el.innerText === 'string' ? el.innerText : (el.textContent || '');
    return String(raw).replace(/\u00a0/g, ' ').replace(/\r\n/g, '\n').replace(/\n+$/, '');
  }

  function comparableText(text) {
    return String(text).replace(/\u00a0/g, ' ').replace(/\r\n/g, '\n').replace(/\n+$/, '');
  }

  function setNativeValue(el, value) {
    var proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    var descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    if (descriptor && descriptor.set) descriptor.set.call(el, value);
    else el.value = value;
  }

  function dispatchInputEvent(el, text) {
    try {
      el.dispatchEvent(new InputEvent('input', {
        bubbles: true,
        composed: true,
        inputType: 'insertReplacementText',
        data: text
      }));
    } catch (err) {
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  function dispatchChange(el) {
    el.dispatchEvent(new Event('change', { bubbles: true }));
    if (el instanceof HTMLInputElement && el.type === 'search') {
      el.dispatchEvent(new Event('search', { bubbles: true }));
    }
  }

  function setInputText(el, text) {
    var supportsSelection = el instanceof HTMLTextAreaElement ||
      ['text', 'search', 'url', 'tel'].indexOf((el.type || 'text').toLowerCase()) !== -1;
    var applied = false;

    if (supportsSelection && typeof document.execCommand === 'function') {
      try {
        el.focus({ preventScroll: true });
        el.setSelectionRange(0, el.value.length);
        applied = document.execCommand('insertText', false, text) === true && el.value === text;
      } catch (err) {
        applied = false;
      }
    }

    if (!applied) {
      setNativeValue(el, text);
      dispatchInputEvent(el, text);
      dispatchChange(el);
    } else {
      dispatchChange(el);
    }

    try {
      if (supportsSelection) el.setSelectionRange(el.value.length, el.value.length);
    } catch (err) {
      // ignore
    }
  }

  function setContentEditableText(el, text) {
    var applied = false;
    try {
      el.focus({ preventScroll: true });
      var selection = window.getSelection();
      if (selection) {
        var range = document.createRange();
        range.selectNodeContents(el);
        selection.removeAllRanges();
        selection.addRange(range);
        applied = document.execCommand('insertText', false, text) === true &&
          editableComparable(el) === comparableText(text);
      }
    } catch (err) {
      applied = false;
    }

    if (!applied) {
      el.textContent = text;
      dispatchInputEvent(el, text);
      dispatchChange(el);
    } else {
      dispatchChange(el);
    }

    try {
      var sel = window.getSelection();
      if (sel) {
        var caret = document.createRange();
        caret.selectNodeContents(el);
        caret.collapse(false);
        sel.removeAllRanges();
        sel.addRange(caret);
      }
    } catch (err) {
      // ignore
    }
  }

  function setText(el, text) {
    suppressDepth++;
    try {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        setInputText(el, text);
      } else if (el.isContentEditable) {
        setContentEditableText(el, text);
      } else {
        el.textContent = text;
        dispatchInputEvent(el, text);
        dispatchChange(el);
      }
    } finally {
      suppressDepth = Math.max(0, suppressDepth - 1);
    }
  }

  function positionIcon(el) {
    if (!icon || !el) return;
    ensureHostAttached();
    var rect = el.getBoundingClientRect();
    var vw = window.innerWidth || document.documentElement.clientWidth || 0;
    var vh = window.innerHeight || document.documentElement.clientHeight || 0;
    var onScreen = rect && rect.width >= 8 && rect.height >= 8 &&
      rect.bottom > 0 && rect.top < vh && rect.right > 0 && rect.left < vw;

    if (!onScreen) {
      icon.style.visibility = 'hidden';
      return;
    }

    var gap = 6;
    var left;
    if (rect.width >= 96) left = rect.right - ICON_SIZE - gap;
    else left = rect.right + gap;
    var top = rect.top + (rect.height - ICON_SIZE) / 2;

    left = Math.max(4, Math.min(left, vw - ICON_SIZE - 4));
    top = Math.max(4, Math.min(top, vh - ICON_SIZE - 4));

    icon.style.left = Math.round(left) + 'px';
    icon.style.top = Math.round(top) + 'px';
    icon.style.visibility = '';
  }

  function schedulePosition() {
    if (rafId) return;
    rafId = requestAnimationFrame(function () {
      rafId = 0;
      if (!currentInput || !icon) return;
      if (!currentInput.isConnected) {
        hideIcon();
        return;
      }
      if (icon.classList.contains('it-visible')) positionIcon(currentInput);
    });
  }

  function onViewportChange() {
    schedulePosition();
  }

  function observeInput(el) {
    if (observedInput === el) {
      schedulePosition();
      return;
    }
    unobserveInput();
    observedInput = el;
    if (resizeObserver) {
      try {
        resizeObserver.observe(el);
      } catch (err) {
        resizeObserver = null;
      }
    }
  }

  function unobserveInput() {
    if (observedInput && resizeObserver) {
      try {
        resizeObserver.unobserve(observedInput);
      } catch (err) {
        // ignore
      }
    }
    observedInput = null;
  }

  function setIconState(state) {
    if (!icon) return;
    iconState = state;
    icon.classList.toggle('it-loading', state === 'loading');
    icon.classList.toggle('it-success', state === 'success');
    icon.classList.toggle('it-error', state === 'error');
    renderIcon(state);
    icon.classList.add('it-visible');
    icon.style.visibility = '';
    updateIconLabels();
  }

  function resetIconIdle(el) {
    if (currentInput !== el || !icon) return;
    if (el === getActiveEditable() && hasText(el)) {
      setIconState('idle');
      positionIcon(el);
    } else {
      hideIcon();
    }
  }

  function showIcon(el) {
    if (!settings.enabled || !icon || !el || !isElementUsable(el)) return;
    if (currentInput !== el) {
      currentInput = el;
      observeInput(el);
    }
    if (isTranslating && translatingEl === el) {
      if (iconState !== 'loading') setIconState('loading');
      positionIcon(el);
      schedulePosition();
      return;
    }
    clearTimeout(iconTimer);
    iconTimer = null;
    setIconState('idle');
    positionIcon(el);
    schedulePosition();
  }

  function hideIcon() {
    clearTimeout(iconTimer);
    iconTimer = null;
    unobserveInput();
    if (icon) {
      icon.classList.remove('it-visible', 'it-loading', 'it-success', 'it-error');
      icon.style.visibility = 'hidden';
    }
    iconState = 'idle';
    currentInput = null;
  }

  function scheduleHideAfterSuccess(el) {
    clearTimeout(iconTimer);
    iconTimer = setTimeout(function () {
      iconTimer = null;
      if (currentInput === el) hideIcon();
    }, HIDE_SUCCESS_DELAY_MS);
  }

  function scheduleErrorReset(el) {
    clearTimeout(iconTimer);
    iconTimer = setTimeout(function () {
      iconTimer = null;
      if (currentInput === el) resetIconIdle(el);
    }, RESET_ERROR_DELAY_MS);
  }

  function showToast(message, options) {
    if (!toast || !toastMsg || !toastAction) return;
    var opts = options || {};
    clearTimeout(toastTimer);
    toastTimer = null;
    toastMsg.textContent = String(message || '');

    if (opts.actionLabel && typeof opts.onAction === 'function') {
      toastAction.hidden = false;
      toastAction.textContent = opts.actionLabel;
      var action = opts.onAction;
      toastAction.onclick = function (event) {
        event.preventDefault();
        event.stopPropagation();
        hideToast();
        action();
      };
    } else {
      toastAction.hidden = true;
      toastAction.textContent = '';
      toastAction.onclick = null;
    }

    toast.classList.add('it-visible');
    var duration = typeof opts.duration === 'number' ? opts.duration : 3200;
    toastTimer = setTimeout(hideToast, duration);
  }

  function hideToast() {
    clearTimeout(toastTimer);
    toastTimer = null;
    if (toast) toast.classList.remove('it-visible');
  }

  function onInput(event) {
    if (!settings.enabled || suppressDepth > 0) return;
    if (event.isComposing || composingEl) return;

    var el = getEditableFromEvent(event);
    if (!el) {
      if (currentInput && !isElementUsable(currentInput)) hideIcon();
      return;
    }

    lastFocused = el;
    lastAuto = null;
    if (lastTranslated && (lastTranslated.el !== el || lastTranslated.text !== getText(el))) {
      lastTranslated = null;
    }

    clearTimeout(debounceTimer);
    debounceTimer = null;

    if (!hasText(el)) {
      clearTimeout(autoTimer);
      autoTimer = null;
      if (currentInput === el) hideIcon();
      return;
    }

    debounceTimer = setTimeout(function () {
      debounceTimer = null;
      if (!settings.enabled || !isElementUsable(el)) {
        if (currentInput === el) hideIcon();
        return;
      }
      if (!hasText(el)) {
        if (currentInput === el) hideIcon();
        return;
      }
      showIcon(el);
    }, SHOW_DELAY_MS);

    if (settings.autoTranslate) scheduleAutoTranslate(el);
  }

  function onFocus(event) {
    if (!settings.enabled || suppressDepth > 0) return;
    var el = getEditableFromEvent(event);
    if (!el) return;

    lastFocused = el;
    notifyFocus();
    clearTimeout(blurTimer);

    if (hasText(el)) {
      showIcon(el);
    } else if (currentInput && currentInput !== el) {
      hideIcon();
    }
  }

  function onBlur(event) {
    if (!settings.enabled || suppressDepth > 0) return;
    clearTimeout(blurTimer);
    blurTimer = setTimeout(function () {
      blurTimer = null;
      if (isTranslating) return;
      if (!currentInput) return;
      var active = getActiveEditable();
      if (active !== currentInput) hideIcon();
    }, 120);
  }

  function onCompositionStart(event) {
    if (!settings.enabled) return;
    composingEl = getEditableFromEvent(event);
  }

  function onCompositionEnd(event) {
    if (!settings.enabled) return;
    var el = getEditableFromEvent(event);
    if (composingEl && el && composingEl !== el) composingEl = null;
    composingEl = null;
    if (!el) return;
    lastFocused = el;
    if (!hasText(el)) {
      if (currentInput === el) hideIcon();
      return;
    }
    showIcon(el);
    if (settings.autoTranslate) scheduleAutoTranslate(el);
  }

  function scheduleAutoTranslate(el, customDelay) {
    clearTimeout(autoTimer);
    autoTimer = null;
    if (!settings.enabled || !settings.autoTranslate) return;
    var delay = typeof customDelay === 'number' ? customDelay : AUTO_TRANSLATE_DELAY_MS;
    autoTimer = setTimeout(function () {
      autoTimer = null;
      if (!settings.enabled || !settings.autoTranslate) return;
      if (!isElementUsable(el) || !hasText(el)) return;
      if (getActiveEditable() !== el) return;
      if (isTranslating) {
        scheduleAutoTranslate(el, 500);
        return;
      }
      var text = getText(el);
      if (lastAuto && lastAuto.el === el && lastAuto.text === text) return;
      if (lastTranslated && lastTranslated.el === el && lastTranslated.text === text) return;
      if (text.trim().length < 2) return;
      lastAuto = { el: el, text: text };
      translateField(el, { source: 'auto' });
    }, delay);
  }

  function onIconClick(event) {
    event.preventDefault();
    event.stopPropagation();
    if (isTranslating || !settings.enabled) return;
    var target = currentInput && isElementUsable(currentInput)
      ? currentInput
      : (getActiveEditable() || (isElementUsable(lastFocused) ? lastFocused : null));
    if (!target) return;
    translateField(target, { source: 'click', copyOnly: !!event.shiftKey });
  }

  async function translateField(target, options) {
    var opts = options || {};
    var isAuto = opts.source === 'auto';
    if (!settings.enabled) return { ok: false, reason: 'disabled' };

    var el = resolveEditable(target) || (isElementUsable(target) ? target : null);
    if (!el) return { ok: false, reason: 'no-field' };
    if (isTranslating) return { ok: false, reason: 'busy' };

    var text = getText(el);
    if (!text || !text.trim()) {
      if (!isAuto) showToast('No hay texto para traducir', { duration: 2000 });
      return { ok: false, reason: 'empty' };
    }

    var sourceLang = settings.sourceLang;
    var targetLang = settings.targetLang;
    if (sourceLang !== 'auto' && sourceLang === targetLang) {
      showToast('El idioma de origen y el de destino son el mismo', { duration: 2500 });
      return { ok: false, reason: 'same-lang' };
    }

    isTranslating = true;
    translatingEl = el;
    currentInput = el;
    lastFocused = el;
    clearTimeout(iconTimer);
    iconTimer = null;
    if (opts.source !== 'auto') lastAuto = null;
    observeInput(el);
    setIconState('loading');
    positionIcon(el);
    schedulePosition();

    try {
      var result = await translateText(text, sourceLang, targetLang);

      if (!settings.enabled) {
        if (currentInput === el) hideIcon();
        return { ok: false, reason: 'disabled' };
      }

      var detected = normalizeLang(result.detected);
      if (sourceLang === 'auto' && detected && detected === normalizeLang(targetLang)) {
        showToast('El texto ya está en ' + IT.languageName(targetLang), { duration: 2600 });
        resetIconIdle(el);
        return { ok: true, skipped: true, text: text };
      }

      if (!isElementUsable(el)) {
        if (currentInput === el) hideIcon();
        if (!isAuto) showToast('El campo ya no está disponible', { duration: 3000 });
        return { ok: false, reason: 'no-field' };
      }

      var currentText = getText(el);
      if (currentText !== text) {
        if (!isAuto) {
          showToast('El texto cambió durante la traducción; no se reemplazó', { duration: 3500 });
        }
        resetIconIdle(el);
        return { ok: false, reason: 'changed' };
      }

      var translated = typeof result.text === 'string' ? result.text : '';
      if (!translated || !translated.trim()) {
        throw new Error('El traductor devolvió una traducción vacía');
      }

      if (opts.copyOnly) {
        await copyToClipboard(translated);
        if (ownsIcon(el)) {
          currentInput = el;
          observeInput(el);
          setIconState('success');
          positionIcon(el);
          scheduleHideAfterSuccess(el);
        }
        showToast('Traducción copiada al portapapeles', { duration: 2600 });
        return { ok: true, text: translated, copied: true };
      }

      setText(el, translated);
      lastTranslated = { el: el, text: translated };
      if (ownsIcon(el)) {
        currentInput = el;
        observeInput(el);
        setIconState('success');
        positionIcon(el);
        scheduleHideAfterSuccess(el);
      }

      if (!isAuto) {
        showToast('Traducido a ' + IT.languageName(targetLang), {
          actionLabel: 'Deshacer',
          duration: 6000,
          onAction: function () {
            undoTranslation(el, translated, text);
          }
        });
      }

      return { ok: true, text: translated, detected: result.detected || '' };
    } catch (err) {
      if (settings.enabled && currentInput === el) {
        setIconState('error');
        positionIcon(el);
        scheduleErrorReset(el);
      }
      showToast((err && err.message) || 'Error al traducir', { duration: 4200 });
      return { ok: false, reason: 'error', error: (err && err.message) || 'Error al traducir' };
    } finally {
      if (translatingEl === el) translatingEl = null;
      isTranslating = false;
    }
  }

  function ownsIcon(el) {
    if (currentInput === el) return true;
    if (!currentInput) return true;
    return !isElementUsable(currentInput);
  }

  function undoTranslation(el, translatedText, originalText) {
    if (!isElementUsable(el)) {
      showToast('El campo ya no está disponible', { duration: 2600 });
      return;
    }
    if (getText(el) !== translatedText) {
      showToast('El texto ya cambió; no se puede deshacer', { duration: 3000 });
      return;
    }
    clearTimeout(iconTimer);
    iconTimer = null;
    setText(el, originalText);
    lastTranslated = null;
    hideToast();
    showToast('Texto original restaurado', { duration: 2200 });
    currentInput = el;
    lastFocused = el;
    observeInput(el);
    if (settings.enabled) {
      setIconState('idle');
      positionIcon(el);
    }
  }

  async function copyToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        return;
      } catch (err) {
        // fall back to execCommand below
      }
    }

    var previousActive = document.activeElement;
    suppressDepth++;
    var textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.setAttribute('aria-hidden', 'true');
    textarea.style.cssText =
      'position:fixed!important;left:-9999px!important;top:0!important;' +
      'width:1px!important;height:1px!important;opacity:0!important;pointer-events:none!important;';
    (document.body || document.documentElement).appendChild(textarea);

    var copied = false;
    try {
      textarea.focus({ preventScroll: true });
      textarea.select();
      textarea.setSelectionRange(0, text.length);
      copied = document.execCommand('copy');
    } catch (err) {
      copied = false;
    } finally {
      if (textarea.parentNode) textarea.parentNode.removeChild(textarea);
      if (previousActive && previousActive !== document.body &&
          typeof previousActive.focus === 'function') {
        try {
          previousActive.focus({ preventScroll: true });
        } catch (err) {
          // ignore
        }
      }
      suppressDepth = Math.max(0, suppressDepth - 1);
    }

    if (!copied) throw new Error('No se pudo copiar al portapapeles');
  }

  function makeCommError(message) {
    var err = new Error(message || 'Comunicación fallida');
    err.code = 'NO_BACKGROUND';
    return err;
  }

  function sendRuntimeMessage(message) {
    return new Promise(function (resolve, reject) {
      var runtime = null;
      try {
        runtime = typeof chrome !== 'undefined' && chrome.runtime;
      } catch (err) {
        runtime = null;
      }
      if (!runtime || !runtime.sendMessage) {
        reject(makeCommError('La extensión no está disponible'));
        return;
      }
      try {
        runtime.sendMessage(message, function (response) {
          var lastError = runtime.lastError;
          if (lastError) {
            reject(makeCommError(lastError.message || 'Sin comunicación con la extensión'));
            return;
          }
          if (!response) {
            reject(makeCommError('Sin respuesta de la extensión'));
            return;
          }
          resolve(response);
        });
      } catch (err) {
        reject(makeCommError(err && err.message));
      }
    });
  }

  function notifyBackground(message) {
    try {
      if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) return;
      chrome.runtime.sendMessage(message, function () {
        void chrome.runtime.lastError;
      });
    } catch (err) {
      // Extension context invalidated; ignore.
    }
  }

  function notifyFocus() {
    notifyBackground({ type: 'IT_FOCUS' });
  }

  async function translateText(text, sourceLang, targetLang) {
    try {
      var response = await sendRuntimeMessage({
        type: 'IT_TRANSLATE',
        text: text,
        sourceLang: sourceLang,
        targetLang: targetLang
      });
      if (response && response.ok) return response;
      throw new Error((response && response.error) || 'No se pudo traducir el texto');
    } catch (err) {
      if (err && err.code === 'NO_BACKGROUND' && window.ITTranslator) {
        var direct = await window.ITTranslator.translate(text, {
          sourceLang: sourceLang,
          targetLang: targetLang
        });
        return {
          ok: true,
          text: direct.text,
          detected: direct.detected || '',
          unchanged: !!direct.unchanged,
          cached: !!direct.cached
        };
      }
      throw err;
    }
  }

  function normalizeLang(code) {
    return String(code || '').trim().toLowerCase();
  }

  async function handleCommand(message) {
    if (!message || message.action !== 'translate-field') {
      return { ok: false, reason: 'unknown' };
    }
    if (!settings.enabled) return { ok: false, reason: 'disabled' };
    if (isTranslating) return { ok: false, reason: 'busy' };

    var target = getActiveEditable();
    if (!target && isElementUsable(lastFocused)) target = lastFocused;
    if (!target) return { ok: false, reason: 'no-field' };
    if (!hasText(target)) return { ok: false, reason: 'empty' };

    var result = await translateField(target, {
      source: 'command',
      copyOnly: !!message.copy
    });
    if (result && result.ok) {
      return { ok: true, translated: !result.skipped, skipped: !!result.skipped, copied: !!result.copied };
    }
    return {
      ok: false,
      reason: (result && result.reason) || 'error',
      error: result && result.error
    };
  }

  function onRuntimeMessage(message, sender, sendResponse) {
    if (!message || typeof message !== 'object') return undefined;

    if (message.type === 'IT_PING') {
      var version = '';
      try {
        version = chrome.runtime.getManifest().version;
      } catch (err) {
        version = '';
      }
      sendResponse({ ok: true, enabled: settings.enabled, version: version });
      return undefined;
    }

    if (message.type === 'IT_COMMAND') {
      handleCommand(message).then(function (result) {
        try {
          sendResponse(result);
        } catch (err) {
          // ignore
        }
      }, function (err) {
        try {
          sendResponse({ ok: false, reason: 'error', error: err && err.message });
        } catch (err2) {
          // ignore
        }
      });
      return true;
    }

    return undefined;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
