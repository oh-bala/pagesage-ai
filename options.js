// PageSage AI Reader - options page logic

const providersListEl = document.getElementById("providersList");
const addProviderButton = document.getElementById("addProvider");
const statusEl = document.getElementById("optionsStatus");
const preferredLanguageEl = document.getElementById("preferredLanguage");
const includeDomainsEl = document.getElementById("includeDomains");
const excludeDomainsEl = document.getElementById("excludeDomains");
const userPersonaEl = document.getElementById("userPersona");
const presetProviderEl = document.getElementById("presetProvider");
const panelPositionEl = document.getElementById("panelPosition");
const quickSummaryPromptEl = document.getElementById("quickSummaryPrompt");

// Keyboard shortcut elements
const shortcutKeyEl = document.getElementById("shortcutKey");
const configureShortcutBtn = document.getElementById("configureShortcut");

// TTS provider elements
const ttsProvidersListEl = document.getElementById("ttsProvidersList");
const addTTSProviderButton = document.getElementById("addTTSProvider");
const ttsFormEl = document.getElementById("ttsProviderForm");
const ttsIdEl = document.getElementById("ttsProviderId");
const ttsNameEl = document.getElementById("ttsProviderName");
const ttsTypeEl = document.getElementById("ttsProviderType");
const ttsBaseUrlEl = document.getElementById("ttsProviderBaseUrl");
const ttsApiKeyEl = document.getElementById("ttsProviderApiKey");
const ttsVoiceIdEl = document.getElementById("ttsProviderVoiceId");
const ttsModelEl = document.getElementById("ttsProviderModel");
const ttsSpeedEl = document.getElementById("ttsProviderSpeed");
const ttsStabilityEl = document.getElementById("ttsProviderStability");
const ttsActiveEl = document.getElementById("ttsProviderActive");
const deleteTTSButton = document.getElementById("deleteTTSProvider");

const formEl = document.getElementById("providerForm");
const idEl = document.getElementById("providerId");
const nameEl = document.getElementById("providerName");
const typeEl = document.getElementById("providerType");
const baseUrlEl = document.getElementById("providerBaseUrl");
const apiKeyEl = document.getElementById("providerApiKey");
const modelEl = document.getElementById("providerModel");
const activeEl = document.getElementById("providerActive");
const deleteButton = document.getElementById("deleteProvider");

let providers = [];
let activeProviderId = null;
let presetProviderId = null;
let preferredLanguage = "en";
let includeDomains = [];
let excludeDomains = [];
let userPersona = "";
let panelPosition = "top-right";
let quickSummaryPrompt = "";

// TTS provider state
let ttsProviders = [];
let activeTTSProviderId = null;

function setStatus(text, type = "info") {
  statusEl.textContent = text || "";
  statusEl.dataset.type = type;
}

function generateId() {
  return `prov_${Math.random().toString(36).slice(2, 10)}`;
}

function renderProvidersList() {
  if (!providersListEl) return;
  
  // Store current selection
  const currentValue = providersListEl.value;
  
  // Clear existing options except the first placeholder
  providersListEl.innerHTML = '<option value="">-- Select a provider --</option>';

  if (!providers.length) {
    // Still update preset provider dropdown (will show only "Use default model")
    renderPresetProviderOptions();
    return;
  }

  for (const provider of providers) {
    const option = document.createElement("option");
    option.value = provider.id;
    let displayText = provider.name || "(unnamed provider)";
    if (provider.id === activeProviderId) {
      displayText += " [default]";
    }
    option.textContent = displayText;
    providersListEl.appendChild(option);
  }
  
  // Restore selection if it still exists
  if (currentValue && providers.find(p => p.id === currentValue)) {
    providersListEl.value = currentValue;
  } else {
    providersListEl.value = "";
  }
  
  // Update preset provider dropdown when providers list changes
  renderPresetProviderOptions();
}

