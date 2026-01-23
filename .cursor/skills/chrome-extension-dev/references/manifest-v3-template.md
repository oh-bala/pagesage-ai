---
name: Manifest V3 Reference
---

This is the golden standard for a `manifest.json` file in 2024+.

```json
{
  "manifest_version": 3,
  "name": "My Extension Name",
  "version": "1.0.0",
  "description": "A concise description of what the extension does.",
  "icons": {
    "16": "assets/icon16.png",
    "48": "assets/icon48.png",
    "128": "assets/icon128.png"
  },
  "action": {
    "default_popup": "src/popup/popup.html",
    "default_icon": {
      "16": "assets/icon16.png"
    }
  },
  "background": {
    "service_worker": "src/background/service-worker.js"
  },
  "content_scripts": [
    {
      "matches": ["https://*.example.com/*"],
      "js": ["src/content/script.js"],
      "run_at": "document_idle"
    }
  ],
  "permissions": [
    "storage", 
    "activeTab",
    "scripting" 
  ],
  "host_permissions": [
    "*://*.target-site.com/*"
  ],
  "web_accessible_resources": [
    {
      "resources": ["assets/*"],
      "matches": ["<all_urls>"]
    }
  ]
}