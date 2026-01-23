/**
 * Tests for URL utility functions
 */
import { normalizeUrl, extractDomain, domainMatches } from '../../src/utils/url-utils.js';

describe('URL Utilities', () => {
  describe('normalizeUrl', () => {
    test('should remove trailing slash', () => {
      expect(normalizeUrl('https://example.com/page/')).toBe('https://example.com/page');
    });

    test('should remove hash', () => {
      expect(normalizeUrl('https://example.com/page#section')).toBe('https://example.com/page');
    });

    test('should remove both trailing slash and hash', () => {
      expect(normalizeUrl('https://example.com/page/#section')).toBe('https://example.com/page');
    });

    test('should preserve root path', () => {
      expect(normalizeUrl('https://example.com/')).toBe('https://example.com/');
    });

    test('should handle URLs without path', () => {
      expect(normalizeUrl('https://example.com')).toBe('https://example.com/');
    });

    test('should handle invalid URLs gracefully', () => {
      const invalidUrl = 'not-a-url';
      expect(normalizeUrl(invalidUrl)).toBe(invalidUrl);
    });

    test('should preserve query parameters', () => {
      expect(normalizeUrl('https://example.com/page?param=value')).toBe('https://example.com/page?param=value');
    });

    test('should normalize multiple URLs to same result', () => {
      const url1 = 'https://example.com/page/';
      const url2 = 'https://example.com/page#section';
      const url3 = 'https://example.com/page';
      
      const normalized1 = normalizeUrl(url1);
      const normalized2 = normalizeUrl(url2);
      const normalized3 = normalizeUrl(url3);
      
      expect(normalized1).toBe(normalized2);
      expect(normalized2).toBe(normalized3);
    });
  });

  describe('extractDomain', () => {
    test('should extract domain from full URL', () => {
      expect(extractDomain('https://example.com/page')).toBe('example.com');
    });

    test('should extract domain with subdomain', () => {
      expect(extractDomain('https://www.example.com/page')).toBe('www.example.com');
    });

    test('should extract domain with port', () => {
      expect(extractDomain('https://example.com:8080/page')).toBe('example.com');
    });

    test('should handle invalid URLs gracefully', () => {
      const invalidUrl = 'not-a-url';
      expect(extractDomain(invalidUrl)).toBe(invalidUrl);
    });
  });

  describe('domainMatches', () => {
    test('should match exact domain', () => {
      expect(domainMatches('example.com', 'example.com')).toBe(true);
    });

    test('should not match different domain', () => {
      expect(domainMatches('example.com', 'other.com')).toBe(false);
    });

    test('should match wildcard pattern', () => {
      expect(domainMatches('docs.github.com', '*.github.com')).toBe(true);
      expect(domainMatches('api.github.com', '*.github.com')).toBe(true);
    });

    test('should not match wildcard pattern incorrectly', () => {
      expect(domainMatches('github.com', '*.github.com')).toBe(false);
      expect(domainMatches('evil.github.com.evil.com', '*.github.com')).toBe(false);
    });

    test('should be case insensitive', () => {
      expect(domainMatches('Example.COM', 'example.com')).toBe(true);
      expect(domainMatches('example.com', 'EXAMPLE.COM')).toBe(true);
    });

    test('should handle empty pattern', () => {
      expect(domainMatches('example.com', '')).toBe(false);
      expect(domainMatches('example.com', null)).toBe(false);
    });

    test('should match multiple wildcards', () => {
      expect(domainMatches('sub1.sub2.example.com', '*.*.example.com')).toBe(true);
    });
  });
});