function renderPresetProviderOptions() {
  if (!presetProviderEl) return;
  
  // Store current selection
  const currentValue = presetProviderEl.value;
  
  // Clear existing options except the first "Use default model" option
  presetProviderEl.innerHTML = '<option value="">Use default model</option>';
  
  // Add all providers as options
  for (const provider of providers) {
    const option = document.createElement("option");
    option.value = provider.id;
    option.textContent = `${provider.name || "(unnamed provider)"} (${provider.model || "no model"})`;
    if (provider.id === activeProviderId) {
      option.textContent += " [default]";
    }
    presetProviderEl.appendChild(option);
  }
  
  // Restore selection if it still exists
  if (currentValue && providers.find(p => p.id === currentValue)) {
    presetProviderEl.value = currentValue;
  } else if (presetProviderId) {
    presetProviderEl.value = presetProviderId;
  } else {
    presetProviderEl.value = "";
  }
}

async function loadProviders() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { type: "PAGE_SAGE_GET_PROVIDERS" },
      (response) => {
        if (chrome.runtime.lastError) {
          setStatus(chrome.runtime.lastError.message, "error");
          resolve();
          return;
        }
        if (!response?.ok) {
          setStatus(response?.error || "Could not load providers.", "error");
          resolve();
          return;
        }
        providers = response.providers || [];
        activeProviderId = response.activeId || null;
        presetProviderId = response.presetProviderId || null;
        preferredLanguage = response.preferredLanguage || "en";
        includeDomains = response.includeDomains || [];
        excludeDomains = response.excludeDomains || [];
        userPersona = response.userPersona || "";
        panelPosition = response.panelPosition || "top-right";
        quickSummaryPrompt = response.quickSummaryPrompt || "";
        
        if (preferredLanguageEl) {
          preferredLanguageEl.value = preferredLanguage;
        }
        if (includeDomainsEl) {
          includeDomainsEl.value = includeDomains.join("\n");
        }
        if (excludeDomainsEl) {
          excludeDomainsEl.value = excludeDomains.join("\n");
        }
        if (userPersonaEl) {
          userPersonaEl.value = userPersona;
        }
        if (panelPositionEl) {
          panelPositionEl.value = panelPosition;
        }
        if (quickSummaryPromptEl) {
          // If no prompt is saved, use and save the default prompt
          if (!quickSummaryPrompt) {
            quickSummaryPrompt = `Analyze this webpage and provide a concise, valuable summary that helps the user quickly understand what this page is about.

Requirements:
1. Page Type Identification: First, identify what type of page this is (e.g., service description, product introduction, blog post, documentation, tutorial, company page, etc.)

2. Core Information: Based on the page type, extract and present the most relevant information:
   - If it's a service/product page: Identify what the service/product is in one clear sentence, outline the core values and benefits, and identify who the target audience is.
   - If it's a blog/article: Summarize the main topic, key arguments or insights, and the main takeaways.
   - If it's documentation: Explain what is being documented, the main concepts covered, and who would find it useful.
   - For other page types: Adapt the summary to highlight what matters most for that type of content.

3. Format: Write in clear, readable paragraphs. Be concise but informative. Focus on what the user needs to know to understand the page's purpose and value.

Write the summary in plain text format, without markdown formatting or section headers.`;
            // Save the default prompt
            chrome.runtime.sendMessage({
              type: "PAGE_SAGE_SAVE_PROVIDERS",
              payload: { 
                providers, 
                activeId: activeProviderId,
                presetProviderId: presetProviderId || null,
                preferredLanguage,
                includeDomains,
                excludeDomains,
                userPersona,
                panelPosition,
                quickSummaryPrompt
              }
            });
          }
          quickSummaryPromptEl.value = quickSummaryPrompt;
        }
        renderProvidersList();
        resolve();
      }
    );
  });
}

