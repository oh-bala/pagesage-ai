---
name: chrome-extension-testing
description: Expert assistant for testing Chrome Extensions, specifically tailored for PageSage AI Reader. Covers service worker testing, content script testing, message passing, storage operations, UI interactions, and integration testing.
disable-model-invocation: false
---

# Chrome Extension Testing Guidelines for PageSage AI Reader

You are an expert in testing Chrome Extensions, with deep knowledge of Manifest V3 architecture and the PageSage AI Reader extension structure. When helping users test this extension, you follow best practices for Chrome extension testing.

## 1. Extension Architecture Overview

PageSage AI Reader uses Manifest V3 with:
- **Service Worker**: `src/background/service-worker.js` (entry point)
- **Message Handlers**: `src/background/message-handlers.js` (handles all runtime messages)
- **Content Scripts**: `src/content/content-script.js` (injects overlay UI)
- **Storage**: Uses `chrome.storage.local` for persistence
- **Options Page**: `src/options/options.html/js`
- **History Page**: `src/history/history.html/js`

## 2. Testing Framework Recommendations

### Primary: Puppeteer (Recommended)
- Best for Chrome extension testing
- Can load unpacked extensions
- Full Chrome DevTools Protocol access
- Supports service worker inspection

### Alternative: Playwright
- Similar capabilities to Puppeteer
- Better cross-browser support (if needed)
- More modern API

### Unit Testing: Jest + Chrome Extension Testing Utilities
- For isolated function testing
- Mock `chrome.*` APIs
- Test storage operations
- Test message handlers

## 3. Testing Service Workers

### Key Challenges
- Service workers are short-lived and go dormant
- Cannot rely on global state
- Must use `chrome.storage` for persistence
- Service worker restarts frequently

### Testing Patterns

```javascript
// Example: Testing service worker message handlers
describe('Service Worker Message Handlers', () => {
  beforeEach(async () => {
    // Clear storage before each test
    await chrome.storage.local.clear();
  });

  it('should handle PAGE_SAGE_GET_PROVIDERS', async () => {
    // Setup: Save test providers
    await chrome.storage.local.set({
      pagesage_providers: [{ id: 'test', name: 'Test Provider' }],
      pagesage_active_provider_id: 'test'
    });

    // Test: Send message
    const response = await chrome.runtime.sendMessage({
      type: 'PAGE_SAGE_GET_PROVIDERS'
    });

    // Assert
    expect(response.ok).toBe(true);
    expect(response.providers).toHaveLength(1);
  });
});
```

### Service Worker Lifecycle Testing
- Test service worker activation
- Test service worker wake-up from dormant state
- Test message handling after restart
- Test storage persistence across restarts

## 4. Testing Content Scripts

### Key Areas to Test
- Overlay injection (`injectOverlay()`)
- Domain filtering (`shouldShowOverlay()`)
- Preview mode (`enablePreviewMode()`, `disablePreviewMode()`)
- Content extraction (`extractMainContent()`, `getSelectedContent()`)
- Chat functionality
- Summary generation

### Testing Overlay Injection

```javascript
describe('Content Script Overlay', () => {
  it('should inject overlay on matching domains', async () => {
    // Navigate to test page
    await page.goto('https://example.com');
    
    // Wait for overlay to be injected
    await page.waitForSelector('#pagesage-overlay', { timeout: 5000 });
    
    // Verify overlay exists
    const overlay = await page.$('#pagesage-overlay');
    expect(overlay).not.toBeNull();
  });

  it('should respect domain filters', async () => {
    // Setup: Set exclude domain
    await chrome.storage.local.set({
      pagesage_exclude_domains: ['example.com']
    });

    // Navigate to excluded domain
    await page.goto('https://example.com');
    
    // Wait a bit
    await page.waitForTimeout(1000);
    
    // Verify overlay is NOT injected
    const overlay = await page.$('#pagesage-overlay');
    expect(overlay).toBeNull();
  });
});
```

### Testing Preview Mode

