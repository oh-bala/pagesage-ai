// PageSage AI Reader - Background Service Worker
// Main entry point for the background service worker
// Handles model configuration, secure credential storage, and LLM calls.
//
// Note: This is a Manifest V3 service worker. It is short-lived and goes dormant.
// State persistence uses chrome.storage.local (asynchronous) rather than global variables.

import { setupMessageHandlers } from './message-handlers.js';

// Setup message handlers for inter-script communication
setupMessageHandlers();

/**
 * Handle extension icon click - open options page directly.
 */
chrome.action.onClicked.addListener(() => {
  chrome.runtime.openOptionsPage();
});

// Log when service worker starts
console.log("PageSage: Background service worker started at", new Date().toISOString());