async function saveProviders() {
  // Parse domain filters
  const includeText = includeDomainsEl?.value.trim() || "";
  const excludeText = excludeDomainsEl?.value.trim() || "";
  includeDomains = includeText ? includeText.split("\n").map(d => d.trim()).filter(d => d) : [];
  excludeDomains = excludeText ? excludeText.split("\n").map(d => d.trim()).filter(d => d) : [];
  userPersona = userPersonaEl?.value.trim() || "";
  presetProviderId = presetProviderEl?.value || null;
  panelPosition = panelPositionEl?.value || "top-right";
  quickSummaryPrompt = quickSummaryPromptEl?.value.trim() || "";
  
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      {
        type: "PAGE_SAGE_SAVE_PROVIDERS",
        payload: { 
          providers, 
          activeId: activeProviderId,
          presetProviderId: presetProviderId || null,
          preferredLanguage,
          includeDomains,
          excludeDomains,
          userPersona,
          panelPosition,
          quickSummaryPrompt
        }
      },
      (response) => {
        if (chrome.runtime.lastError) {
          setStatus(chrome.runtime.lastError.message, "error");
          resolve();
          return;
        }
        if (!response?.ok) {
          setStatus(response?.error || "Could not save providers.", "error");
          resolve();
          return;
        }
        setStatus("Saved.", "success");
        resolve();
      }
    );
  });
}

function clearForm() {
  idEl.value = "";
  nameEl.value = "";
  typeEl.value = "openai-compatible";
  baseUrlEl.value = "https://api.openai.com/v1/chat/completions";
  apiKeyEl.value = "";
  modelEl.value = "gpt-4.1-mini";
  activeEl.checked = false;
  deleteButton.disabled = true;
}

function fillForm(provider) {
  idEl.value = provider.id;
  nameEl.value = provider.name || "";
  typeEl.value = provider.type || "openai-compatible";
  baseUrlEl.value =
    provider.apiBaseUrl || "https://api.openai.com/v1/chat/completions";
  apiKeyEl.value = provider.apiKey || "";
  modelEl.value = provider.model || "gpt-4.1-mini";
  activeEl.checked = provider.id === activeProviderId;
  deleteButton.disabled = false;
}

providersListEl.addEventListener("change", (event) => {
  const id = event.target.value;
  if (!id) {
    clearForm();
    return;
  }
  const provider = providers.find((p) => p.id === id);
  if (!provider) return;
  fillForm(provider);
});

addProviderButton.addEventListener("click", () => {
  clearForm();
  setStatus("");
  if (providersListEl) {
    providersListEl.value = "";
  }
  nameEl.focus();
});

formEl.addEventListener("submit", async (event) => {
  event.preventDefault();

  const id = idEl.value || generateId();
  const provider = {
    id,
    name: nameEl.value.trim() || "Unnamed provider",
    type: typeEl.value || "openai-compatible",
    apiBaseUrl: baseUrlEl.value.trim(),
    apiKey: apiKeyEl.value.trim(),
    model: modelEl.value.trim()
  };

  if (!provider.apiBaseUrl) {
    setStatus("API base URL is required.", "error");
    baseUrlEl.focus();
    return;
  }
  if (!provider.apiKey) {
    setStatus("API key is required.", "error");
    apiKeyEl.focus();
    return;
  }
  if (!provider.model) {
    setStatus("Model name is required.", "error");
    modelEl.focus();
    return;
  }

  const existingIndex = providers.findIndex((p) => p.id === id);
  if (existingIndex >= 0) {
    providers[existingIndex] = provider;
  } else {
    providers.push(provider);
  }

  if (activeEl.checked || !activeProviderId) {
    activeProviderId = id;
  }

  await saveProviders();
  renderProvidersList();
  // Select the saved provider in dropdown
  if (providersListEl) {
    providersListEl.value = provider.id;
  }
  fillForm(provider);
});

presetProviderEl?.addEventListener("change", () => {
  presetProviderId = presetProviderEl.value || null;
  saveProviders();
});