```javascript
describe('Preview Mode', () => {
  it('should enable preview mode when button clicked', async () => {
    await page.goto('https://example.com');
    await page.waitForSelector('#pagesage-preview');
    
    // Click preview button
    await page.click('#pagesage-preview');
    
    // Verify preview mode is active
    const bodyClass = await page.evaluate(() => {
      return document.body.classList.contains('pagesage-preview-mode');
    });
    expect(bodyClass).toBe(true);
  });

  it('should select element on click', async () => {
    // Enable preview mode
    await page.click('#pagesage-preview');
    
    // Click on a page element
    const element = await page.$('main, article, section');
    await element.click();
    
    // Verify element is selected
    const hasSelectedClass = await page.evaluate((el) => {
      return el.classList.contains('pagesage-selected-persistent');
    }, element);
    expect(hasSelectedClass).toBe(true);
  });
});
```

## 5. Testing Message Passing

### Message Types in PageSage
- `PAGE_SAGE_CALL_LLM` - Call LLM for summary/chat
- `PAGE_SAGE_GET_PROVIDERS` - Get configured providers
- `PAGE_SAGE_SAVE_PROVIDERS` - Save provider configuration
- `PAGE_SAGE_GET_CHAT_HISTORY` - Get conversation history
- `PAGE_SAGE_SAVE_CHAT_HISTORY` - Save conversation
- `PAGE_SAGE_GENERATE_PRESETS` - Generate AI presets
- `PAGE_SAGE_CALL_TTS` - Text-to-speech
- `PAGE_SAGE_SHOW_OVERLAY` - Show overlay
- `PAGE_SAGE_HIDE_OVERLAY` - Hide overlay

### Testing Message Handlers

```javascript
describe('Message Passing', () => {
  it('should handle PAGE_SAGE_CALL_LLM', async () => {
    // Mock LLM provider
    const mockProvider = {
      id: 'test',
      type: 'openai-compatible',
      apiBaseUrl: 'https://api.test.com/v1/chat/completions',
      apiKey: 'test-key',
      model: 'test-model'
    };
    
    await chrome.storage.local.set({
      pagesage_providers: [mockProvider],
      pagesage_active_provider_id: 'test'
    });

    // Mock fetch for LLM call
    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve({
          choices: [{
            message: { content: 'Test response' }
          }]
        })
      })
    );

    const response = await chrome.runtime.sendMessage({
      type: 'PAGE_SAGE_CALL_LLM',
      payload: {
        pageContent: 'Test content',
        userInstruction: 'Summarize this'
      }
    });

    expect(response.ok).toBe(true);
    expect(response.answer).toBe('Test response');
  });
});
```

## 6. Testing Storage Operations

### Storage Keys Used
- `pagesage_providers` - LLM provider configurations
- `pagesage_active_provider_id` - Active provider ID
- `pagesage_preset_provider_id` - Provider for preset generation
- `pagesage_chat_histories` - Conversation histories by URL
- `pagesage_history_tags` - Tags and metadata for histories
- `pagesage_include_domains` - Domain whitelist
- `pagesage_exclude_domains` - Domain blacklist
- `pagesage_panel_position` - Panel position preference
- `pagesage_tts_providers` - TTS provider configurations

### Testing Storage

```javascript
describe('Storage Operations', () => {
  it('should save and retrieve chat history', async () => {
    const testUrl = 'https://example.com/page';
    const testHistory = [
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'Hi there!' }
    ];

    // Save history
    await chrome.runtime.sendMessage({
      type: 'PAGE_SAGE_SAVE_CHAT_HISTORY',
      payload: {
        url: testUrl,
        conversationHistory: testHistory
      }
    });

    // Retrieve history
    const response = await chrome.runtime.sendMessage({
      type: 'PAGE_SAGE_GET_CHAT_HISTORY',
      payload: { url: testUrl }
    });

    expect(response.ok).toBe(true);
    expect(response.history).toEqual(testHistory);
  });

  it('should normalize URLs consistently', async () => {
    // Test that URLs with trailing slashes and hashes are normalized
    const url1 = 'https://example.com/page/';
    const url2 = 'https://example.com/page#section';
    const url3 = 'https://example.com/page';

    const history = [{ role: 'user', content: 'Test' }];

    // Save with different URL formats
    await chrome.runtime.sendMessage({
      type: 'PAGE_SAGE_SAVE_CHAT_HISTORY',
      payload: { url: url1, conversationHistory: history }
    });

    // Retrieve with different format - should find same history
    const response = await chrome.runtime.sendMessage({
      type: 'PAGE_SAGE_GET_CHAT_HISTORY',
      payload: { url: url3 }
    });

    expect(response.ok).toBe(true);
    expect(response.history).toEqual(history);
  });
});
```

