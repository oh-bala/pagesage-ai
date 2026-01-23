// PageSage AI Reader - Domain Filtering
// Handles domain-based overlay visibility filtering

import { STORAGE_KEYS } from '../utils/storage-keys.js';
import { domainMatches } from '../utils/url-utils.js';

/**
 * Check if current page should show overlay based on domain filters.
 */
export async function shouldShowOverlay() {
  return new Promise((resolve) => {
    chrome.storage.local.get(
      [STORAGE_KEYS.INCLUDE_DOMAINS, STORAGE_KEYS.EXCLUDE_DOMAINS],
      (result) => {
        const includeDomains = result[STORAGE_KEYS.INCLUDE_DOMAINS] || [];
        const excludeDomains = result[STORAGE_KEYS.EXCLUDE_DOMAINS] || [];
        
        const currentHost = window.location.hostname;
        
        // Check exclude first (exclude takes precedence)
        for (const excludePattern of excludeDomains) {
          if (domainMatches(currentHost, excludePattern)) {
            resolve(false);
            return;
          }
        }
        
        // If include list is empty, show on all pages (unless excluded)
        if (includeDomains.length === 0) {
          resolve(true);
          return;
        }
        
        // Check if current domain matches any include pattern
        for (const includePattern of includeDomains) {
          if (domainMatches(currentHost, includePattern)) {
            resolve(true);
            return;
          }
        }
        
        // No match in include list
        resolve(false);
      }
    );
  });
}