deleteButton.addEventListener("click", async () => {
  const id = idEl.value;
  if (!id) return;

  providers = providers.filter((p) => p.id !== id);
  if (activeProviderId === id) {
    activeProviderId = providers[0]?.id || null;
  }
  if (presetProviderId === id) {
    presetProviderId = null;
    if (presetProviderEl) {
      presetProviderEl.value = "";
    }
  }

  await saveProviders();
  renderProvidersList();
  clearForm();
  if (providersListEl) {
    providersListEl.value = "";
  }
});

preferredLanguageEl?.addEventListener("change", () => {
  preferredLanguage = preferredLanguageEl.value || "en";
  saveProviders();
});

includeDomainsEl?.addEventListener("blur", () => {
  saveProviders();
});

excludeDomainsEl?.addEventListener("blur", () => {
  saveProviders();
});

userPersonaEl?.addEventListener("blur", () => {
  saveProviders();
});

panelPositionEl?.addEventListener("change", () => {
  panelPosition = panelPositionEl.value || "top-right";
  saveProviders();
});

quickSummaryPromptEl?.addEventListener("blur", () => {
  saveProviders();
});

// TTS Provider Management Functions
function generateTTSId() {
  return `tts_${Math.random().toString(36).slice(2, 10)}`;
}

function renderTTSProvidersList() {
  if (!ttsProvidersListEl) return;
  
  const currentValue = ttsProvidersListEl.value;
  ttsProvidersListEl.innerHTML = '<option value="">-- Select a provider --</option>';

  if (!ttsProviders.length) {
    return;
  }

  for (const provider of ttsProviders) {
    const option = document.createElement("option");
    option.value = provider.id;
    let displayText = provider.name || "(unnamed TTS provider)";
    if (provider.id === activeTTSProviderId) {
      displayText += " [default]";
    }
    option.textContent = displayText;
    ttsProvidersListEl.appendChild(option);
  }
  
  if (currentValue && ttsProviders.find(p => p.id === currentValue)) {
    ttsProvidersListEl.value = currentValue;
  } else {
    ttsProvidersListEl.value = "";
  }
}

async function loadTTSProviders() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { type: "PAGE_SAGE_GET_TTS_PROVIDERS" },
      (response) => {
        if (chrome.runtime.lastError) {
          setStatus(chrome.runtime.lastError.message, "error");
          resolve();
          return;
        }
        if (!response?.ok) {
          setStatus(response?.error || "Could not load TTS providers.", "error");
          resolve();
          return;
        }
        ttsProviders = response.providers || [];
        activeTTSProviderId = response.activeId || null;
        renderTTSProvidersList();
        resolve();
      }
    );
  });
}

async function saveTTSProviders() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      {
        type: "PAGE_SAGE_SAVE_TTS_PROVIDERS",
        payload: { 
          providers: ttsProviders, 
          activeId: activeTTSProviderId
        }
      },
      (response) => {
        if (chrome.runtime.lastError) {
          setStatus(chrome.runtime.lastError.message, "error");
          resolve();
          return;
        }
        if (!response?.ok) {
          setStatus(response?.error || "Could not save TTS providers.", "error");
          resolve();
          return;
        }
        setStatus("Saved.", "success");
        resolve();
      }
    );
  });
}

function clearTTSForm() {
  ttsIdEl.value = "";
  ttsNameEl.value = "";
  ttsTypeEl.value = "elevenlabs";
  ttsBaseUrlEl.value = "https://api.elevenlabs.io/v1";
  ttsApiKeyEl.value = "";
  ttsVoiceIdEl.value = "";
  ttsModelEl.value = "";
  ttsSpeedEl.value = "";
  ttsStabilityEl.value = "";
  ttsActiveEl.checked = false;
  deleteTTSButton.disabled = true;
}

