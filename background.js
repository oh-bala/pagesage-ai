// PageSage AI Reader - background service worker
// Handles model configuration, secure-ish credential storage, and LLM calls.

const STORAGE_KEYS = {
  PROVIDERS: "pagesage_providers",
  ACTIVE_PROVIDER_ID: "pagesage_active_provider_id",
  PRESET_PROVIDER_ID: "pagesage_preset_provider_id",
  PREFERRED_LANGUAGE: "pagesage_preferred_language",
  INCLUDE_DOMAINS: "pagesage_include_domains",
  EXCLUDE_DOMAINS: "pagesage_exclude_domains",
  CHAT_HISTORIES: "pagesage_chat_histories",
  HISTORY_TAGS: "pagesage_history_tags",
  USER_PERSONA: "pagesage_user_persona",
  PANEL_POSITION: "pagesage_panel_position",
  QUICK_SUMMARY_PROMPT: "pagesage_quick_summary_prompt",
  TTS_PROVIDERS: "pagesage_tts_providers",
  ACTIVE_TTS_PROVIDER_ID: "pagesage_active_tts_provider_id"
};

/**
 * Get all configured providers and language preference.
 * Providers are objects: { id, name, type, apiBaseUrl, apiKey, model }
 */
async function getProviders() {
  return new Promise((resolve) => {
    chrome.storage.local.get(
      [
        STORAGE_KEYS.PROVIDERS,
        STORAGE_KEYS.ACTIVE_PROVIDER_ID,
        STORAGE_KEYS.PRESET_PROVIDER_ID,
        STORAGE_KEYS.PREFERRED_LANGUAGE,
        STORAGE_KEYS.INCLUDE_DOMAINS,
        STORAGE_KEYS.EXCLUDE_DOMAINS,
        STORAGE_KEYS.USER_PERSONA,
        STORAGE_KEYS.PANEL_POSITION,
        STORAGE_KEYS.QUICK_SUMMARY_PROMPT
      ],
      (result) => {
        const providers = result[STORAGE_KEYS.PROVIDERS] || [];
        const activeId = result[STORAGE_KEYS.ACTIVE_PROVIDER_ID] || null;
        const presetProviderId = result[STORAGE_KEYS.PRESET_PROVIDER_ID] || null;
        const preferredLanguage =
          result[STORAGE_KEYS.PREFERRED_LANGUAGE] || "en";
        const includeDomains = result[STORAGE_KEYS.INCLUDE_DOMAINS] || [];
        const excludeDomains = result[STORAGE_KEYS.EXCLUDE_DOMAINS] || [];
        const userPersona = result[STORAGE_KEYS.USER_PERSONA] || "";
        const panelPosition = result[STORAGE_KEYS.PANEL_POSITION] || "top-right";
        const quickSummaryPrompt = result[STORAGE_KEYS.QUICK_SUMMARY_PROMPT] || "";
        resolve({ providers, activeId, presetProviderId, preferredLanguage, includeDomains, excludeDomains, userPersona, panelPosition, quickSummaryPrompt });
      }
    );
  });
}

/**
 * Save providers and (optionally) active provider id and preferred language.
 */
async function saveProviders(providers, activeId, preferredLanguage, includeDomains, excludeDomains, panelPosition) {
  return new Promise((resolve) => {
    const payload = { [STORAGE_KEYS.PROVIDERS]: providers };
    if (activeId !== undefined) {
      payload[STORAGE_KEYS.ACTIVE_PROVIDER_ID] = activeId;
    }
    if (preferredLanguage) {
      payload[STORAGE_KEYS.PREFERRED_LANGUAGE] = preferredLanguage;
    }
    if (includeDomains !== undefined) {
      payload[STORAGE_KEYS.INCLUDE_DOMAINS] = includeDomains;
    }
    if (excludeDomains !== undefined) {
      payload[STORAGE_KEYS.EXCLUDE_DOMAINS] = excludeDomains;
    }
    if (panelPosition !== undefined) {
      payload[STORAGE_KEYS.PANEL_POSITION] = panelPosition;
    }
    chrome.storage.local.set(payload, () => resolve());
  });
}

/**
 * Get the active provider, if any.
 */
async function getActiveProvider() {
  const { providers, activeId } = await getProviders();
  if (!providers.length) return null;
  if (!activeId) return providers[0];
  return providers.find((p) => p.id === activeId) || providers[0];
}

/**
 * Get the preset provider, if any. Falls back to active provider if not set.
 */
async function getPresetProvider() {
  const { providers, presetProviderId, activeId } = await getProviders();
  if (!providers.length) return null;
  
  // If preset provider is explicitly set, use it
  if (presetProviderId) {
    const presetProvider = providers.find((p) => p.id === presetProviderId);
    if (presetProvider) return presetProvider;
  }
  
  // Fallback to active provider
  if (activeId) {
    return providers.find((p) => p.id === activeId) || providers[0];
  }
  
  return providers[0];
}

/**
 * Get preferred response language ("en" or "zh-CN").
 */
async function getPreferredLanguage() {
  const { preferredLanguage } = await getProviders();
  return preferredLanguage || "en";
}

/**
 * Get user persona/preferences.
 */
async function getUserPersona() {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.USER_PERSONA], (result) => {
      resolve(result[STORAGE_KEYS.USER_PERSONA] || "");
    });
  });
}

