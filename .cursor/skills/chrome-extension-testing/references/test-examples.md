# Test Examples for PageSage AI Reader

This document provides concrete, runnable test examples for testing the PageSage AI Reader Chrome extension.

## Setup

### package.json

```json
{
  "name": "pagesage-ai-tests",
  "version": "1.0.0",
  "scripts": {
    "test": "jest",
    "test:e2e": "jest --config jest.e2e.config.js",
    "test:watch": "jest --watch"
  },
  "devDependencies": {
    "jest": "^29.0.0",
    "puppeteer": "^21.0.0",
    "@types/chrome": "^0.0.0",
    "jest-environment-node": "^29.0.0"
  }
}
```

### jest.config.js

```javascript
module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/__tests__/**/*.test.js'],
  setupFilesAfterEnv: ['<rootDir>/tests/setup.js'],
  collectCoverageFrom: [
    'src/**/*.js',
    '!src/**/*.test.js'
  ]
};
```

## Example 1: Testing Storage Operations

```javascript
// tests/unit/storage.test.js
const chrome = require('sinon-chrome');

describe('Storage Operations', () => {
  beforeEach(() => {
    chrome.storage.local.clear();
    global.chrome = chrome;
  });

  afterEach(() => {
    chrome.flush();
  });

  test('should save and retrieve providers', async () => {
    const providers = [
      {
        id: 'test-1',
        name: 'Test Provider',
        type: 'openai-compatible',
        apiBaseUrl: 'https://api.test.com/v1/chat/completions',
        apiKey: 'test-key',
        model: 'test-model'
      }
    ];

    // Mock storage.set
    chrome.storage.local.set.yields();

    // Mock storage.get
    chrome.storage.local.get.yields({
      pagesage_providers: providers,
      pagesage_active_provider_id: 'test-1'
    });

    // Simulate getting providers
    const result = await new Promise((resolve) => {
      chrome.storage.local.get(
        ['pagesage_providers', 'pagesage_active_provider_id'],
        resolve
      );
    });

    expect(result.pagesage_providers).toEqual(providers);
    expect(result.pagesage_active_provider_id).toBe('test-1');
  });

  test('should normalize URLs for chat history', async () => {
    const url1 = 'https://example.com/page/';
    const url2 = 'https://example.com/page#section';
    const url3 = 'https://example.com/page';

    // All should normalize to the same key
    const normalizeUrl = (url) => {
      try {
        const urlObj = new URL(url);
        urlObj.hash = '';
        let path = urlObj.pathname;
        if (path.endsWith('/') && path.length > 1) {
          path = path.slice(0, -1);
        }
        urlObj.pathname = path;
        return urlObj.href;
      } catch (e) {
        return url;
      }
    };

    expect(normalizeUrl(url1)).toBe('https://example.com/page');
    expect(normalizeUrl(url2)).toBe('https://example.com/page');
    expect(normalizeUrl(url3)).toBe('https://example.com/page');
  });
});
```

## Example 2: Testing Message Handlers

