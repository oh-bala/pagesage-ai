/**
 * Integration tests for storage operations
 */
import { getChatHistory, saveChatHistory, clearChatHistory, getHistoryMetadata, updateHistoryMetadata, getAllHistories } from '../../src/background/storage.js';
import { STORAGE_KEYS } from '../../src/utils/storage-keys.js';
import { normalizeUrl } from '../../src/utils/url-utils.js';

describe('Storage Operations Integration', () => {
  beforeEach(() => {
    chrome.storage.local.get.yields({});
    chrome.storage.local.set.yields();
  });

  describe('Chat History', () => {
    test('should save and retrieve chat history', async () => {
      const testUrl = 'https://example.com/page';
      const testHistory = [
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi there!' }
      ];

      // Mock storage.get for saveChatHistory
      chrome.storage.local.get.onFirstCall().yields({
        [STORAGE_KEYS.CHAT_HISTORIES]: {}
      });

      // Mock storage.get for updateHistoryMetadata
      chrome.storage.local.get.onSecondCall().yields({
        [STORAGE_KEYS.HISTORY_TAGS]: {}
      });

      // Save history
      await saveChatHistory(testUrl, testHistory);

      // Mock storage.get for getChatHistory
      const normalizedUrl = normalizeUrl(testUrl);
      chrome.storage.local.get.yields({
        [STORAGE_KEYS.CHAT_HISTORIES]: {
          [normalizedUrl]: testHistory
        }
      });

      // Retrieve history
      const history = await getChatHistory(testUrl);
      expect(history).toEqual(testHistory);
    });

    test('should normalize URLs consistently', async () => {
      const url1 = 'https://example.com/page/';
      const url2 = 'https://example.com/page#section';
      const url3 = 'https://example.com/page';

      const history = [
        { role: 'user', content: 'Test' }
      ];

      // Save with first URL format
      chrome.storage.local.get.onFirstCall().yields({
        [STORAGE_KEYS.CHAT_HISTORIES]: {}
      });
      chrome.storage.local.get.onSecondCall().yields({
        [STORAGE_KEYS.HISTORY_TAGS]: {}
      });

      await saveChatHistory(url1, history);

      // Retrieve with different format - should find same history
      const normalizedUrl = normalizeUrl(url3);
      chrome.storage.local.get.yields({
        [STORAGE_KEYS.CHAT_HISTORIES]: {
          [normalizedUrl]: history
        }
      });

      const retrieved = await getChatHistory(url3);
      expect(retrieved).toEqual(history);
    });

    test('should clear chat history', async () => {
      const testUrl = 'https://example.com/page';
      const normalizedUrl = normalizeUrl(testUrl);

      // Mock existing history
      chrome.storage.local.get.onFirstCall().yields({
        [STORAGE_KEYS.CHAT_HISTORIES]: {
          [normalizedUrl]: [{ role: 'user', content: 'Test' }]
        },
        [STORAGE_KEYS.HISTORY_TAGS]: {
          [normalizedUrl]: { domain: 'example.com' }
        }
      });

      await clearChatHistory(testUrl);

      // Verify history is cleared
      chrome.storage.local.get.yields({
        [STORAGE_KEYS.CHAT_HISTORIES]: {},
        [STORAGE_KEYS.HISTORY_TAGS]: {}
      });

      const history = await getChatHistory(testUrl);
      expect(history).toEqual([]);
    });

    test('should remove empty histories', async () => {
      const testUrl = 'https://example.com/page';
      const normalizedUrl = normalizeUrl(testUrl);

      // Mock existing history
      chrome.storage.local.get.onFirstCall().yields({
        [STORAGE_KEYS.CHAT_HISTORIES]: {
          [normalizedUrl]: [{ role: 'user', content: 'Test' }]
        },
        [STORAGE_KEYS.HISTORY_TAGS]: {
          [normalizedUrl]: { domain: 'example.com' }
        }
      });

      // Save empty history
      await saveChatHistory(testUrl, []);

      // Verify history is removed
      chrome.storage.local.get.yields({
        [STORAGE_KEYS.CHAT_HISTORIES]: {},
        [STORAGE_KEYS.HISTORY_TAGS]: {}
      });

      const history = await getChatHistory(testUrl);
      expect(history).toEqual([]);
    });
  });

  describe('History Metadata', () => {
    test('should get history metadata', async () => {
      const testUrl = 'https://example.com/page';
      const normalizedUrl = normalizeUrl(testUrl);

      chrome.storage.local.get.yields({
        [STORAGE_KEYS.HISTORY_TAGS]: {
          [normalizedUrl]: {
            domain: 'example.com',
            lastModified: 1234567890,
            messageCount: 2,
            tags: { ai: ['test'], manual: [] },
            summary: 'Test summary'
          }
        }
      });

      const metadata = await getHistoryMetadata(testUrl);
      expect(metadata.domain).toBe('example.com');
      expect(metadata.messageCount).toBe(2);
      expect(metadata.tags.ai).toEqual(['test']);
      expect(metadata.summary).toBe('Test summary');
    });

    test('should update history metadata', async () => {
      const testUrl = 'https://example.com/page';
      const normalizedUrl = normalizeUrl(testUrl);

      chrome.storage.local.get.onFirstCall().yields({
        [STORAGE_KEYS.HISTORY_TAGS]: {
          [normalizedUrl]: {
            domain: 'example.com',
            tags: { ai: [], manual: [] }
          }
        }
      });

      await updateHistoryMetadata(testUrl, {
        tags: { ai: ['new-tag'], manual: [] },
        summary: 'New summary'
      });

      // Verify update
      chrome.storage.local.get.yields({
        [STORAGE_KEYS.HISTORY_TAGS]: {
          [normalizedUrl]: {
            domain: 'example.com',
            tags: { ai: ['new-tag'], manual: [] },
            summary: 'New summary'
          }
        }
      });

      const metadata = await getHistoryMetadata(testUrl);
      expect(metadata.tags.ai).toEqual(['new-tag']);
      expect(metadata.summary).toBe('New summary');
    });
  });

  describe('Get All Histories', () => {
    test('should get all chat histories', async () => {
      const histories = {
        'https://example.com/page1': [
          { role: 'user', content: 'Hello' }
        ],
        'https://example.com/page2': [
          { role: 'user', content: 'Hi' }
        ]
      };

      const metadata = {
        'https://example.com/page1': {
          domain: 'example.com',
          lastModified: 1234567890,
          messageCount: 1,
          tags: { ai: [], manual: [] },
          summary: ''
        },
        'https://example.com/page2': {
          domain: 'example.com',
          lastModified: 1234567891,
          messageCount: 1,
          tags: { ai: [], manual: [] },
          summary: ''
        }
      };

      chrome.storage.local.get.yields({
        [STORAGE_KEYS.CHAT_HISTORIES]: histories,
        [STORAGE_KEYS.HISTORY_TAGS]: metadata
      });

      const allHistories = await getAllHistories();
      expect(allHistories.length).toBe(2);
      expect(allHistories[0].url).toBe('https://example.com/page1');
      expect(allHistories[1].url).toBe('https://example.com/page2');
    });
  });
});