/**
 * Save user persona/preferences.
 */
async function saveUserPersona(persona) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEYS.USER_PERSONA]: persona || "" }, () => resolve());
  });
}

/**
 * Get Quick Summary prompt.
 */
async function getQuickSummaryPrompt() {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.QUICK_SUMMARY_PROMPT], (result) => {
      resolve(result[STORAGE_KEYS.QUICK_SUMMARY_PROMPT] || "");
    });
  });
}

/**
 * Save Quick Summary prompt.
 */
async function saveQuickSummaryPrompt(prompt) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEYS.QUICK_SUMMARY_PROMPT]: prompt || "" }, () => resolve());
  });
}

/**
 * Save preset provider ID.
 */
async function savePresetProvider(presetProviderId) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEYS.PRESET_PROVIDER_ID]: presetProviderId || null }, () => resolve());
  });
}

/**
 * Get all configured TTS providers and active provider ID.
 * TTS providers are objects: { id, name, type, apiBaseUrl, apiKey, voiceId, model, speed, stability }
 */
async function getTTSProviders() {
  return new Promise((resolve) => {
    chrome.storage.local.get(
      [STORAGE_KEYS.TTS_PROVIDERS, STORAGE_KEYS.ACTIVE_TTS_PROVIDER_ID],
      (result) => {
        const providers = result[STORAGE_KEYS.TTS_PROVIDERS] || [];
        const activeId = result[STORAGE_KEYS.ACTIVE_TTS_PROVIDER_ID] || null;
        resolve({ providers, activeId });
      }
    );
  });
}

/**
 * Save TTS providers and (optionally) active provider ID.
 */
async function saveTTSProviders(providers, activeId) {
  return new Promise((resolve) => {
    const payload = { [STORAGE_KEYS.TTS_PROVIDERS]: providers };
    if (activeId !== undefined) {
      payload[STORAGE_KEYS.ACTIVE_TTS_PROVIDER_ID] = activeId;
    }
    chrome.storage.local.set(payload, () => resolve());
  });
}

/**
 * Get the active TTS provider, if any.
 */
async function getActiveTTSProvider() {
  const { providers, activeId } = await getTTSProviders();
  if (!providers.length) return null;
  if (!activeId) return providers[0];
  return providers.find((p) => p.id === activeId) || providers[0];
}

/**
 * Normalize URL for consistent storage (remove hash, normalize trailing slash).
 */
function normalizeUrl(url) {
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
 * Get chat history for a specific URL.
 * Tries normalized URL first, then original URL as fallback.
 */
async function getChatHistory(url) {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.CHAT_HISTORIES], (result) => {
      const histories = result[STORAGE_KEYS.CHAT_HISTORIES] || {};
      const normalizedUrl = normalizeUrl(url);
      // Try normalized URL first, then original URL
      resolve(histories[normalizedUrl] || histories[url] || []);
    });
  });
}

/**
 * Extract domain from URL.
 */
function extractDomain(url) {
  try {
    return new URL(url).hostname;
  } catch (e) {
    return url;
  }
}

/**
 * Get history metadata (tags, domain, etc.) for a URL.
 */
async function getHistoryMetadata(url) {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.HISTORY_TAGS], (result) => {
      const normalizedUrl = normalizeUrl(url);
      const metadata = (result[STORAGE_KEYS.HISTORY_TAGS] || {})[normalizedUrl] || {};
      resolve({
        domain: metadata.domain || extractDomain(url),
        lastModified: metadata.lastModified || Date.now(),
        messageCount: metadata.messageCount || 0,
        tags: metadata.tags || { ai: [], manual: [] },
        summary: metadata.summary || ""
      });
    });
  });
}

/**
 * Update history metadata.
 */
async function updateHistoryMetadata(url, updates) {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.HISTORY_TAGS], (result) => {
      const normalizedUrl = normalizeUrl(url);
      const allMetadata = result[STORAGE_KEYS.HISTORY_TAGS] || {};
      allMetadata[normalizedUrl] = {
        ...allMetadata[normalizedUrl],
        ...updates
      };
      chrome.storage.local.set({ [STORAGE_KEYS.HISTORY_TAGS]: allMetadata }, () => resolve());
    });
  });
}

/**
 * Save chat history for a specific URL.
 * Uses normalized URL for consistent storage.
 */
async function saveChatHistory(url, conversationHistory) {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.CHAT_HISTORIES], (result) => {
      const histories = result[STORAGE_KEYS.CHAT_HISTORIES] || {};
      const normalizedUrl = normalizeUrl(url);
      
      // Remove old entry if URL was different (migration)
      if (url !== normalizedUrl && histories[url]) {
        delete histories[url];
      }
      
      if (conversationHistory && conversationHistory.length > 0) {
        histories[normalizedUrl] = conversationHistory;
        // Update metadata
        updateHistoryMetadata(normalizedUrl, {
          domain: extractDomain(normalizedUrl),
          lastModified: Date.now(),
          messageCount: conversationHistory.length
        });
      } else {
        // Remove empty histories
        delete histories[normalizedUrl];
        if (url !== normalizedUrl) {
          delete histories[url];
        }
        // Also remove metadata
        chrome.storage.local.get([STORAGE_KEYS.HISTORY_TAGS], (tagsResult) => {
          const allMetadata = tagsResult[STORAGE_KEYS.HISTORY_TAGS] || {};
          delete allMetadata[normalizedUrl];
          if (url !== normalizedUrl) {
            delete allMetadata[url];
          }
          chrome.storage.local.set({ [STORAGE_KEYS.HISTORY_TAGS]: allMetadata }, () => {});
        });
      }
      chrome.storage.local.set({ [STORAGE_KEYS.CHAT_HISTORIES]: histories }, () => resolve());
    });
  });
}

