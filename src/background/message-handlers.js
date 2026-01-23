// PageSage AI Reader - Message Handlers
// Routes messages from content scripts and other contexts to appropriate handlers

import { MESSAGE_TYPES } from '../utils/messaging.js';
import { STORAGE_KEYS } from '../utils/storage-keys.js';
import { normalizeUrl, extractDomain } from '../utils/url-utils.js';
import {
  getProviders,
  saveProviders,
  getUserPersona,
  saveUserPersona,
  getQuickSummaryPrompt,
  saveQuickSummaryPrompt,
  savePresetProvider,
  getTTSProviders,
  saveTTSProviders,
  getActiveProvider,
  getActiveTTSProvider,
  getPreferredLanguage
} from './providers.js';
import {
  getChatHistory,
  saveChatHistory,
  clearChatHistory,
  getHistoryMetadata,
  updateHistoryMetadata,
  getAllHistories
} from './storage.js';
import {
  callOpenAICompatibleLLM,
  generatePresets,
  callLLMChat,
  extractContentFromChoice
} from './llm-client.js';
import { callTTSProvider } from './tts-client.js';

/**
 * Build a robust chat-completions URL for OpenAI-compatible providers.
 * (Duplicated from llm-client for tag generation - could be refactored)
 */
function buildOpenAICompatibleUrl(provider) {
  let base =
    (provider.apiBaseUrl || "").trim() ||
    "https://api.openai.com/v1/chat/completions";

  const lowered = base.toLowerCase();
  if (lowered.endsWith("/chat/completions")) {
    return base;
  }

  if (lowered.endsWith("/v1") || lowered.endsWith("/v1/")) {
    if (base.endsWith("/")) {
      return base + "chat/completions";
    }
    return base + "/chat/completions";
  }

  return base;
}

/**
 * Generate tags for a conversation using AI.
 */
