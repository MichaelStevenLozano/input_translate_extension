'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');

let messageListener = null;
const sentToTabs = [];
let queryResult = [{ id: 7 }];

function createChromeStub() {
  return {
    runtime: {
      id: 'test-extension-id',
      lastError: undefined,
      getManifest: () => ({ version: '2.0.0' }),
      onMessage: { addListener: (fn) => { messageListener = fn; } }
    },
    tabs: {
      query: (query, callback) => callback(queryResult),
      sendMessage: (tabId, message, options, callback) => {
        sentToTabs.push({ tabId, message, options });
        callback({ ok: true, translated: true });
      },
      onRemoved: { addListener: () => {} },
      onUpdated: { addListener: () => {} }
    },
    commands: { onCommand: { addListener: () => {} } }
  };
}

global.chrome = createChromeStub();
global.importScripts = function () {
  for (const file of arguments) {
    require(path.join(rootDir, file));
  }
};
global.fetch = async (url, init) => {
  const q = new URLSearchParams(init.body).get('q');
  return {
    ok: true,
    status: 200,
    headers: new Map(),
    json: async () => ({ sentences: [{ trans: 'translated:' + q }], src: 'es' })
  };
};

require(path.join(rootDir, 'background.js'));

function sendMessage(message, sender) {
  return new Promise((resolve) => {
    const keepOpen = messageListener(message, sender || { id: 'test-extension-id' }, resolve);
    if (keepOpen !== true) {
      // synchronous responses still call resolve directly
    }
  });
}

test('responds to IT_PING with version', async () => {
  const response = await sendMessage({ type: 'IT_PING' }, { id: 'test-extension-id' });
  assert.deepEqual(response, { ok: true, version: '2.0.0' });
});

test('translates through the background worker', async () => {
  globalThis.ITTranslator.clearCache();
  const response = await sendMessage({
    type: 'IT_TRANSLATE',
    text: 'hola',
    sourceLang: 'es',
    targetLang: 'en'
  }, { id: 'test-extension-id' });
  assert.equal(response.ok, true);
  assert.equal(response.text, 'translated:hola');
  assert.equal(response.detected, 'es');
});

test('routes active-tab command to the last focused frame', async () => {
  sentToTabs.length = 0;
  queryResult = [{ id: 7 }];
  await sendMessage({ type: 'IT_FOCUS' }, { id: 'test-extension-id', tab: { id: 7 }, frameId: 3 });
  const response = await sendMessage({ type: 'IT_TRANSLATE_ACTIVE' }, { id: 'test-extension-id' });
  assert.equal(response.ok, true);
  const last = sentToTabs[sentToTabs.length - 1];
  assert.equal(last.tabId, 7);
  assert.equal(last.options.frameId, 3);
  assert.equal(last.message.type, 'IT_COMMAND');
  assert.equal(last.message.action, 'translate-field');
});

test('frame ready clears focused frame for top frame', async () => {
  sentToTabs.length = 0;
  await sendMessage({ type: 'IT_FRAME_READY' }, { id: 'test-extension-id', tab: { id: 7 }, frameId: 0 });
  await sendMessage({ type: 'IT_TRANSLATE_ACTIVE' }, { id: 'test-extension-id' });
  const last = sentToTabs[sentToTabs.length - 1];
  assert.equal(last.options.frameId, 0);
});

test('ignores messages from other senders', async () => {
  let called = false;
  const keepOpen = messageListener({ type: 'IT_PING' }, { id: 'other-extension' }, () => { called = true; });
  assert.equal(keepOpen, undefined);
  assert.equal(called, false);
});