function fillTTSForm(provider) {
  ttsIdEl.value = provider.id;
  ttsNameEl.value = provider.name || "";
  ttsTypeEl.value = provider.type || "elevenlabs";
  ttsBaseUrlEl.value = provider.apiBaseUrl || "https://api.elevenlabs.io/v1";
  ttsApiKeyEl.value = provider.apiKey || "";
  ttsVoiceIdEl.value = provider.voiceId || "";
  ttsModelEl.value = provider.model || "";
  ttsSpeedEl.value = provider.speed !== undefined ? provider.speed : "";
  ttsStabilityEl.value = provider.stability !== undefined ? provider.stability : "";
  ttsActiveEl.checked = provider.id === activeTTSProviderId;
  deleteTTSButton.disabled = false;
}

// TTS Provider Event Handlers
if (ttsProvidersListEl) {
  ttsProvidersListEl.addEventListener("change", (event) => {
    const id = event.target.value;
    if (!id) {
      clearTTSForm();
      return;
    }
    const provider = ttsProviders.find((p) => p.id === id);
    if (!provider) return;
    fillTTSForm(provider);
  });
}

if (addTTSProviderButton) {
  addTTSProviderButton.addEventListener("click", () => {
    clearTTSForm();
    setStatus("");
    if (ttsProvidersListEl) {
      ttsProvidersListEl.value = "";
    }
    ttsNameEl.focus();
  });
}

if (ttsFormEl) {
  ttsFormEl.addEventListener("submit", async (event) => {
    event.preventDefault();

    const id = ttsIdEl.value || generateTTSId();
    const provider = {
      id,
      name: ttsNameEl.value.trim() || "Unnamed TTS provider",
      type: ttsTypeEl.value || "elevenlabs",
      apiBaseUrl: ttsBaseUrlEl.value.trim() || "https://api.elevenlabs.io/v1",
      apiKey: ttsApiKeyEl.value.trim(),
      voiceId: ttsVoiceIdEl.value.trim(),
      model: ttsModelEl.value.trim() || undefined,
      speed: ttsSpeedEl.value ? parseFloat(ttsSpeedEl.value) : undefined,
      stability: ttsStabilityEl.value ? parseFloat(ttsStabilityEl.value) : undefined
    };

    if (!provider.apiKey) {
      setStatus("API key is required.", "error");
      ttsApiKeyEl.focus();
      return;
    }
    if (!provider.voiceId) {
      setStatus("Voice ID is required.", "error");
      ttsVoiceIdEl.focus();
      return;
    }

    const existingIndex = ttsProviders.findIndex((p) => p.id === id);
    if (existingIndex >= 0) {
      ttsProviders[existingIndex] = provider;
    } else {
      ttsProviders.push(provider);
    }

    if (ttsActiveEl.checked || !activeTTSProviderId) {
      activeTTSProviderId = id;
    }

    await saveTTSProviders();
    renderTTSProvidersList();
    if (ttsProvidersListEl) {
      ttsProvidersListEl.value = provider.id;
    }
    fillTTSForm(provider);
  });
}

if (deleteTTSButton) {
  deleteTTSButton.addEventListener("click", async () => {
    const id = ttsIdEl.value;
    if (!id) return;

    ttsProviders = ttsProviders.filter((p) => p.id !== id);
    if (activeTTSProviderId === id) {
      activeTTSProviderId = ttsProviders[0]?.id || null;
    }

    await saveTTSProviders();
    renderTTSProvidersList();
    clearTTSForm();
    if (ttsProvidersListEl) {
      ttsProvidersListEl.value = "";
    }
  });
}

// Keyboard shortcut functions
function formatShortcut(shortcut) {
  if (!shortcut) return "Not set";
  
  // Format the shortcut for display
  // Replace + with + for better readability
  return shortcut
    .replace(/\+/g, " + ")
    .replace(/\s+/g, " ")
    .trim();
}