/**
 * Clear chat history for a specific URL.
 * Clears both normalized and original URL entries.
 */
async function clearChatHistory(url) {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.CHAT_HISTORIES, STORAGE_KEYS.HISTORY_TAGS], (result) => {
      const histories = result[STORAGE_KEYS.CHAT_HISTORIES] || {};
      const allMetadata = result[STORAGE_KEYS.HISTORY_TAGS] || {};
      const normalizedUrl = normalizeUrl(url);
      delete histories[normalizedUrl];
      delete allMetadata[normalizedUrl];
      if (url !== normalizedUrl) {
        delete histories[url];
        delete allMetadata[url];
      }
      chrome.storage.local.set({ 
        [STORAGE_KEYS.CHAT_HISTORIES]: histories,
        [STORAGE_KEYS.HISTORY_TAGS]: allMetadata
      }, () => resolve());
    });
  });
}

/**
 * Generate AI-powered presets based on page content and user persona.
 */
async function generatePresets(pageContent, userPersona) {
  try {
    const provider = await getPresetProvider();
    if (!provider) {
      throw new Error("No provider configured.");
    }

    const preferredLanguage = await getPreferredLanguage();
    let languageInstruction = "";
    if (preferredLanguage === "zh-CN") {
      languageInstruction = " Always respond in Chinese (Simplified).";
    }

    const personaContext = userPersona 
      ? `\n\nUser persona/preferences: ${userPersona}\nConsider these preferences when generating presets.`
      : "";

    const prompt = `You are helping generate quick preset options for a web page reader extension.

Page content preview (first 2000 characters):
${pageContent.substring(0, 2000)}${personaContext}${languageInstruction}

Generate 3 to 5 concise, actionable preset options that would be useful for interacting with this page. Each preset should be:
- A complete instruction/question (not just a label)
- Relevant to the page content
- Practical and useful
- Concise (one sentence or short phrase)

Return ONLY a JSON array of strings, no markdown, no explanation. Example format:
["Summarize the main points of this page", "What are the key takeaways?", "Explain this content in simple terms"]

Presets:`;

    if (provider.type === "openai-compatible") {
      const url = buildOpenAICompatibleUrl(provider);
      const headers = {
        "Content-Type": "application/json"
      };

      if (provider.apiKey) {
        headers["Authorization"] = `Bearer ${provider.apiKey}`;
      }

      const modelName = (provider.model || "gpt-4.1-mini").toLowerCase();
      const isGeminiModel = modelName.includes("gemini");
      
      const body = {
        model: provider.model || "gpt-4.1-mini",
        messages: [
          {
            role: "system",
            content: "You are a helpful assistant that generates useful preset options for web page interactions. Always return valid JSON arrays only."
          },
          {
            role: "user",
            content: prompt
          }
        ],
        temperature: 0.7,
        max_tokens: 1000  // Increased to prevent truncation
      };
      
      // Disable reasoning mode for Gemini models to speed up preset generation
      if (isGeminiModel) {
        body.thinkingConfig = {
          includeThoughts: false,
          thinkingBudget: 0
        };
        // Alternative: some Gemini APIs use reasoning_effort parameter
        body.reasoning_effort = "none";
      }

      const response = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body)
      });

      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Preset generation failed (${response.status}): ${text}`);
      }

      const data = await response.json();
      
      // Handle different response formats
      let presetsText = null;
      
      // Standard OpenAI format: data.choices[0].message.content
      if (data.choices && Array.isArray(data.choices) && data.choices.length > 0) {
        const choice = data.choices[0];
        // Try the helper function first
        presetsText = extractContentFromChoice(choice);
        
        // Fallback: if choice.message is a string directly
        if (!presetsText && typeof choice.message === "string") {
          presetsText = choice.message.trim();
        }
        
        // Fallback: if choice itself is a string
        if (!presetsText && typeof choice === "string") {
          presetsText = choice.trim();
        }
      }
      
      // Alternative format: data.content or data.text (direct response)
      if (!presetsText) {
        if (data.content) {
          presetsText = typeof data.content === "string" ? data.content.trim() : JSON.stringify(data.content);
        } else if (data.text) {
          presetsText = data.text.trim();
        } else if (data.reasoning) {
          // Gemini-specific: reasoning field may contain the actual response
          presetsText = typeof data.reasoning === "string" ? data.reasoning.trim() : JSON.stringify(data.reasoning);
        } else if (data.message) {
          if (typeof data.message === "string") {
            presetsText = data.message.trim();
          } else if (data.message.content) {
            presetsText = data.message.content.trim();
          } else if (data.message.reasoning) {
            // Gemini-specific: reasoning field may contain the actual response
            presetsText = data.message.reasoning.trim();
          } else if (data.message.text) {
            presetsText = data.message.text.trim();
          }
        } else if (data.result) {
          presetsText = typeof data.result === "string" ? data.result.trim() : JSON.stringify(data.result);
        }
      }
      
      if (!presetsText) {
        console.error("Unexpected LLM response format. Full response structure:", JSON.stringify(data, null, 2));
        console.error("Available keys in data:", Object.keys(data));
        if (data.choices && data.choices[0]) {
          const choice = data.choices[0];
          console.error("Available keys in choices[0]:", Object.keys(choice));
          console.error("Full choices[0] object:", JSON.stringify(choice, null, 2));
          if (choice.message) {
            console.error("Available keys in choices[0].message:", Object.keys(choice.message));
            console.error("Full choices[0].message object:", JSON.stringify(choice.message, null, 2));
          }
          // Last resort: try to extract any string value from the choice
          const choiceStr = JSON.stringify(choice);
          // Try to find content or reasoning fields
          const contentMatch = choiceStr.match(/"content"\s*:\s*"([^"]+)"/);
          const reasoningMatch = choiceStr.match(/"reasoning"\s*:\s*"([^"]+)"/);
          if (contentMatch && contentMatch[1]) {
            presetsText = contentMatch[1];
            console.log("Found content via regex fallback:", presetsText);
          } else if (reasoningMatch && reasoningMatch[1]) {
            presetsText = reasoningMatch[1];
            console.log("Found reasoning via regex fallback:", presetsText);
          }
        }
        
        if (!presetsText) {
          throw new Error(`Unexpected LLM response format. Received: ${JSON.stringify(data).substring(0, 500)}`);
        }
      }
      // Remove markdown code blocks if present
      presetsText = presetsText.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
      
      // Try to parse as JSON
      let presets;
      try {
        presets = JSON.parse(presetsText);
      } catch (e) {
        // If parsing fails, try to extract array from text
        const arrayMatch = presetsText.match(/\[.*\]/s);
        if (arrayMatch) {
          presets = JSON.parse(arrayMatch[0]);
        } else {
          throw new Error("Could not parse presets from response.");
        }
      }

      if (!Array.isArray(presets) || presets.length === 0) {
        throw new Error("Invalid presets format.");
      }

      // Limit to 5 presets and ensure they're strings
      const filteredPresets = presets.slice(0, 5).filter(p => typeof p === "string" && p.trim().length > 0);
      
      if (filteredPresets.length === 0) {
        throw new Error("No valid presets generated after filtering.");
      }
      
      return filteredPresets;
    } else {
      throw new Error(`Unsupported provider type: ${provider.type}`);
    }
  } catch (err) {
    console.error("Generate presets error:", err);
    console.error("Error details:", {
      message: err?.message,
      stack: err?.stack,
      name: err?.name
    });
    console.error("Preset generation error:", err);
    throw err;
  }
}

/**
 * Build a robust chat-completions URL for OpenAI-compatible providers.
 * Accepts either a full endpoint (…/v1/chat/completions) or just a base like …/v1.
 */
function buildOpenAICompatibleUrl(provider) {
  let base =
    (provider.apiBaseUrl || "").trim() ||
    "https://api.openai.com/v1/chat/completions";

  // If it already looks like a /chat/completions endpoint, use as-is.
  const lowered = base.toLowerCase();
  if (lowered.endsWith("/chat/completions")) {
    return base;
  }

  // If it's something like .../v1 or .../v1/, append /chat/completions.
  if (lowered.endsWith("/v1") || lowered.endsWith("/v1/")) {
    if (base.endsWith("/")) {
      return base + "chat/completions";
    }
    return base + "/chat/completions";
  }

  // Fallback: assume caller gave a full endpoint; use as-is.
  return base;
}

/**
 * Strip markdown formatting from text to improve readability in plain text display.
 * @param {string} text - Text that may contain markdown
 * @returns {string} - Plain text with markdown removed
 */
function stripMarkdown(text) {
  if (!text) return text;
  
  // Remove code blocks (```code``` or `code`)
  text = text.replace(/```[\s\S]*?```/g, (match) => {
    // Extract content from code blocks, preserving it as plain text
    return match.replace(/```[a-z]*\n?/g, '').replace(/```/g, '').trim();
  });
  text = text.replace(/`([^`]+)`/g, '$1');
  
  // Remove headers (# ## ###)
  text = text.replace(/^#{1,6}\s+(.+)$/gm, '$1');
  
  // Remove bold (**text** or __text__)
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
  text = text.replace(/__([^_]+)__/g, '$1');
  
  // Remove italic (*text* or _text_)
  text = text.replace(/\*([^*]+)\*/g, '$1');
  text = text.replace(/_([^_]+)_/g, '$1');
  
  // Remove strikethrough (~~text~~)
  text = text.replace(/~~([^~]+)~~/g, '$1');
  
  // Convert markdown links [text](url) to just text
  text = text.replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1');
  
  // Convert markdown images ![alt](url) to alt text
  text = text.replace(/!\[([^\]]*)\]\([^\)]+\)/g, '$1');
  
  // Clean up extra whitespace
  text = text.replace(/\n{3,}/g, '\n\n');
  
  return text.trim();
}

