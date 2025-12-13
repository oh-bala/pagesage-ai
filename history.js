// PageSage AI Reader - History management page

let allHistories = [];
let filteredHistories = [];
let currentModalUrl = null;

const searchInput = document.getElementById("historySearch");
const domainFilter = document.getElementById("domainFilter");
const tagFilter = document.getElementById("tagFilter");
const historiesList = document.getElementById("historiesList");
const refreshBtn = document.getElementById("refreshHistories");
const regenerateTagsBtn = document.getElementById("regenerateTagsBtn");
const historyModal = document.getElementById("historyModal");
const closeModalBtn = document.getElementById("closeModal");
const modalTitle = document.getElementById("modalTitle");
const modalUrl = document.getElementById("modalUrl");
const modalSummary = document.getElementById("modalSummary");
const modalTags = document.getElementById("modalTags");
const modalMessages = document.getElementById("modalMessages");
const openUrlBtn = document.getElementById("openUrlBtn");
const generateTagsBtn = document.getElementById("generateTagsBtn");
const deleteHistoryBtn = document.getElementById("deleteHistoryBtn");
const addTagInput = document.getElementById("addTagInput");
const addTagBtn = document.getElementById("addTagBtn");

const totalHistoriesEl = document.getElementById("totalHistories");
const totalDomainsEl = document.getElementById("totalDomains");
const totalMessagesEl = document.getElementById("totalMessages");

/**
 * Load all histories from storage.
 */
async function loadAllHistories() {
  try {
    const response = await new Promise((resolve) => {
      chrome.runtime.sendMessage(
        { type: "PAGE_SAGE_GET_ALL_HISTORIES" },
        (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(response);
          }
        }
      );
    });

    if (!response?.ok) {
      throw new Error(response?.error || "Failed to load histories");
    }

    allHistories = response.histories || [];
    allHistories.sort((a, b) => b.lastModified - a.lastModified);
    filteredHistories = [...allHistories];
    
    updateStatistics();
    updateFilters();
    renderHistories();
  } catch (err) {
    console.error("Load histories error:", err);
    historiesList.innerHTML = `<div class="ps-error">Error loading histories: ${err.message}</div>`;
  }
}

/**
 * Update statistics display.
 */
function updateStatistics() {
  const domains = new Set(allHistories.map(h => h.domain));
  const totalMessages = allHistories.reduce((sum, h) => sum + h.messageCount, 0);
  
  totalHistoriesEl.textContent = allHistories.length;
  totalDomainsEl.textContent = domains.size;
  totalMessagesEl.textContent = totalMessages;
}

/**
 * Update filter dropdowns.
 */
function updateFilters() {
  // Update domain filter
  const domains = [...new Set(allHistories.map(h => h.domain))].sort();
  const currentDomain = domainFilter.value;
  
  domainFilter.innerHTML = '<option value="">All domains</option>';
  domains.forEach(domain => {
    const option = document.createElement("option");
    option.value = domain;
    option.textContent = `${domain} (${allHistories.filter(h => h.domain === domain).length})`;
    if (domain === currentDomain) {
      option.selected = true;
    }
    domainFilter.appendChild(option);
  });

  // Update tag filter
  const allTags = new Set();
  allHistories.forEach(h => {
    [...(h.tags.ai || []), ...(h.tags.manual || [])].forEach(tag => allTags.add(tag));
  });
  const sortedTags = [...allTags].sort();
  const currentTag = tagFilter.value;
  
  tagFilter.innerHTML = '<option value="">All tags</option>';
  sortedTags.forEach(tag => {
    const option = document.createElement("option");
    option.value = tag;
    option.textContent = tag;
    if (tag === currentTag) {
      option.selected = true;
    }
    tagFilter.appendChild(option);
  });
}

/**
 * Filter histories based on search query, domain, and tag.
 */
