// PageSage AI Reader - Storage Operations
// Handles chat history and metadata storage operations

import { STORAGE_KEYS } from '../utils/storage-keys.js';
import { normalizeUrl, extractDomain } from '../utils/url-utils.js';

/**
 * Get chat history for a specific URL.
 * Tries normalized URL first, then original URL as fallback.
 */
export async function getChatHistory(url) {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.CHAT_HISTORIES], (result) => {
      const histories = result[STORAGE_KEYS.CHAT_HISTORIES] || {};
      const normalizedUrl = normalizeUrl(url);
      // Try normalized URL first, then original URL
      resolve(histories[normalizedUrl] || histories[url] || []);
    });
  });
}

/**
 * Get history metadata (tags, domain, etc.) for a URL.
 */
export async function getHistoryMetadata(url) {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.HISTORY_TAGS], (result) => {
      const normalizedUrl = normalizeUrl(url);
      const metadata = (result[STORAGE_KEYS.HISTORY_TAGS] || {})[normalizedUrl] || {};
      resolve({
        domain: metadata.domain || extractDomain(url),
        lastModified: metadata.lastModified || Date.now(),
        messageCount: metadata.messageCount || 0,
        tags: metadata.tags || { ai: [], manual: [] },
        summary: metadata.summary || ""
      });
    });
  });
}

/**
 * Update history metadata.
 */
export async function updateHistoryMetadata(url, updates) {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.HISTORY_TAGS], (result) => {
      const normalizedUrl = normalizeUrl(url);
      const allMetadata = result[STORAGE_KEYS.HISTORY_TAGS] || {};
      allMetadata[normalizedUrl] = {
        ...allMetadata[normalizedUrl],
        ...updates
      };
      chrome.storage.local.set({ [STORAGE_KEYS.HISTORY_TAGS]: allMetadata }, () => resolve());
    });
  });
}

/**
 * Save chat history for a specific URL.
 * Uses normalized URL for consistent storage.
 */
export async function saveChatHistory(url, conversationHistory) {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.CHAT_HISTORIES], (result) => {
      const histories = result[STORAGE_KEYS.CHAT_HISTORIES] || {};
      const normalizedUrl = normalizeUrl(url);
      
      // Remove old entry if URL was different (migration)
      if (url !== normalizedUrl && histories[url]) {
        delete histories[url];
      }
      
      if (conversationHistory && conversationHistory.length > 0) {
        histories[normalizedUrl] = conversationHistory;
        // Update metadata
        updateHistoryMetadata(normalizedUrl, {
          domain: extractDomain(normalizedUrl),
          lastModified: Date.now(),
          messageCount: conversationHistory.length
        });
      } else {
        // Remove empty histories
        delete histories[normalizedUrl];
        if (url !== normalizedUrl) {
          delete histories[url];
        }
        // Also remove metadata
        chrome.storage.local.get([STORAGE_KEYS.HISTORY_TAGS], (tagsResult) => {
          const allMetadata = tagsResult[STORAGE_KEYS.HISTORY_TAGS] || {};
          delete allMetadata[normalizedUrl];
          if (url !== normalizedUrl) {
            delete allMetadata[url];
          }
          chrome.storage.local.set({ [STORAGE_KEYS.HISTORY_TAGS]: allMetadata }, () => {});
        });
      }
      chrome.storage.local.set({ [STORAGE_KEYS.CHAT_HISTORIES]: histories }, () => resolve());
    });
  });
}

/**
 * Clear chat history for a specific URL.
 * Clears both normalized and original URL entries.
 */
export async function clearChatHistory(url) {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.CHAT_HISTORIES, STORAGE_KEYS.HISTORY_TAGS], (result) => {
      const histories = result[STORAGE_KEYS.CHAT_HISTORIES] || {};
      const allMetadata = result[STORAGE_KEYS.HISTORY_TAGS] || {};
      const normalizedUrl = normalizeUrl(url);
      delete histories[normalizedUrl];
      delete allMetadata[normalizedUrl];
      if (url !== normalizedUrl) {
        delete histories[url];
        delete allMetadata[url];
      }
      chrome.storage.local.set({ 
        [STORAGE_KEYS.CHAT_HISTORIES]: histories,
        [STORAGE_KEYS.HISTORY_TAGS]: allMetadata
      }, () => resolve());
    });
  });
}

/**
 * Get all chat histories with metadata.
 */
export async function getAllHistories() {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.CHAT_HISTORIES, STORAGE_KEYS.HISTORY_TAGS], (result) => {
      const histories = result[STORAGE_KEYS.CHAT_HISTORIES] || {};
      const allMetadata = result[STORAGE_KEYS.HISTORY_TAGS] || {};
      
      // Get all URLs from both chat histories and metadata (to include summaries without chat)
      const allUrls = new Set([
        ...Object.keys(histories),
        ...Object.keys(allMetadata)
      ]);
      
      const historyList = Array.from(allUrls).map((url) => {
        const conversationHistory = histories[url] || [];
        const metadata = allMetadata[url] || {};
        return {
          url,
          conversationHistory,
          domain: metadata.domain || extractDomain(url),
          lastModified: metadata.lastModified || Date.now(),
          messageCount: conversationHistory.length,
          tags: metadata.tags || { ai: [], manual: [] },
          summary: metadata.summary || ""
        };
      });
      
      resolve(historyList);
    });
  });
}