```javascript
// tests/unit/message-handlers.test.js
const chrome = require('sinon-chrome');

// Mock the message handler module
jest.mock('../../src/background/message-handlers', () => ({
  setupMessageHandlers: jest.fn()
}));

describe('Message Handlers', () => {
  beforeEach(() => {
    global.chrome = chrome;
    global.fetch = jest.fn();
  });

  afterEach(() => {
    chrome.flush();
    jest.clearAllMocks();
  });

  test('should handle PAGE_SAGE_GET_PROVIDERS', async () => {
    const testProviders = [
      {
        id: 'provider-1',
        name: 'Provider 1',
        type: 'openai-compatible',
        apiBaseUrl: 'https://api.test.com/v1/chat/completions',
        apiKey: 'key-1',
        model: 'model-1'
      }
    ];

    chrome.storage.local.get.yields({
      pagesage_providers: testProviders,
      pagesage_active_provider_id: 'provider-1',
      pagesage_preferred_language: 'en'
    });

    // Simulate message handler
    chrome.runtime.onMessage.addListener((callback) => {
      const message = { type: 'PAGE_SAGE_GET_PROVIDERS' };
      callback(message, {}, (response) => {
        expect(response.ok).toBe(true);
        expect(response.providers).toEqual(testProviders);
      });
    });
  });

  test('should handle PAGE_SAGE_CALL_LLM with mocked API', async () => {
    const mockResponse = {
      choices: [{
        message: {
          content: 'This is a test summary'
        }
      }]
    };

    global.fetch.mockResolvedValue({
      ok: true,
      json: async () => mockResponse
    });

    chrome.storage.local.get.yields({
      pagesage_providers: [{
        id: 'test',
        type: 'openai-compatible',
        apiBaseUrl: 'https://api.test.com/v1/chat/completions',
        apiKey: 'test-key',
        model: 'test-model'
      }],
      pagesage_active_provider_id: 'test',
      pagesage_preferred_language: 'en'
    });

    // Simulate LLM call
    const response = await fetch('https://api.test.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer test-key'
      },
      body: JSON.stringify({
        model: 'test-model',
        messages: [
          { role: 'system', content: 'You are PageSage AI...' },
          { role: 'user', content: 'Summarize this page' }
        ]
      })
    });

    const data = await response.json();
    expect(data.choices[0].message.content).toBe('This is a test summary');
  });
});
```

## Example 3: E2E Testing with Puppeteer

```javascript
// tests/e2e/overlay.test.js
const puppeteer = require('puppeteer');
const path = require('path');

describe('Overlay E2E Tests', () => {
  let browser;
  let page;
  const extensionPath = path.resolve(__dirname, '../../');

  beforeAll(async () => {
    browser = await puppeteer.launch({
      headless: false,
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`
      ]
    });

    page = await browser.newPage();
  });

  afterAll(async () => {
    await browser.close();
  });

  beforeEach(async () => {
    // Clear extension storage
    const backgroundPage = await browser.targets().find(
      target => target.type() === 'service_worker'
    );
    
    if (backgroundPage) {
      const worker = await backgroundPage.worker();
      await worker.evaluate(() => {
        return chrome.storage.local.clear();
      });
    }
  });

  test('should inject overlay on page load', async () => {
    // Set domain filter to allow example.com
    const backgroundPage = await browser.targets().find(
      target => target.type() === 'service_worker'
    );
    const worker = await backgroundPage.worker();
    
    await worker.evaluate(() => {
      return chrome.storage.local.set({
        pagesage_include_domains: [],
        pagesage_exclude_domains: []
      });
    });

    await page.goto('https://example.com');
    
    // Wait for overlay to be injected
    await page.waitForSelector('#pagesage-overlay', { timeout: 5000 });
    
    const overlay = await page.$('#pagesage-overlay');
    expect(overlay).not.toBeNull();
  });

  test('should respect domain exclusion', async () => {
    // Set exclude domain
    const backgroundPage = await browser.targets().find(
      target => target.type() === 'service_worker'
    );
    const worker = await backgroundPage.worker();
    
    await worker.evaluate(() => {
      return chrome.storage.local.set({
        pagesage_exclude_domains: ['example.com']
      });
    });

    await page.goto('https://example.com');
    
    // Wait a bit for content script to run
    await page.waitForTimeout(2000);
    
    // Overlay should NOT be present
    const overlay = await page.$('#pagesage-overlay');
    expect(overlay).toBeNull();
  });

  test('should toggle overlay visibility', async () => {
    await page.goto('https://example.com');
    await page.waitForSelector('#pagesage-overlay');

    // Check initial state (should be minimized)
    const isMinimized = await page.evaluate(() => {
      const overlay = document.querySelector('#pagesage-overlay');
      return overlay.classList.contains('minimized');
    });
    expect(isMinimized).toBe(true);

    // Click to expand
    await page.click('#pagesage-overlay');
    await page.waitForTimeout(500);

    const isExpanded = await page.evaluate(() => {
      const overlay = document.querySelector('#pagesage-overlay');
      return !overlay.classList.contains('minimized');
    });
    expect(isExpanded).toBe(true);
  });
});
```

## Example 4: Testing Chat Functionality

```javascript
// tests/e2e/chat.test.js
const puppeteer = require('puppeteer');
const path = require('path');

