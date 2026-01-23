/**
 * Integration tests for message handlers
 */
import { setupMessageHandlers } from '../../src/background/message-handlers.js';
import { STORAGE_KEYS } from '../../src/utils/storage-keys.js';
import { setupTestProvider, mockLLMResponse, mockLLMError } from '../utils/test-helpers.js';

// Helper function to call the registered message listener
function callMessageHandler(message, sender = {}) {
  return new Promise((resolve) => {
    // Get the registered listener
    const calls = chrome.runtime.onMessage.addListener.getCalls();
    if (calls.length === 0) {
      throw new Error('No message listener registered. Call setupMessageHandlers() first.');
    }
    
    // Get the listener function (last registered listener)
    const listener = calls[calls.length - 1].args[0];
    
    // Call the listener with message, sender, and sendResponse callback
    const sendResponse = (response) => {
      resolve(response);
    };
    
    const result = listener(message, sender, sendResponse);
    
    // If listener returns true, it will respond asynchronously
    // Otherwise, resolve immediately
    if (result !== true) {
      resolve(result);
    }
  });
}

describe('Message Handlers Integration', () => {
  beforeEach(() => {
    chrome.flush();
    chrome.storage.local.get.yields({});
    chrome.storage.local.set.yields();
    global.fetch.mockClear();
  });

  describe('PAGE_SAGE_GET_PROVIDERS', () => {
    test('should return providers and settings', async () => {
      const testProviders = [
        {
          id: 'test-provider',
          name: 'Test Provider',
          type: 'openai-compatible',
          apiBaseUrl: 'https://api.test.com/v1/chat/completions',
          apiKey: 'test-key',
          model: 'test-model'
        }
      ];

      chrome.storage.local.get.yields({
        [STORAGE_KEYS.PROVIDERS]: testProviders,
        [STORAGE_KEYS.ACTIVE_PROVIDER_ID]: 'test-provider',
        [STORAGE_KEYS.PRESET_PROVIDER_ID]: 'test-provider',
        [STORAGE_KEYS.PREFERRED_LANGUAGE]: 'en',
        [STORAGE_KEYS.INCLUDE_DOMAINS]: [],
        [STORAGE_KEYS.EXCLUDE_DOMAINS]: [],
        [STORAGE_KEYS.USER_PERSONA]: '',
        [STORAGE_KEYS.PANEL_POSITION]: 'top-right',
        [STORAGE_KEYS.QUICK_SUMMARY_PROMPT]: ''
      });

      // Setup message handler
      setupMessageHandlers();

      // Simulate message
      const response = await callMessageHandler({ type: 'PAGE_SAGE_GET_PROVIDERS' });

      expect(response.ok).toBe(true);
      expect(response.providers).toEqual(testProviders);
      expect(response.activeId).toBe('test-provider');
    });
  });

  describe('PAGE_SAGE_CALL_LLM', () => {
    test('should call LLM and return response', async () => {
      await setupTestProvider(chrome);
      mockLLMResponse('This is a test summary');

      setupMessageHandlers();

      const response = await callMessageHandler({
        type: 'PAGE_SAGE_CALL_LLM',
        payload: {
          pageContent: 'Test page content',
          userInstruction: 'Summarize this page'
        }
      });

      expect(response.ok).toBe(true);
      expect(response.answer).toBe('This is a test summary');
    });

    test('should handle LLM errors gracefully', async () => {
      await setupTestProvider(chrome);
      mockLLMError(401, 'Unauthorized');

      setupMessageHandlers();

      const response = await callMessageHandler({
        type: 'PAGE_SAGE_CALL_LLM',
        payload: {
          pageContent: 'Test content',
          userInstruction: 'Summarize'
        }
      });

      expect(response.ok).toBe(false);
      expect(response.error).toContain('401');
    });

    test('should return error when no provider configured', async () => {
      chrome.storage.local.get.yields({
        [STORAGE_KEYS.PROVIDERS]: [],
        [STORAGE_KEYS.ACTIVE_PROVIDER_ID]: null
      });

      setupMessageHandlers();

      const response = await callMessageHandler({
        type: 'PAGE_SAGE_CALL_LLM',
        payload: {
          pageContent: 'Test content',
          userInstruction: 'Summarize'
        }
      });

      expect(response.ok).toBe(false);
      expect(response.error).toContain('No provider configured');
    });
  });

  describe('PAGE_SAGE_SAVE_CHAT_HISTORY', () => {
    test('should save chat history', async () => {
      const testUrl = 'https://example.com/page';
      const testHistory = [
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi!' }
      ];

      let callCount = 0;
      chrome.storage.local.get.yields((keys, callback) => {
        callCount++;
        if (callCount === 1) {
          callback({ [STORAGE_KEYS.CHAT_HISTORIES]: {} });
        } else {
          callback({ [STORAGE_KEYS.HISTORY_TAGS]: {} });
        }
      });

      setupMessageHandlers();

      const response = await callMessageHandler({
        type: 'PAGE_SAGE_SAVE_CHAT_HISTORY',
        payload: {
          url: testUrl,
          conversationHistory: testHistory
        }
      });

      expect(response.ok).toBe(true);
    });
  });

  describe('PAGE_SAGE_GET_CHAT_HISTORY', () => {
    test('should retrieve chat history', async () => {
      const testUrl = 'https://example.com/page';
      const testHistory = [
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi!' }
      ];

      chrome.storage.local.get.yields({
        [STORAGE_KEYS.CHAT_HISTORIES]: {
          'https://example.com/page': testHistory
        },
        [STORAGE_KEYS.HISTORY_TAGS]: {
          'https://example.com/page': {
            summary: 'Test summary'
          }
        }
      });

      setupMessageHandlers();

      const response = await callMessageHandler({
        type: 'PAGE_SAGE_GET_CHAT_HISTORY',
        payload: { url: testUrl }
      });

      expect(response.ok).toBe(true);
      expect(response.history).toEqual(testHistory);
      expect(response.summary).toBe('Test summary');
    });
  });

  describe('PAGE_SAGE_GENERATE_PRESETS', () => {
    test('should generate presets from page content', async () => {
      await setupTestProvider(chrome);
      mockLLMResponse('["What is this page about?", "Summarize the main points", "Explain the key concepts"]');

      setupMessageHandlers();

      const response = await callMessageHandler({
        type: 'PAGE_SAGE_GENERATE_PRESETS',
        payload: {
          pageContent: 'This is a test page with content about testing Chrome extensions.',
          userPersona: ''
        }
      });

      expect(response.ok).toBe(true);
      expect(Array.isArray(response.presets)).toBe(true);
      expect(response.presets.length).toBeGreaterThan(0);
    });
  });
});
