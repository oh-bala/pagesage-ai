// Test helper utilities
import { STORAGE_KEYS } from '../../src/utils/storage-keys.js';

/**
 * Setup a test LLM provider in storage
 */
export async function setupTestProvider(chrome) {
  const provider = {
    id: 'test-provider',
    name: 'Test Provider',
    type: 'openai-compatible',
    apiBaseUrl: 'https://api.test.com/v1/chat/completions',
    apiKey: 'test-api-key',
    model: 'test-model'
  };

  chrome.storage.local.get.yields({
    [STORAGE_KEYS.PROVIDERS]: [provider],
    [STORAGE_KEYS.ACTIVE_PROVIDER_ID]: 'test-provider',
    [STORAGE_KEYS.PRESET_PROVIDER_ID]: 'test-provider',
    [STORAGE_KEYS.PREFERRED_LANGUAGE]: 'en'
  });

  return provider;
}

/**
 * Setup test TTS provider
 */
export async function setupTestTTSProvider(chrome) {
  const provider = {
    id: 'test-tts',
    name: 'Test TTS',
    type: 'elevenlabs',
    apiKey: 'test-tts-key',
    voiceId: 'test-voice-id',
    model: 'eleven_multilingual_v2'
  };

  chrome.storage.local.get.yields({
    [STORAGE_KEYS.TTS_PROVIDERS]: [provider],
    [STORAGE_KEYS.ACTIVE_TTS_PROVIDER_ID]: 'test-tts'
  });

  return provider;
}

/**
 * Mock LLM API response
 */
export function mockLLMResponse(content) {
  global.fetch = jest.fn(() =>
    Promise.resolve({
      ok: true,
      json: () => Promise.resolve({
        choices: [{
          message: { content }
        }]
      })
    })
  );
}

/**
 * Mock LLM API error
 */
export function mockLLMError(status = 500, message = 'Internal Server Error') {
  global.fetch = jest.fn(() =>
    Promise.resolve({
      ok: false,
      status,
      text: () => Promise.resolve(message)
    })
  );
}

/**
 * Mock TTS API response
 */
export function mockTTSResponse(audioBlob) {
  global.fetch = jest.fn(() =>
    Promise.resolve({
      ok: true,
      blob: () => Promise.resolve(audioBlob || new Blob(['mock audio'], { type: 'audio/mpeg' }))
    })
  );
}

/**
 * Create a mock DOM element with text content
 */
export function createMockElement(text, tagName = 'div') {
  const element = document.createElement(tagName);
  element.textContent = text;
  // Mock getBoundingClientRect
  element.getBoundingClientRect = jest.fn(() => ({
    width: 100,
    height: 100,
    top: 0,
    left: 0,
    bottom: 100,
    right: 100
  }));
  return element;
}

/**
 * Wait for a condition to be true
 */
export function waitFor(condition, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const startTime = Date.now();
    const check = () => {
      if (condition()) {
        resolve();
      } else if (Date.now() - startTime > timeout) {
        reject(new Error('Timeout waiting for condition'));
      } else {
        setTimeout(check, 100);
      }
    };
    check();
  });
}
