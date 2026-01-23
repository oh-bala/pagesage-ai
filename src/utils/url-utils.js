// PageSage AI Reader - URL Utility Functions
// Shared URL manipulation utilities

/**
 * Normalize URL for consistent storage (remove hash, normalize trailing slash).
 * @param {string} url - The URL to normalize
 * @returns {string} - Normalized URL
 */
export function normalizeUrl(url) {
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
    // If URL parsing fails, return as-is
    return url;
  }
}

/**
 * Extract domain from URL.
 * @param {string} url - The URL to extract domain from
 * @returns {string} - The domain (hostname)
 */
export function extractDomain(url) {
  try {
    return new URL(url).hostname;
  } catch (e) {
    return url;
  }
}

/**
 * Check if a domain matches a pattern (supports wildcards).
 * @param {string} domain - The domain to check
 * @param {string} pattern - The pattern to match against (supports * wildcards)
 * @returns {boolean} - True if domain matches pattern
 */
export function domainMatches(domain, pattern) {
  if (!pattern) return false;
  
  // Convert wildcard pattern to regex
  const regexPattern = pattern
    .replace(/\./g, "\\.")
    .replace(/\*/g, ".*");
  const regex = new RegExp(`^${regexPattern}$`, "i");
  
  return regex.test(domain);
}
