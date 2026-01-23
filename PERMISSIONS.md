# PageSage AI - Permissions Documentation

## host_permissions: `<all_urls>`

**Justification:** The extension requires `<all_urls>` host permission to inject its content overlay panel on any webpage. This is essential for the extension's core functionality.

**Usage:**
- Content scripts are automatically injected on all pages but remain **inactive** until the user explicitly opens the panel
- The overlay panel provides AI-powered page analysis and chat functionality
- Domain filtering (include/exclude lists) is available in the options page to limit overlay visibility to specific domains
- No data is processed automatically - all processing occurs only when the user opens the panel

**Security Considerations:**
- Content scripts run in an isolated world and cannot access page's window variables
- All data processing is on-demand (user-initiated)
- API keys and credentials are stored securely in chrome.storage.local
- No remote code execution - all code is bundled in the extension

**Alternative Considered:**
- `activeTab` permission was considered but is insufficient because:
  - The overlay needs to persist across page navigation
  - Users may want to keep the panel open while browsing
  - Content script injection is required for the overlay UI
