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
  USER_PERSONA: "pagesage_user_persona"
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
        STORAGE_KEYS.USER_PERSONA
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
        resolve({ providers, activeId, presetProviderId, preferredLanguage, includeDomains, excludeDomains, userPersona });
      }
    );
  });
}

/**
 * Save providers and (optionally) active provider id and preferred language.
 */
async function saveProviders(providers, activeId, preferredLanguage, includeDomains, excludeDomains) {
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
 * Save preset provider ID.
 */
async function savePresetProvider(presetProviderId) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEYS.PRESET_PROVIDER_ID]: presetProviderId || null }, () => resolve());
  });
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
      } else {
        // Remove empty histories
        delete histories[normalizedUrl];
        if (url !== normalizedUrl) {
          delete histories[url];
        }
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
    chrome.storage.local.get([STORAGE_KEYS.CHAT_HISTORIES], (result) => {
      const histories = result[STORAGE_KEYS.CHAT_HISTORIES] || {};
      const normalizedUrl = normalizeUrl(url);
      delete histories[normalizedUrl];
      if (url !== normalizedUrl) {
        delete histories[url];
      }
      chrome.storage.local.set({ [STORAGE_KEYS.CHAT_HISTORIES]: histories }, () => resolve());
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
          "Be concise, avoid markdown unless explicitly requested, and never fabricate unseen content." +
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

  return content;
}

/**
 * Handle messages from popup or content scripts.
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
          "Answer clearly and directly, focusing only on what is supported by the provided content.";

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
      const { providers, activeId, presetProviderId, preferredLanguage, includeDomains, excludeDomains, userPersona } = await getProviders();
      sendResponse({ ok: true, providers, activeId, presetProviderId, preferredLanguage, includeDomains, excludeDomains, userPersona });
    })();
    return true;
  }

  if (message?.type === "PAGE_SAGE_SAVE_PROVIDERS") {
    (async () => {
      const { providers, activeId, presetProviderId, preferredLanguage, includeDomains, excludeDomains, userPersona } = message.payload || {};
      await saveProviders(
        providers || [],
        activeId || null,
        preferredLanguage || "en",
        includeDomains || [],
        excludeDomains || []
      );
      if (presetProviderId !== undefined) {
        await savePresetProvider(presetProviderId);
      }
      if (userPersona !== undefined) {
        await saveUserPersona(userPersona || "");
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
          "Be concise, avoid markdown unless explicitly requested, and never fabricate unseen content." +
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
          answer = extractContentFromChoice(choice);
          if (!answer) {
            throw new Error("Unexpected LLM response format.");
          }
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
        sendResponse({ ok: true, history });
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

  if (message?.type === "PAGE_SAGE_AGENT_PLAN") {
    (async () => {
      try {
        const provider = await getActiveProvider();
        if (!provider) {
          sendResponse({
            ok: false,
            error: "No provider configured."
          });
          return;
        }

        const { goal, pageStructure, previousActions = [] } = message.payload || {};
        
        const preferredLanguage = await getPreferredLanguage();
        let languageInstruction = "";
        if (preferredLanguage === "zh-CN") {
          languageInstruction = " Always respond in Chinese (Simplified).";
        }

        const actionHistoryText = previousActions && previousActions.length > 0
          ? "\n\nPrevious actions taken:\n" + previousActions.map((a, i) => 
              `${i + 1}. ${a.type}: ${a.description || a.text || a.selector} ${a.success ? "✓" : "✗"}`
            ).join("\n")
          : "";

        const prompt = `You are an AI agent that can interact with web pages. Your goal is: "${goal}"

Current page structure:
- URL: ${pageStructure.url}
- Title: ${pageStructure.title}
- Buttons found: ${pageStructure.buttons.length}
- Links found: ${pageStructure.links.length}
- Input fields found: ${pageStructure.inputs.length}
- Page text preview: ${pageStructure.text.substring(0, 500)}${actionHistoryText}

Based on the goal and current page state, decide the next action to take. Respond with a JSON object in this exact format:
{
  "type": "click" | "type" | "scroll" | "wait" | "search" | "stop",
  "description": "Brief description of what you're doing",
  "selector": "CSS selector (if applicable)",
  "elementId": "element ID (if applicable)",
  "text": "text content to match (if applicable)",
  "value": "value to type (for type action)",
  "query": "search query (for search action)",
  "direction": "up" | "down" (for scroll action),
  "duration": milliseconds (for wait action),
  "hint": "hint for finding element (if applicable)"
}

If the goal appears to be achieved, set type to "stop". Be specific and actionable.${languageInstruction}`;

        const url = buildOpenAICompatibleUrl(provider);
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
              content: "You are a web automation agent. Always respond with valid JSON only, no additional text."
            },
            {
              role: "user",
              content: prompt
            }
          ],
          temperature: 0.3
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
        
        // Extract JSON from response (handle cases where LLM adds markdown or extra text)
        let action = null;
        try {
          // Try to find JSON object in the response
          const jsonMatch = content.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            action = JSON.parse(jsonMatch[0]);
          } else {
            // Try parsing the whole content
            action = JSON.parse(content);
          }
        } catch (parseError) {
          console.error("JSON parse error:", parseError, "Content:", content);
          // Try to extract just the JSON part more carefully
          const jsonStart = content.indexOf("{");
          const jsonEnd = content.lastIndexOf("}");
          if (jsonStart >= 0 && jsonEnd > jsonStart) {
            try {
              action = JSON.parse(content.substring(jsonStart, jsonEnd + 1));
            } catch (e) {
              throw new Error(`Failed to parse action JSON: ${parseError.message}. Content: ${content.substring(0, 200)}`);
            }
          } else {
            throw new Error(`No valid JSON found in response: ${content.substring(0, 200)}`);
          }
        }

        // Validate action has required type field
        if (!action || !action.type) {
          throw new Error(`Invalid action object: missing type field. Got: ${JSON.stringify(action)}`);
        }

        sendResponse({ ok: true, action });
      } catch (err) {
        console.error("PageSage agent plan error:", err);
        sendResponse({
          ok: false,
          error: err?.message || String(err)
        });
      }
    })();
    return true;
  }

  if (message?.type === "PAGE_SAGE_AGENT_CHECK") {
    (async () => {
      try {
        const provider = await getActiveProvider();
        if (!provider) {
          sendResponse({ ok: true, achieved: false });
          return;
        }

        const { goal, pageStructure } = message.payload || {};
        
        const preferredLanguage = await getPreferredLanguage();
        let languageInstruction = "";
        if (preferredLanguage === "zh-CN") {
          languageInstruction = " Always respond in Chinese (Simplified).";
        }

        const prompt = `Check if the following goal has been achieved on this web page:

Goal: "${goal}"

Current page state:
- URL: ${pageStructure.url}
- Title: ${pageStructure.title}
- Visible buttons: ${pageStructure.buttons.filter(b => b.visible).length}
- Page text: ${pageStructure.text.substring(0, 1000)}

Respond with ONLY a JSON object:
{
  "achieved": true or false,
  "reason": "brief explanation"
}${languageInstruction}`;

        const url = buildOpenAICompatibleUrl(provider);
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
              content: "You are a goal-checking agent. Always respond with valid JSON only."
            },
            {
              role: "user",
              content: prompt
            }
          ],
          temperature: 0.2
        };

        const response = await fetch(url, {
          method: "POST",
          headers,
          body: JSON.stringify(body)
        });

        if (!response.ok) {
          sendResponse({ ok: true, achieved: false });
          return;
        }

        const data = await response.json();
        const choice = data.choices && data.choices[0];
        const content = extractContentFromChoice(choice);
        if (!content) {
          sendResponse({ ok: true, achieved: false });
          return;
        }
        const jsonMatch = content.match(/\{[\s\S]*\}/);
        const result = jsonMatch ? JSON.parse(jsonMatch[0]) : JSON.parse(content);

        sendResponse({ ok: true, achieved: result.achieved === true });
      } catch (err) {
        console.error("PageSage agent check error:", err);
        sendResponse({ ok: true, achieved: false });
      }
    })();
    return true;
  }

  // For all other messages, do nothing.
  return false;
});