/**
 * Extract content from an LLM response choice.
 * Handles various response formats including Gemini's reasoning field.
 * @param {Object} choice - The choice object from the LLM response
 * @returns {string|null} - The extracted content, or null if not found
 */
function extractContentFromChoice(choice) {
  if (!choice) return null;
  
  // Try message.content first (standard OpenAI format)
  if (choice.message?.content) {
    return choice.message.content.trim();
  }
  
  // Try message.reasoning (Gemini-specific, used when content is empty)
  if (choice.message?.reasoning) {
    return choice.message.reasoning.trim();
  }
  
  // Try message.text
  if (choice.message?.text) {
    return choice.message.text.trim();
  }
  
  // Try direct content/reasoning/text on choice
  if (choice.content) {
    return choice.content.trim();
  }
  if (choice.reasoning) {
    return choice.reasoning.trim();
  }
  if (choice.text) {
    return choice.text.trim();
  }
  
  // Try delta format (streaming)
  if (choice.delta) {
    if (choice.delta.content) return choice.delta.content.trim();
    if (choice.delta.reasoning) return choice.delta.reasoning.trim();
    if (choice.delta.text) return choice.delta.text.trim();
  }
  
  return null;
}

/**
 * Call an OpenAI-compatible chat completion endpoint.
 * This covers OpenAI, many proxy providers, and compatible services.
 */
