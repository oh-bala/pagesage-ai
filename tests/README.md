# PageSage AI Reader - Test Suite

This directory contains comprehensive tests for the PageSage AI Reader Chrome extension.

## Test Structure

```
tests/
├── unit/              # Unit tests for individual functions
│   ├── url-utils.test.js
│   ├── storage-keys.test.js
│   ├── domain-filter.test.js
│   └── content-extraction.test.js
├── integration/       # Integration tests for component interactions
│   ├── storage.test.js
│   └── message-handlers.test.js
├── e2e/              # End-to-end tests (requires browser)
│   └── (to be added)
├── utils/            # Test utilities and helpers
│   └── test-helpers.js
├── mocks/            # Mock implementations
│   └── chrome.js
└── setup.js          # Jest setup configuration
```

## Running Tests

### Install Dependencies

```bash
npm install
```

### Run All Tests

```bash
npm test
```

### Run Tests in Watch Mode

```bash
npm run test:watch
```

### Run Tests with Coverage

```bash
npm run test:coverage
```

### Run E2E Tests

```bash
npm run test:e2e
```

## Test Coverage

The test suite covers:

- ✅ URL normalization and domain matching
- ✅ Storage operations (chat history, metadata)
- ✅ Domain filtering logic
- ✅ Content extraction utilities
- ✅ Message handler integration
- ✅ Error handling

## Writing New Tests

### Unit Test Example

```javascript
import { functionToTest } from '../../src/path/to/module.js';

describe('Module Name', () => {
  test('should do something', () => {
    const result = functionToTest(input);
    expect(result).toBe(expected);
  });
});
```

### Integration Test Example

```javascript
import { setupMessageHandlers } from '../../src/background/message-handlers.js';

describe('Message Handler Integration', () => {
  beforeEach(() => {
    chrome.storage.local.get.yields({});
  });

  test('should handle message type', async () => {
    setupMessageHandlers();
    // Test message handling
  });
});
```

## Mocking Chrome APIs

The test suite uses `sinon-chrome` to mock Chrome extension APIs. Chrome APIs are automatically mocked in `tests/setup.js`.

Example:

```javascript
chrome.storage.local.get.yields({
  pagesage_providers: [/* test data */]
});
```

## Continuous Integration

Tests are designed to run in CI/CD pipelines. Ensure all tests pass before merging PRs.
