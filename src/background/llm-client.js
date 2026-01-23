// PageSage AI Reader - LLM Client
// Handles LLM API calls and response processing

import { getPresetProvider, getActiveProvider, getPreferredLanguage } from './providers.js';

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
export function extractContentFromChoice(choice) {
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
export async function callOpenAICompatibleLLM(provider, prompt) {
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
 * Generate AI-powered presets based on page content and user persona.
 */
export async function generatePresets(pageContent, userPersona) {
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
 * Call LLM with conversation history (chat mode).
 */
export async function callLLMChat(provider, conversationHistory, pageContent) {
  const url = buildOpenAICompatibleUrl(provider);
  const headers = {
    "Content-Type": "application/json"
  };

  if (provider.apiKey) {
    headers["Authorization"] = `Bearer ${provider.apiKey}`;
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
  return stripMarkdown(rawAnswer);
}
