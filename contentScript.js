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
 * Get panel position preference from storage.
 */
async function getPanelPosition() {
  return new Promise((resolve) => {
    chrome.storage.local.get(["pagesage_panel_position"], (result) => {
      resolve(result.pagesage_panel_position || "top-right");
    });
  });
}

/**
 * Get saved panel position (custom dragged position).
 */
async function getSavedPanelPosition() {
  return new Promise((resolve) => {
    chrome.storage.local.get(["pagesage_panel_saved_position"], (result) => {
      resolve(result.pagesage_panel_saved_position || null);
    });
  });
}

/**
 * Save panel position (custom dragged position).
 */
async function savePanelPosition(position) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ pagesage_panel_saved_position: position }, () => {
      resolve();
    });
  });
}

/**
 * Apply position styles to overlay based on preference or saved position.
 */
async function applyPanelPosition(overlayElement) {
  if (!overlayElement) return;
  
  // First check if there's a saved custom position
  const savedPosition = await getSavedPanelPosition();
  
  if (savedPosition) {
    // Use saved custom position
    overlayElement.style.top = savedPosition.top || "";
    overlayElement.style.right = savedPosition.right || "";
    overlayElement.style.bottom = savedPosition.bottom || "";
    overlayElement.style.left = savedPosition.left || "";
    return;
  }
  
  // Otherwise use default position preference
  const position = await getPanelPosition();
  
  // Reset all position styles
  overlayElement.style.top = "";
  overlayElement.style.right = "";
  overlayElement.style.bottom = "";
  overlayElement.style.left = "";
  
  switch (position) {
    case "top-left":
      overlayElement.style.top = "20px";
      overlayElement.style.left = "20px";
      overlayElement.style.right = "auto";
      break;
    case "bottom-right":
      overlayElement.style.bottom = "20px";
      overlayElement.style.right = "20px";
      overlayElement.style.top = "auto";
      break;
    case "bottom-left":
      overlayElement.style.bottom = "20px";
      overlayElement.style.left = "20px";
      overlayElement.style.top = "auto";
      overlayElement.style.right = "auto";
      break;
    case "top-right":
    default:
      overlayElement.style.top = "20px";
      overlayElement.style.right = "20px";
      break;
  }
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
    @keyframes nebula-shake {
      0%, 100% { transform: translate(0, 0); }
      10% { transform: translate(-2px, -1px); }
      20% { transform: translate(2px, 1px); }
      30% { transform: translate(-1px, 2px); }
      40% { transform: translate(1px, -2px); }
      50% { transform: translate(-2px, 1px); }
      60% { transform: translate(2px, -1px); }
      70% { transform: translate(-1px, -2px); }
      80% { transform: translate(1px, 2px); }
      90% { transform: translate(-2px, 0); }
    }
    @keyframes nebula-pulse {
      0% { opacity: 1; }
      50% { opacity: 0.9; }
      100% { opacity: 1; }
    }
    @keyframes icon-rotate {
      from { transform: translate(-50%, -50%) rotate(0deg); }
      to { transform: translate(-50%, -50%) rotate(360deg); }
    }
    #pagesage-overlay.minimized {
      width: 48px !important;
      height: 48px !important;
      border-radius: 50% !important;
      padding: 0 !important;
      min-width: 48px !important;
      max-width: 48px !important;
      background: radial-gradient(circle at 30% 30%, rgba(139, 92, 246, 0.95), rgba(99, 102, 241, 0.9) 40%, rgba(59, 130, 246, 0.85) 70%, rgba(96, 165, 250, 0.8)) !important;
      background-size: 200% 200% !important;
      box-shadow: 
        0 0 25px rgba(139, 92, 246, 0.8),
        0 0 50px rgba(99, 102, 241, 0.6),
        0 0 75px rgba(59, 130, 246, 0.4),
        inset 0 0 25px rgba(255, 255, 255, 0.2) !important;
      transition: box-shadow 0.3s ease, width 0.3s ease, height 0.3s ease !important;
      position: fixed !important;
      overflow: visible !important;
      z-index: 2147483647 !important;
      display: flex !important;
      visibility: visible !important;
      opacity: 1 !important;
      animation: nebula-pulse 0.6s ease-out;
    }
    #pagesage-overlay.minimized:hover {
      animation: nebula-shake 0.4s ease-in-out infinite;
      box-shadow: 
        0 0 30px rgba(139, 92, 246, 1),
        0 0 60px rgba(99, 102, 241, 0.8),
        0 0 90px rgba(59, 130, 246, 0.6),
        inset 0 0 30px rgba(255, 255, 255, 0.25);
    }
    #pagesage-overlay.minimized .pagesage-overlay-body {
      display: none;
    }
    #pagesage-overlay.minimized .pagesage-overlay-header {
      border-radius: 50%;
      padding: 0;
      width: 48px;
      height: 48px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: move;
      background: transparent !important;
      box-shadow: none !important;
      position: relative;
      z-index: 0;
    }
    #pagesage-overlay.minimized .pagesage-overlay-title {
      display: none;
    }
    #pagesage-overlay.minimized .pagesage-overlay-controls {
      display: none;
    }
    #pagesage-overlay.minimized::before {
      content: "⚡";
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      color: rgba(255, 255, 255, 1);
      font-size: 24px;
      line-height: 1;
      filter: 
        drop-shadow(0 0 4px rgba(255, 255, 255, 1))
        drop-shadow(0 0 8px rgba(139, 92, 246, 0.8))
        drop-shadow(0 0 12px rgba(99, 102, 241, 0.6));
      z-index: 10;
      pointer-events: none;
      animation: icon-rotate 4s linear infinite;
      text-shadow: 0 0 10px rgba(255, 255, 255, 0.8);
    }
    #pagesage-overlay.minimized::after {
      content: "";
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
    .pagesage-tabs-section {
      border-radius: 10px;
      background: #ffffff;
      border: 1px solid #e5e7eb;
      display: flex;
      flex-direction: column;
      margin-top: 8px;
      overflow: hidden;
    }
    .pagesage-tabs-header {
      display: flex;
      border-bottom: 1px solid #e5e7eb;
      background: #f9fafb;
    }
    .pagesage-tab {
      flex: 1;
      padding: 10px 16px;
      border: none;
      background: transparent;
      font-size: 13px;
      font-weight: 500;
      color: #6b7280;
      cursor: pointer;
      transition: all 0.2s;
      border-bottom: 2px solid transparent;
      font-family: inherit;
    }
    .pagesage-tab:hover {
      background: #f3f4f6;
      color: #374151;
    }
    .pagesage-tab.pagesage-tab-active {
      color: #4f46e5;
      border-bottom-color: #4f46e5;
      background: #ffffff;
    }
    .pagesage-tab-content {
      display: none;
      flex-direction: column;
      padding: 12px;
      max-height: 500px;
      overflow-y: auto;
    }
    .pagesage-tab-content.pagesage-tab-content-active {
      display: flex;
    }
    .pagesage-summary-header {
      display: flex;
      justify-content: flex-end;
      margin-bottom: 8px;
    }
    .pagesage-summary-content {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .pagesage-chat-section-inline {
      margin-top: 12px;
      padding-top: 12px;
      border-top: 1px solid #e5e7eb;
    }
    .pagesage-chat-header-inline {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 8px;
      padding-bottom: 8px;
      border-bottom: 1px solid #e5e7eb;
    }
    .pagesage-chat-messages {
      overflow-y: auto;
      padding: 12px 0;
      display: flex;
      flex-direction: column;
      gap: 16px;
      min-height: 150px;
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
      padding: 12px 0 0 0;
      border-top: 1px solid #e5e7eb;
      align-items: flex-end;
      flex-shrink: 0;
      margin-top: 8px;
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
    .pagesage-preset-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 4px;
    }
    .pagesage-preset-loading {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 12px;
      font-size: 11px;
      color: #6b7280;
      font-style: italic;
    }
    .pagesage-preset-loading-spinner {
      width: 12px;
      height: 12px;
      border: 2px solid #e5e7eb;
      border-top-color: #4f46e5;
      border-radius: 50%;
      animation: pagesage-spin 0.8s linear infinite;
    }
    @keyframes pagesage-spin {
      to { transform: rotate(360deg); }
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
      text-align: left;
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
async function injectOverlay() {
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
        <section class="pagesage-tabs-section" id="pagesage-tabs-section">
          <div class="pagesage-tabs-header">
            <button class="pagesage-tab pagesage-tab-active" data-tab="summary" id="pagesage-tab-summary">
              Quick Summary
            </button>
            <button class="pagesage-tab" data-tab="interactive" id="pagesage-tab-interactive">
              Ask PageSage
            </button>
          </div>
          
          <div class="pagesage-tab-content pagesage-tab-content-active" id="pagesage-tab-content-summary">
            <div class="pagesage-summary-header">
              <button id="pagesage-summary-regenerate" class="pagesage-btn-link small" title="Regenerate summary">🔄 Regenerate</button>
            </div>
            <div class="pagesage-summary-content">
              <label class="pagesage-label" for="pagesage-summary-text">
                Page summary (you can edit this)
              </label>
              <textarea
                id="pagesage-summary-text"
                class="pagesage-textarea"
                rows="8"
                placeholder="Generating summary with page type, main subject, and key points..."
              ></textarea>
              <div style="display: flex; gap: 8px; margin-top: 8px;">
                <button id="pagesage-summary-save" class="pagesage-btn-primary" disabled>
                  Save to History
                </button>
              </div>
            </div>
          </div>

          <div class="pagesage-tab-content" id="pagesage-tab-content-interactive">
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

            <div id="pagesage-status" class="pagesage-status"></div>

            <section class="pagesage-output-section" id="pagesage-output-section">
              <div class="pagesage-output-header">
                <span>Answer</span>
                <div style="display: flex; gap: 8px; align-items: center;">
                  <button id="pagesage-copy" class="pagesage-btn-link small" disabled>
                    Copy
                  </button>
                </div>
              </div>
              <pre id="pagesage-answer" class="pagesage-output"></pre>
              <div class="pagesage-resize-handle" id="pagesage-resize-handle"></div>
            </section>

            <div class="pagesage-chat-section-inline">
              <div class="pagesage-chat-header-inline">
                <span style="font-weight: 600; font-size: 12px; color: #374151;">Chat</span>
                <button id="pagesage-chat-clear" class="pagesage-btn-link small">Clear History</button>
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
            </div>
          </div>
        </section>
      </div>
    </div>
  `;
  
  const tempDiv = document.createElement("div");
  tempDiv.innerHTML = overlayHTML;
  overlayElement = tempDiv.firstElementChild;
  document.body.appendChild(overlayElement);
  
  // Apply position preference or saved position
  await applyPanelPosition(overlayElement);
  
  setupOverlayHandlers();
  
  // Set default state to minimized (bubble) on initial load
  isMinimized = true;
  overlayElement.classList.add("minimized");
  const toggleBtn = overlayElement.querySelector("#pagesage-toggle");
  if (toggleBtn) {
    toggleBtn.textContent = "+";
  }
  
  // Ensure bubble is positioned correctly
  requestAnimationFrame(async () => {
    const savedPosition = await getSavedPanelPosition();
    if (savedPosition && savedPosition.top && savedPosition.left) {
      // Use saved position
      overlayElement.style.position = "fixed";
      overlayElement.style.left = savedPosition.left;
      overlayElement.style.top = savedPosition.top;
      overlayElement.style.right = "auto";
      overlayElement.style.bottom = "auto";
    } else {
      // Use default position preference
      const position = await getPanelPosition();
      const bubbleSize = 48;
      let defaultLeft, defaultTop;
      
      switch (position) {
        case "top-left":
          defaultLeft = "20px";
          defaultTop = "20px";
          break;
        case "bottom-right":
          defaultLeft = `${window.innerWidth - bubbleSize - 20}px`;
          defaultTop = `${window.innerHeight - bubbleSize - 20}px`;
          break;
        case "bottom-left":
          defaultLeft = "20px";
          defaultTop = `${window.innerHeight - bubbleSize - 20}px`;
          break;
        case "top-right":
        default:
          defaultLeft = `${window.innerWidth - bubbleSize - 20}px`;
          defaultTop = "20px";
          break;
      }
      
      overlayElement.style.position = "fixed";
      overlayElement.style.left = defaultLeft;
      overlayElement.style.top = defaultTop;
      overlayElement.style.right = "auto";
      overlayElement.style.bottom = "auto";
    }
  });
  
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
  const tabsSection = overlayElement.querySelector("#pagesage-tabs-section");
  const tabSummary = overlayElement.querySelector("#pagesage-tab-summary");
  const tabInteractive = overlayElement.querySelector("#pagesage-tab-interactive");
  const tabContentSummary = overlayElement.querySelector("#pagesage-tab-content-summary");
  const tabContentInteractive = overlayElement.querySelector("#pagesage-tab-content-interactive");
  const chatMessagesEl = overlayElement.querySelector("#pagesage-chat-messages");
  const chatInputEl = overlayElement.querySelector("#pagesage-chat-input");
  const chatSendBtn = overlayElement.querySelector("#pagesage-chat-send");
  const chatClearBtn = overlayElement.querySelector("#pagesage-chat-clear");
  const presetRow = overlayElement.querySelector("#pagesage-preset-row");
  
  let conversationHistory = [];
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
      if (!chatMessagesEl || !tabContentInteractive) {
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
        
        // Switch to interactive tab if there's history (to show chat)
        switchToTab("interactive");
        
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

      // Show loading indicator
      presetRow.innerHTML = `
        <div class="pagesage-preset-loading">
          <div class="pagesage-preset-loading-spinner"></div>
          <span>AI is generating preset options...</span>
        </div>
      `;
      presetRow.style.display = "flex";

      // Get user persona
      const personaResponse = await chrome.runtime.sendMessage({
        type: "PAGE_SAGE_GET_USER_PERSONA"
      });
      const userPersona = personaResponse?.ok ? personaResponse.persona : "";

      // Get page content
      const pageContent = extractMainContent();
      if (!pageContent || pageContent.length < 50) {
        console.log("Not enough page content to generate presets");
        presetRow.style.display = "none";
        presetRow.innerHTML = "";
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
        // Hide loading indicator on failure
        presetRow.style.display = "none";
        presetRow.innerHTML = "";
        // Don't show error to user - presets are optional
        // Reset flag on failure so it can be retried if needed
        presetsGenerated = false;
      }
    } catch (err) {
      console.error("Preset generation error:", err);
      // Hide loading indicator on error
      if (presetRow) {
        presetRow.style.display = "none";
        presetRow.innerHTML = "";
      }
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
  
  // Dragging - allow dragging both when minimized and expanded
  header.addEventListener("mousedown", (e) => {
    if (e.target.closest("button")) return;
    isDragging = true;
    const rect = overlayElement.getBoundingClientRect();
    dragOffset.x = e.clientX - rect.left;
    dragOffset.y = e.clientY - rect.top;
    document.addEventListener("mousemove", handleDrag);
    document.addEventListener("mouseup", stopDrag);
    e.preventDefault(); // Prevent text selection
  });
  
  function handleDrag(e) {
    if (!isDragging) return;
    const x = e.clientX - dragOffset.x;
    const y = e.clientY - dragOffset.y;
    
    // Calculate bounds based on whether minimized or not
    const width = isMinimized ? 48 : overlayElement.offsetWidth;
    const height = isMinimized ? 48 : overlayElement.offsetHeight;
    
    const maxX = window.innerWidth - width;
    const maxY = window.innerHeight - height;
    
    const clampedX = Math.max(0, Math.min(x, maxX));
    const clampedY = Math.max(0, Math.min(y, maxY));
    
    overlayElement.style.left = `${clampedX}px`;
    overlayElement.style.top = `${clampedY}px`;
    overlayElement.style.right = "auto";
    overlayElement.style.bottom = "auto";
  }
  
  async function stopDrag() {
    if (!isDragging) return;
    
    // Save the current position before resetting isDragging
    const rect = overlayElement.getBoundingClientRect();
    const savedPosition = {
      top: `${rect.top}px`,
      left: `${rect.left}px`,
      right: "auto",
      bottom: "auto"
    };
    
    isDragging = false;
    document.removeEventListener("mousemove", handleDrag);
    document.removeEventListener("mouseup", stopDrag);
    
    // Save position asynchronously
    await savePanelPosition(savedPosition);
  }
  
  /**
   * Adjust panel position to ensure it's fully visible within viewport.
   */
  async function adjustPanelPosition() {
    if (!overlayElement) return;
    
    // Wait for layout to update after removing minimized class
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    
    const rect = overlayElement.getBoundingClientRect();
    const panelWidth = rect.width;
    const panelHeight = rect.height;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    
    // Get current position
    const currentLeft = rect.left;
    const currentTop = rect.top;
    
    // Calculate adjusted position
    let adjustedLeft = currentLeft;
    let adjustedTop = currentTop;
    
    // Adjust horizontal position
    if (currentLeft < 0) {
      adjustedLeft = 20; // Move to left edge with padding
    } else if (currentLeft + panelWidth > viewportWidth) {
      adjustedLeft = Math.max(20, viewportWidth - panelWidth - 20); // Move to right edge with padding
    }
    
    // Adjust vertical position
    if (currentTop < 0) {
      adjustedTop = 20; // Move to top edge with padding
    } else if (currentTop + panelHeight > viewportHeight) {
      adjustedTop = Math.max(20, viewportHeight - panelHeight - 20); // Move to bottom edge with padding
    }
    
    // Only update if position changed
    if (adjustedLeft !== currentLeft || adjustedTop !== currentTop) {
      overlayElement.style.left = `${adjustedLeft}px`;
      overlayElement.style.top = `${adjustedTop}px`;
      overlayElement.style.right = "auto";
      overlayElement.style.bottom = "auto";
      
      // Save adjusted position
      const savedPosition = {
        top: `${adjustedTop}px`,
        left: `${adjustedLeft}px`,
        right: "auto",
        bottom: "auto"
      };
      await savePanelPosition(savedPosition);
    }
  }
  
  // Toggle minimize/maximize
  toggleBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    isMinimized = !isMinimized;
    if (isMinimized) {
      // When minimizing, position bubble center at mouse click position
      const mouseX = e.clientX;
      const mouseY = e.clientY;
      const bubbleSize = 48; // Size of minimized bubble
      const bubbleHalfSize = bubbleSize / 2;
      
      // Calculate position so bubble center is at mouse position
      const newLeft = mouseX - bubbleHalfSize;
      const newTop = mouseY - bubbleHalfSize;
      
      // Ensure bubble stays within viewport bounds
      const clampedLeft = Math.max(0, Math.min(newLeft, window.innerWidth - bubbleSize));
      const clampedTop = Math.max(0, Math.min(newTop, window.innerHeight - bubbleSize));
      
      // Add minimized class first
      overlayElement.classList.add("minimized");
      
      // Force position after a small delay to ensure CSS is applied
      requestAnimationFrame(() => {
        overlayElement.style.position = "fixed";
        overlayElement.style.left = `${clampedLeft}px`;
        overlayElement.style.top = `${clampedTop}px`;
        overlayElement.style.right = "auto";
        overlayElement.style.bottom = "auto";
        overlayElement.style.display = "flex";
        overlayElement.style.visibility = "visible";
        overlayElement.style.opacity = "1";
        overlayElement.style.zIndex = "2147483647";
      });
      
      // Save the new position
      const savedPosition = {
        top: `${clampedTop}px`,
        left: `${clampedLeft}px`,
        right: "auto",
        bottom: "auto"
      };
      await savePanelPosition(savedPosition);
      
      toggleBtn.textContent = "+";
    } else {
      overlayElement.classList.remove("minimized");
      toggleBtn.textContent = "−";
      // Adjust position to ensure panel is fully visible
      await adjustPanelPosition();
    }
  });
  
  // When minimized, clicking the overlay itself should restore (but not if dragging)
  let clickStartTime = 0;
  let clickStartPos = { x: 0, y: 0 };
  
  overlayElement.addEventListener("mousedown", (e) => {
    if (isMinimized && !e.target.closest("button")) {
      clickStartTime = Date.now();
      clickStartPos = { x: e.clientX, y: e.clientY };
    }
  });
  
  overlayElement.addEventListener("click", (e) => {
    if (isMinimized && !e.target.closest("button") && !isDragging) {
      // Only restore if it was a quick click (not a drag)
      const clickDuration = Date.now() - clickStartTime;
      const clickDistance = Math.sqrt(
        Math.pow(e.clientX - clickStartPos.x, 2) + 
        Math.pow(e.clientY - clickStartPos.y, 2)
      );
      
      // If click was quick (< 200ms) and didn't move much (< 5px), restore
      if (clickDuration < 200 && clickDistance < 5) {
        isMinimized = false;
        overlayElement.classList.remove("minimized");
        toggleBtn.textContent = "−";
        // Adjust position to ensure panel is fully visible
        adjustPanelPosition();
      }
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
        
        // Switch to interactive tab to show the conversation
        switchToTab("interactive");
        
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

  // Tab switching function
  function switchToTab(tabName) {
    // Remove active class from all tabs and content
    tabSummary.classList.remove("pagesage-tab-active");
    tabInteractive.classList.remove("pagesage-tab-active");
    tabContentSummary.classList.remove("pagesage-tab-content-active");
    tabContentInteractive.classList.remove("pagesage-tab-content-active");
    
    // Add active class to selected tab and content
    if (tabName === "summary") {
      tabSummary.classList.add("pagesage-tab-active");
      tabContentSummary.classList.add("pagesage-tab-content-active");
    } else if (tabName === "interactive") {
      tabInteractive.classList.add("pagesage-tab-active");
      tabContentInteractive.classList.add("pagesage-tab-content-active");
    }
  }

  // Tab click handlers
  tabSummary.addEventListener("click", () => switchToTab("summary"));
  tabInteractive.addEventListener("click", () => switchToTab("interactive"));

  // Chat clear history button
  chatClearBtn.addEventListener("click", async () => {
    if (confirm("Are you sure you want to clear the chat history for this page?")) {
      await clearChatHistory();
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

  // Auto-summary section handlers
  const summaryTextEl = overlayElement.querySelector("#pagesage-summary-text");
  const summarySaveBtn = overlayElement.querySelector("#pagesage-summary-save");
  const summaryRegenerateBtn = overlayElement.querySelector("#pagesage-summary-regenerate");
  
  let autoSummaryGenerated = false;
  let currentSummary = "";

  // Generate auto-summary
  async function generateAutoSummary() {
    if (autoSummaryGenerated) return; // Don't regenerate if already generated
    
    try {
      summaryTextEl.disabled = true;
      summaryTextEl.value = "Generating summary...";
      summarySaveBtn.disabled = true;
      
      const pageContent = extractMainContent();
      if (!pageContent || pageContent.length < 50) {
        summaryTextEl.value = "Not enough content on this page to generate a summary.";
        summaryTextEl.disabled = false;
        return;
      }

      const response = await chrome.runtime.sendMessage({
        type: "PAGE_SAGE_CALL_LLM",
        payload: { 
          pageContent, 
          userInstruction: "Analyze this page and provide a structured summary with the following information:\n\n1. Page Type: Identify what type of page this is (e.g., product page, feature documentation, capability overview, article, tutorial, etc.)\n\n2. Main Subject: Provide a brief introduction about the page's main subject or topic (2-3 sentences)\n\n3. Key Points: List 3-5 key points or takeaways from the page\n\nFormat your response clearly with these sections labeled."
        }
      });

      if (response?.ok && response.answer) {
        currentSummary = response.answer;
        summaryTextEl.value = currentSummary;
        summaryTextEl.disabled = false;
        summarySaveBtn.disabled = false;
        autoSummaryGenerated = true;
        
        // Switch to summary tab to show the generated summary
        switchToTab("summary");
        
        // Auto-expand overlay if minimized to show the summary
        if (isMinimized && overlayElement) {
          isMinimized = false;
          overlayElement.classList.remove("minimized");
          const toggleBtn = overlayElement.querySelector("#pagesage-toggle");
          if (toggleBtn) {
            toggleBtn.textContent = "−";
          }
        }
      } else {
        summaryTextEl.value = `Failed to generate summary: ${response?.error || "Unknown error"}`;
        summaryTextEl.disabled = false;
      }
    } catch (err) {
      console.error("Auto-summary generation error:", err);
      summaryTextEl.value = `Error: ${err?.message || String(err)}`;
      summaryTextEl.disabled = false;
    }
  }

  // Save summary to history
  async function saveSummaryToHistory() {
    const summary = (summaryTextEl.value || "").trim();
    if (!summary) {
      setOverlayStatus("Summary is empty.", "error");
      return;
    }

    try {
      summarySaveBtn.disabled = true;
      summarySaveBtn.textContent = "Saving...";
      
      // Create a conversation history entry
      const summaryConversationHistory = [
        { role: "user", content: "Analyze this page and provide a structured summary with the following information:\n\n1. Page Type: Identify what type of page this is (e.g., product page, feature documentation, capability overview, article, tutorial, etc.)\n\n2. Main Subject: Provide a brief introduction about the page's main subject or topic (2-3 sentences)\n\n3. Key Points: List 3-5 key points or takeaways from the page\n\nFormat your response clearly with these sections labeled." },
        { role: "assistant", content: summary }
      ];

      // Generate tags for the summary
      const tagResponse = await chrome.runtime.sendMessage({
        type: "PAGE_SAGE_GENERATE_TAGS",
        payload: { url: currentUrl, conversationHistory: summaryConversationHistory }
      });

      if (tagResponse?.ok && tagResponse.tags) {
        // Update tags in metadata
        await chrome.runtime.sendMessage({
          type: "PAGE_SAGE_UPDATE_TAGS",
          payload: { url: currentUrl, tags: { ai: tagResponse.tags, manual: [] } }
        });
      }

      // Save the conversation history
      const saveResponse = await chrome.runtime.sendMessage({
        type: "PAGE_SAGE_SAVE_CHAT_HISTORY",
        payload: { url: currentUrl, conversationHistory: summaryConversationHistory }
      });

      if (saveResponse?.ok) {
        // Update local conversation history to include the summary
        conversationHistory = summaryConversationHistory;
        
        setOverlayStatus("Summary saved to history!", "success");
        // Switch to interactive tab to show the saved conversation
        setTimeout(() => {
          switchToTab("interactive");
        }, 1000);
      } else {
        throw new Error(saveResponse?.error || "Failed to save summary");
      }
    } catch (err) {
      console.error("Save summary error:", err);
      setOverlayStatus(`Failed to save: ${err?.message || String(err)}`, "error");
    } finally {
      summarySaveBtn.disabled = false;
      summarySaveBtn.textContent = "Save to History";
    }
  }

  // Event handlers for auto-summary
  if (summarySaveBtn) {
    summarySaveBtn.addEventListener("click", saveSummaryToHistory);
  }

  if (summaryRegenerateBtn) {
    summaryRegenerateBtn.addEventListener("click", async () => {
      autoSummaryGenerated = false;
      await generateAutoSummary();
    });
  }

  // Enable save button when summary text changes
  if (summaryTextEl) {
    summaryTextEl.addEventListener("input", () => {
      const hasContent = (summaryTextEl.value || "").trim().length > 0;
      if (summarySaveBtn) {
        summarySaveBtn.disabled = !hasContent;
      }
    });
  }

  // Generate auto-summary after a short delay when overlay is injected
  // Skip if there's already chat history for this page
  setTimeout(async () => {
    try {
      const response = await chrome.runtime.sendMessage({
        type: "PAGE_SAGE_GET_CHAT_HISTORY",
        payload: { url: currentUrl }
      });
      const existingHistory = response?.ok ? response.history : null;
      if (!existingHistory || existingHistory.length === 0) {
        generateAutoSummary();
      }
    } catch (err) {
      console.error("Error checking chat history:", err);
      // Generate anyway if check fails
      generateAutoSummary();
    }
  }, 1000);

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
async function showOverlay() {
  if (!overlayInjected) {
    await injectOverlay();
  }
  if (overlayElement) {
    overlayElement.style.display = "flex";
    // Ensure position is applied
    await applyPanelPosition(overlayElement);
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