async function callOpenAICompatibleLLM(provider, prompt) {
  const url = buildOpenAICompatibleUrl(provider);
  const headers = {
    "Content-Type": "application/json"
  };

  // For OpenAI-compatible APIs, we typically use Authorization: Bearer <key>
  if (provider.apiKey) {
    headers["Authorization"] = `Bearer ${provider.apiKey}`;
  }

  const preferredLanguage = await getPreferredLanguage();

  let languageInstruction = "";
  if (preferredLanguage === "zh-CN") {
    languageInstruction =
      " Always answer in Chinese (Simplified), using concise but natural language.";
  } else if (preferredLanguage === "en") {
    languageInstruction =
      " Always answer in English, using concise but clear language.";
  }

  const body = {
    model: provider.model || "gpt-4.1-mini",
    messages: [
      {
        role: "system",
        content:
          "You are PageSage AI, a helpful assistant embedded in a browser extension. " +
          "You receive the main content of a web page plus a user instruction. " +
          "IMPORTANT: Respond in plain text format only. Do NOT use markdown formatting (no **bold**, no *italic*, no # headers, no code blocks, no lists with - or *). " +
          "Use simple line breaks and plain text. For lists, use numbered items (1., 2., 3.) or simple line breaks. " +
          "Be concise, clear, and never fabricate unseen content." +
          languageInstruction
      },
      {
        role: "user",
        content: prompt
      }
    ]
  };

  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`LLM request failed (${response.status}): ${text}`);
  }

  const data = await response.json();
  const choice = data.choices && data.choices[0];
  const content = extractContentFromChoice(choice);
  if (!content) {
    throw new Error("Unexpected LLM response format.");
  }

  // Strip markdown formatting for better readability in plain text display
  return stripMarkdown(content);
}

/**
 * Call ElevenLabs TTS API to generate audio from text.
 */
async function callElevenLabsTTS(provider, text) {
  const voiceId = provider.voiceId || "";
  if (!voiceId) {
    throw new Error("Voice ID is required for ElevenLabs TTS.");
  }
  
  const apiKey = provider.apiKey || "";
  if (!apiKey) {
    throw new Error("API key is required for ElevenLabs TTS.");
  }

  const url = `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`;
  
  const headers = {
    "xi-api-key": apiKey,
    "Content-Type": "application/json"
  };

  const body = {
    text: text,
    model_id: provider.model || "eleven_multilingual_v2",
    voice_settings: {
      stability: provider.stability !== undefined ? provider.stability : 0.5,
      similarity_boost: 0.75,
      style: 0.0,
      use_speaker_boost: true
    }
  };

  // Add speed if provided
  if (provider.speed !== undefined) {
    body.voice_settings.speed = Math.max(0.25, Math.min(4.0, provider.speed));
  }

  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`ElevenLabs TTS request failed (${response.status}): ${text}`);
  }

  // Get audio blob
  const audioBlob = await response.blob();
  
  // Convert blob to data URL for easy playback
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(audioBlob);
  });
}

/**
 * Call TTS provider API based on provider type.
 */
async function callTTSProvider(provider, text) {
  if (!provider) {
    throw new Error("No TTS provider configured.");
  }

  if (provider.type === "elevenlabs") {
    return await callElevenLabsTTS(provider, text);
  } else {
    throw new Error(`Unsupported TTS provider type: ${provider.type}`);
  }
}