function filterHistories() {
  const searchQuery = (searchInput.value || "").toLowerCase().trim();
  const selectedDomain = domainFilter.value;
  const selectedTag = tagFilter.value;

  filteredHistories = allHistories.filter(history => {
    // Domain filter
    if (selectedDomain && history.domain !== selectedDomain) {
      return false;
    }

    // Tag filter
    if (selectedTag) {
      const allTags = [...(history.tags.ai || []), ...(history.tags.manual || [])];
      if (!allTags.includes(selectedTag)) {
        return false;
      }
    }

    // Search filter
    if (searchQuery) {
      const searchableText = [
        history.url,
        history.domain,
        history.summary || "",
        ...history.conversationHistory.map(msg => msg.content)
      ].join(" ").toLowerCase();
      
      if (!searchableText.includes(searchQuery)) {
        return false;
      }
    }

    return true;
  });

  renderHistories();
}

/**
 * Render history list.
 */
function renderHistories() {
  if (filteredHistories.length === 0) {
    historiesList.innerHTML = '<div class="ps-empty">No conversations found.</div>';
    return;
  }

  historiesList.innerHTML = filteredHistories.map(history => {
    const date = new Date(history.lastModified);
    const dateStr = date.toLocaleDateString() + " " + date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const urlPreview = history.url.length > 60 ? history.url.substring(0, 60) + "..." : history.url;
    
    const allTags = [...(history.tags.ai || []), ...(history.tags.manual || [])];
    const tagsHtml = allTags.length > 0
      ? `<div class="ps-history-tags">
           ${allTags.map(tag => {
             const isAI = (history.tags.ai || []).includes(tag);
             return `<span class="ps-tag ${isAI ? 'ps-tag-ai' : 'ps-tag-manual'}" title="${isAI ? 'AI-generated' : 'Manual'}">${escapeHtml(tag)}</span>`;
           }).join("")}
         </div>`
      : "";

    return `
      <div class="ps-history-item" data-url="${escapeHtml(history.url)}">
        <div class="ps-history-item-header">
          <div class="ps-history-item-domain">${escapeHtml(history.domain)}</div>
          <div class="ps-history-item-date">${dateStr}</div>
        </div>
        <div class="ps-history-item-url">${escapeHtml(urlPreview)}</div>
        ${tagsHtml}
        <div class="ps-history-item-footer">
          <span class="ps-history-item-messages">${history.messageCount} message${history.messageCount !== 1 ? 's' : ''}</span>
          <div class="ps-history-item-actions">
            <button class="ps-link-button ps-small-button ps-view-btn" data-action="view" data-url="${escapeHtml(history.url)}">View</button>
            <button class="ps-link-button ps-small-button ps-open-btn" data-action="open" data-url="${escapeHtml(history.url)}">Open</button>
          </div>
        </div>
      </div>
    `;
  }).join("");
}

/**
 * Escape HTML to prevent XSS.
 */
function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

/**
 * View full conversation history.
 */