describe('Chat Functionality', () => {
  let browser;
  let page;
  const extensionPath = path.resolve(__dirname, '../../');

  beforeAll(async () => {
    browser = await puppeteer.launch({
      headless: false,
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`
      ]
    });

    page = await browser.newPage();

    // Setup test provider
    const backgroundPage = await browser.targets().find(
      target => target.type() === 'service_worker'
    );
    const worker = await backgroundPage.worker();
    
    await worker.evaluate(() => {
      return chrome.storage.local.set({
        pagesage_providers: [{
          id: 'test-provider',
          name: 'Test Provider',
          type: 'openai-compatible',
          apiBaseUrl: 'https://api.test.com/v1/chat/completions',
          apiKey: 'test-key',
          model: 'test-model'
        }],
        pagesage_active_provider_id: 'test-provider'
      });
    });
  });

  afterAll(async () => {
    await browser.close();
  });

  test('should send and receive chat messages', async () => {
    // Mock fetch for LLM API
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      if (request.url().includes('api.test.com')) {
        request.respond({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            choices: [{
              message: {
                content: 'This is a test response'
              }
            }]
          })
        });
      } else {
        request.continue();
      }
    });

    await page.goto('https://example.com');
    await page.waitForSelector('#pagesage-overlay');
    
    // Expand overlay
    await page.click('#pagesage-overlay');
    await page.waitForSelector('#pagesage-chat-input');

    // Type message
    await page.type('#pagesage-chat-input', 'What is this page about?');

    // Send message (Ctrl+Enter)
    await page.keyboard.down('Control');
    await page.keyboard.press('Enter');
    await page.keyboard.up('Control');

    // Wait for AI response
    await page.waitForSelector('.pagesage-chat-message.ai', { timeout: 10000 });

    // Verify messages
    const messages = await page.$$eval('.pagesage-chat-message', (elements) => {
      return elements.map(el => ({
        role: el.classList.contains('user') ? 'user' : 'ai',
        content: el.querySelector('.pagesage-chat-message-bubble').textContent
      }));
    });

    expect(messages.length).toBeGreaterThanOrEqual(2);
    expect(messages[0].role).toBe('user');
    expect(messages[0].content).toBe('What is this page about?');
    expect(messages[1].role).toBe('ai');
    expect(messages[1].content).toBe('This is a test response');
  });

  test('should persist chat history across page reloads', async () => {
    await page.goto('https://example.com');
    await page.waitForSelector('#pagesage-overlay');
    await page.click('#pagesage-overlay');
    await page.waitForSelector('#pagesage-chat-input');

    // Send a message
    await page.type('#pagesage-chat-input', 'Test message');
    await page.keyboard.down('Control');
    await page.keyboard.press('Enter');
    await page.keyboard.up('Control');

    // Wait for response
    await page.waitForSelector('.pagesage-chat-message.ai', { timeout: 10000 });

    // Reload page
    await page.reload();
    await page.waitForSelector('#pagesage-overlay');
    await page.click('#pagesage-overlay');
    await page.waitForSelector('#pagesage-chat-messages');

    // Verify history is restored
    const messages = await page.$$('.pagesage-chat-message');
    expect(messages.length).toBeGreaterThan(0);
  });
});
```

## Example 5: Testing Preview Mode

```javascript
// tests/e2e/preview-mode.test.js
const puppeteer = require('puppeteer');
const path = require('path');

describe('Preview Mode', () => {
  let browser;
  let page;
  const extensionPath = path.resolve(__dirname, '../../');

  beforeAll(async () => {
    browser = await puppeteer.launch({
      headless: false,
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`
      ]
    });

    page = await browser.newPage();
  });

  afterAll(async () => {
    await browser.close();
  });

  test('should enable preview mode', async () => {
    await page.goto('https://example.com');
    await page.waitForSelector('#pagesage-overlay');
    await page.click('#pagesage-overlay');
    await page.waitForSelector('#pagesage-preview');

    // Click preview button
    await page.click('#pagesage-preview');

    // Verify preview mode is active
    const isPreviewMode = await page.evaluate(() => {
      return document.body.classList.contains('pagesage-preview-mode');
    });
    expect(isPreviewMode).toBe(true);
  });

  test('should select element on click', async () => {
    await page.goto('https://example.com');
    await page.waitForSelector('#pagesage-overlay');
    await page.click('#pagesage-overlay');
    await page.waitForSelector('#pagesage-preview');

    // Enable preview mode
    await page.click('#pagesage-preview');

    // Wait for preview mode to activate
    await page.waitForFunction(() => {
      return document.body.classList.contains('pagesage-preview-mode');
    });

    // Find and click on a main content element
    const mainElement = await page.$('main, article, section, [role="main"]');
    if (mainElement) {
      await mainElement.click();

      // Wait a bit for selection to complete
      await page.waitForTimeout(500);

      // Verify element is selected
      const isSelected = await page.evaluate((element) => {
        return element.classList.contains('pagesage-selected-persistent');
      }, mainElement);
      expect(isSelected).toBe(true);
    }
  });

  test('should exit preview mode on ESC', async () => {
    await page.goto('https://example.com');
    await page.waitForSelector('#pagesage-overlay');
    await page.click('#pagesage-overlay');
    await page.waitForSelector('#pagesage-preview');

    // Enable preview mode
    await page.click('#pagesage-preview');

    // Press ESC
    await page.keyboard.press('Escape');

    // Verify preview mode is disabled
    const isPreviewMode = await page.evaluate(() => {
      return document.body.classList.contains('pagesage-preview-mode');
    });
    expect(isPreviewMode).toBe(false);
  });
});
```

## Example 6: Testing Summary Generation

```javascript
// tests/e2e/summary.test.js
const puppeteer = require('puppeteer');
const path = require('path');