/**
 * Handle messages from content scripts.
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "PAGE_SAGE_CALL_LLM") {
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

    // Indicate we will respond asynchronously.
    return true;
  }

  if (message?.type === "PAGE_SAGE_GET_PROVIDERS") {
    (async () => {
      const { providers, activeId, presetProviderId, preferredLanguage, includeDomains, excludeDomains, userPersona, panelPosition, quickSummaryPrompt } = await getProviders();
      sendResponse({ ok: true, providers, activeId, presetProviderId, preferredLanguage, includeDomains, excludeDomains, userPersona, panelPosition, quickSummaryPrompt });
    })();
    return true;
  }

  if (message?.type === "PAGE_SAGE_SAVE_PROVIDERS") {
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

  if (message?.type === "PAGE_SAGE_GET_USER_PERSONA") {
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

  if (message?.type === "PAGE_SAGE_SAVE_USER_PERSONA") {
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

  if (message?.type === "PAGE_SAGE_GET_QUICK_SUMMARY_PROMPT") {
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

  if (message?.type === "PAGE_SAGE_SAVE_QUICK_SUMMARY_PROMPT") {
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

  if (message?.type === "PAGE_SAGE_GENERATE_PRESETS") {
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

  if (message?.type === "PAGE_SAGE_CALL_LLM_CHAT") {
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

        const preferredLanguage = await getPreferredLanguage();
        let languageInstruction = "";
        if (preferredLanguage === "zh-CN") {
          languageInstruction = " Always answer in Chinese (Simplified), using concise but natural language.";
        } else if (preferredLanguage === "en") {
          languageInstruction = " Always answer in English, using concise but clear language.";
        }

        // Build system prompt
        const systemContent = 
          "You are PageSage AI, a helpful assistant embedded in a browser extension. " +
          "You are having a conversation with the user about the content of a web page. " +
          "The page content is provided below for context. " +
          "IMPORTANT: Respond in plain text format only. Do NOT use markdown formatting (no **bold**, no *italic*, no # headers, no code blocks, no lists with - or *). " +
          "Use simple line breaks and plain text. For lists, use numbered items (1., 2., 3.) or simple line breaks. " +
          "Be concise, clear, and never fabricate unseen content." +
          languageInstruction +
          "\n\nPage content:\n" + (pageContent || "");

        // Build messages array with system prompt and conversation history
        const messages = [
          {
            role: "system",
            content: systemContent
          },
          ...conversationHistory.map(msg => ({
            role: msg.role === "assistant" ? "assistant" : "user",
            content: msg.content
          }))
        ];

        let answer;

        if (provider.type === "openai-compatible") {
          const url = buildOpenAICompatibleUrl(provider);
          const headers = {
            "Content-Type": "application/json"
          };

          if (provider.apiKey) {
            headers["Authorization"] = `Bearer ${provider.apiKey}`;
          }

          const body = {
            model: provider.model || "gpt-4.1-mini",
            messages: messages
          };

          const response = await fetch(url, {
            method: "POST",
            headers,
            body: JSON.stringify(body)
          });

          if (!response.ok) {
            const text = await response.text();
            throw new Error(`LLM request failed (${response.status}): ${text}`);
          }

          const data = await response.json();
          const choice = data.choices && data.choices[0];
          const rawAnswer = extractContentFromChoice(choice);
          if (!rawAnswer) {
            throw new Error("Unexpected LLM response format.");
          }
          // Strip markdown formatting for better readability in plain text display
          answer = stripMarkdown(rawAnswer);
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

  if (message?.type === "PAGE_SAGE_GET_CHAT_HISTORY") {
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

  if (message?.type === "PAGE_SAGE_SAVE_CHAT_HISTORY") {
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

  if (message?.type === "PAGE_SAGE_SAVE_SUMMARY") {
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

  if (message?.type === "PAGE_SAGE_CLEAR_CHAT_HISTORY") {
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

  if (message?.type === "PAGE_SAGE_GET_ALL_HISTORIES") {
    (async () => {
      try {
        chrome.storage.local.get([STORAGE_KEYS.CHAT_HISTORIES, STORAGE_KEYS.HISTORY_TAGS], (result) => {
          const histories = result[STORAGE_KEYS.CHAT_HISTORIES] || {};
          const allMetadata = result[STORAGE_KEYS.HISTORY_TAGS] || {};
          
          // Get all URLs from both chat histories and metadata (to include summaries without chat)
          const allUrls = new Set([
            ...Object.keys(histories),
            ...Object.keys(allMetadata)
          ]);
          
          const historyList = Array.from(allUrls).map((url) => {
            const conversationHistory = histories[url] || [];
            const metadata = allMetadata[url] || {};
            return {
              url,
              conversationHistory,
              domain: metadata.domain || extractDomain(url),
              lastModified: metadata.lastModified || Date.now(),
              messageCount: conversationHistory.length,
              tags: metadata.tags || { ai: [], manual: [] },
              summary: metadata.summary || ""
            };
          });
          
          sendResponse({ ok: true, histories: historyList });
        });
      } catch (err) {
        console.error("Get all histories error:", err);
        sendResponse({ ok: false, error: err?.message || String(err) });
      }
    })();
    return true;
  }

  if (message?.type === "PAGE_SAGE_GENERATE_TAGS") {
    (async () => {
      try {
        const { url, conversationHistory } = message.payload || {};
        if (!url || !conversationHistory || !Array.isArray(conversationHistory)) {
          sendResponse({ ok: false, error: "Missing URL or conversation history." });
          return;
        }

        const provider = await getActiveProvider();
        if (!provider) {
          sendResponse({ ok: false, error: "No provider configured." });
          return;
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
              
              // Get summary for current history
              if (normalizedHistoryUrl === normalizedUrl) {
                currentSummary = metadata.summary || "";
                continue;
              }
              
              // Collect tags from other histories
              const tags = metadata.tags || { ai: [], manual: [] };
              [...(tags.ai || []), ...(tags.manual || [])].forEach(tag => tagSet.add(tag));
            }
            resolve({ allExistingTags: tagSet, summary: currentSummary });
          });
        });

        // Build conversation summary for tag generation
        const conversationText = conversationHistory
          .map(msg => `${msg.role === "user" ? "User" : "Assistant"}: ${msg.content}`)
          .join("\n\n");
        
        // Include summary if available
        const summaryText = summary ? `\n\nSummary: ${summary}` : "";

        const preferredLanguage = await getPreferredLanguage();
        let languageInstruction = "";
        if (preferredLanguage === "zh-CN") {
          languageInstruction = " Always respond in Chinese (Simplified).";
        }

        // Build context about existing tags
        const existingTagsList = Array.from(allExistingTags).slice(0, 50); // Limit to avoid token overflow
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

          // Parse tags
          const tags = tagsText
            .split(",")
            .map(tag => tag.trim().toLowerCase())
            .filter(tag => tag.length > 0)
            .slice(0, 5); // Limit to 5 tags

          sendResponse({ ok: true, tags });
        } else {
          throw new Error(`Unsupported provider type: ${provider.type}`);
        }
      } catch (err) {
        console.error("Generate tags error:", err);
        sendResponse({ ok: false, error: err?.message || String(err) });
      }
    })();
    return true;
  }

  if (message?.type === "PAGE_SAGE_UPDATE_TAGS") {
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

  if (message?.type === "PAGE_SAGE_DELETE_HISTORY") {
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

  if (message?.type === "PAGE_SAGE_GET_TTS_PROVIDERS") {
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

  if (message?.type === "PAGE_SAGE_SAVE_TTS_PROVIDERS") {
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

  if (message?.type === "PAGE_SAGE_CALL_TTS") {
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

  if (message?.type === "PAGE_SAGE_REGENERATE_ALL_TAGS") {
    (async () => {
      try {
        const { histories } = message.payload || {};
        if (!histories || !Array.isArray(histories) || histories.length === 0) {
          sendResponse({ ok: false, error: "No histories provided." });
          return;
        }

        const provider = await getActiveProvider();
        if (!provider) {
          sendResponse({ ok: false, error: "No provider configured." });
          return;
        }

        // Estimate token count (rough approximation: 1 token ≈ 4 characters)
        // Conservative context limit: ~8000 tokens for input, ~2000 tokens for output
        // Reserve ~2000 tokens for prompt/system message
        const MAX_CONTEXT_TOKENS = 6000; // Safe limit for input
        const MAX_RESPONSE_TOKENS = 2000; // Limit for response
        const PROMPT_OVERHEAD = 500; // Estimated tokens for prompt

        // Chunk histories based on estimated token count
        const chunks = [];
        let currentChunk = [];
        let currentChunkTokens = PROMPT_OVERHEAD;

        for (const history of histories) {
          const conversationText = history.conversationHistory
            .map(msg => `${msg.role === "user" ? "User" : "Assistant"}: ${msg.content}`)
            .join("\n\n");
          const summaryText = history.summary || "";
          
          // Estimate tokens for this history (rough: 4 chars per token)
          // Include summary in token estimation
          const totalTextLength = conversationText.length + summaryText.length;
          const estimatedTokens = Math.ceil(totalTextLength / 4) + 100; // +100 for URL and metadata
          
          // If adding this history would exceed the limit, start a new chunk
          if (currentChunkTokens + estimatedTokens > MAX_CONTEXT_TOKENS && currentChunk.length > 0) {
            chunks.push([...currentChunk]);
            currentChunk = [];
            currentChunkTokens = PROMPT_OVERHEAD;
          }
          
          currentChunk.push(history);
          currentChunkTokens += estimatedTokens;
        }
        
        // Add the last chunk if it has items
        if (currentChunk.length > 0) {
          chunks.push(currentChunk);
        }

        const preferredLanguage = await getPreferredLanguage();
        let languageInstruction = "";
        if (preferredLanguage === "zh-CN") {
          languageInstruction = " Always respond in Chinese (Simplified).";
        }

        // Process each chunk
        const tagResults = new Map(); // url -> tags array
        const chunkErrors = [];
        
        for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex++) {
          const chunk = chunks[chunkIndex];
          
          try {
            // Build prompt for this chunk - create index to URL mapping
            const indexToUrl = [];
            const historiesData = chunk.map((h, idx) => {
              indexToUrl[idx] = h.url; // Map index to URL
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

          // Call LLM for this chunk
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

            // Parse JSON response
            let tagsJson;
            try {
              // Remove markdown code blocks if present
              const cleanedText = tagsText.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
              tagsJson = JSON.parse(cleanedText);
            } catch (e) {
              // Try to extract JSON from text
              const jsonMatch = tagsText.match(/\{[\s\S]*\}/);
              if (jsonMatch) {
                tagsJson = JSON.parse(jsonMatch[0]);
              } else {
                throw new Error(`Could not parse tags JSON from chunk ${chunkIndex + 1}.`);
              }
            }

            // Store results - handle different response formats
            if (Array.isArray(tagsJson)) {
              // Array format: [["tag1", "tag2"], ["tag3", "tag4"], ...]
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
              // Object format - try numeric keys first, then URL keys
              for (const [key, tags] of Object.entries(tagsJson)) {
                if (Array.isArray(tags)) {
                  const normalizedTags = tags
                    .map(tag => String(tag).trim().toLowerCase())
                    .filter(tag => tag.length > 0)
                    .slice(0, 5);
                  
                  // Try numeric key (1-based index)
                  const numKey = parseInt(key);
                  if (!isNaN(numKey) && numKey >= 1 && numKey <= indexToUrl.length) {
                    tagResults.set(indexToUrl[numKey - 1], normalizedTags);
                  } else {
                    // Try URL key - match against chunk URLs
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
            // Continue with next chunk
          }
        }
        
        if (chunkErrors.length > 0 && tagResults.size === 0) {
          // If all chunks failed, throw error
          throw new Error(`Failed to process all chunks. Errors: ${chunkErrors.map(e => `Chunk ${e.chunkIndex}: ${e.error}`).join("; ")}`);
        }

        // Update tags for all histories
        let processedCount = 0;
        for (const history of histories) {
          const newTags = tagResults.get(history.url);
          if (newTags && newTags.length > 0) {
            const normalizedUrl = normalizeUrl(history.url);
            // Preserve manual tags, replace AI tags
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

        sendResponse({ ok: true, processedCount });
      } catch (err) {
        console.error("Regenerate all tags error:", err);
        sendResponse({ ok: false, error: err?.message || String(err) });
      }
    })();
    return true;
  }

  // For all other messages, do nothing.
  return false;
});

/**
 * Handle extension icon click - open options page directly.
 */