async function viewHistory(url) {
  const history = allHistories.find(h => h.url === url);
  if (!history) return;

  currentModalUrl = url;
  modalTitle.textContent = `Conversation - ${history.domain}`;
  modalUrl.innerHTML = `<a href="${escapeHtml(url)}" target="_blank">${escapeHtml(url)}</a>`;
  
  // Display summary if available
  if (history.summary && history.summary.trim()) {
    modalSummary.innerHTML = `
      <div class="ps-modal-summary-content">
        <div class="ps-modal-summary-label">Summary</div>
        <div class="ps-modal-summary-text">${escapeHtml(history.summary).replace(/\n/g, '<br>')}</div>
      </div>
    `;
    modalSummary.style.display = "block";
  } else {
    modalSummary.innerHTML = "";
    modalSummary.style.display = "none";
  }
  
  // Display tags
  const allTags = [...(history.tags.ai || []), ...(history.tags.manual || [])];
  if (allTags.length > 0) {
    modalTags.innerHTML = `
      <div class="ps-modal-tags-list">
        ${allTags.map(tag => {
          const isAI = (history.tags.ai || []).includes(tag);
          return `<span class="ps-tag ${isAI ? 'ps-tag-ai' : 'ps-tag-manual'}" title="${isAI ? 'AI-generated' : 'Manual'}">
            <span class="ps-tag-text" data-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</span>
            <button class="ps-tag-edit" data-action="edit-tag" data-tag="${escapeHtml(tag)}" data-is-ai="${isAI}" title="Edit tag">✎</button>
            <button class="ps-tag-remove" data-action="remove-tag" data-tag="${escapeHtml(tag)}" title="Remove tag">×</button>
          </span>`;
        }).join("")}
      </div>
    `;
  } else {
    modalTags.innerHTML = '<div class="ps-empty">No tags yet. Click "Generate AI Tags" to create tags or add a manual tag below.</div>';
  }
  
  // Clear add tag input
  addTagInput.value = "";

  // Display messages
  modalMessages.innerHTML = history.conversationHistory.map(msg => {
    const role = msg.role === "user" ? "user" : "ai";
    const roleLabel = msg.role === "user" ? "You" : "PageSage AI";
    return `
      <div class="ps-modal-message ps-modal-message-${role}">
        <div class="ps-modal-message-role">${escapeHtml(roleLabel)}</div>
        <div class="ps-modal-message-content">${escapeHtml(msg.content).replace(/\n/g, '<br>')}</div>
      </div>
    `;
  }).join("");

  historyModal.style.display = "flex";
}

/**
 * Open the original page URL.
 */
function openHistoryUrl(url) {
  chrome.tabs.create({ url });
}

/**
 * Re-generate tags for all histories using AI.
 * Handles chunking to respect context length limits.
 */
async function regenerateAllTags() {
  if (allHistories.length === 0) {
    alert("No conversations to regenerate tags for.");
    return;
  }

  if (!confirm(`This will regenerate tags for all ${allHistories.length} conversations. This may take a while. Continue?`)) {
    return;
  }

  regenerateTagsBtn.disabled = true;
  regenerateTagsBtn.textContent = "Regenerating...";

  try {
    const response = await new Promise((resolve) => {
      chrome.runtime.sendMessage(
        {
          type: "PAGE_SAGE_REGENERATE_ALL_TAGS",
          payload: {
            histories: allHistories.map(h => ({
              url: h.url,
              conversationHistory: h.conversationHistory,
              tags: h.tags
            }))
          }
        },
        (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(response);
          }
        }
      );
    });

    if (!response?.ok) {
      throw new Error(response?.error || "Failed to regenerate tags");
    }

    // Reload histories to show updated tags
    await loadAllHistories();
    alert(`Successfully regenerated tags for ${response.processedCount || allHistories.length} conversations.`);
  } catch (err) {
    console.error("Regenerate all tags error:", err);
    alert(`Failed to regenerate tags: ${err.message}`);
  } finally {
    regenerateTagsBtn.disabled = false;
    regenerateTagsBtn.textContent = "Re-generate Tags";
  }
}

/**
 * Generate AI tags for current modal history.
 */
async function generateAITags() {
  if (!currentModalUrl) return;

  const history = allHistories.find(h => h.url === currentModalUrl);
  if (!history) return;

  generateTagsBtn.disabled = true;
  generateTagsBtn.textContent = "Generating...";

  try {
    const response = await new Promise((resolve) => {
      chrome.runtime.sendMessage(
        {
          type: "PAGE_SAGE_GENERATE_TAGS",
          payload: {
            url: currentModalUrl,
            conversationHistory: history.conversationHistory
          }
        },
        (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(response);
          }
        }
      );
    });

    if (!response?.ok) {
      throw new Error(response?.error || "Failed to generate tags");
    }

    // Update tags
    const existingTags = history.tags || { ai: [], manual: [] };
    const newAITags = response.tags || [];
    existingTags.ai = newAITags;

    // Update in storage
    const updateResponse = await new Promise((resolve) => {
      chrome.runtime.sendMessage(
        {
          type: "PAGE_SAGE_UPDATE_TAGS",
          payload: {
            url: currentModalUrl,
            tags: existingTags
          }
        },
        (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(response);
          }
        }
      );
    });

    if (!updateResponse?.ok) {
      throw new Error(updateResponse?.error || "Failed to update tags");
    }

    // Reload histories and update modal
    await loadAllHistories();
    await viewHistory(currentModalUrl);
  } catch (err) {
    console.error("Generate tags error:", err);
    alert(`Failed to generate tags: ${err.message}`);
  } finally {
    generateTagsBtn.disabled = false;
    generateTagsBtn.textContent = "Generate AI Tags";
  }
}