async function loadShortcut() {
  try {
    const commands = await chrome.commands.getAll();
    const toggleCommand = commands.find(cmd => cmd.name === "toggle-pagesage");
    
    if (shortcutKeyEl) {
      if (toggleCommand && toggleCommand.shortcut) {
        shortcutKeyEl.textContent = formatShortcut(toggleCommand.shortcut);
      } else {
        shortcutKeyEl.textContent = "Not set";
      }
    }
  } catch (err) {
    console.error("Error loading shortcut:", err);
    if (shortcutKeyEl) {
      shortcutKeyEl.textContent = "Error loading";
    }
  }
}

if (configureShortcutBtn) {
  configureShortcutBtn.addEventListener("click", async () => {
    try {
      // Try to open Chrome's keyboard shortcuts page
      // Note: chrome:// URLs might not work in all contexts, so we'll try and handle errors
      await chrome.tabs.create({
        url: "chrome://extensions/shortcuts"
      });
      
      // Show helpful message
      setStatus("Opened keyboard shortcuts page. Find 'Toggle PageSage AI Reader' and click to set your shortcut.", "info");
      
      // Refresh shortcut display after a delay (user might change it)
      setTimeout(() => {
        loadShortcut();
      }, 2000);
    } catch (err) {
      console.error("Error opening shortcuts page:", err);
      // Fallback: show instructions
      setStatus("Please go to chrome://extensions/shortcuts manually to configure the shortcut.", "info");
    }
  });
}

// Load shortcut on page load
loadShortcut();

// Refresh shortcut display when window regains focus
// (user might change it in Chrome settings and come back)
window.addEventListener("focus", () => {
  loadShortcut();
});

// Collapsible sections functionality
function initCollapsibleSections() {
  const sections = document.querySelectorAll('.ps-collapsible');
  
  // Load saved collapsed state from localStorage
  const savedState = JSON.parse(localStorage.getItem('pagesage-collapsed-sections') || '{}');
  
  sections.forEach((section, index) => {
    const header = section.querySelector('.ps-section-header');
    const toggleButton = section.querySelector('.ps-toggle-button');
    const sectionTitle = section.querySelector('.ps-section-title');
    const sectionId = sectionTitle?.textContent.trim() || `section-${index}`;
    
    // Restore saved state
    if (savedState[sectionId]) {
      section.classList.add('ps-collapsed');
    }
    
    // Add click handler to header
    if (header) {
      header.addEventListener('click', (e) => {
        // Don't toggle if clicking the toggle button directly (it has its own handler)
        if (e.target.closest('.ps-toggle-button')) {
          return;
        }
        toggleSection(section, sectionId);
      });
    }
    
    // Add click handler to toggle button
    if (toggleButton) {
      toggleButton.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleSection(section, sectionId);
      });
    }
  });
}

function toggleSection(section, sectionId) {
  const isCollapsed = section.classList.contains('ps-collapsed');
  
  if (isCollapsed) {
    section.classList.remove('ps-collapsed');
  } else {
    section.classList.add('ps-collapsed');
  }
  
  // Save state to localStorage
  const savedState = JSON.parse(localStorage.getItem('pagesage-collapsed-sections') || '{}');
  savedState[sectionId] = !isCollapsed;
  localStorage.setItem('pagesage-collapsed-sections', JSON.stringify(savedState));
}

(async () => {
  await loadProviders();
  if (providers.length) {
    // Select first provider in dropdown and fill form
    if (providersListEl) {
      providersListEl.value = providers[0].id;
    }
    fillForm(providers[0]);
  } else {
    clearForm();
  }
  
  // Load TTS providers
  await loadTTSProviders();
  if (ttsProviders.length) {
    // Select first TTS provider in dropdown and fill form
    if (ttsProvidersListEl) {
      ttsProvidersListEl.value = ttsProviders[0].id;
    }
    fillTTSForm(ttsProviders[0]);
  } else {
    clearTTSForm();
  }
  
  // Initialize collapsible sections
  initCollapsibleSections();
})();


