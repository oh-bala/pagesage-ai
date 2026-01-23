// Jest setup file for unit tests
// This file runs before each test file

// Mock chrome API globally using sinon-chrome
const chrome = require('sinon-chrome');

// Setup chrome.storage.local mock with yields
chrome.storage.local.get.yields({});
chrome.storage.local.set.yields();
chrome.storage.local.clear.yields();
chrome.storage.local.remove.yields();

// Setup chrome.runtime mock
chrome.runtime.sendMessage.yields({ ok: true });

// Make chrome available globally
global.chrome = chrome;

// Mock fetch globally
global.fetch = jest.fn(() =>
  Promise.resolve({
    ok: true,
    json: () => Promise.resolve({ choices: [{ message: { content: 'Mock response' } }] }),
    text: () => Promise.resolve('Mock response'),
    blob: () => Promise.resolve(new Blob(['mock audio'], { type: 'audio/mpeg' }))
  })
);

// Reset mocks before each test
beforeEach(() => {
  chrome.flush();
  chrome.storage.local.get.yields({});
  chrome.storage.local.set.yields();
  chrome.storage.local.clear.yields();
  if (global.fetch && global.fetch.mockClear) {
    global.fetch.mockClear();
  }
});

// Cleanup after each test
afterEach(() => {
  chrome.flush();
});
