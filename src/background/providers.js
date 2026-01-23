// PageSage AI Reader - Provider Management
// Handles LLM and TTS provider configuration and retrieval

import { STORAGE_KEYS } from '../utils/storage-keys.js';

/**
 * Get all configured providers and language preference.
 * Providers are objects: { id, name, type, apiBaseUrl, apiKey, model }
 */
export async function getProviders() {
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
export async function saveProviders(providers, activeId, preferredLanguage, includeDomains, excludeDomains, panelPosition) {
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
export async function getActiveProvider() {
  const { providers, activeId } = await getProviders();
  if (!providers.length) return null;
  if (!activeId) return providers[0];
  return providers.find((p) => p.id === activeId) || providers[0];
}

/**
 * Get the preset provider, if any. Falls back to active provider if not set.
 */
export async function getPresetProvider() {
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
export async function getPreferredLanguage() {
  const { preferredLanguage } = await getProviders();
  return preferredLanguage || "en";
}

/**
 * Get user persona/preferences.
 */
export async function getUserPersona() {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.USER_PERSONA], (result) => {
      resolve(result[STORAGE_KEYS.USER_PERSONA] || "");
    });
  });
}

/**
 * Save user persona/preferences.
 */
export async function saveUserPersona(persona) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEYS.USER_PERSONA]: persona || "" }, () => resolve());
  });
}

/**
 * Get Quick Summary prompt.
 */
export async function getQuickSummaryPrompt() {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.QUICK_SUMMARY_PROMPT], (result) => {
      resolve(result[STORAGE_KEYS.QUICK_SUMMARY_PROMPT] || "");
    });
  });
}

/**
 * Save Quick Summary prompt.
 */
export async function saveQuickSummaryPrompt(prompt) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEYS.QUICK_SUMMARY_PROMPT]: prompt || "" }, () => resolve());
  });
}

/**
 * Save preset provider ID.
 */
export async function savePresetProvider(presetProviderId) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEYS.PRESET_PROVIDER_ID]: presetProviderId || null }, () => resolve());
  });
}

/**
 * Get all configured TTS providers and active provider ID.
 * TTS providers are objects: { id, name, type, apiBaseUrl, apiKey, voiceId, model, speed, stability }
 */
export async function getTTSProviders() {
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
export async function saveTTSProviders(providers, activeId) {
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
export async function getActiveTTSProvider() {
  const { providers, activeId } = await getTTSProviders();
  if (!providers.length) return null;
  if (!activeId) return providers[0];
  return providers.find((p) => p.id === activeId) || providers[0];
}