async function generateTags(url, conversationHistory) {
  const provider = await getActiveProvider();
  if (!provider) {
    throw new Error("No provider configured.");
  }

  // Get existing tags and summary from metadata
  const { allExistingTags, summary } = await new Promise((resolve) => {
    const tagSet = new Set();
    let currentSummary = "";
    chrome.storage.local.get([STORAGE_KEYS.HISTORY_TAGS], (result) => {
      const allMetadata = result[STORAGE_KEYS.HISTORY_TAGS] || {};
      const normalizedUrl = normalizeUrl(url);
      
      for (const [historyUrl, metadata] of Object.entries(allMetadata)) {
        const normalizedHistoryUrl = normalizeUrl(historyUrl);
        
        if (normalizedHistoryUrl === normalizedUrl) {
          currentSummary = metadata.summary || "";
          continue;
        }
        
        const tags = metadata.tags || { ai: [], manual: [] };
        [...(tags.ai || []), ...(tags.manual || [])].forEach(tag => tagSet.add(tag));
      }
      resolve({ allExistingTags: tagSet, summary: currentSummary });
    });
  });

  const conversationText = conversationHistory
    .map(msg => `${msg.role === "user" ? "User" : "Assistant"}: ${msg.content}`)
    .join("\n\n");
  
  const summaryText = summary ? `\n\nSummary: ${summary}` : "";

  const preferredLanguage = await getPreferredLanguage();
  let languageInstruction = "";
  if (preferredLanguage === "zh-CN") {
    languageInstruction = " Always respond in Chinese (Simplified).";
  }

  const existingTagsList = Array.from(allExistingTags).slice(0, 50);
  const existingTagsContext = existingTagsList.length > 0
    ? `\n\nExisting tags used in other conversations (for consistency): ${existingTagsList.join(", ")}\n\nIMPORTANT: If this conversation is related to topics covered by existing tags, use those same tags to maintain consistency. For example, if a conversation is about "VLA algorithm used in Humanoid robotics" and there's an existing "embodied-ai" tag, use "embodied-ai" along with "humanoid" to group related information.`
    : "";

  const prompt = `You are analyzing a conversation to generate consistent, organized tags. Your goal is to organize similar information and create tags that group related topics together.

IMPORTANT RULES:
1. Organize similar information: If this conversation is about "VLA algorithm used in Humanoid robotics" and there's an existing "embodied-ai" tag from another conversation, use BOTH "embodied-ai" and "humanoid" tags (since VLA is related to embodied AI).
2. Use consistent tag naming: Use lowercase, hyphenated tags (e.g., "embodied-ai", "machine-learning", "web-development").
3. Generate 3-5 relevant tags that capture the main topics, themes, or purposes.
4. Tags should be concise (1-3 words each).
5. Consider relationships with other conversations - reuse existing tags when topics are related.
6. Preserve important distinctions - don't over-generalize, but do group related concepts.

Conversation:
${conversationText.substring(0, 3000)}${summaryText}${existingTagsContext}${languageInstruction}

Return ONLY a comma-separated list of tags, no explanation, no markdown. Example: "embodied-ai, humanoid, robotics, vla-algorithm"`;

  if (provider.type === "openai-compatible") {
    const url_endpoint = buildOpenAICompatibleUrl(provider);
    const headers = {
      "Content-Type": "application/json"
    };

    if (provider.apiKey) {
      headers["Authorization"] = `Bearer ${provider.apiKey}`;
    }

    const body = {
      model: provider.model || "gpt-4.1-mini",
      messages: [
        {
          role: "system",
          content: "You are a helpful assistant that generates consistent, organized tags for conversations. Always return only a comma-separated list of tags. Use existing tags when topics are related to maintain consistency across conversations."
        },
        {
          role: "user",
          content: prompt
        }
      ],
      temperature: 0.7,
      max_tokens: 200
    };

    const response = await fetch(url_endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Tag generation failed (${response.status}): ${text}`);
    }

    const data = await response.json();
    const choice = data.choices && data.choices[0];
    const tagsText = extractContentFromChoice(choice);
    
    if (!tagsText) {
      throw new Error("Unexpected LLM response format for tag generation.");
    }

    const tags = tagsText
      .split(",")
      .map(tag => tag.trim().toLowerCase())
      .filter(tag => tag.length > 0)
      .slice(0, 5);

    return tags;
  } else {
    throw new Error(`Unsupported provider type: ${provider.type}`);
  }
}

/**
 * Regenerate tags for all histories.
 */
async function regenerateAllTags(histories) {
  const provider = await getActiveProvider();
  if (!provider) {
    throw new Error("No provider configured.");
  }

  const MAX_CONTEXT_TOKENS = 6000;
  const MAX_RESPONSE_TOKENS = 2000;
  const PROMPT_OVERHEAD = 500;

  const chunks = [];
  let currentChunk = [];
  let currentChunkTokens = PROMPT_OVERHEAD;

  for (const history of histories) {
    const conversationText = history.conversationHistory
      .map(msg => `${msg.role === "user" ? "User" : "Assistant"}: ${msg.content}`)
      .join("\n\n");
    const summaryText = history.summary || "";
    
    const totalTextLength = conversationText.length + summaryText.length;
    const estimatedTokens = Math.ceil(totalTextLength / 4) + 100;
    
    if (currentChunkTokens + estimatedTokens > MAX_CONTEXT_TOKENS && currentChunk.length > 0) {
      chunks.push([...currentChunk]);
      currentChunk = [];
      currentChunkTokens = PROMPT_OVERHEAD;
    }
    
    currentChunk.push(history);
    currentChunkTokens += estimatedTokens;
  }
  
  if (currentChunk.length > 0) {
    chunks.push(currentChunk);
  }

  const preferredLanguage = await getPreferredLanguage();
  let languageInstruction = "";
  if (preferredLanguage === "zh-CN") {
    languageInstruction = " Always respond in Chinese (Simplified).";
  }

  const tagResults = new Map();
  const chunkErrors = [];
  
  for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex++) {
    const chunk = chunks[chunkIndex];
    
    try {
      const indexToUrl = [];
      const historiesData = chunk.map((h, idx) => {
        indexToUrl[idx] = h.url;
        const conversationText = h.conversationHistory
          .map(msg => `${msg.role === "user" ? "User" : "Assistant"}: ${msg.content}`)
          .join("\n\n");
        const summaryText = h.summary ? `\nSummary: ${h.summary}` : "";
        return `History ${idx + 1}:
URL: ${h.url}
Conversation:
${conversationText}${summaryText}
Current tags: ${[...(h.tags?.ai || []), ...(h.tags?.manual || [])].join(", ") || "none"}`;
      }).join("\n\n---\n\n");

      const prompt = `You are analyzing multiple conversation histories to generate consistent, organized tags. Your goal is to organize similar information and create tags that group related topics together.

IMPORTANT RULES:
1. Organize similar information: If one conversation is about "Embodied AI" and gets tag "embodied-ai", then another conversation about "VLA algorithm used in Humanoid robotics" should get BOTH "embodied-ai" and "humanoid" tags (since VLA is related to embodied AI).
2. Use consistent tag naming: Use lowercase, hyphenated tags (e.g., "embodied-ai", "machine-learning", "web-development").
3. Generate 3-5 relevant tags per conversation that capture the main topics, themes, or purposes.
4. Tags should be concise (1-3 words each).
5. Consider relationships between conversations - use the same tag for related topics across different conversations.
6. Preserve important distinctions - don't over-generalize, but do group related concepts.

${historiesData}${languageInstruction}

For each history, generate tags that:
- Accurately describe the main topics
- Group related concepts together (e.g., if multiple conversations discuss AI topics, use consistent AI-related tags)
- Are specific enough to be useful but general enough to group similar content

Return ONLY a JSON object. You can use either:
1. Array format: [["tag1", "tag2"], ["tag3", "tag4"], ...] where each array corresponds to History 1, History 2, etc.
2. Object format with numeric keys: {"1": ["tag1", "tag2"], "2": ["tag3", "tag4"], ...}
3. Object format with URL keys: {"https://example.com/page1": ["tag1", "tag2"], ...}

IMPORTANT: If using URL keys, use the EXACT URL string provided in each history entry.

JSON:`;

      if (provider.type === "openai-compatible") {
        const url_endpoint = buildOpenAICompatibleUrl(provider);
        const headers = {
          "Content-Type": "application/json"
        };

        if (provider.apiKey) {
          headers["Authorization"] = `Bearer ${provider.apiKey}`;
        }

        const body = {
          model: provider.model || "gpt-4.1-mini",
          messages: [
            {
              role: "system",
              content: "You are a helpful assistant that generates consistent, organized tags for conversation histories. Always return valid JSON only."
            },
            {
              role: "user",
              content: prompt
            }
          ],
          temperature: 0.7,
          max_tokens: MAX_RESPONSE_TOKENS
        };

        const response = await fetch(url_endpoint, {
          method: "POST",
          headers,
          body: JSON.stringify(body)
        });

        if (!response.ok) {
          const text = await response.text();
          throw new Error(`Tag regeneration failed for chunk ${chunkIndex + 1} (${response.status}): ${text}`);
        }

        const data = await response.json();
        const choice = data.choices && data.choices[0];
        const tagsText = extractContentFromChoice(choice);
        
        if (!tagsText) {
          throw new Error(`Unexpected LLM response format for chunk ${chunkIndex + 1}.`);
        }

        let tagsJson;
        try {
          const cleanedText = tagsText.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
          tagsJson = JSON.parse(cleanedText);
        } catch (e) {
          const jsonMatch = tagsText.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            tagsJson = JSON.parse(jsonMatch[0]);
          } else {
            throw new Error(`Could not parse tags JSON from chunk ${chunkIndex + 1}.`);
          }
        }

        if (Array.isArray(tagsJson)) {
          tagsJson.forEach((tags, idx) => {
            if (Array.isArray(tags) && indexToUrl[idx]) {
              const normalizedTags = tags
                .map(tag => String(tag).trim().toLowerCase())
                .filter(tag => tag.length > 0)
                .slice(0, 5);
              tagResults.set(indexToUrl[idx], normalizedTags);
            }
          });
        } else if (typeof tagsJson === 'object') {
          for (const [key, tags] of Object.entries(tagsJson)) {
            if (Array.isArray(tags)) {
              const normalizedTags = tags
                .map(tag => String(tag).trim().toLowerCase())
                .filter(tag => tag.length > 0)
                .slice(0, 5);
              
              const numKey = parseInt(key);
              if (!isNaN(numKey) && numKey >= 1 && numKey <= indexToUrl.length) {
                tagResults.set(indexToUrl[numKey - 1], normalizedTags);
              } else {
                for (const history of chunk) {
                  if (key === history.url || key.trim() === history.url.trim()) {
                    tagResults.set(history.url, normalizedTags);
                    break;
                  }
                }
              }
            }
          }
        }
      } else {
        throw new Error(`Unsupported provider type: ${provider.type}`);
      }
    } catch (chunkError) {
      console.error(`Error processing chunk ${chunkIndex + 1}:`, chunkError);
      chunkErrors.push({
        chunkIndex: chunkIndex + 1,
        error: chunkError.message || String(chunkError),
        historyCount: chunk.length
      });
    }
  }
  
  if (chunkErrors.length > 0 && tagResults.size === 0) {
    throw new Error(`Failed to process all chunks. Errors: ${chunkErrors.map(e => `Chunk ${e.chunkIndex}: ${e.error}`).join("; ")}`);
  }

  let processedCount = 0;
  for (const history of histories) {
    const newTags = tagResults.get(history.url);
    if (newTags && newTags.length > 0) {
      const normalizedUrl = normalizeUrl(history.url);
      const existingTags = history.tags || { ai: [], manual: [] };
      await updateHistoryMetadata(normalizedUrl, {
        tags: {
          ai: newTags,
          manual: existingTags.manual || []
        }
      });
      processedCount++;
    }
  }

  return processedCount;
}

/**
 * Setup message listener and route messages to appropriate handlers.
 */
export function setupMessageHandlers() {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    // LLM Operations
    if (message?.type === MESSAGE_TYPES.CALL_LLM) {
      (async () => {
        try {
          const provider = await getActiveProvider();
          if (!provider) {
            sendResponse({
              ok: false,
              error: "No provider configured. Please open the PageSage options page and configure at least one model."
            });
            return;
          }

          const { pageContent, userInstruction } = message.payload || {};
          if (!pageContent || !userInstruction) {
            sendResponse({
              ok: false,
              error: "Missing page content or user instruction."
            });
            return;
          }

          const prompt =
            "Here is the main content extracted from the current web page:\n\n" +
            pageContent +
            "\n\n" +
            "User request: " +
            userInstruction +
            "\n\n" +
            "Answer clearly and directly in plain text format (no markdown), focusing only on what is supported by the provided content.";

          let answer;
          if (provider.type === "openai-compatible") {
            answer = await callOpenAICompatibleLLM(provider, prompt);
          } else {
            throw new Error(`Unsupported provider type: ${provider.type}`);
          }

          sendResponse({ ok: true, answer });
        } catch (err) {
          console.error("PageSage LLM error:", err);
          sendResponse({
            ok: false,
            error: err?.message || String(err)
          });
        }
      })();
      return true;
    }

    if (message?.type === MESSAGE_TYPES.CALL_LLM_CHAT) {
      (async () => {
        try {
          const provider = await getActiveProvider();
          if (!provider) {
            sendResponse({
              ok: false,
              error: "No provider configured. Please open the PageSage options page and configure at least one model."
            });
            return;
          }

          const { conversationHistory, pageContent } = message.payload || {};
          if (!conversationHistory || !Array.isArray(conversationHistory) || conversationHistory.length === 0) {
            sendResponse({
              ok: false,
              error: "Missing conversation history."
            });
            return;
          }

          let answer;
          if (provider.type === "openai-compatible") {
            answer = await callLLMChat(provider, conversationHistory, pageContent);
          } else {
            throw new Error(`Unsupported provider type: ${provider.type}`);
          }

          sendResponse({ ok: true, answer });
        } catch (err) {
          console.error("PageSage chat LLM error:", err);
          sendResponse({
            ok: false,
            error: err?.message || String(err)
          });
        }
      })();
      return true;
    }

    // Provider Management
    if (message?.type === MESSAGE_TYPES.GET_PROVIDERS) {
      (async () => {
        const { providers, activeId, presetProviderId, preferredLanguage, includeDomains, excludeDomains, userPersona, panelPosition, quickSummaryPrompt } = await getProviders();
        sendResponse({ ok: true, providers, activeId, presetProviderId, preferredLanguage, includeDomains, excludeDomains, userPersona, panelPosition, quickSummaryPrompt });
      })();
      return true;
    }

    if (message?.type === MESSAGE_TYPES.SAVE_PROVIDERS) {
      (async () => {
        const { providers, activeId, presetProviderId, preferredLanguage, includeDomains, excludeDomains, userPersona, panelPosition, quickSummaryPrompt } = message.payload || {};
        await saveProviders(
          providers || [],
          activeId || null,
          preferredLanguage || "en",
          includeDomains || [],
          excludeDomains || [],
          panelPosition || "top-right"
        );
        if (presetProviderId !== undefined) {
          await savePresetProvider(presetProviderId);
        }
        if (userPersona !== undefined) {
          await saveUserPersona(userPersona || "");
        }
        if (quickSummaryPrompt !== undefined) {
          await saveQuickSummaryPrompt(quickSummaryPrompt || "");
        }
        sendResponse({ ok: true });
      })();
      return true;
    }

    // User Preferences
    if (message?.type === MESSAGE_TYPES.GET_USER_PERSONA) {
      (async () => {
        try {
          const persona = await getUserPersona();
          sendResponse({ ok: true, persona });
        } catch (err) {
          console.error("Get user persona error:", err);
          sendResponse({ ok: false, error: err?.message || String(err) });
        }
      })();
      return true;
    }

    if (message?.type === MESSAGE_TYPES.SAVE_USER_PERSONA) {
      (async () => {
        try {
          const { persona } = message.payload || {};
          await saveUserPersona(persona || "");
          sendResponse({ ok: true });
        } catch (err) {
          console.error("Save user persona error:", err);
          sendResponse({ ok: false, error: err?.message || String(err) });
        }
      })();
      return true;
    }

    if (message?.type === MESSAGE_TYPES.GET_QUICK_SUMMARY_PROMPT) {
      (async () => {
        try {
          const prompt = await getQuickSummaryPrompt();
          sendResponse({ ok: true, prompt });
        } catch (err) {
          console.error("Get Quick Summary prompt error:", err);
          sendResponse({ ok: false, error: err?.message || String(err) });
        }
      })();
      return true;
    }

    if (message?.type === MESSAGE_TYPES.SAVE_QUICK_SUMMARY_PROMPT) {
      (async () => {
        try {
          const { prompt } = message.payload || {};
          await saveQuickSummaryPrompt(prompt || "");
          sendResponse({ ok: true });
        } catch (err) {
          console.error("Save Quick Summary prompt error:", err);
          sendResponse({ ok: false, error: err?.message || String(err) });
        }
      })();
      return true;
    }

    // Preset Generation
    if (message?.type === MESSAGE_TYPES.GENERATE_PRESETS) {
      (async () => {
        try {
          const { pageContent, userPersona } = message.payload || {};
          if (!pageContent) {
            sendResponse({ ok: false, error: "Missing page content." });
            return;
          }
          const presets = await generatePresets(pageContent, userPersona || "");
          sendResponse({ ok: true, presets });
        } catch (err) {
          console.error("Generate presets error:", err);
          sendResponse({ ok: false, error: err?.message || String(err) });
        }
      })();
      return true;
    }

    // Chat History
    if (message?.type === MESSAGE_TYPES.GET_CHAT_HISTORY) {
      (async () => {
        try {
          const { url } = message.payload || {};
          if (!url) {
            sendResponse({ ok: false, error: "Missing URL." });
            return;
          }
          const history = await getChatHistory(url);
          const metadata = await getHistoryMetadata(url);
          sendResponse({ ok: true, history, summary: metadata.summary || "" });
        } catch (err) {
          console.error("Get chat history error:", err);
          sendResponse({ ok: false, error: err?.message || String(err) });
        }
      })();
      return true;
    }

    if (message?.type === MESSAGE_TYPES.SAVE_CHAT_HISTORY) {
      (async () => {
        try {
          const { url, conversationHistory } = message.payload || {};
          if (!url) {
            sendResponse({ ok: false, error: "Missing URL." });
            return;
          }
          await saveChatHistory(url, conversationHistory || []);
          sendResponse({ ok: true });
        } catch (err) {
          console.error("Save chat history error:", err);
          sendResponse({ ok: false, error: err?.message || String(err) });
        }
      })();
      return true;
    }

    if (message?.type === MESSAGE_TYPES.SAVE_SUMMARY) {
      (async () => {
        try {
          const { url, summary } = message.payload || {};
          if (!url) {
            sendResponse({ ok: false, error: "Missing URL." });
            return;
          }
          const normalizedUrl = normalizeUrl(url);
          await updateHistoryMetadata(normalizedUrl, {
            summary: summary || "",
            domain: extractDomain(normalizedUrl),
            lastModified: Date.now()
          });
          sendResponse({ ok: true });
        } catch (err) {
          console.error("Save summary error:", err);
          sendResponse({ ok: false, error: err?.message || String(err) });
        }
      })();
      return true;
    }

    if (message?.type === MESSAGE_TYPES.CLEAR_CHAT_HISTORY) {
      (async () => {
        try {
          const { url } = message.payload || {};
          if (!url) {
            sendResponse({ ok: false, error: "Missing URL." });
            return;
          }
          await clearChatHistory(url);
          sendResponse({ ok: true });
        } catch (err) {
          console.error("Clear chat history error:", err);
          sendResponse({ ok: false, error: err?.message || String(err) });
        }
      })();
      return true;
    }

    if (message?.type === MESSAGE_TYPES.GET_ALL_HISTORIES) {
      (async () => {
        try {
          const histories = await getAllHistories();
          sendResponse({ ok: true, histories });
        } catch (err) {
          console.error("Get all histories error:", err);
          sendResponse({ ok: false, error: err?.message || String(err) });
        }
      })();
      return true;
    }

    if (message?.type === MESSAGE_TYPES.DELETE_HISTORY) {
      (async () => {
        try {
          const { url } = message.payload || {};
          if (!url) {
            sendResponse({ ok: false, error: "Missing URL." });
            return;
          }
          await clearChatHistory(url);
          sendResponse({ ok: true });
        } catch (err) {
          console.error("Delete history error:", err);
          sendResponse({ ok: false, error: err?.message || String(err) });
        }
      })();
      return true;
    }

    // Tags
    if (message?.type === MESSAGE_TYPES.GENERATE_TAGS) {
      (async () => {
        try {
          const { url, conversationHistory } = message.payload || {};
          if (!url || !conversationHistory || !Array.isArray(conversationHistory)) {
            sendResponse({ ok: false, error: "Missing URL or conversation history." });
            return;
          }
          const tags = await generateTags(url, conversationHistory);
          sendResponse({ ok: true, tags });
        } catch (err) {
          console.error("Generate tags error:", err);
          sendResponse({ ok: false, error: err?.message || String(err) });
        }
      })();
      return true;
    }

    if (message?.type === MESSAGE_TYPES.UPDATE_TAGS) {
      (async () => {
        try {
          const { url, tags } = message.payload || {};
          if (!url) {
            sendResponse({ ok: false, error: "Missing URL." });
            return;
          }
          const normalizedUrl = normalizeUrl(url);
          await updateHistoryMetadata(normalizedUrl, { tags: tags || { ai: [], manual: [] } });
          sendResponse({ ok: true });
        } catch (err) {
          console.error("Update tags error:", err);
          sendResponse({ ok: false, error: err?.message || String(err) });
        }
      })();
      return true;
    }

    if (message?.type === MESSAGE_TYPES.REGENERATE_ALL_TAGS) {
      (async () => {
        try {
          const { histories } = message.payload || {};
          if (!histories || !Array.isArray(histories) || histories.length === 0) {
            sendResponse({ ok: false, error: "No histories provided." });
            return;
          }
          const processedCount = await regenerateAllTags(histories);
          sendResponse({ ok: true, processedCount });
        } catch (err) {
          console.error("Regenerate all tags error:", err);
          sendResponse({ ok: false, error: err?.message || String(err) });
        }
      })();
      return true;
    }

    // TTS
    if (message?.type === MESSAGE_TYPES.GET_TTS_PROVIDERS) {
      (async () => {
        try {
          const { providers, activeId } = await getTTSProviders();
          sendResponse({ ok: true, providers, activeId });
        } catch (err) {
          console.error("Get TTS providers error:", err);
          sendResponse({ ok: false, error: err?.message || String(err) });
        }
      })();
      return true;
    }

    if (message?.type === MESSAGE_TYPES.SAVE_TTS_PROVIDERS) {
      (async () => {
        try {
          const { providers, activeId } = message.payload || {};
          await saveTTSProviders(providers || [], activeId || null);
          sendResponse({ ok: true });
        } catch (err) {
          console.error("Save TTS providers error:", err);
          sendResponse({ ok: false, error: err?.message || String(err) });
        }
      })();
      return true;
    }

    if (message?.type === MESSAGE_TYPES.CALL_TTS) {
      (async () => {
        try {
          const { text } = message.payload || {};
          if (!text) {
            sendResponse({ ok: false, error: "Missing text for TTS." });
            return;
          }

          const provider = await getActiveTTSProvider();
          if (!provider) {
            sendResponse({
              ok: false,
              error: "No TTS provider configured. Please configure a TTS provider in the options page."
            });
            return;
          }

          const audioDataUrl = await callTTSProvider(provider, text);
          sendResponse({ ok: true, audioDataUrl });
        } catch (err) {
          console.error("TTS call error:", err);
          sendResponse({ ok: false, error: err?.message || String(err) });
        }
      })();
      return true;
    }

    // For all other messages, do nothing.
    return false;
  });
}