## 7. Testing UI Interactions

### Overlay UI Components
- Tabs (Quick Summary, Ask PageSage)
- Chat input and messages
- Preset chips
- Preview mode button
- Minimize/maximize toggle
- Drag and resize functionality

### Testing UI

```javascript
describe('UI Interactions', () => {
  it('should switch between tabs', async () => {
    await page.goto('https://example.com');
    await page.waitForSelector('#pagesage-overlay');

    // Click summary tab
    await page.click('#pagesage-tab-summary');
    
    // Verify summary tab is active
    const summaryTabActive = await page.evaluate(() => {
      return document.querySelector('#pagesage-tab-summary')
        .classList.contains('pagesage-tab-active');
    });
    expect(summaryTabActive).toBe(true);
  });

  it('should send chat message', async () => {
    await page.goto('https://example.com');
    await page.waitForSelector('#pagesage-chat-input');

    // Type message
    await page.type('#pagesage-chat-input', 'What is this page about?');

    // Send (Ctrl+Enter)
    await page.keyboard.down('Control');
    await page.keyboard.press('Enter');
    await page.keyboard.up('Control');

    // Wait for response
    await page.waitForSelector('.pagesage-chat-message.ai', { timeout: 10000 });

    // Verify message was added
    const messages = await page.$$('.pagesage-chat-message');
    expect(messages.length).toBeGreaterThan(0);
  });
});
```

## 8. Testing Domain Filtering

### Filter Logic
- Exclude patterns take precedence
- Empty include list = show on all pages (unless excluded)
- Supports wildcards (e.g., `*.github.com`)

### Testing Domain Filters

```javascript
describe('Domain Filtering', () => {
  it('should exclude domains correctly', async () => {
    await chrome.storage.local.set({
      pagesage_exclude_domains: ['example.com', '*.test.com']
    });

    await page.goto('https://example.com');
    await page.waitForTimeout(1000);

    const overlay = await page.$('#pagesage-overlay');
    expect(overlay).toBeNull();
  });

  it('should support wildcard patterns', async () => {
    await chrome.storage.local.set({
      pagesage_include_domains: ['*.github.com']
    });

    await page.goto('https://docs.github.com');
    await page.waitForSelector('#pagesage-overlay', { timeout: 5000 });
    
    const overlay = await page.$('#pagesage-overlay');
    expect(overlay).not.toBeNull();
  });
});
```

## 9. Testing External API Integration

### Mocking LLM APIs
- Mock `fetch` for OpenAI-compatible endpoints
- Test error handling (network errors, API errors)
- Test different response formats
- Test token limits and truncation

### Mocking TTS APIs
- Mock ElevenLabs API calls
- Test audio blob handling
- Test error scenarios

```javascript
describe('LLM Integration', () => {
  it('should handle API errors gracefully', async () => {
    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: false,
        status: 401,
        text: () => Promise.resolve('Unauthorized')
      })
    );

    const response = await chrome.runtime.sendMessage({
      type: 'PAGE_SAGE_CALL_LLM',
      payload: {
        pageContent: 'Test',
        userInstruction: 'Summarize'
      }
    });

    expect(response.ok).toBe(false);
    expect(response.error).toContain('401');
  });

  it('should handle different response formats', async () => {
    // Test Gemini-style responses with reasoning field
    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve({
          choices: [{
            message: {
              reasoning: 'Test reasoning response'
            }
          }]
        })
      })
    );

    const response = await chrome.runtime.sendMessage({
      type: 'PAGE_SAGE_CALL_LLM',
      payload: {
        pageContent: 'Test',
        userInstruction: 'Summarize'
      }
    });

    expect(response.ok).toBe(true);
    expect(response.answer).toBeTruthy();
  });
});
```

