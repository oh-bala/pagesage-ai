/**
 * Tests for domain filtering functionality
 */
import { shouldShowOverlay } from '../../src/content/domain-filter.js';
import { STORAGE_KEYS } from '../../src/utils/storage-keys.js';

// Mock window.location
const mockLocation = {
  hostname: 'example.com'
};

beforeAll(() => {
  Object.defineProperty(window, 'location', {
    value: mockLocation,
    writable: true
  });
});

describe('Domain Filter', () => {
  beforeEach(() => {
    chrome.storage.local.get.yields({
      [STORAGE_KEYS.INCLUDE_DOMAINS]: [],
      [STORAGE_KEYS.EXCLUDE_DOMAINS]: []
    });
  });

  test('should show overlay when no filters are set', async () => {
    chrome.storage.local.get.yields({
      [STORAGE_KEYS.INCLUDE_DOMAINS]: [],
      [STORAGE_KEYS.EXCLUDE_DOMAINS]: []
    });

    const result = await shouldShowOverlay();
    expect(result).toBe(true);
  });

  test('should hide overlay when domain is excluded', async () => {
    mockLocation.hostname = 'example.com';
    
    chrome.storage.local.get.yields({
      [STORAGE_KEYS.INCLUDE_DOMAINS]: [],
      [STORAGE_KEYS.EXCLUDE_DOMAINS]: ['example.com']
    });

    const result = await shouldShowOverlay();
    expect(result).toBe(false);
  });

  test('should show overlay when domain is included', async () => {
    mockLocation.hostname = 'example.com';
    
    chrome.storage.local.get.yields({
      [STORAGE_KEYS.INCLUDE_DOMAINS]: ['example.com'],
      [STORAGE_KEYS.EXCLUDE_DOMAINS]: []
    });

    const result = await shouldShowOverlay();
    expect(result).toBe(true);
  });

  test('should hide overlay when domain is not in include list', async () => {
    mockLocation.hostname = 'other.com';
    
    chrome.storage.local.get.yields({
      [STORAGE_KEYS.INCLUDE_DOMAINS]: ['example.com'],
      [STORAGE_KEYS.EXCLUDE_DOMAINS]: []
    });

    const result = await shouldShowOverlay();
    expect(result).toBe(false);
  });

  test('should prioritize exclude over include', async () => {
    mockLocation.hostname = 'example.com';
    
    chrome.storage.local.get.yields({
      [STORAGE_KEYS.INCLUDE_DOMAINS]: ['example.com'],
      [STORAGE_KEYS.EXCLUDE_DOMAINS]: ['example.com']
    });

    const result = await shouldShowOverlay();
    expect(result).toBe(false);
  });

  test('should support wildcard patterns in exclude', async () => {
    mockLocation.hostname = 'docs.github.com';
    
    chrome.storage.local.get.yields({
      [STORAGE_KEYS.INCLUDE_DOMAINS]: [],
      [STORAGE_KEYS.EXCLUDE_DOMAINS]: ['*.github.com']
    });

    const result = await shouldShowOverlay();
    expect(result).toBe(false);
  });

  test('should support wildcard patterns in include', async () => {
    mockLocation.hostname = 'docs.github.com';
    
    chrome.storage.local.get.yields({
      [STORAGE_KEYS.INCLUDE_DOMAINS]: ['*.github.com'],
      [STORAGE_KEYS.EXCLUDE_DOMAINS]: []
    });

    const result = await shouldShowOverlay();
    expect(result).toBe(true);
  });
});