/**
 * Add manual tag.
 */
async function addManualTag() {
  if (!currentModalUrl) return;
  
  const tag = (addTagInput.value || "").trim().toLowerCase();
  if (!tag) return;

  const history = allHistories.find(h => h.url === currentModalUrl);
  if (!history) return;

  // Check if tag already exists
  const allTags = [...(history.tags.ai || []), ...(history.tags.manual || [])];
  if (allTags.includes(tag)) {
    alert("This tag already exists.");
    addTagInput.value = "";
    return;
  }

  // Add tag
  const existingTags = history.tags || { ai: [], manual: [] };
  if (!existingTags.manual.includes(tag)) {
    existingTags.manual.push(tag);
  }

  // Update in storage
  try {
    const updateResponse = await new Promise((resolve) => {
      chrome.runtime.sendMessage(
        {
          type: "PAGE_SAGE_UPDATE_TAGS",
          payload: {
            url: currentModalUrl,
            tags: existingTags
          }
        },
        (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(response);
          }
        }
      );
    });

    if (!updateResponse?.ok) {
      throw new Error(updateResponse?.error || "Failed to update tags");
    }

    // Reload histories and update modal
    await loadAllHistories();
    await viewHistory(currentModalUrl);
  } catch (err) {
    console.error("Add tag error:", err);
    alert(`Failed to add tag: ${err.message}`);
  }
}

/**
 * Edit a tag (can edit both AI and manual tags).
 */
async function editTag(url, oldTag, isAI) {
  if (!url || !oldTag) return;

  const newTag = prompt(`Edit tag:\n\nCurrent: ${oldTag}`, oldTag);
  if (newTag === null) return; // User cancelled
  
  const trimmedTag = newTag.trim().toLowerCase();
  if (!trimmedTag) {
    alert("Tag cannot be empty.");
    return;
  }

  if (trimmedTag === oldTag.toLowerCase()) {
    return; // No change
  }

  const history = allHistories.find(h => h.url === url);
  if (!history) return;

  const existingTags = history.tags || { ai: [], manual: [] };
  
  // Check if new tag already exists
  const allTags = [...existingTags.ai, ...existingTags.manual];
  if (allTags.includes(trimmedTag)) {
    alert("This tag already exists.");
    return;
  }

  // Remove old tag from its original array
  if (isAI) {
    existingTags.ai = existingTags.ai.filter(t => t !== oldTag);
  } else {
    existingTags.manual = existingTags.manual.filter(t => t !== oldTag);
  }

  // Add new tag as manual (edited AI tags become manual)
  if (!existingTags.manual.includes(trimmedTag)) {
    existingTags.manual.push(trimmedTag);
  }

  // Update in storage
  try {
    const updateResponse = await new Promise((resolve) => {
      chrome.runtime.sendMessage(
        {
          type: "PAGE_SAGE_UPDATE_TAGS",
          payload: {
            url: url,
            tags: existingTags
          }
        },
        (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(response);
          }
        }
      );
    });

    if (!updateResponse?.ok) {
      throw new Error(updateResponse?.error || "Failed to update tags");
    }

    // Reload histories and update modal
    await loadAllHistories();
    if (currentModalUrl === url) {
      await viewHistory(url);
    }
  } catch (err) {
    console.error("Edit tag error:", err);
    alert(`Failed to edit tag: ${err.message}`);
  }
}

/**
 * Remove tag (can remove both AI and manual tags).
 */