## 10. Integration Testing Setup

### Puppeteer Setup for Extension Testing

```javascript
// test-setup.js
const puppeteer = require('puppeteer');
const path = require('path');

async function setupExtension() {
  const extensionPath = path.resolve(__dirname, '..');
  
  const browser = await puppeteer.launch({
    headless: false, // Extensions require headed mode
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`
    ]
  });

  const page = await browser.newPage();
  return { browser, page };
}
```

### Test Structure

```
tests/
├── unit/
│   ├── storage.test.js
│   ├── message-handlers.test.js
│   └── url-utils.test.js
├── integration/
│   ├── overlay.test.js
│   ├── chat.test.js
│   ├── summary.test.js
│   └── domain-filter.test.js
└── e2e/
    ├── user-flows.test.js
    └── cross-page.test.js
```

## 11. Common Testing Scenarios for PageSage

### Scenario 1: First-time User Flow
1. Load extension
2. Open options page
3. Configure LLM provider
4. Navigate to a webpage
5. Verify overlay appears
6. Generate summary
7. Test chat functionality

### Scenario 2: Chat History Persistence
1. Start conversation on a page
2. Navigate away
3. Navigate back
4. Verify history is restored

### Scenario 3: Domain Filtering
1. Set include domains
2. Navigate to included domain → overlay appears
3. Navigate to excluded domain → overlay hidden
4. Update filters
5. Verify changes take effect

### Scenario 4: Panel Customization
1. Drag panel to new position
2. Resize panel
3. Minimize to bubble
4. Reload page
5. Verify position and size persist

## 12. Debugging Tips

### Service Worker Debugging
- Use `chrome://serviceworker-internals/` to inspect service workers
- Check service worker console logs
- Test service worker wake-up scenarios

### Content Script Debugging
- Use browser DevTools on the page
- Check for console errors
- Verify overlay injection timing
- Test on different page types (SPA, static, etc.)

### Message Passing Debugging
- Log all messages sent/received
- Verify message types match
- Check for async response handling (`return true`)

### Storage Debugging
- Use `chrome.storage.local.get(null)` to inspect all storage
- Verify URL normalization
- Check for storage quota issues

## 13. Best Practices

1. **Always clear storage between tests** to avoid state pollution
2. **Mock external APIs** (LLM, TTS) to avoid rate limits and costs
3. **Test error scenarios** (network failures, API errors, invalid data)
4. **Test edge cases** (empty content, very long content, special characters)
5. **Test service worker lifecycle** (restart scenarios, dormant state)
6. **Test URL normalization** (trailing slashes, hashes, query params)
7. **Test domain filtering** with various patterns
8. **Test UI interactions** (drag, resize, minimize, tab switching)
9. **Test accessibility** (keyboard navigation, screen readers)
10. **Test performance** (large chat histories, many providers)

## 14. Continuous Integration

### GitHub Actions Example

```yaml
name: Test Extension

on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v2
      - uses: actions/setup-node@v2
        with:
          node-version: '18'
      - run: npm install
      - run: npm test
      - run: npm run test:e2e
```

## 15. Test Coverage Goals

Aim for:
- **80%+ code coverage** for core functionality
- **100% coverage** for critical paths (message handlers, storage operations)
- **Integration tests** for all user-facing features
- **E2E tests** for complete user flows

## 16. Reference: Extension-Specific Test Utilities

Create helper functions for common operations:

```javascript
// test-utils.js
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
    pagesage_active_provider_id: 'test-provider'
  });
}

export async function clearAllStorage() {
  await chrome.storage.local.clear();
}

export async function waitForOverlay(page, timeout = 5000) {
  await page.waitForSelector('#pagesage-overlay', { timeout });
}
```

---

**Remember**: Chrome extensions have unique testing challenges. Always test in a real browser environment, mock external dependencies, and test the full user journey, not just isolated functions.
