# Privacy Policy for Chrome Web Store

## Single Purpose

PageSage AI Reader helps users understand web page content through AI-powered summaries and conversations. The extension analyzes page content and enables interactive Q&A sessions with an AI assistant.

## Data Collection and Usage

**What We Collect:**
- No personal information is collected
- Settings and conversation histories are stored locally in your browser (only when you actively use the extension)
- Page content is only accessed when you explicitly open the extension panel (by clicking the extension bubble)
- Summaries and chat histories are only saved when you generate them or send messages

**How We Use Data:**
- **On-Demand Processing:** Data is only processed when you actively open the PageSage panel. No automatic processing occurs in the background
- Page content is sent only to AI service providers you configure (e.g., OpenAI, Anthropic) to generate summaries and answers
- Summaries and presets are generated only when you click the extension bubble to open the panel
- All data remains on your device except when sent to your configured AI providers
- We do not operate any servers and cannot access your data

**What We Don't Collect:**
- Browsing history (except conversations you explicitly save when using the extension)
- Personal information or identity
- Passwords or sensitive credentials
- Data from websites without your explicit interaction (opening the extension panel)
- Tab information or browsing activity (we do not request the `tabs` permission)

## Permissions

- **storage:** Save your settings and conversation history locally
- **<all_urls>:** Work on any website you visit (via content_scripts)

**Note:** This extension does not use native messaging and does not communicate with any local applications. The extension opens pages from history using `chrome.tabs.create()` which does not require the tabs permission.

## Third-Party Services

This extension uses AI service providers you configure (OpenAI, Anthropic, etc.). Your data is processed according to their privacy policies. We are not responsible for third-party privacy practices.

## Your Control

- **On-Demand Processing:** The extension only processes content when you open the panel. No automatic processing
- Configure which domains the extension works on
- Delete conversation histories at any time
- Manage your API keys through settings
- Disable or uninstall the extension anytime

## Data Storage

All data is stored locally in your browser. No data is transmitted to our servers (we don't operate any). Data is only sent to AI providers you explicitly configure.

## Contact

For questions about privacy, contact us through the extension's GitHub repository.

**Last Updated:** December 2025