async function removeTag(url, tag) {
  if (!url || !tag) return;

  const history = allHistories.find(h => h.url === url);
  if (!history) return;

  const existingTags = history.tags || { ai: [], manual: [] };
  
  // Remove from both arrays (in case it exists in either)
  existingTags.ai = existingTags.ai.filter(t => t !== tag);
  existingTags.manual = existingTags.manual.filter(t => t !== tag);

  // Update in storage
  try {
    const updateResponse = await new Promise((resolve) => {
      chrome.runtime.sendMessage(
        {
          type: "PAGE_SAGE_UPDATE_TAGS",
          payload: {
            url: url,
            tags: existingTags
          }
        },
        (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(response);
          }
        }
      );
    });

    if (!updateResponse?.ok) {
      throw new Error(updateResponse?.error || "Failed to update tags");
    }

    // Reload histories and update modal
    await loadAllHistories();
    if (currentModalUrl === url) {
      await viewHistory(url);
    }
  } catch (err) {
    console.error("Remove tag error:", err);
    alert(`Failed to remove tag: ${err.message}`);
  }
}

/**
 * Delete history entry.
 */
async function deleteHistory() {
  if (!currentModalUrl) return;

  if (!confirm("Are you sure you want to delete this conversation history?")) {
    return;
  }

  deleteHistoryBtn.disabled = true;
  deleteHistoryBtn.textContent = "Deleting...";

  try {
    const response = await new Promise((resolve) => {
      chrome.runtime.sendMessage(
        {
          type: "PAGE_SAGE_DELETE_HISTORY",
          payload: { url: currentModalUrl }
        },
        (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(response);
          }
        }
      );
    });

    if (!response?.ok) {
      throw new Error(response?.error || "Failed to delete history");
    }

    // Close modal and reload
    historyModal.style.display = "none";
    currentModalUrl = null;
    await loadAllHistories();
  } catch (err) {
    console.error("Delete history error:", err);
    alert(`Failed to delete history: ${err.message}`);
  } finally {
    deleteHistoryBtn.disabled = false;
    deleteHistoryBtn.textContent = "Delete";
  }
}

// Event delegation for history item actions
historiesList.addEventListener("click", (e) => {
  const target = e.target.closest("[data-action]");
  if (!target) return;
  
  const action = target.dataset.action;
  const url = target.dataset.url;
  
  if (action === "view" && url) {
    viewHistory(url);
  } else if (action === "open" && url) {
    openHistoryUrl(url);
  }
});

// Event delegation for tag actions (edit and remove)
modalTags.addEventListener("click", (e) => {
  const target = e.target.closest("[data-action]");
  if (!target) return;
  
  const action = target.dataset.action;
  const tag = target.dataset.tag;
  const isAI = target.dataset.isAi === "true";
  
  if (!currentModalUrl || !tag) return;
  
  if (action === "remove-tag") {
    if (confirm(`Remove tag "${tag}"?`)) {
      removeTag(currentModalUrl, tag);
    }
  } else if (action === "edit-tag") {
    editTag(currentModalUrl, tag, isAI);
  }
});

// Event listeners
searchInput.addEventListener("input", filterHistories);
domainFilter.addEventListener("change", filterHistories);
tagFilter.addEventListener("change", filterHistories);
refreshBtn.addEventListener("click", loadAllHistories);
regenerateTagsBtn.addEventListener("click", regenerateAllTags);
closeModalBtn.addEventListener("click", () => {
  historyModal.style.display = "none";
  currentModalUrl = null;
});
openUrlBtn.addEventListener("click", () => {
  if (currentModalUrl) {
    openHistoryUrl(currentModalUrl);
  }
});
generateTagsBtn.addEventListener("click", generateAITags);
deleteHistoryBtn.addEventListener("click", deleteHistory);
addTagBtn.addEventListener("click", addManualTag);
addTagInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    addManualTag();
  }
});

// Close modal on outside click
historyModal.addEventListener("click", (e) => {
  if (e.target === historyModal) {
    historyModal.style.display = "none";
    currentModalUrl = null;
  }
});

// Load histories on page load
loadAllHistories();