chrome.action.onClicked.addListener(() => {
  chrome.runtime.openOptionsPage();
});

// Log when service worker starts
console.log("PageSage: Background service worker started at", new Date().toISOString());

// Verify command is registered
chrome.commands.getAll((commands) => {
  console.log("PageSage: Registered commands:", JSON.stringify(commands, null, 2));
  const toggleCommand = commands.find(cmd => cmd.name === "toggle-pagesage");
  if (toggleCommand) {
    console.log("PageSage: toggle-pagesage command found with shortcut:", toggleCommand.shortcut);
  } else {
    console.error("PageSage: toggle-pagesage command NOT FOUND!");
  }
});

/**
 * Handle keyboard shortcut command - toggle PageSage overlay.
 * This listener must be registered at the top level of the service worker.
 */
chrome.commands.onCommand.addListener(async (command) => {
  console.log("=== PageSage: Keyboard shortcut triggered ===");
  console.log("PageSage: Command received:", command);
  console.log("PageSage: Timestamp:", new Date().toISOString());
  
  if (command === "toggle-pagesage") {
    console.log("PageSage: Processing toggle-pagesage command");
    try {
      // Get the active tab
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || !tab.id) {
        console.error("PageSage: No active tab found");
        return;
      }
      
      console.log("PageSage: Active tab found - ID:", tab.id, "URL:", tab.url);

      // Check if the tab URL is injectable (not chrome://, chrome-extension://, etc.)
      const url = tab.url || "";
      if (!url.startsWith("http://") && !url.startsWith("https://")) {
        console.log("PageSage cannot be injected into this page type:", url);
        return;
      }

      // Check if content script is already injected by trying to send a message
      try {
        const response = await chrome.tabs.sendMessage(tab.id, {
          type: "PAGE_SAGE_GET_OVERLAY_STATE"
        });
        
        // If we get a response, content script is already injected
        if (response?.ok !== undefined) {
          console.log("Content script already injected, toggling overlay");
          // Toggle overlay visibility
          await chrome.tabs.sendMessage(tab.id, {
            type: "PAGE_SAGE_TOGGLE_OVERLAY"
          });
          return;
        }
      } catch (err) {
        // Content script not injected yet, continue to inject it
        console.log("Content script not found, will inject:", err.message);
      }

      // Inject content script
      try {
        console.log("Injecting content script into tab:", tab.id);
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ["contentScript.js"]
        });
        console.log("Content script injected successfully");

        // Wait for content script to be ready and retry sending message
        // The content script needs time to set up its message listener and DOM to be ready
        let retries = 10;
        const tryShowOverlay = async () => {
          try {
            console.log(`Attempting to show overlay (${11 - retries}/10)`);
            const response = await chrome.tabs.sendMessage(tab.id, {
              type: "PAGE_SAGE_SHOW_OVERLAY"
            });
            if (response?.ok) {
              console.log("Overlay shown successfully");
            } else {
              console.error("Overlay show failed:", response?.error);
            }
          } catch (err) {
            retries--;
            if (retries > 0) {
              // Retry after a short delay
              console.log(`Retrying in 150ms... (${retries} retries left)`);
              setTimeout(tryShowOverlay, 150);
            } else {
              console.error("Error showing overlay after injection:", err);
            }
          }
        };
        
        // Start trying after a short initial delay to let script initialize
        setTimeout(tryShowOverlay, 200);
      } catch (err) {
        console.error("Error injecting content script:", err);
      }
    } catch (err) {
      console.error("PageSage: Error handling keyboard shortcut:", err);
      console.error("PageSage: Error stack:", err.stack);
    }
  } else {
    console.log("PageSage: Unknown command received:", command);
  }
});

// Log that listener is set up
console.log("PageSage: Command listener registered");