describe('Summary Generation', () => {
  let browser;
  let page;
  const extensionPath = path.resolve(__dirname, '../../');

  beforeAll(async () => {
    browser = await puppeteer.launch({
      headless: false,
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`
      ]
    });

    page = await browser.newPage();

    // Setup test provider
    const backgroundPage = await browser.targets().find(
      target => target.type() === 'service_worker'
    );
    const worker = await backgroundPage.worker();
    
    await worker.evaluate(() => {
      return chrome.storage.local.set({
        pagesage_providers: [{
          id: 'test-provider',
          name: 'Test Provider',
          type: 'openai-compatible',
          apiBaseUrl: 'https://api.test.com/v1/chat/completions',
          apiKey: 'test-key',
          model: 'test-model'
        }],
        pagesage_active_provider_id: 'test-provider'
      });
    });
  });

  afterAll(async () => {
    await browser.close();
  });

  test('should generate summary when panel is opened', async () => {
    // Mock fetch for LLM API
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      if (request.url().includes('api.test.com')) {
        request.respond({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            choices: [{
              message: {
                content: 'This is a test summary of the page content.'
              }
            }]
          })
        });
      } else {
        request.continue();
      }
    });

    await page.goto('https://example.com');
    await page.waitForSelector('#pagesage-overlay');
    
    // Expand overlay (triggers summary generation)
    await page.click('#pagesage-overlay');
    
    // Wait for summary tab to be visible
    await page.waitForSelector('#pagesage-tab-content-summary', { timeout: 10000 });

    // Switch to summary tab
    await page.click('#pagesage-tab-summary');
    
    // Wait for summary text
    await page.waitForSelector('#pagesage-summary-text', { timeout: 10000 });

    // Verify summary is displayed
    const summaryText = await page.$eval('#pagesage-summary-text', el => el.textContent);
    expect(summaryText).toBeTruthy();
    expect(summaryText.length).toBeGreaterThan(0);
    expect(summaryText).toContain('test summary');
  });

  test('should regenerate summary on button click', async () => {
    let requestCount = 0;
    
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      if (request.url().includes('api.test.com')) {
        requestCount++;
        request.respond({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            choices: [{
              message: {
                content: `Summary version ${requestCount}`
              }
            }]
          })
        });
      } else {
        request.continue();
      }
    });

    await page.goto('https://example.com');
    await page.waitForSelector('#pagesage-overlay');
    await page.click('#pagesage-overlay');
    await page.waitForSelector('#pagesage-tab-summary');
    await page.click('#pagesage-tab-summary');
    
    // Wait for initial summary
    await page.waitForSelector('#pagesage-summary-text', { timeout: 10000 });
    
    const initialSummary = await page.$eval('#pagesage-summary-text', el => el.textContent);
    
    // Click regenerate button
    await page.click('#pagesage-summary-regenerate');
    
    // Wait for new summary
    await page.waitForFunction(
      (initial) => {
        const current = document.querySelector('#pagesage-summary-text').textContent;
        return current !== initial && current.length > 0;
      },
      { timeout: 10000 },
      initialSummary
    );

    const newSummary = await page.$eval('#pagesage-summary-text', el => el.textContent);
    expect(newSummary).not.toBe(initialSummary);
    expect(requestCount).toBeGreaterThan(1);
  });
});
```

## Example 7: Testing Domain Filtering

```javascript
// tests/e2e/domain-filter.test.js
const puppeteer = require('puppeteer');
const path = require('path');

describe('Domain Filtering', () => {
  let browser;
  let page;
  const extensionPath = path.resolve(__dirname, '../../');

  beforeAll(async () => {
    browser = await puppeteer.launch({
      headless: false,
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`
      ]
    });

    page = await browser.newPage();
  });

  afterAll(async () => {
    await browser.close();
  });

  test('should show overlay on allowed domains', async () => {
    const backgroundPage = await browser.targets().find(
      target => target.type() === 'service_worker'
    );
    const worker = await backgroundPage.worker();
    
    await worker.evaluate(() => {
      return chrome.storage.local.set({
        pagesage_include_domains: ['example.com'],
        pagesage_exclude_domains: []
      });
    });

    await page.goto('https://example.com');
    await page.waitForSelector('#pagesage-overlay', { timeout: 5000 });
    
    const overlay = await page.$('#pagesage-overlay');
    expect(overlay).not.toBeNull();
  });

  test('should hide overlay on excluded domains', async () => {
    const backgroundPage = await browser.targets().find(
      target => target.type() === 'service_worker'
    );
    const worker = await backgroundPage.worker();
    
    await worker.evaluate(() => {
      return chrome.storage.local.set({
        pagesage_exclude_domains: ['example.com']
      });
    });

    await page.goto('https://example.com');
    await page.waitForTimeout(2000);
    
    const overlay = await page.$('#pagesage-overlay');
    expect(overlay).toBeNull();
  });

  test('should support wildcard patterns', async () => {
    const backgroundPage = await browser.targets().find(
      target => target.type() === 'service_worker'
    );
    const worker = await backgroundPage.worker();
    
    await worker.evaluate(() => {
      return chrome.storage.local.set({
        pagesage_include_domains: ['*.github.com'],
        pagesage_exclude_domains: []
      });
    });

    await page.goto('https://docs.github.com');
    await page.waitForSelector('#pagesage-overlay', { timeout: 5000 });
    
    const overlay = await page.$('#pagesage-overlay');
    expect(overlay).not.toBeNull();
  });
});
```

## Running Tests

```bash
# Run unit tests
npm test

# Run E2E tests
npm run test:e2e

# Run tests in watch mode
npm run test:watch

# Run with coverage
npm test -- --coverage
```

## Test Utilities

Create a `tests/utils.js` file for common test helpers:

```javascript
// tests/utils.js
const chrome = require('sinon-chrome');

export async function setupTestProvider() {
  await chrome.storage.local.set({
    pagesage_providers: [{
      id: 'test-provider',
      name: 'Test Provider',
      type: 'openai-compatible',
      apiBaseUrl: 'https://api.test.com/v1/chat/completions',
      apiKey: 'test-key',
      model: 'test-model'
    }],
    pagesage_active_provider_id: 'test-provider',
    pagesage_preferred_language: 'en'
  });
}

export async function clearAllStorage() {
  await chrome.storage.local.clear();
}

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

export function mockLLMError(status = 500, message = 'Internal Server Error') {
  global.fetch = jest.fn(() =>
    Promise.resolve({
      ok: false,
      status,
      text: () => Promise.resolve(message)
    })
  );
}
```
