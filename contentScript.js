// PageSage AI Reader - content script
// Extracts the main content of the current page using simple heuristics.
// Also provides preview mode with intelligent list detection and user selection.

let previewModeActive = false;
let selectedElement = null;
let hoveredElement = null;
let previewStylesInjected = false;
let overlayInjected = false;
let overlayElement = null;
let isDragging = false;
let dragOffset = { x: 0, y: 0 };
let isMinimized = false;

/**
 * Inject preview mode CSS styles into the page.
 */
function injectPreviewStyles() {
  if (previewStylesInjected) return;
  
  const style = document.createElement("style");
  style.id = "pagesage-preview-styles";
  style.textContent = `
    .pagesage-preview-mode {
      cursor: crosshair !important;
    }
    .pagesage-hover {
      outline: 2px dashed #6366f1 !important;
      outline-offset: 2px !important;
      background-color: rgba(99, 102, 241, 0.05) !important;
      cursor: pointer !important;
    }
    .pagesage-selected {
      outline: 3px solid #4f46e5 !important;
      outline-offset: 2px !important;
      background-color: rgba(79, 70, 229, 0.1) !important;
      cursor: pointer !important;
      box-shadow: 0 0 0 2px rgba(79, 70, 229, 0.2) !important;
    }
    .pagesage-selected-persistent {
      outline: 3px solid #4f46e5 !important;
      outline-offset: 2px !important;
      background-color: rgba(79, 70, 229, 0.08) !important;
      box-shadow: 0 0 0 2px rgba(79, 70, 229, 0.15) !important;
    }
  `;
  document.head.appendChild(style);
  previewStylesInjected = true;
}

/**
 * Extract visible text from an element.
 */
function getVisibleText(root) {
  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT,
    {
      acceptNode(node) {
        if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
        const text = node.nodeValue.replace(/\s+/g, " ").trim();
        if (!text) return NodeFilter.FILTER_REJECT;
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        const style = window.getComputedStyle(parent);
        if (style && (style.visibility === "hidden" || style.display === "none")) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    },
    false
  );

  const parts = [];
  let node;
  while ((node = walker.nextNode())) {
    parts.push(node.nodeValue.replace(/\s+/g, " ").trim());
  }

  return parts.join(" ");
}

/**
 * Try to identify the main content area.
 */
function extractMainContent() {
  // Prefer <main> or <article> if present
  const main =
    document.querySelector("main") ||
    document.querySelector("article") ||
    document.querySelector("[role=main]");

  if (main) {
    const text = getVisibleText(main);
    if (text && text.length > 200) {
      return text;
    }
  }

  // Fallback: find the largest text block among common containers
  const candidates = Array.from(
    document.querySelectorAll("article, main, section, div")
  ).filter((el) => {
    const rect = el.getBoundingClientRect();
    const area = rect.width * rect.height;
    // Ignore tiny or invisible elements
    return area > 10_000;
  });

  let best = "";
  for (const el of candidates) {
    const text = getVisibleText(el);
    if (text.length > best.length) {
      best = text;
    }
  }

  // Final fallback: entire document body
  if (!best) {
    best = getVisibleText(document.body || document.documentElement);
  }

  return best;
}

/**
 * Intelligently find lists on the page.
 * Prioritizes <ul>, <ol>, and elements with list-like structures.
 */
function findIntelligentLists() {
  const lists = [];
  
  // Find all <ul> and <ol> elements
  const ulOlElements = Array.from(document.querySelectorAll("ul, ol"));
  for (const el of ulOlElements) {
    const rect = el.getBoundingClientRect();
    const text = getVisibleText(el);
    if (rect.width > 100 && rect.height > 50 && text.length > 50) {
      lists.push({
        element: el,
        score: 10 + (text.length / 100), // Base score + length bonus
        text: text
      });
    }
  }

  // Find divs/sections that contain multiple list items
  const listItemContainers = Array.from(
    document.querySelectorAll("div[class*='list'], section[class*='list'], div[class*='item'], section[class*='item']")
  );
  for (const el of listItemContainers) {
    const children = Array.from(el.children);
    const listItems = children.filter(child => {
      const text = getVisibleText(child);
      return text.length > 20 && text.length < 500;
    });
    
    if (listItems.length >= 3) {
      const rect = el.getBoundingClientRect();
      const text = getVisibleText(el);
      if (rect.width > 100 && rect.height > 50 && text.length > 100) {
        lists.push({
          element: el,
          score: 5 + (listItems.length * 0.5) + (text.length / 200),
          text: text
        });
      }
    }
  }

  // Find elements with role="list"
  const roleLists = Array.from(document.querySelectorAll("[role='list']"));
  for (const el of roleLists) {
    const rect = el.getBoundingClientRect();
    const text = getVisibleText(el);
    if (rect.width > 100 && rect.height > 50 && text.length > 50) {
      lists.push({
        element: el,
        score: 8 + (text.length / 100),
        text: text
      });
    }
  }

  // Sort by score (highest first) and return top candidates
  lists.sort((a, b) => b.score - a.score);
  return lists.slice(0, 5).map(item => item.element);
}

/**
 * Add highlight border to an element.
 */
