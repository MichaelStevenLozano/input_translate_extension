'use strict';

/* global importScripts, IT, ITTranslator */
importScripts('settings.js', 'translator.js');

var focusedFrames = new Map();
var FOCUS_ENTRY_TTL_MS = 60 * 60 * 1000;

function pruneFocusedFrames() {
  if (focusedFrames.size <= 200) return;
  var now = Date.now();
  focusedFrames.forEach(function (entry, tabId) {
    if (now - entry.ts > FOCUS_ENTRY_TTL_MS) {
      focusedFrames.delete(tabId);
    }
  });
  while (focusedFrames.size > 200) {
    var oldestKey = focusedFrames.keys().next().value;
    focusedFrames.delete(oldestKey);
  }
}

function recordFocus(tabId, frameId) {
  if (typeof tabId !== 'number') return;
  focusedFrames.set(tabId, {
    frameId: typeof frameId === 'number' ? frameId : 0,
    ts: Date.now()
  });
  pruneFocusedFrames();
}

function sendMessageToTab(tabId, message, frameId) {
  return new Promise(function (resolve) {
    try {
      var options = {};
      if (typeof frameId === 'number') options.frameId = frameId;
      chrome.tabs.sendMessage(tabId, message, options, function (response) {
        var lastError = chrome.runtime.lastError;
        if (lastError) {
          resolve({ ok: false, reason: 'no-content', detail: lastError.message });
          return;
        }
        resolve(response || { ok: false, reason: 'no-response' });
      });
    } catch (err) {
      resolve({ ok: false, reason: 'no-content', detail: err && err.message });
    }
  });
}

function getActiveTab() {
  return new Promise(function (resolve) {
    try {
      chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        var lastError = chrome.runtime.lastError;
        if (lastError || !tabs || !tabs.length) {
          resolve(null);
          return;
        }
        resolve(tabs[0]);
      });
    } catch (err) {
      resolve(null);
    }
  });
}

function getTargetFrameId(tabId) {
  var entry = focusedFrames.get(tabId);
  return entry && typeof entry.frameId === 'number' ? entry.frameId : 0;
}

async function sendCommandToTab(tabId, frameId) {
  var targetFrame = typeof frameId === 'number' ? frameId : 0;
  var message = { type: 'IT_COMMAND', action: 'translate-field' };
  var response = await sendMessageToTab(tabId, message, targetFrame);

  if (targetFrame !== 0 && response && response.ok === false && response.reason === 'no-content') {
    var topResponse = await sendMessageToTab(tabId, message, 0);
    if (topResponse && (topResponse.ok || topResponse.reason !== 'no-content')) {
      return topResponse;
    }
  }
  return response;
}

async function handleTranslate(message) {
  try {
    var text = message.text;
    if (typeof text !== 'string') {
      return { ok: false, error: 'Texto no válido' };
    }
    var sourceLang = typeof message.sourceLang === 'string' ? message.sourceLang : IT.DEFAULT_SETTINGS.sourceLang;
    var targetLang = typeof message.targetLang === 'string' ? message.targetLang : IT.DEFAULT_SETTINGS.targetLang;
    var result = await ITTranslator.translate(text, {
      sourceLang: sourceLang,
      targetLang: targetLang
    });
    return {
      ok: true,
      text: result.text,
      detected: result.detected || '',
      unchanged: !!result.unchanged,
      cached: !!result.cached
    };
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'Error al traducir' };
  }
}

function handleMessage(message, sender, sendResponse) {
  if (!message || typeof message !== 'object') return undefined;

  var isExtensionSender = sender && sender.id === chrome.runtime.id;
  if (!isExtensionSender) return undefined;

  switch (message.type) {
    case 'IT_TRANSLATE':
      handleTranslate(message).then(sendResponse);
      return true;

    case 'IT_PING':
      sendResponse({ ok: true, version: chrome.runtime.getManifest().version });
      return undefined;

    case 'IT_FRAME_READY': {
      var readyTabId = sender.tab && sender.tab.id;
      if (typeof readyTabId === 'number') {
        var senderFrame = typeof sender.frameId === 'number' ? sender.frameId : 0;
        if (senderFrame === 0) {
          focusedFrames.delete(readyTabId);
        } else {
          var existing = focusedFrames.get(readyTabId);
          if (existing && existing.frameId === senderFrame) {
            focusedFrames.delete(readyTabId);
          }
        }
      }
      sendResponse({ ok: true });
      return undefined;
    }

    case 'IT_FOCUS':
      if (sender.tab && typeof sender.tab.id === 'number') {
        recordFocus(sender.tab.id, sender.frameId);
      }
      sendResponse({ ok: true });
      return undefined;

    case 'IT_TRANSLATE_ACTIVE':
      getActiveTab().then(function (tab) {
        if (!tab || typeof tab.id !== 'number') {
          sendResponse({ ok: false, reason: 'no-tab' });
          return;
        }
        sendCommandToTab(tab.id, getTargetFrameId(tab.id)).then(sendResponse);
      });
      return true;

    case 'IT_CHECK_ACTIVE_TAB':
      getActiveTab().then(function (tab) {
        if (!tab || typeof tab.id !== 'number') {
          sendResponse({ ok: false, ready: false, reason: 'no-tab' });
          return;
        }
        sendMessageToTab(tab.id, { type: 'IT_PING' }, 0).then(function (response) {
          sendResponse({
            ok: true,
            ready: !!(response && response.ok),
            tabId: tab.id,
            version: response && response.version
          });
        });
      });
      return true;

    default:
      return undefined;
  }
}

chrome.runtime.onMessage.addListener(handleMessage);

if (chrome.commands && chrome.commands.onCommand) {
  chrome.commands.onCommand.addListener(function (command, tab) {
    if (command !== 'translate-field') return;
    if (!tab || typeof tab.id !== 'number') return;
    var frameId = getTargetFrameId(tab.id);
    sendCommandToTab(tab.id, frameId).catch(function () {
      // No content script available in this tab; nothing else to do.
    });
  });
}

if (chrome.tabs && chrome.tabs.onRemoved) {
  chrome.tabs.onRemoved.addListener(function (tabId) {
    focusedFrames.delete(tabId);
  });
}

if (chrome.tabs && chrome.tabs.onUpdated) {
  chrome.tabs.onUpdated.addListener(function (tabId, changeInfo) {
    if (changeInfo && changeInfo.status === 'loading') {
      focusedFrames.delete(tabId);
    }
  });
}