function highlightElement(el, isSelected = false) {
  if (!el) return;
  
  const className = isSelected ? "pagesage-selected" : "pagesage-hover";
  el.classList.add(className);
  
  // Ensure element is visible
  const rect = el.getBoundingClientRect();
  if (rect.top < 0 || rect.left < 0) {
    el.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

/**
 * Add persistent highlight to selected element (stays after preview mode exits).
 */
function highlightElementPersistent(el) {
  if (!el) return;
  // Remove any existing selection classes first
  el.classList.remove("pagesage-selected", "pagesage-hover");
  el.classList.add("pagesage-selected-persistent");
  
  // Ensure element is visible
  const rect = el.getBoundingClientRect();
  if (rect.top < 0 || rect.left < 0) {
    el.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

/**
 * Remove highlight from an element.
 */
function unhighlightElement(el) {
  if (!el) return;
  el.classList.remove("pagesage-selected", "pagesage-hover", "pagesage-selected-persistent");
}

/**
 * Check if an element is part of the extension overlay.
 */
function isOverlayElement(element) {
  if (!element) return false;
  let current = element;
  while (current && current !== document.body) {
    if (current.id === "pagesage-overlay" || 
        current.classList.contains("pagesage-overlay") ||
        current.classList.contains("pagesage-overlay-header") ||
        current.classList.contains("pagesage-overlay-body")) {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

/**
 * Get the element at a given point, avoiding overlays and interactive elements.
 */
function getElementAtPoint(x, y) {
  const element = document.elementFromPoint(x, y);
  if (!element) return null;

  // Skip if clicking on the extension overlay
  if (isOverlayElement(element)) {
    return null;
  }

  // Walk up the DOM tree to find a good container
  let current = element;
  while (current && current !== document.body) {
    // Skip overlays, modals, and extension UI
    if (isOverlayElement(current) ||
        current.id === "pagesage-overlay" ||
        current.classList.contains("pagesage-overlay") ||
        current.classList.contains("pagesage-selected") ||
        current.classList.contains("pagesage-hover")) {
      current = current.parentElement;
      continue;
    }

    const rect = current.getBoundingClientRect();
    const style = window.getComputedStyle(current);
    
    // Skip invisible or tiny elements
    if (style.display === "none" || 
        style.visibility === "hidden" ||
        rect.width < 50 || 
        rect.height < 30) {
      current = current.parentElement;
      continue;
    }

    // Prefer semantic containers
    const tagName = current.tagName.toLowerCase();
    if (["article", "main", "section", "div", "ul", "ol", "li", "p", "blockquote"].includes(tagName)) {
      return current;
    }

    current = current.parentElement;
  }

  return element;
}

/**
 * Enable preview mode with intelligent list detection.
 */
function enablePreviewMode() {
  if (previewModeActive) return;
  
  injectPreviewStyles();
  previewModeActive = true;
  document.body.classList.add("pagesage-preview-mode");
  
  // If there's already a persistent selection, convert it to active selection
  if (selectedElement) {
    selectedElement.classList.remove("pagesage-selected-persistent");
    selectedElement.classList.add("pagesage-selected");
  } else {
    // Find and highlight lists intelligently
    const lists = findIntelligentLists();
    if (lists.length > 0) {
      // Select the first (highest scored) list by default
      selectedElement = lists[0];
      highlightElement(selectedElement, true);
    } else {
      // Fallback: select main content area
      const main = document.querySelector("main") || 
                   document.querySelector("article") || 
                   document.querySelector("[role=main]") ||
                   document.body;
      selectedElement = main;
      highlightElement(selectedElement, true);
    }
  }

  // Add mouse event listeners
  document.addEventListener("mousemove", handleMouseMove, true);
  document.addEventListener("click", handleMouseClick, true);
  document.addEventListener("keydown", handleKeyDown, true);
}

/**
 * Disable preview mode, but keep the selected element highlighted.
 */
function disablePreviewMode() {
  if (!previewModeActive) return;
  
  previewModeActive = false;
  document.body.classList.remove("pagesage-preview-mode");
  
  // Remove hover highlight
  if (hoveredElement) {
    unhighlightElement(hoveredElement);
    hoveredElement = null;
  }

  // Convert selected element to persistent highlight (keep it visible)
  if (selectedElement) {
    // Remove the preview-mode selection class and add persistent class
    selectedElement.classList.remove("pagesage-selected");
    selectedElement.classList.add("pagesage-selected-persistent");
  }

  // Remove event listeners
  document.removeEventListener("mousemove", handleMouseMove, true);
  document.removeEventListener("click", handleMouseClick, true);
  document.removeEventListener("keydown", handleKeyDown, true);
}

/**
 * Handle mouse move for hover highlighting.
 */
function handleMouseMove(event) {
  if (!previewModeActive) return;
  
  // Skip if hovering over the extension overlay
  if (isOverlayElement(event.target)) {
    if (hoveredElement && hoveredElement !== selectedElement) {
      unhighlightElement(hoveredElement);
      hoveredElement = null;
    }
    return;
  }
  
  const element = getElementAtPoint(event.clientX, event.clientY);
  
  if (element !== hoveredElement) {
    if (hoveredElement && hoveredElement !== selectedElement) {
      // Only remove hover highlight, preserve persistent selection if it exists
      hoveredElement.classList.remove("pagesage-hover");
      if (!hoveredElement.classList.contains("pagesage-selected-persistent")) {
        hoveredElement.classList.remove("pagesage-selected");
      }
    }
    hoveredElement = element;
    if (hoveredElement && hoveredElement !== selectedElement) {
      highlightElement(hoveredElement, false);
    }
  }
}

/**
 * Handle mouse click to select a region.
 */
function handleMouseClick(event) {
  if (!previewModeActive) return;
  
  // Skip if clicking on the extension overlay
  if (isOverlayElement(event.target)) {
    return;
  }
  
  event.preventDefault();
  event.stopPropagation();
  
  const element = getElementAtPoint(event.clientX, event.clientY);
  if (!element) return;

  // Update selection - remove old persistent highlight if exists
  if (selectedElement && selectedElement !== element) {
    unhighlightElement(selectedElement);
  }
  
  selectedElement = element;
  highlightElement(selectedElement, true);
  
  // Remove hover highlight if it's the same element
  if (hoveredElement === selectedElement) {
    hoveredElement = null;
  }
  
  // Automatically exit preview mode after selection, but keep the highlight
  setTimeout(() => {
    disablePreviewMode();
    // Update overlay preview button if it exists
    if (overlayElement) {
      const previewBtn = overlayElement.querySelector("#pagesage-preview");
      if (previewBtn) {
        previewBtn.textContent = "Select a region";
        previewBtn.classList.remove("pagesage-btn-danger");
        previewBtn.classList.add("pagesage-btn-secondary");
      }
      const statusEl = overlayElement.querySelector("#pagesage-status");
      if (statusEl) {
        statusEl.textContent = "Region selected. You can now ask PageSage.";
        statusEl.className = "pagesage-status success";
      }
    }
    // Notify background that preview mode was disabled
    chrome.runtime.sendMessage({
      type: "PAGE_SAGE_PREVIEW_DISABLED"
    });
  }, 300); // Small delay to show the selection briefly
}

/**
 * Handle keyboard (ESC to exit preview mode).
 */
function handleKeyDown(event) {
  if (!previewModeActive) return;
  
  if (event.key === "Escape") {
    disablePreviewMode();
    // Update overlay preview button if it exists
    if (overlayElement) {
      const previewBtn = overlayElement.querySelector("#pagesage-preview");
      if (previewBtn) {
        previewBtn.textContent = "Select a region";
        previewBtn.classList.remove("pagesage-btn-danger");
        previewBtn.classList.add("pagesage-btn-secondary");
      }
    }
    // Notify background that preview mode was disabled
    chrome.runtime.sendMessage({
      type: "PAGE_SAGE_PREVIEW_DISABLED"
    });
  }
}

/**
 * Get text content from the currently selected element.
 */
function getSelectedContent() {
  if (!selectedElement) {
    return extractMainContent();
  }
  return getVisibleText(selectedElement);
}

/**
 * Inject overlay CSS styles.
 */
function injectOverlayCSS() {
  if (document.getElementById("pagesage-overlay-styles")) return;
  
  const style = document.createElement("style");
  style.id = "pagesage-overlay-styles";
  style.textContent = `
    #pagesage-overlay {
      position: fixed;
      top: 20px;
      right: 20px;
      width: 380px;
      max-width: calc(100vw - 40px);
      max-height: calc(100vh - 40px);
      background: #ffffff;
      border-radius: 12px;
      box-shadow: 0 10px 40px rgba(0, 0, 0, 0.2), 0 0 0 1px rgba(0, 0, 0, 0.1);
      z-index: 2147483647;
      display: flex;
      flex-direction: column;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 13px;
      color: #0f172a;
      overflow: hidden;
      user-select: none;
    }
    #pagesage-overlay.minimized {
      height: auto;
    }
    #pagesage-overlay.minimized .pagesage-overlay-body {
      display: none;
    }
    .pagesage-overlay-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 12px;
      background: linear-gradient(135deg, #4f46e5, #6366f1);
      color: #ffffff;
      cursor: move;
      border-radius: 12px 12px 0 0;
    }
    .pagesage-overlay-title {
      font-weight: 600;
      font-size: 14px;
    }
    .pagesage-overlay-controls {
      display: flex;
      gap: 4px;
    }
    .pagesage-btn-icon {
      width: 20px;
      height: 20px;
      border: none;
      background: rgba(255, 255, 255, 0.2);
      color: #ffffff;
      border-radius: 4px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 16px;
      line-height: 1;
      padding: 0;
      transition: background 0.2s;
    }
    .pagesage-btn-icon:hover {
      background: rgba(255, 255, 255, 0.3);
    }
    .pagesage-overlay-body {
      padding: 12px;
      overflow-y: auto;
      max-height: calc(100vh - 80px);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .pagesage-label {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 12px;
      color: #374151;
    }
    .pagesage-textarea {
      padding: 6px 8px;
      border-radius: 6px;
      border: 1px solid #cbd5f5;
      font-size: 13px;
      resize: vertical;
      outline: none;
      background: #ffffff;
      font-family: inherit;
      width: 100%;
      box-sizing: border-box;
    }
    .pagesage-textarea:focus {
      border-color: #4f46e5;
      box-shadow: 0 0 0 1px rgba(79, 70, 229, 0.2);
    }
    .pagesage-btn-primary,
    .pagesage-btn-secondary,
    .pagesage-btn-link {
      border-radius: 6px;
      border: none;
      font-size: 13px;
      padding: 6px 12px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      white-space: nowrap;
      font-family: inherit;
      transition: opacity 0.2s;
    }
    .pagesage-btn-primary {
      background: linear-gradient(135deg, #4f46e5, #6366f1);
      color: #ffffff;
      font-weight: 500;
      width: 100%;
    }
    .pagesage-btn-primary:disabled {
      opacity: 0.6;
      cursor: default;
    }
    .pagesage-btn-secondary {
      background: #e5e7eb;
      color: #111827;
      width: 100%;
    }
    .pagesage-btn-secondary.active {
      background: #dbeafe;
      color: #1e40af;
      border: 1px solid #93c5fd;
    }
    .pagesage-btn-danger {
      background: #fee2e2;
      color: #b91c1c;
      width: 100%;
    }
    .pagesage-btn-link {
      background: transparent;
      color: #4f46e5;
      padding: 0;
      font-size: 12px;
      text-decoration: underline;
    }
    .pagesage-btn-link.small {
      font-size: 11px;
    }
    .pagesage-status {
      min-height: 16px;
      font-size: 11px;
      color: #4b5563;
    }
    .pagesage-status.error {
      color: #b91c1c;
    }
    .pagesage-status.success {
      color: #15803d;
    }
    .pagesage-output-section {
      border-radius: 10px;
      background: #f1f5f9;
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      position: relative;
      overflow: hidden;
      min-height: 120px;
      max-height: 600px;
      height: 200px;
    }
    .pagesage-output-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 12px;
      color: #6b7280;
      flex-shrink: 0;
    }
    .pagesage-output {
      margin: 0;
      height: 200px;
      min-height: 100px;
      overflow: auto;
      white-space: pre-wrap;
      font-size: 12px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
      color: #111827;
      flex: 1;
      resize: none;
      user-select: text;
      -webkit-user-select: text;
      -moz-user-select: text;
      -ms-user-select: text;
      cursor: text;
    }
    .pagesage-resize-handle {
      position: absolute;
      bottom: 0;
      left: 0;
      right: 0;
      height: 8px;
      cursor: ns-resize;
      background: transparent;
      z-index: 10;
    }
    .pagesage-resize-handle:hover {
      background: rgba(79, 70, 229, 0.1);
    }
    .pagesage-resize-handle::after {
      content: "";
      position: absolute;
      bottom: 2px;
      left: 50%;
      transform: translateX(-50%);
      width: 40px;
      height: 4px;
      background: #cbd5e1;
      border-radius: 2px;
    }
    .pagesage-resize-handle:hover::after {
      background: #4f46e5;
    }
    .pagesage-chat-section {
      border-radius: 10px;
      background: #ffffff;
      border: 1px solid #e5e7eb;
      display: flex;
      flex-direction: column;
      max-height: 400px;
      overflow: hidden;
    }
    .pagesage-chat-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 12px;
      border-bottom: 1px solid #e5e7eb;
      font-size: 12px;
      font-weight: 600;
      color: #374151;
      flex-shrink: 0;
    }
    .pagesage-chat-messages {
      flex: 1;
      overflow-y: auto;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 16px;
      min-height: 200px;
      max-height: 300px;
    }
    .pagesage-chat-message {
      display: flex;
      gap: 8px;
      animation: fadeIn 0.2s ease-in;
    }
    @keyframes fadeIn {
      from { opacity: 0; transform: translateY(4px); }
      to { opacity: 1; transform: translateY(0); }
    }
    .pagesage-chat-message.user {
      flex-direction: row-reverse;
    }
    .pagesage-chat-message-avatar {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 14px;
      font-weight: 600;
    }
    .pagesage-chat-message.user .pagesage-chat-message-avatar {
      background: linear-gradient(135deg, #4f46e5, #6366f1);
      color: #ffffff;
    }
    .pagesage-chat-message.ai .pagesage-chat-message-avatar {
      background: #f3f4f6;
      color: #6b7280;
    }
    .pagesage-chat-message-content {
      flex: 1;
      max-width: calc(100% - 40px);
    }
    .pagesage-chat-message.user .pagesage-chat-message-content {
      display: flex;
      justify-content: flex-end;
    }
    .pagesage-chat-message-bubble {
      padding: 10px 14px;
      border-radius: 12px;
      font-size: 13px;
      line-height: 1.5;
      word-wrap: break-word;
      white-space: pre-wrap;
      user-select: text;
      -webkit-user-select: text;
      -moz-user-select: text;
      -ms-user-select: text;
      cursor: text;
    }
    .pagesage-chat-message.user .pagesage-chat-message-bubble {
      background: linear-gradient(135deg, #4f46e5, #6366f1);
      color: #ffffff;
      border-bottom-right-radius: 4px;
    }
    .pagesage-chat-message.ai .pagesage-chat-message-bubble {
      background: #f3f4f6;
      color: #111827;
      border-bottom-left-radius: 4px;
    }
    .pagesage-chat-input-container {
      display: flex;
      gap: 8px;
      padding: 12px;
      border-top: 1px solid #e5e7eb;
      align-items: flex-end;
      flex-shrink: 0;
    }
    .pagesage-chat-input {
      flex: 1;
      padding: 8px 12px;
      border: 1px solid #d1d5db;
      border-radius: 20px;
      font-size: 13px;
      font-family: inherit;
      resize: none;
      outline: none;
      max-height: 120px;
      overflow-y: auto;
    }
    .pagesage-chat-input:focus {
      border-color: #4f46e5;
      box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.1);
    }
    .pagesage-chat-send-btn {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      border: none;
      background: linear-gradient(135deg, #4f46e5, #6366f1);
      color: #ffffff;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      transition: opacity 0.2s, transform 0.1s;
    }
    .pagesage-chat-send-btn:hover:not(:disabled) {
      opacity: 0.9;
      transform: scale(1.05);
    }
    .pagesage-chat-send-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .pagesage-chat-send-btn svg {
      transform: rotate(0deg);
    }
    .pagesage-chat-loading {
      display: flex;
      gap: 4px;
      padding: 10px 14px;
      align-items: center;
    }
    .pagesage-chat-loading-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #9ca3af;
      animation: chatLoading 1.4s infinite;
    }
    .pagesage-chat-loading-dot:nth-child(2) {
      animation-delay: 0.2s;
    }
    .pagesage-chat-loading-dot:nth-child(3) {
      animation-delay: 0.4s;
    }
    @keyframes chatLoading {
      0%, 60%, 100% { transform: translateY(0); opacity: 0.7; }
      30% { transform: translateY(-8px); opacity: 1; }
    }
    .pagesage-agent-section {
      border-radius: 10px;
      background: #ffffff;
      border: 1px solid #e5e7eb;
      display: flex;
      flex-direction: column;
      max-height: 500px;
      overflow: hidden;
    }
    .pagesage-agent-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 12px;
      border-bottom: 1px solid #e5e7eb;
      font-size: 12px;
      font-weight: 600;
      color: #374151;
      flex-shrink: 0;
    }
    .pagesage-agent-status {
      padding: 8px 12px;
      font-size: 12px;
      color: #6b7280;
      background: #f9fafb;
      border-bottom: 1px solid #e5e7eb;
      flex-shrink: 0;
    }
    .pagesage-agent-status.running {
      color: #059669;
      background: #ecfdf5;
    }
    .pagesage-agent-status.error {
      color: #dc2626;
      background: #fef2f2;
    }
    .pagesage-agent-log {
      flex: 1;
      overflow-y: auto;
      padding: 12px;
      font-size: 11px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      color: #374151;
      background: #f9fafb;
      min-height: 150px;
      max-height: 250px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .pagesage-agent-log-entry {
      padding: 4px 8px;
      border-radius: 4px;
      background: #ffffff;
      border-left: 3px solid #d1d5db;
    }
    .pagesage-agent-log-entry.action {
      border-left-color: #3b82f6;
    }
    .pagesage-agent-log-entry.success {
      border-left-color: #10b981;
    }
    .pagesage-agent-log-entry.error {
      border-left-color: #ef4444;
    }
    .pagesage-agent-log-entry.thinking {
      border-left-color: #8b5cf6;
      font-style: italic;
    }
    .pagesage-agent-input-container {
      padding: 12px;
      border-top: 1px solid #e5e7eb;
      flex-shrink: 0;
    }
    .pagesage-agent-input {
      width: 100%;
      padding: 8px 12px;
      border: 1px solid #d1d5db;
      border-radius: 8px;
      font-size: 13px;
      font-family: inherit;
      resize: vertical;
      outline: none;
      box-sizing: border-box;
    }
    .pagesage-agent-input:focus {
      border-color: #4f46e5;
      box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.1);
    }
    .pagesage-preset-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 4px;
    }
    .pagesage-chip {
      border-radius: 999px;
      border: none;
      padding: 4px 10px;
      font-size: 11px;
      background: #e0e7ff;
      color: #3730a3;
      cursor: pointer;
      font-family: inherit;
      transition: background 0.2s;
    }
    .pagesage-chip:hover {
      background: #c7d2fe;
    }
  `;
  document.head.appendChild(style);
}

/**
 * Inject overlay HTML into the page.
 */
function injectOverlay() {
  if (overlayInjected) return;
  
  injectOverlayCSS();
  
  const overlayHTML = `
    <div id="pagesage-overlay" class="pagesage-overlay">
      <div class="pagesage-overlay-header" id="pagesage-overlay-header">
        <div class="pagesage-overlay-title">PageSage AI</div>
        <div class="pagesage-overlay-controls">
          <button id="pagesage-toggle" class="pagesage-btn-icon" title="Minimize/Maximize">−</button>
          <button id="pagesage-close" class="pagesage-btn-icon" title="Close">×</button>
        </div>
      </div>
      <div class="pagesage-overlay-body" id="pagesage-overlay-body">
        <button id="pagesage-preview" class="pagesage-btn-secondary">
          Select a region
        </button>

        <label class="pagesage-label" for="pagesage-instruction">
          What would you like to do with this page?
        </label>
        <textarea
          id="pagesage-instruction"
          class="pagesage-textarea"
          rows="3"
          placeholder="Examples: Summarize this page in 5 bullet points; Explain this article in simple terms..."
        ></textarea>

        <div class="pagesage-preset-row" id="pagesage-preset-row" style="display: none;">
          <!-- Presets will be dynamically generated here -->
        </div>

        <button id="pagesage-run" class="pagesage-btn-primary">
          Ask PageSage
        </button>

        <button id="pagesage-agent-toggle" class="pagesage-btn-secondary">
          🤖 Agentic Mode
        </button>

        <div id="pagesage-status" class="pagesage-status"></div>

        <section class="pagesage-output-section" id="pagesage-output-section">
          <div class="pagesage-output-header">
            <span>Answer</span>
            <div style="display: flex; gap: 8px; align-items: center;">
              <button id="pagesage-chat-toggle" class="pagesage-btn-link small" style="display: none;" title="Enable chat mode">
                💬 Chat
              </button>
              <button id="pagesage-copy" class="pagesage-btn-link small" disabled>
                Copy
              </button>
            </div>
          </div>
          <pre id="pagesage-answer" class="pagesage-output"></pre>
          <div class="pagesage-resize-handle" id="pagesage-resize-handle"></div>
        </section>

        <section class="pagesage-chat-section" id="pagesage-chat-section" style="display: none;">
          <div class="pagesage-chat-header">
            <span>Chat</span>
            <div style="display: flex; gap: 8px; align-items: center;">
              <button id="pagesage-chat-clear" class="pagesage-btn-link small">Clear History</button>
              <button id="pagesage-chat-close" class="pagesage-btn-link small">Close</button>
            </div>
          </div>
          <div class="pagesage-chat-messages" id="pagesage-chat-messages"></div>
          <div class="pagesage-chat-input-container">
            <textarea
              id="pagesage-chat-input"
              class="pagesage-chat-input"
              rows="1"
              placeholder="Ask a follow-up question... (Ctrl+Enter or Cmd+Enter to send)"
            ></textarea>
            <button id="pagesage-chat-send" class="pagesage-chat-send-btn" disabled>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M2 7L14 1M14 1L10 15L7 8L2 7M14 1L2 7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </button>
          </div>
        </section>

        <section class="pagesage-agent-section" id="pagesage-agent-section" style="display: none;">
          <div class="pagesage-agent-header">
            <span>🤖 Agentic AI</span>
            <button id="pagesage-agent-stop" class="pagesage-btn-link small">Stop</button>
          </div>
          <div class="pagesage-agent-status" id="pagesage-agent-status">
            Ready to execute tasks...
          </div>
          <div class="pagesage-agent-log" id="pagesage-agent-log"></div>
          <div class="pagesage-agent-input-container">
            <textarea
              id="pagesage-agent-goal"
              class="pagesage-agent-input"
              rows="2"
              placeholder="What should the agent do? (e.g., 'Find and click the login button', 'Search for products under $50', 'Fill out the contact form')"
            ></textarea>
            <button id="pagesage-agent-start" class="pagesage-btn-primary" style="width: 100%; margin-top: 8px;">
              Start Agent
            </button>
          </div>
        </section>
      </div>
    </div>
  `;
  
  const tempDiv = document.createElement("div");
  tempDiv.innerHTML = overlayHTML;
  overlayElement = tempDiv.firstElementChild;
  document.body.appendChild(overlayElement);
  
  setupOverlayHandlers();
  overlayInjected = true;
}

/**
 * Setup event handlers for the overlay.
 */
function setupOverlayHandlers() {
  if (!overlayElement) return;
  
  const header = overlayElement.querySelector("#pagesage-overlay-header");
  const toggleBtn = overlayElement.querySelector("#pagesage-toggle");
  const closeBtn = overlayElement.querySelector("#pagesage-close");
  const instructionEl = overlayElement.querySelector("#pagesage-instruction");
  const runBtn = overlayElement.querySelector("#pagesage-run");
  const previewBtn = overlayElement.querySelector("#pagesage-preview");
  const copyBtn = overlayElement.querySelector("#pagesage-copy");
  const statusEl = overlayElement.querySelector("#pagesage-status");
  const answerEl = overlayElement.querySelector("#pagesage-answer");
  const outputSection = overlayElement.querySelector("#pagesage-output-section");
  const resizeHandle = overlayElement.querySelector("#pagesage-resize-handle");
  const chatToggleBtn = overlayElement.querySelector("#pagesage-chat-toggle");
  const chatSection = overlayElement.querySelector("#pagesage-chat-section");
  const chatMessagesEl = overlayElement.querySelector("#pagesage-chat-messages");
  const chatInputEl = overlayElement.querySelector("#pagesage-chat-input");
  const chatSendBtn = overlayElement.querySelector("#pagesage-chat-send");
  const chatCloseBtn = overlayElement.querySelector("#pagesage-chat-close");
  const chatClearBtn = overlayElement.querySelector("#pagesage-chat-clear");
  const presetRow = overlayElement.querySelector("#pagesage-preset-row");
  const agentToggleBtn = overlayElement.querySelector("#pagesage-agent-toggle");
  const agentSection = overlayElement.querySelector("#pagesage-agent-section");
  const agentStatusEl = overlayElement.querySelector("#pagesage-agent-status");
  const agentLogEl = overlayElement.querySelector("#pagesage-agent-log");
  const agentGoalEl = overlayElement.querySelector("#pagesage-agent-goal");
  const agentStartBtn = overlayElement.querySelector("#pagesage-agent-start");
  const agentStopBtn = overlayElement.querySelector("#pagesage-agent-stop");
  
  let conversationHistory = [];
  let agentRunning = false;
  let agentStopRequested = false;
  let presetsGenerated = false;
  // Normalize URL: remove hash and trailing slash for consistent storage
  const currentUrl = (() => {
    const url = new URL(window.location.href);
    url.hash = '';
    let path = url.pathname;
    if (path.endsWith('/') && path.length > 1) {
      path = path.slice(0, -1);
    }
    url.pathname = path;
    return url.href;
  })();
  
  // Chat history functions
  async function loadChatHistory() {
    try {
      // Ensure elements are available
      if (!chatMessagesEl || !chatToggleBtn || !chatSection) {
        console.warn("Chat elements not ready, retrying...");
        setTimeout(loadChatHistory, 100);
        return;
      }

      console.log("Loading chat history for URL:", currentUrl);
      const response = await chrome.runtime.sendMessage({
        type: "PAGE_SAGE_GET_CHAT_HISTORY",
        payload: { url: currentUrl }
      });
      
      console.log("Chat history response:", response);
      
      if (response?.ok && response.history && response.history.length > 0) {
        conversationHistory = response.history;
        console.log("Loaded chat history with", conversationHistory.length, "messages");
        
        // Render all messages
        chatMessagesEl.innerHTML = "";
        for (const msg of conversationHistory) {
          // Map stored role "assistant" to display role "ai" for CSS compatibility
          const displayRole = msg.role === "assistant" ? "ai" : msg.role;
          addChatMessage(displayRole, msg.content);
        }
        
        // Show chat toggle button and open chat section if there's history
        chatToggleBtn.style.display = "inline-block";
        chatSection.style.display = "flex";
        
        // Also show the answer section with the last assistant message if available
        const lastAssistantMsg = conversationHistory.filter(m => m.role === "assistant").pop();
        if (lastAssistantMsg && answerEl) {
          answerEl.textContent = lastAssistantMsg.content;
          copyBtn.disabled = false;
        }
      } else {
        console.log("No chat history found for this URL");
      }
      
      // Generate presets after loading chat history (ensures DOM is ready)
      // Only generate if not already generated
      if (!presetsGenerated) {
        generateAndDisplayPresets();
      }
    } catch (err) {
      console.error("Load chat history error:", err);
      // Still try to generate presets even if history loading fails
      // Only generate if not already generated
      if (!presetsGenerated) {
        generateAndDisplayPresets();
      }
    }
  }

  async function saveChatHistory() {
    try {
      console.log("Saving chat history for URL:", currentUrl, "with", conversationHistory.length, "messages");
      const response = await chrome.runtime.sendMessage({
        type: "PAGE_SAGE_SAVE_CHAT_HISTORY",
        payload: { url: currentUrl, conversationHistory }
      });
      if (response?.ok) {
        console.log("Chat history saved successfully");
      } else {
        console.error("Failed to save chat history:", response?.error || "Unknown error");
      }
    } catch (err) {
      console.error("Save chat history error:", err);
    }
  }

  async function clearChatHistory() {
    try {
      const response = await chrome.runtime.sendMessage({
        type: "PAGE_SAGE_CLEAR_CHAT_HISTORY",
        payload: { url: currentUrl }
      });
      
      if (response?.ok) {
        conversationHistory = [];
        chatMessagesEl.innerHTML = "";
        setOverlayStatus("Chat history cleared.", "success");
      }
    } catch (err) {
      console.error("Clear chat history error:", err);
      setOverlayStatus("Failed to clear chat history.", "error");
    }
  }
  
  // Load chat history on initialization
  loadChatHistory();
  
  // Generate and display presets
  async function generateAndDisplayPresets() {
    // Prevent duplicate generation
    if (presetsGenerated) {
      console.log("Presets already generated, skipping");
      return;
    }
    
    try {
      if (!presetRow) {
        console.warn("Preset row element not found");
        return;
      }

      // Mark as generating to prevent duplicate calls
      presetsGenerated = true;

      // Get user persona
      const personaResponse = await chrome.runtime.sendMessage({
        type: "PAGE_SAGE_GET_USER_PERSONA"
      });
      const userPersona = personaResponse?.ok ? personaResponse.persona : "";

      // Get page content
      const pageContent = extractMainContent();
      if (!pageContent || pageContent.length < 50) {
        console.log("Not enough page content to generate presets");
        presetsGenerated = false; // Reset flag if we can't generate
        return; // Not enough content to generate presets
      }

      console.log("Generating presets with content length:", pageContent.length);

      // Generate presets
      const response = await chrome.runtime.sendMessage({
        type: "PAGE_SAGE_GENERATE_PRESETS",
        payload: { pageContent, userPersona }
      });

      console.log("Preset generation response:", response);

      if (response?.ok && response.presets && response.presets.length > 0) {
        displayPresets(response.presets);
      } else {
        const errorMsg = response?.error || "Unknown error";
        console.warn("Preset generation failed:", errorMsg);
        // Don't show error to user - presets are optional
        // Reset flag on failure so it can be retried if needed
        presetsGenerated = false;
      }
    } catch (err) {
      console.error("Preset generation error:", err);
      // Silently fail - presets are optional
      // Reset flag on error so it can be retried if needed
      presetsGenerated = false;
    }
  }

  function displayPresets(presets) {
    if (!presetRow) {
      console.warn("Preset row element not found in displayPresets");
      return;
    }
    
    if (!presets || presets.length === 0) {
      console.log("No presets to display");
      return;
    }
    
    presetRow.innerHTML = "";
    for (const preset of presets) {
      const chip = document.createElement("button");
      chip.className = "pagesage-chip";
      chip.textContent = preset;
      chip.dataset.preset = preset;
      chip.addEventListener("click", () => {
        instructionEl.value = preset;
        instructionEl.focus();
      });
      presetRow.appendChild(chip);
    }
    presetRow.style.display = "flex";
    console.log("Displayed", presets.length, "presets");
  }

  // Generate presets after a short delay to allow page to fully load
  // Only if not already generated by loadChatHistory
  setTimeout(() => {
    if (!presetsGenerated) {
      generateAndDisplayPresets();
    }
  }, 500);
  
  // Dragging
  header.addEventListener("mousedown", (e) => {
    if (e.target.closest("button")) return;
    isDragging = true;
    const rect = overlayElement.getBoundingClientRect();
    dragOffset.x = e.clientX - rect.left;
    dragOffset.y = e.clientY - rect.top;
    document.addEventListener("mousemove", handleDrag);
    document.addEventListener("mouseup", stopDrag);
  });
  
  function handleDrag(e) {
    if (!isDragging) return;
    const x = e.clientX - dragOffset.x;
    const y = e.clientY - dragOffset.y;
    overlayElement.style.left = `${Math.max(0, Math.min(x, window.innerWidth - overlayElement.offsetWidth))}px`;
    overlayElement.style.top = `${Math.max(0, Math.min(y, window.innerHeight - overlayElement.offsetHeight))}px`;
    overlayElement.style.right = "auto";
  }
  
  function stopDrag() {
    isDragging = false;
    document.removeEventListener("mousemove", handleDrag);
    document.removeEventListener("mouseup", stopDrag);
  }
  
  // Toggle minimize/maximize
  toggleBtn.addEventListener("click", () => {
    isMinimized = !isMinimized;
    if (isMinimized) {
      overlayElement.classList.add("minimized");
      toggleBtn.textContent = "+";
    } else {
      overlayElement.classList.remove("minimized");
      toggleBtn.textContent = "−";
    }
  });
  
  // Close overlay
  closeBtn.addEventListener("click", () => {
    if (overlayElement) {
      overlayElement.remove();
      overlayInjected = false;
      overlayElement = null;
    }
  });
  
  // Preview mode toggle
  previewBtn.addEventListener("click", async () => {
    if (previewModeActive) {
      disablePreviewMode();
      previewBtn.textContent = "Select a region";
      previewBtn.classList.remove("pagesage-btn-danger");
      previewBtn.classList.add("pagesage-btn-secondary");
      setOverlayStatus("Preview mode disabled.", "success");
    } else {
      enablePreviewMode();
      previewBtn.textContent = "Exit Preview";
      previewBtn.classList.add("pagesage-btn-danger");
      previewBtn.classList.remove("pagesage-btn-secondary");
      setOverlayStatus("Preview mode active. Click on any region to select it. Press ESC to exit.", "info");
    }
  });
  
  // Run button
  runBtn.addEventListener("click", async () => {
    const instruction = (instructionEl.value || "").trim();
    if (!instruction) {
      setOverlayStatus("Please enter what you want PageSage to do with this page.", "error");
      instructionEl.focus();
      return;
    }
    
    runBtn.disabled = true;
    instructionEl.disabled = true;
    answerEl.textContent = "";
    copyBtn.disabled = true;
    setOverlayStatus("Reading page and asking the model...", "info");
    runBtn.textContent = "Working...";
    
    try {
      const pageContent = previewModeActive && selectedElement 
        ? getSelectedContent() 
        : extractMainContent();
      
      if (!pageContent || pageContent.length < 50) {
        setOverlayStatus("This page does not seem to have enough readable content.", "error");
        runBtn.disabled = false;
        instructionEl.disabled = false;
        runBtn.textContent = "Ask PageSage";
        return;
      }
      
      const response = await chrome.runtime.sendMessage({
        type: "PAGE_SAGE_CALL_LLM",
        payload: { pageContent, userInstruction: instruction }
      });
      
      if (!response?.ok) {
        setOverlayStatus(`Model call failed. ${response?.error || ""}`.trim(), "error");
      } else {
        const answer = response.answer || "";
        answerEl.textContent = answer;
        copyBtn.disabled = !answer;
        
        // Initialize chat mode with first answer, including the user instruction for context
        conversationHistory = [
          { role: "user", content: instruction },
          { role: "assistant", content: answer }
        ];
        
        // Clear previous chat messages if any
        chatMessagesEl.innerHTML = "";
        // Display both user and assistant messages to match stored history
        addChatMessage("user", instruction);
        addChatMessage("ai", answer);
        
        // Save chat history
        await saveChatHistory();
        
        // Show chat toggle button
        chatToggleBtn.style.display = "inline-block";
        
        setOverlayStatus("Done.", "success");
      }
    } catch (err) {
      console.error("PageSage overlay error:", err);
      setOverlayStatus(err?.message || String(err), "error");
    } finally {
      runBtn.disabled = false;
      instructionEl.disabled = false;
      runBtn.textContent = "Ask PageSage";
    }
  });
  
  // Copy button
  copyBtn.addEventListener("click", async () => {
    const text = answerEl.textContent || "";
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setOverlayStatus("Copied to clipboard.", "success");
    } catch (err) {
      console.error("Copy failed:", err);
      setOverlayStatus("Could not copy to clipboard.", "error");
    }
  });

  // Chat mode functions
  function addChatMessage(role, content) {
    const messageDiv = document.createElement("div");
    messageDiv.className = `pagesage-chat-message ${role}`;
    
    const avatar = document.createElement("div");
    avatar.className = "pagesage-chat-message-avatar";
    avatar.textContent = role === "user" ? "U" : "AI";
    
    const contentDiv = document.createElement("div");
    contentDiv.className = "pagesage-chat-message-content";
    
    const bubble = document.createElement("div");
    bubble.className = "pagesage-chat-message-bubble";
    bubble.textContent = content;
    
    contentDiv.appendChild(bubble);
    messageDiv.appendChild(avatar);
    messageDiv.appendChild(contentDiv);
    chatMessagesEl.appendChild(messageDiv);
    
    // Scroll to bottom
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
  }

  function showLoadingIndicator() {
    const loadingDiv = document.createElement("div");
    loadingDiv.className = "pagesage-chat-message ai";
    loadingDiv.id = "pagesage-chat-loading";
    
    const avatar = document.createElement("div");
    avatar.className = "pagesage-chat-message-avatar";
    avatar.textContent = "AI";
    
    const contentDiv = document.createElement("div");
    contentDiv.className = "pagesage-chat-message-content";
    
    const loadingBubble = document.createElement("div");
    loadingBubble.className = "pagesage-chat-loading";
    loadingBubble.innerHTML = `
      <div class="pagesage-chat-loading-dot"></div>
      <div class="pagesage-chat-loading-dot"></div>
      <div class="pagesage-chat-loading-dot"></div>
    `;
    
    contentDiv.appendChild(loadingBubble);
    loadingDiv.appendChild(avatar);
    loadingDiv.appendChild(contentDiv);
    chatMessagesEl.appendChild(loadingDiv);
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
    
    return loadingDiv;
  }

  function removeLoadingIndicator() {
    const loading = chatMessagesEl.querySelector("#pagesage-chat-loading");
    if (loading) loading.remove();
  }

  async function sendChatMessage() {
    const message = (chatInputEl.value || "").trim();
    if (!message) return;

    chatInputEl.value = "";
    chatSendBtn.disabled = true;
    adjustChatInputHeight();

    // Add user message
    addChatMessage("user", message);
    conversationHistory.push({ role: "user", content: message });
    // Don't save yet - wait for AI response to ensure balanced conversation

    // Show loading
    const loadingEl = showLoadingIndicator();

    try {
      const response = await chrome.runtime.sendMessage({
        type: "PAGE_SAGE_CALL_LLM_CHAT",
        payload: {
          conversationHistory,
          pageContent: previewModeActive && selectedElement 
            ? getSelectedContent() 
            : extractMainContent()
        }
      });

      removeLoadingIndicator();

      if (!response?.ok) {
        const errorMsg = `Error: ${response?.error || "Unknown error"}`;
        addChatMessage("ai", errorMsg);
        // Add error message to history to maintain conversation balance
        conversationHistory.push({ role: "assistant", content: errorMsg });
        await saveChatHistory();
      } else {
        const aiResponse = response.answer || "";
        addChatMessage("ai", aiResponse);
        conversationHistory.push({ role: "assistant", content: aiResponse });
        await saveChatHistory();
      }
    } catch (err) {
      removeLoadingIndicator();
      console.error("Chat error:", err);
      const errorMsg = `Error: ${err?.message || String(err)}`;
      addChatMessage("ai", errorMsg);
      // Add error message to history to maintain conversation balance
      conversationHistory.push({ role: "assistant", content: errorMsg });
      await saveChatHistory();
    } finally {
      chatSendBtn.disabled = false;
      chatInputEl.focus();
    }
  }

  function adjustChatInputHeight() {
    chatInputEl.style.height = "auto";
    chatInputEl.style.height = `${Math.min(chatInputEl.scrollHeight, 120)}px`;
  }

  // Chat toggle button
  chatToggleBtn.addEventListener("click", () => {
    chatSection.style.display = chatSection.style.display === "none" ? "flex" : "none";
    if (chatSection.style.display !== "none") {
      chatInputEl.focus();
    }
  });

  // Chat close button
  chatCloseBtn.addEventListener("click", () => {
    chatSection.style.display = "none";
  });

  // Chat clear history button
  chatClearBtn.addEventListener("click", async () => {
    if (confirm("Are you sure you want to clear the chat history for this page?")) {
      await clearChatHistory();
    }
  });

  // Agentic AI functions
  function addAgentLog(message, type = "action") {
    const entry = document.createElement("div");
    entry.className = `pagesage-agent-log-entry ${type}`;
    entry.textContent = `[${new Date().toLocaleTimeString()}] ${message}`;
    agentLogEl.appendChild(entry);
    agentLogEl.scrollTop = agentLogEl.scrollHeight;
  }

  function updateAgentStatus(message, type = "") {
    agentStatusEl.textContent = message;
    agentStatusEl.className = `pagesage-agent-status ${type}`;
  }

  function getPageStructure() {
    const structure = {
      url: window.location.href,
      title: document.title,
      buttons: [],
      links: [],
      inputs: [],
      selectors: [],
      text: getVisibleText(document.body).substring(0, 2000)
    };

    // Find interactive elements
    document.querySelectorAll("button, a, input, select, textarea, [role='button'], [onclick]").forEach((el, idx) => {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      
      const text = el.textContent?.trim() || el.value || el.placeholder || el.title || el.ariaLabel || "";
      const tag = el.tagName.toLowerCase();
      const id = el.id || `element_${idx}`;
      const className = el.className || "";
      
      const elementInfo = {
        id,
        tag,
        text: text.substring(0, 100),
        visible: rect.top >= 0 && rect.left >= 0 && rect.top < window.innerHeight && rect.left < window.innerWidth,
        position: { top: rect.top, left: rect.left }
      };

      if (tag === "button" || el.getAttribute("role") === "button" || el.onclick) {
        structure.buttons.push(elementInfo);
      } else if (tag === "a") {
        structure.links.push(elementInfo);
      } else if (tag === "input" || tag === "textarea" || tag === "select") {
        elementInfo.type = el.type || tag;
        elementInfo.placeholder = el.placeholder || "";
        structure.inputs.push(elementInfo);
      }
    });

    return structure;
  }

  async function executeAction(action) {
    try {
      // Validate action object
      if (!action || !action.type) {
        addAgentLog(`Invalid action object: ${JSON.stringify(action)}`, "error");
        return false;
      }

      const description = action.description || action.type;
      addAgentLog(`Executing: ${action.type} - ${description}`, "action");
      
      switch (action.type) {
        case "click":
          const clickEl = document.querySelector(action.selector) || 
                         Array.from(document.querySelectorAll("button, a, [role='button']")).find(el => 
                           (action.text && el.textContent?.includes(action.text)) || 
                           (action.elementId && el.id === action.elementId)
                         );
          if (clickEl) {
            clickEl.scrollIntoView({ behavior: "smooth", block: "center" });
            await new Promise(resolve => setTimeout(resolve, 500));
            clickEl.click();
            addAgentLog(`Clicked: ${action.text || action.selector || action.elementId}`, "success");
            return true;
          } else {
            addAgentLog(`Could not find element to click: ${action.text || action.selector || action.elementId}`, "error");
          }
          break;

        case "type":
          const inputEl = document.querySelector(action.selector) || 
                         Array.from(document.querySelectorAll("input, textarea")).find(el => 
                           (action.elementId && el.id === action.elementId) || 
                           (action.hint && el.placeholder?.includes(action.hint))
                         );
          if (inputEl && action.value) {
            inputEl.focus();
            inputEl.value = action.value;
            inputEl.dispatchEvent(new Event("input", { bubbles: true }));
            inputEl.dispatchEvent(new Event("change", { bubbles: true }));
            addAgentLog(`Typed into ${action.selector || action.hint || action.elementId}: ${action.value}`, "success");
            return true;
          } else {
            addAgentLog(`Could not find input field or missing value`, "error");
          }
          break;

        case "scroll":
          const direction = action.direction || "down";
          window.scrollBy(0, direction === "down" ? 500 : -500);
          await new Promise(resolve => setTimeout(resolve, 1000));
          addAgentLog(`Scrolled ${direction}`, "success");
          return true;

        case "wait":
          // Ensure duration is a valid number, default to 3000ms for page loads
          const duration = typeof action.duration === "number" && action.duration > 0 
            ? Math.min(action.duration, 10000) // Cap at 10 seconds
            : 3000; // Default 3 seconds for page loads
          addAgentLog(`Waiting ${duration}ms...`, "thinking");
          await new Promise(resolve => setTimeout(resolve, duration));
          addAgentLog(`Waited ${duration}ms`, "success");
          return true;

        case "search":
          const searchInput = document.querySelector('input[type="search"], input[placeholder*="search" i], input[name*="search" i]') ||
                             Array.from(document.querySelectorAll("input")).find(el => 
                               el.type === "text" && (el.placeholder?.toLowerCase().includes("search") || el.name?.toLowerCase().includes("search"))
                             );
          if (searchInput && action.query) {
            searchInput.focus();
            searchInput.value = action.query;
            searchInput.dispatchEvent(new Event("input", { bubbles: true }));
            
            // Try to trigger search
            const searchButton = document.querySelector('button[type="submit"], input[type="submit"]') ||
                               searchInput.closest("form")?.querySelector("button, input[type='submit']");
            if (searchButton) {
              await new Promise(resolve => setTimeout(resolve, 500));
              searchButton.click();
            } else {
              searchInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
            }
            addAgentLog(`Searched for: ${action.query}`, "success");
            await new Promise(resolve => setTimeout(resolve, 2000));
            return true;
          } else {
            addAgentLog(`Could not find search input or missing query`, "error");
          }
          break;

        case "stop":
          addAgentLog(`Agent decided to stop`, "thinking");
          return true;

        default:
          addAgentLog(`Unknown action type: ${action.type}`, "error");
          return false;
      }
      
      addAgentLog(`Failed to execute: ${action.type}`, "error");
      return false;
    } catch (err) {
      addAgentLog(`Error executing action: ${err.message || String(err)}`, "error");
      console.error("Action execution error:", err, action);
      return false;
    }
  }

  async function planNextAction(goal, pageStructure, previousActions = []) {
    try {
      const response = await chrome.runtime.sendMessage({
        type: "PAGE_SAGE_AGENT_PLAN",
        payload: {
          goal,
          pageStructure,
          previousActions: previousActions.slice(-5) // Last 5 actions for context
        }
      });

      if (response?.ok && response.action) {
        // Validate and normalize action
        const action = response.action;
        if (!action.type) {
          addAgentLog(`Invalid action from LLM: missing type`, "error");
          return null;
        }
        
        // Ensure required fields are present
        if (action.type === "wait" && !action.duration) {
          action.duration = 3000; // Default wait time
        }
        if (action.type === "scroll" && !action.direction) {
          action.direction = "down";
        }
        
        return action;
      }
      
      if (response?.error) {
        addAgentLog(`Planning error: ${response.error}`, "error");
      }
      
      return null;
    } catch (err) {
      addAgentLog(`Planning error: ${err.message || String(err)}`, "error");
      console.error("Plan next action error:", err);
      return null;
    }
  }

  async function checkGoalAchieved(goal, pageStructure) {
    try {
      const response = await chrome.runtime.sendMessage({
        type: "PAGE_SAGE_AGENT_CHECK",
        payload: { goal, pageStructure }
      });

      return response?.ok && response.achieved === true;
    } catch (err) {
      return false;
    }
  }

  async function runAgent(goal) {
    if (agentRunning) return;
    
    agentRunning = true;
    agentStopRequested = false;
    agentLogEl.innerHTML = "";
    updateAgentStatus("Agent is running...", "running");
    agentStartBtn.disabled = true;
    agentGoalEl.disabled = true;
    
    const maxSteps = 20;
    let stepCount = 0;
    const actionHistory = [];

    try {
      addAgentLog(`Starting agent with goal: "${goal}"`, "thinking");
      
      while (stepCount < maxSteps && !agentStopRequested) {
        stepCount++;
        addAgentLog(`Step ${stepCount}: Analyzing page...`, "thinking");
        
        const pageStructure = getPageStructure();
        
        // Check if goal is achieved
        const achieved = await checkGoalAchieved(goal, pageStructure);
        if (achieved) {
          addAgentLog("Goal achieved! ✅", "success");
          updateAgentStatus("Goal achieved successfully!", "success");
          break;
        }

        // Plan next action
        addAgentLog("Planning next action...", "thinking");
        const action = await planNextAction(goal, pageStructure, actionHistory);
        
        if (!action || action.type === "stop") {
          addAgentLog("No more actions to take or agent decided to stop.", "thinking");
          break;
        }

        // Execute action
        const success = await executeAction(action);
        actionHistory.push({ ...action, success, step: stepCount });
        
        if (!success && action.type !== "wait") {
          addAgentLog(`Action failed, trying alternative approach...`, "error");
        }

        // Wait for page to update
        await new Promise(resolve => setTimeout(resolve, 1500));
      }

      if (stepCount >= maxSteps) {
        addAgentLog("Reached maximum steps. Stopping.", "error");
        updateAgentStatus("Reached maximum steps limit.", "error");
      } else if (agentStopRequested) {
        addAgentLog("Agent stopped by user.", "error");
        updateAgentStatus("Stopped by user.", "error");
      }
    } catch (err) {
      addAgentLog(`Agent error: ${err?.message || String(err)}`, "error");
      updateAgentStatus(`Error: ${err?.message || String(err)}`, "error");
    } finally {
      agentRunning = false;
      agentStartBtn.disabled = false;
      agentGoalEl.disabled = false;
      if (!agentStopRequested) {
        updateAgentStatus("Agent finished.", "");
      }
    }
  }

  // Agent toggle button
  agentToggleBtn.addEventListener("click", () => {
    agentSection.style.display = agentSection.style.display === "none" ? "flex" : "none";
    if (agentSection.style.display !== "none") {
      agentGoalEl.focus();
    }
  });

  // Agent start button
  agentStartBtn.addEventListener("click", () => {
    const goal = (agentGoalEl.value || "").trim();
    if (!goal) {
      updateAgentStatus("Please enter a goal for the agent.", "error");
      agentGoalEl.focus();
      return;
    }
    runAgent(goal);
  });

  // Agent stop button
  agentStopBtn.addEventListener("click", () => {
    if (agentRunning) {
      agentStopRequested = true;
      updateAgentStatus("Stopping agent...", "error");
    }
  });

  // Chat input handlers
  chatInputEl.addEventListener("input", () => {
    adjustChatInputHeight();
    chatSendBtn.disabled = !chatInputEl.value.trim();
  });

  chatInputEl.addEventListener("keydown", (e) => {
    // Send message only with Ctrl+Enter (or Cmd+Enter on Mac)
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      if (!chatSendBtn.disabled) {
        sendChatMessage();
      }
    }
    // Allow regular Enter for line breaks
  });

  // Chat send button
  chatSendBtn.addEventListener("click", sendChatMessage);

  // Resize handle for answer container
  let isResizing = false;
  let resizeStartY = 0;
  let resizeStartHeight = 0;

  resizeHandle.addEventListener("mousedown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    isResizing = true;
    resizeStartY = e.clientY;
    resizeStartHeight = outputSection.offsetHeight;
    document.addEventListener("mousemove", handleResize);
    document.addEventListener("mouseup", stopResize);
  });

  function handleResize(e) {
    if (!isResizing) return;
    const deltaY = e.clientY - resizeStartY;
    const newHeight = Math.max(120, Math.min(600, resizeStartHeight + deltaY));
    outputSection.style.height = `${newHeight}px`;
    // Adjust the answer element height to fill the container
    const headerHeight = outputSection.querySelector(".pagesage-output-header").offsetHeight;
    const padding = 16; // 8px top + 8px bottom
    answerEl.style.height = `${newHeight - headerHeight - padding}px`;
  }

  function stopResize() {
    isResizing = false;
    document.removeEventListener("mousemove", handleResize);
    document.removeEventListener("mouseup", stopResize);
    // Save the height preference
    chrome.storage.local.set({
      pagesage_answer_height: outputSection.offsetHeight
    });
  }

  // Load saved height preference
  chrome.storage.local.get(["pagesage_answer_height"], (result) => {
    if (result.pagesage_answer_height) {
      const savedHeight = result.pagesage_answer_height;
      outputSection.style.height = `${savedHeight}px`;
      const headerHeight = outputSection.querySelector(".pagesage-output-header").offsetHeight;
      const padding = 16;
      answerEl.style.height = `${savedHeight - headerHeight - padding}px`;
    }
  });
}

/**
 * Set status message in overlay.
 */
function setOverlayStatus(text, type = "info") {
  if (!overlayElement) return;
  const statusEl = overlayElement.querySelector("#pagesage-status");
  if (!statusEl) return;
  statusEl.textContent = text || "";
  statusEl.className = `pagesage-status ${type}`;
}

/**
 * Show the overlay.
 */
function showOverlay() {
  if (!overlayInjected) {
    injectOverlay();
  }
  if (overlayElement) {
    overlayElement.style.display = "flex";
  }
}

/**
 * Hide the overlay.
 */
function hideOverlay() {
  if (overlayElement) {
    overlayElement.style.display = "none";
  }
}

/**
 * Check if a domain matches a pattern (supports wildcards).
 */
function domainMatches(domain, pattern) {
  if (!pattern) return false;
  
  // Convert wildcard pattern to regex
  const regexPattern = pattern
    .replace(/\./g, "\\.")
    .replace(/\*/g, ".*");
  const regex = new RegExp(`^${regexPattern}$`, "i");
  
  return regex.test(domain);
}

/**
 * Check if current page should show overlay based on domain filters.
 */
async function shouldShowOverlay() {
  return new Promise((resolve) => {
    chrome.storage.local.get(
      ["pagesage_include_domains", "pagesage_exclude_domains"],
      (result) => {
        const includeDomains = result.pagesage_include_domains || [];
        const excludeDomains = result.pagesage_exclude_domains || [];
        
        const currentHost = window.location.hostname;
        
        // Check exclude first (exclude takes precedence)
        for (const excludePattern of excludeDomains) {
          if (domainMatches(currentHost, excludePattern)) {
            resolve(false);
            return;
          }
        }
        
        // If include list is empty, show on all pages (unless excluded)
        if (includeDomains.length === 0) {
          resolve(true);
          return;
        }
        
        // Check if current domain matches any include pattern
        for (const includePattern of includeDomains) {
          if (domainMatches(currentHost, includePattern)) {
            resolve(true);
            return;
          }
        }
        
        // No match in include list
        resolve(false);
      }
    );
  });
}

/**
 * Auto-inject overlay when content script loads (if domain matches).
 */
async function tryAutoInjectOverlay() {
  const shouldShow = await shouldShowOverlay();
  if (shouldShow) {
    if (document.body) {
      injectOverlay();
    } else {
      document.addEventListener("DOMContentLoaded", () => {
        injectOverlay();
      });
    }
  }
}

// Try to auto-inject overlay
tryAutoInjectOverlay();

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "PAGE_SAGE_SHOW_OVERLAY") {
    try {
      showOverlay();
      sendResponse({ ok: true });
    } catch (err) {
      console.error("PageSage show overlay error:", err);
      sendResponse({
        ok: false,
        error: err?.message || String(err)
      });
    }
    return true;
  }

  if (message?.type === "PAGE_SAGE_HIDE_OVERLAY") {
    try {
      hideOverlay();
      sendResponse({ ok: true });
    } catch (err) {
      console.error("PageSage hide overlay error:", err);
      sendResponse({
        ok: false,
        error: err?.message || String(err)
      });
    }
    return true;
  }

  if (message?.type === "PAGE_SAGE_TOGGLE_OVERLAY") {
    try {
      const isVisible = overlayElement && overlayElement.style.display !== "none";
      if (isVisible) {
        hideOverlay();
        sendResponse({ ok: true, visible: false });
      } else {
        showOverlay();
        sendResponse({ ok: true, visible: true });
      }
    } catch (err) {
      console.error("PageSage toggle overlay error:", err);
      sendResponse({
        ok: false,
        error: err?.message || String(err)
      });
    }
    return true;
  }

  if (message?.type === "PAGE_SAGE_GET_OVERLAY_STATE") {
    try {
      const isVisible = overlayElement && overlayElement.style.display !== "none";
      sendResponse({ ok: true, visible: isVisible });
    } catch (err) {
      console.error("PageSage get overlay state error:", err);
      sendResponse({
        ok: false,
        error: err?.message || String(err)
      });
    }
    return true;
  }

  if (message?.type === "PAGE_SAGE_GET_MAIN_CONTENT") {
    try {
      const text = previewModeActive && selectedElement 
        ? getSelectedContent() 
        : extractMainContent();
      sendResponse({ ok: true, content: text });
    } catch (err) {
      console.error("PageSage content extraction error:", err);
      sendResponse({
        ok: false,
        error: err?.message || String(err)
      });
    }
    return true;
  }

  if (message?.type === "PAGE_SAGE_ENABLE_PREVIEW") {
    try {
      enablePreviewMode();
      // Update overlay preview button if it exists
      if (overlayElement) {
        const previewBtn = overlayElement.querySelector("#pagesage-preview");
        if (previewBtn) {
          previewBtn.textContent = "Exit Preview";
          previewBtn.classList.add("pagesage-btn-danger");
          previewBtn.classList.remove("pagesage-btn-secondary");
        }
      }
      sendResponse({ ok: true });
    } catch (err) {
      console.error("PageSage preview enable error:", err);
      sendResponse({
        ok: false,
        error: err?.message || String(err)
      });
    }
    return true;
  }

  if (message?.type === "PAGE_SAGE_DISABLE_PREVIEW") {
    try {
      disablePreviewMode();
      // Update overlay preview button if it exists
      if (overlayElement) {
        const previewBtn = overlayElement.querySelector("#pagesage-preview");
        if (previewBtn) {
          previewBtn.textContent = "Select a region";
          previewBtn.classList.remove("pagesage-btn-danger");
          previewBtn.classList.add("pagesage-btn-secondary");
        }
      }
      sendResponse({ ok: true });
    } catch (err) {
      console.error("PageSage preview disable error:", err);
      sendResponse({
        ok: false,
        error: err?.message || String(err)
      });
    }
    return true;
  }

  if (message?.type === "PAGE_SAGE_GET_SELECTED_CONTENT") {
    try {
      const text = getSelectedContent();
      sendResponse({ ok: true, content: text });
    } catch (err) {
      console.error("PageSage get selected content error:", err);
      sendResponse({
        ok: false,
        error: err?.message || String(err)
      });
    }
    return true;
  }

  return false;
});


