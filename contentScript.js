// PageSage AI Reader - content script
// Extracts the main content of the current page using simple heuristics.
// Also provides preview mode with intelligent list detection and user selection.

console.log("PageSage content script loaded at", new Date().toISOString());

let previewModeActive = false;
let selectedElement = null;
let hoveredElement = null;
let previewStylesInjected = false;
let overlayInjected = false;
let overlayElement = null;
let isDragging = false;
let dragOffset = { x: 0, y: 0 };
let isMinimized = false;
let isResizing = false;
let resizeStartPos = { x: 0, y: 0 };
let resizeStartSize = { width: 0, height: 0 };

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
      updatePreviewButtonState();
      setOverlayStatus("Region selected. Chat will use this region's content.", "success");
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
    updatePreviewButtonState();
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
 * Get saved panel size.
 */
async function getSavedPanelSize() {
  return new Promise((resolve) => {
    chrome.storage.local.get(["pagesage_panel_saved_size"], (result) => {
      resolve(result.pagesage_panel_saved_size || null);
    });
  });
}

/**
 * Save panel size.
 */
async function savePanelSize(size) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ pagesage_panel_saved_size: size }, () => {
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
      height: 600px;
      min-width: 300px;
      min-height: 200px;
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
    .pagesage-resize-handle {
      position: absolute;
      bottom: 0;
      right: 0;
      width: 20px;
      height: 20px;
      cursor: nwse-resize;
      z-index: 10;
      background: linear-gradient(135deg, transparent 0%, transparent 40%, rgba(79, 70, 229, 0.3) 40%, rgba(79, 70, 229, 0.3) 45%, transparent 45%, transparent 55%, rgba(79, 70, 229, 0.3) 55%, rgba(79, 70, 229, 0.3) 60%, transparent 60%);
      background-size: 20px 20px;
      opacity: 0;
      transition: opacity 0.2s;
    }
    #pagesage-overlay:not(.minimized):hover .pagesage-resize-handle {
      opacity: 1;
    }
    .pagesage-resize-handle:hover {
      opacity: 1 !important;
      background: linear-gradient(135deg, transparent 0%, transparent 40%, rgba(79, 70, 229, 0.6) 40%, rgba(79, 70, 229, 0.6) 45%, transparent 45%, transparent 55%, rgba(79, 70, 229, 0.6) 55%, rgba(79, 70, 229, 0.6) 60%, transparent 60%);
      background-size: 20px 20px;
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
      min-height: 48px !important;
      max-height: 48px !important;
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
      resize: none !important;
    }
    #pagesage-overlay.minimized .pagesage-resize-handle {
      display: none !important;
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
      overflow-x: hidden;
      flex: 1;
      min-height: 0;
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
      resize: none;
      outline: none;
      background: #ffffff;
      font-family: inherit;
      width: 100%;
      box-sizing: border-box;
      flex: 1;
      min-height: 100px;
      overflow-y: auto;
    }
    .pagesage-summary-text {
      flex: 1;
      min-height: 100px;
      padding: 8px 10px;
      border-radius: 6px;
      border: 1px solid #e5e7eb;
      font-size: 13px;
      background: #f9fafb;
      color: #111827;
      font-family: inherit;
      overflow-y: auto;
      white-space: pre-wrap;
      word-wrap: break-word;
      line-height: 1.5;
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
    .pagesage-btn-region-selected {
      background: #dbeafe;
      color: #1e40af;
      border: 1px solid #93c5fd;
      position: relative;
    }
    .pagesage-btn-region-selected::before {
      content: "✓";
      margin-right: 6px;
      font-weight: 600;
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
    #pagesage-clear-region {
      width: 24px;
      height: 24px;
      padding: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 16px;
      line-height: 1;
      color: #6b7280;
      border-radius: 4px;
      transition: background 0.2s, color 0.2s;
    }
    #pagesage-clear-region:hover {
      background: #f3f4f6;
      color: #111827;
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
      flex: 1;
      min-height: 0;
      overflow: hidden;
    }
    .pagesage-tab-content.pagesage-tab-content-active {
      display: flex;
    }
    .pagesage-summary-header {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-bottom: 8px;
      flex-shrink: 0;
    }
    #pagesage-summary-tts {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    #pagesage-summary-tts:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    #pagesage-summary-tts.playing {
      color: #4f46e5;
      font-weight: 500;
    }
    .pagesage-summary-content {
      display: flex;
      flex-direction: column;
      gap: 8px;
      flex: 1;
      min-height: 0;
      overflow: hidden;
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
      margin-bottom: 12px;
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
  console.log("PageSage: injectOverlay() called, overlayInjected:", overlayInjected, "document.body:", !!document.body);
  if (overlayInjected) {
    console.log("PageSage: Overlay already injected, returning");
    return;
  }
  
  if (!document.body) {
    console.error("PageSage: Cannot inject overlay - document.body is not available!");
    throw new Error("document.body is not available");
  }
  
  console.log("PageSage: Injecting overlay CSS");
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
      <div class="pagesage-resize-handle" id="pagesage-resize-handle"></div>
      <div class="pagesage-overlay-body" id="pagesage-overlay-body">
        <section class="pagesage-tabs-section" id="pagesage-tabs-section">
          <div class="pagesage-tabs-header">
            <button class="pagesage-tab" data-tab="summary" id="pagesage-tab-summary">
              Quick Summary
            </button>
            <button class="pagesage-tab pagesage-tab-active" data-tab="interactive" id="pagesage-tab-interactive">
              Ask PageSage
            </button>
          </div>
          
          <div class="pagesage-tab-content" id="pagesage-tab-content-summary">
            <div class="pagesage-summary-header">
              <button id="pagesage-summary-tts" class="pagesage-btn-link small" title="Read summary aloud" style="display: none;">🔊 Read</button>
              <button id="pagesage-summary-regenerate" class="pagesage-btn-link small" title="Regenerate summary">🔄 Regenerate</button>
            </div>
            <div class="pagesage-summary-content">
              <div
                id="pagesage-summary-text"
                class="pagesage-summary-text"
              ></div>
            </div>
          </div>

          <div class="pagesage-tab-content pagesage-tab-content-active" id="pagesage-tab-content-interactive">
            <div class="pagesage-preset-row" id="pagesage-preset-row" style="display: none;">
              <!-- Presets will be dynamically generated here -->
            </div>

            <div style="display: flex; gap: 8px; align-items: center;">
              <button id="pagesage-preview" class="pagesage-btn-secondary" style="flex: 1;">
                Select a region to chat
              </button>
              <button id="pagesage-clear-region" class="pagesage-btn-link small" style="display: none;" title="Clear selection">
                ✕
              </button>
            </div>

            <div id="pagesage-status" class="pagesage-status"></div>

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
  
  // Apply saved size if available
  const savedSize = await getSavedPanelSize();
  if (savedSize && savedSize.width && savedSize.height) {
    overlayElement.style.width = savedSize.width;
    overlayElement.style.height = savedSize.height;
  }
  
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
  const previewBtn = overlayElement.querySelector("#pagesage-preview");
  const statusEl = overlayElement.querySelector("#pagesage-status");
  const tabsSection = overlayElement.querySelector("#pagesage-tabs-section");
  const tabSummary = overlayElement.querySelector("#pagesage-tab-summary");
  const tabInteractive = overlayElement.querySelector("#pagesage-tab-interactive");
  const tabContentSummary = overlayElement.querySelector("#pagesage-tab-content-summary");
  const tabContentInteractive = overlayElement.querySelector("#pagesage-tab-content-interactive");
  const chatMessagesEl = overlayElement.querySelector("#pagesage-chat-messages");
  const chatInputEl = overlayElement.querySelector("#pagesage-chat-input");
  const chatSendBtn = overlayElement.querySelector("#pagesage-chat-send");
  const chatClearBtn = overlayElement.querySelector("#pagesage-chat-clear");
  const clearRegionBtn = overlayElement.querySelector("#pagesage-clear-region");
  const presetRow = overlayElement.querySelector("#pagesage-preset-row");
  const resizeHandle = overlayElement.querySelector("#pagesage-resize-handle");
  
  let conversationHistory = [];
  let presetsGenerated = false;
  let summaryAndPresetsRequested = false; // Track if user has opened panel for the first time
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
      
      // Load and display summary if available
      if (response?.ok && response.summary && response.summary.trim()) {
        summaryTextEl.textContent = response.summary;
        autoSummaryGenerated = true;
        updateTTSButtonVisibility();
        console.log("Loaded summary from history");
      }
      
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
      } else {
        console.log("No chat history found for this URL");
        // If there's a summary but no chat history, switch to summary tab
        if (response?.ok && response.summary && response.summary.trim()) {
          switchToTab("summary");
        }
      }
      
      // Presets will be generated when user opens the panel (not automatically)
    } catch (err) {
      console.error("Load chat history error:", err);
      // Presets will be generated when user opens the panel (not automatically)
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
      chip.addEventListener("click", async () => {
        // Set the chat input value and send the message directly
        chatInputEl.value = preset;
        adjustChatInputHeight();
        chatSendBtn.disabled = false;
        await sendChatMessage();
      });
      presetRow.appendChild(chip);
    }
    presetRow.style.display = "flex";
    console.log("Displayed", presets.length, "presets");
  }

  // Presets will be generated when user opens the panel (not automatically)
  
  // Resizing functionality
  if (resizeHandle) {
    resizeHandle.addEventListener("mousedown", (e) => {
      if (isMinimized) return;
      e.preventDefault();
      e.stopPropagation();
      isResizing = true;
      const rect = overlayElement.getBoundingClientRect();
      resizeStartPos.x = e.clientX;
      resizeStartPos.y = e.clientY;
      resizeStartSize.width = rect.width;
      resizeStartSize.height = rect.height;
      document.addEventListener("mousemove", handleResize);
      document.addEventListener("mouseup", stopResize);
    });
  }
  
  function handleResize(e) {
    if (!isResizing || isMinimized) return;
    
    const deltaX = e.clientX - resizeStartPos.x;
    const deltaY = e.clientY - resizeStartPos.y;
    
    const newWidth = Math.max(300, Math.min(resizeStartSize.width + deltaX, window.innerWidth - 40));
    const newHeight = Math.max(200, Math.min(resizeStartSize.height + deltaY, window.innerHeight - 40));
    
    overlayElement.style.width = `${newWidth}px`;
    overlayElement.style.height = `${newHeight}px`;
  }
  
  async function stopResize() {
    if (!isResizing) return;
    
    isResizing = false;
    document.removeEventListener("mousemove", handleResize);
    document.removeEventListener("mouseup", stopResize);
    
    // Save the new size
    const rect = overlayElement.getBoundingClientRect();
    const savedSize = {
      width: `${rect.width}px`,
      height: `${rect.height}px`
    };
    await savePanelSize(savedSize);
    
    // Adjust summary textarea height after resizing
    setTimeout(() => {
      if (typeof adjustSummaryTextareaHeight === 'function') {
        adjustSummaryTextareaHeight();
      }
    }, 0);
  }
  
  // Dragging - allow dragging both when minimized and expanded
  header.addEventListener("mousedown", (e) => {
    if (e.target.closest("button") || e.target.closest(".pagesage-resize-handle")) return;
    isDragging = true;
    const rect = overlayElement.getBoundingClientRect();
    dragOffset.x = e.clientX - rect.left;
    dragOffset.y = e.clientY - rect.top;
    document.addEventListener("mousemove", handleDrag);
    document.addEventListener("mouseup", stopDrag);
    e.preventDefault(); // Prevent text selection
  });
  
  function handleDrag(e) {
    if (!isDragging || isResizing) return;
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
      // Restore saved size if available
      const savedSize = await getSavedPanelSize();
      if (savedSize && savedSize.width && savedSize.height) {
        overlayElement.style.width = savedSize.width;
        overlayElement.style.height = savedSize.height;
      }
      // Adjust position to ensure panel is fully visible
      await adjustPanelPosition();
      // Adjust summary textarea height after expanding
      setTimeout(() => {
        if (typeof adjustSummaryTextareaHeight === 'function') {
          adjustSummaryTextareaHeight();
        }
      }, 100);
      
      // Request summary and presets when user opens panel for the first time
      requestSummaryAndPresetsOnFirstOpen();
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
        
        // Request summary and presets when user opens panel for the first time
        requestSummaryAndPresetsOnFirstOpen();
      }
    }
  });
  
  // Close overlay
  closeBtn.addEventListener("click", () => {
    // Stop any playing audio
    stopCurrentAudio();
    if (overlayElement) {
      overlayElement.remove();
      overlayInjected = false;
      overlayElement = null;
    }
  });
  
  // Initialize button state
  updatePreviewButtonState();

  // Clear region button
  if (clearRegionBtn) {
    clearRegionBtn.addEventListener("click", () => {
      clearSelectedRegion();
    });
  }

  // Preview mode toggle
  previewBtn.addEventListener("click", async () => {
    if (previewModeActive) {
      disablePreviewMode();
      updatePreviewButtonState();
      if (selectedElement) {
        setOverlayStatus("Region selected. Chat will use this region's content.", "success");
      } else {
        setOverlayStatus("No region selected. Chat will use the entire page.", "info");
      }
    } else {
      enablePreviewMode();
      updatePreviewButtonState();
      setOverlayStatus("Preview mode active. Click on any region to select it. Press ESC to exit.", "info");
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
      // Adjust textarea height when switching to summary tab
      setTimeout(adjustSummaryTextareaHeight, 0);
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
  const summaryRegenerateBtn = overlayElement.querySelector("#pagesage-summary-regenerate");
  const summaryTTSBtn = overlayElement.querySelector("#pagesage-summary-tts");
  
  let autoSummaryGenerated = false;
  let currentAudio = null;
  let isTTSPlaying = false;

  // Generate auto-summary
  async function generateAutoSummary() {
    if (autoSummaryGenerated) return; // Don't regenerate if already generated
    
    try {
      summaryTextEl.textContent = "Generating summary...";
      
      const pageContent = extractMainContent();
      if (!pageContent || pageContent.length < 50) {
        summaryTextEl.textContent = "Not enough content on this page to generate a summary.";
        return;
      }

      // Get the configured Quick Summary prompt, or use default
      let quickSummaryPrompt = "";
      try {
        const promptResponse = await chrome.runtime.sendMessage({
          type: "PAGE_SAGE_GET_QUICK_SUMMARY_PROMPT"
        });
        if (promptResponse?.ok && promptResponse.prompt) {
          quickSummaryPrompt = promptResponse.prompt;
        }
      } catch (err) {
        console.error("Error fetching Quick Summary prompt:", err);
      }
      
      // If no prompt is configured, use the default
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
      }

      const response = await chrome.runtime.sendMessage({
        type: "PAGE_SAGE_CALL_LLM",
        payload: { 
          pageContent, 
          userInstruction: quickSummaryPrompt
        }
      });

      if (response?.ok && response.answer) {
        summaryTextEl.textContent = response.answer;
        autoSummaryGenerated = true;
        
        // Save summary to history
        try {
          await chrome.runtime.sendMessage({
            type: "PAGE_SAGE_SAVE_SUMMARY",
            payload: { url: currentUrl, summary: response.answer }
          });
        } catch (err) {
          console.error("Failed to save summary:", err);
        }
        
        // Update TTS button visibility
        updateTTSButtonVisibility();
        
        // Switch to summary tab to show the generated summary
        switchToTab("summary");
        
        // Adjust textarea height after summary is generated
        setTimeout(adjustSummaryTextareaHeight, 100);
      } else {
        summaryTextEl.textContent = `Failed to generate summary: ${response?.error || "Unknown error"}`;
        updateTTSButtonVisibility();
      }
    } catch (err) {
      console.error("Auto-summary generation error:", err);
      summaryTextEl.textContent = `Error: ${err?.message || String(err)}`;
      updateTTSButtonVisibility();
    }
  }

  // Function to adjust summary text height to fill available space
  function adjustSummaryTextareaHeight() {
    if (!summaryTextEl || !overlayElement || isMinimized) return;
    
    // Only adjust if summary tab is active
    const tabContent = overlayElement.querySelector("#pagesage-tab-content-summary");
    if (!tabContent || !tabContent.classList.contains("pagesage-tab-content-active")) return;
    
    const summaryContent = overlayElement.querySelector(".pagesage-summary-content");
    if (!summaryContent) return;
    
    // Calculate available height using flexbox layout
    const overlayRect = overlayElement.getBoundingClientRect();
    const headerHeight = overlayElement.querySelector(".pagesage-overlay-header")?.offsetHeight || 0;
    const tabsHeaderHeight = overlayElement.querySelector(".pagesage-tabs-header")?.offsetHeight || 0;
    const bodyPadding = 24; // 12px top + 12px bottom
    const tabContentPadding = 24; // 12px top + 12px bottom
    const summaryHeaderHeight = overlayElement.querySelector(".pagesage-summary-header")?.offsetHeight || 0;
    const gaps = 8; // gap between elements (summary-content gap)
    
    const availableHeight = overlayRect.height - headerHeight - tabsHeaderHeight - bodyPadding - tabContentPadding - summaryHeaderHeight - gaps;
    
    // Set minimum height of 100px, but allow it to grow with panel
    if (availableHeight > 100) {
      summaryTextEl.style.height = `${Math.max(100, availableHeight)}px`;
    } else {
      summaryTextEl.style.height = "100px";
    }
  }
  
  // Adjust textarea height on resize
  const resizeObserver = new ResizeObserver(() => {
    if (!isMinimized) {
      adjustSummaryTextareaHeight();
    }
  });
  
  if (overlayElement) {
    resizeObserver.observe(overlayElement);
  }

  // TTS playback functions
  function updateTTSButtonVisibility() {
    if (!summaryTTSBtn || !summaryTextEl) return;
    const summaryText = summaryTextEl.textContent.trim();
    const isEmpty = !summaryText || 
                    summaryText === "Generating summary..." ||
                    summaryText.startsWith("Failed to generate summary:") ||
                    summaryText.startsWith("Error:") ||
                    summaryText === "Not enough content on this page to generate a summary.";
    
    if (isEmpty) {
      summaryTTSBtn.style.display = "none";
    } else {
      summaryTTSBtn.style.display = "inline-flex";
    }
  }

  function updateTTSButtonState(playing, loading = false) {
    if (!summaryTTSBtn) return;
    isTTSPlaying = playing;
    if (loading) {
      summaryTTSBtn.disabled = true;
      summaryTTSBtn.textContent = "⏳ Loading...";
    } else if (playing) {
      summaryTTSBtn.disabled = false;
      summaryTTSBtn.textContent = "⏸️ Pause";
      summaryTTSBtn.classList.add("playing");
    } else {
      summaryTTSBtn.disabled = false;
      summaryTTSBtn.textContent = "🔊 Read";
      summaryTTSBtn.classList.remove("playing");
    }
  }

  function stopCurrentAudio() {
    if (currentAudio) {
      currentAudio.pause();
      currentAudio.currentTime = 0;
      currentAudio = null;
    }
    updateTTSButtonState(false);
  }

  async function playTTS() {
    if (!summaryTextEl) return;
    
    const summaryText = summaryTextEl.textContent.trim();
    if (!summaryText || 
        summaryText === "Generating summary..." ||
        summaryText.startsWith("Failed to generate summary:") ||
        summaryText.startsWith("Error:") ||
        summaryText === "Not enough content on this page to generate a summary.") {
      return;
    }

    // Stop any currently playing audio
    stopCurrentAudio();

    try {
      updateTTSButtonState(false, true);

      const response = await chrome.runtime.sendMessage({
        type: "PAGE_SAGE_CALL_TTS",
        payload: { text: summaryText }
      });

      if (!response?.ok) {
        throw new Error(response?.error || "TTS request failed");
      }

      if (!response.audioDataUrl) {
        throw new Error("No audio data received");
      }

      // Create and play audio
      currentAudio = new Audio(response.audioDataUrl);
      
      currentAudio.addEventListener("play", () => {
        updateTTSButtonState(true);
      });

      currentAudio.addEventListener("pause", () => {
        updateTTSButtonState(false);
      });

      currentAudio.addEventListener("ended", () => {
        stopCurrentAudio();
      });

      currentAudio.addEventListener("error", (e) => {
        console.error("Audio playback error:", e);
        stopCurrentAudio();
        setOverlayStatus("Audio playback failed.", "error");
      });

      await currentAudio.play();
    } catch (err) {
      console.error("TTS error:", err);
      updateTTSButtonState(false);
      setOverlayStatus(`TTS error: ${err?.message || String(err)}`, "error");
    }
  }

  // Event handlers for auto-summary
  if (summaryRegenerateBtn) {
    summaryRegenerateBtn.addEventListener("click", async () => {
      autoSummaryGenerated = false;
      stopCurrentAudio(); // Stop TTS if playing
      await generateAutoSummary();
    });
  }

  // TTS button handler
  if (summaryTTSBtn) {
    summaryTTSBtn.addEventListener("click", async () => {
      if (isTTSPlaying && currentAudio) {
        // Pause if playing
        currentAudio.pause();
        updateTTSButtonState(false);
      } else {
        // Play TTS
        await playTTS();
      }
    });
  }
  
  // Initial adjustment
  setTimeout(adjustSummaryTextareaHeight, 100);
  
  // Initial TTS button visibility check
  setTimeout(updateTTSButtonVisibility, 100);
  
  // Watch for summary text changes to update TTS button visibility
  if (summaryTextEl) {
    const observer = new MutationObserver(() => {
      updateTTSButtonVisibility();
    });
    observer.observe(summaryTextEl, { childList: true, characterData: true, subtree: true });
  }

  // Generate summary and presets when user opens the panel for the first time
  async function requestSummaryAndPresetsOnFirstOpen() {
    if (summaryAndPresetsRequested) {
      return; // Already requested
    }
    
    summaryAndPresetsRequested = true;
    console.log("PageSage: User opened panel, requesting summary and presets");
    
    // Check if there's already a summary or chat history
    try {
      const response = await chrome.runtime.sendMessage({
        type: "PAGE_SAGE_GET_CHAT_HISTORY",
        payload: { url: currentUrl }
      });
      const existingHistory = response?.ok ? response.history : null;
      const existingSummary = response?.ok ? response.summary : null;
      
      // Generate summary if there's no existing summary and no chat history
      if ((!existingHistory || existingHistory.length === 0) && (!existingSummary || !existingSummary.trim())) {
        generateAutoSummary();
      } else if (existingSummary && existingSummary.trim()) {
        // Load existing summary
        summaryTextEl.textContent = existingSummary;
        autoSummaryGenerated = true;
        updateTTSButtonVisibility();
      }
      
      // Generate presets (always generate when user opens panel)
      if (!presetsGenerated) {
        generateAndDisplayPresets();
      }
    } catch (err) {
      console.error("Error checking chat history:", err);
      // Generate anyway if check fails
      generateAutoSummary();
      if (!presetsGenerated) {
        generateAndDisplayPresets();
      }
    }
  }
}

/**
 * Clear the selected region.
 */
function clearSelectedRegion() {
  if (selectedElement) {
    unhighlightElement(selectedElement);
    selectedElement = null;
  }
  updatePreviewButtonState();
  setOverlayStatus("Selection cleared. Chat will use the entire page.", "info");
}

/**
 * Update preview button state based on current selection and preview mode.
 */
function updatePreviewButtonState() {
  if (!overlayElement) return;
  const previewBtn = overlayElement.querySelector("#pagesage-preview");
  const clearBtn = overlayElement.querySelector("#pagesage-clear-region");
  if (!previewBtn) return;
  
  if (previewModeActive) {
    // Preview mode is active
    previewBtn.textContent = "Exit Preview";
    previewBtn.classList.add("pagesage-btn-danger");
    previewBtn.classList.remove("pagesage-btn-secondary");
    previewBtn.classList.remove("pagesage-btn-region-selected");
    if (clearBtn) clearBtn.style.display = "none";
  } else if (selectedElement) {
    // Region is selected but preview mode is inactive
    previewBtn.textContent = "Region selected";
    previewBtn.classList.remove("pagesage-btn-danger");
    previewBtn.classList.add("pagesage-btn-secondary");
    previewBtn.classList.add("pagesage-btn-region-selected");
    if (clearBtn) clearBtn.style.display = "inline-flex";
  } else {
    // Default state - no region selected
    previewBtn.textContent = "Select a region to chat";
    previewBtn.classList.remove("pagesage-btn-danger");
    previewBtn.classList.add("pagesage-btn-secondary");
    previewBtn.classList.remove("pagesage-btn-region-selected");
    if (clearBtn) clearBtn.style.display = "none";
  }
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
  console.log("PageSage: showOverlay() called, overlayInjected:", overlayInjected);
  if (!overlayInjected) {
    console.log("PageSage: Injecting overlay...");
    await injectOverlay();
    console.log("PageSage: Overlay injected, overlayElement:", !!overlayElement);
  }
  if (overlayElement) {
    console.log("PageSage: Showing overlay element");
    overlayElement.style.display = "flex";
    // Ensure position is applied
    await applyPanelPosition(overlayElement);
    console.log("PageSage: Overlay shown and positioned");
  } else {
    console.error("PageSage: overlayElement is null after injection!");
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
 * Checks domain filtering settings and automatically shows overlay on matching pages.
 */
async function tryAutoInjectOverlay() {
  const shouldShow = await shouldShowOverlay();
  if (!shouldShow) {
    console.log("PageSage: Domain filter does not allow overlay on this page");
    return;
  }
  
  // Wait for DOM to be ready
  const waitForDOM = async () => {
    if (document.body) {
      return true;
    }
    
    if (document.readyState === "loading") {
      // Wait for DOMContentLoaded
      await new Promise((resolve) => {
        document.addEventListener("DOMContentLoaded", resolve, { once: true });
      });
    } else {
      // DOMContentLoaded may have already fired, poll for body
      await new Promise((resolve) => {
        const checkBody = setInterval(() => {
          if (document.body) {
            clearInterval(checkBody);
            resolve();
          }
        }, 50);
        // Timeout after 3 seconds
        setTimeout(() => {
          clearInterval(checkBody);
          resolve();
        }, 3000);
      });
    }
    
    return !!document.body;
  };
  
  const bodyReady = await waitForDOM();
  if (bodyReady) {
    try {
      await injectOverlay();
      console.log("PageSage: Overlay auto-injected successfully");
    } catch (err) {
      console.error("PageSage: Error auto-injecting overlay:", err);
    }
  } else {
    console.error("PageSage: document.body not available after waiting");
  }
}

// Auto-inject overlay when content script loads (if domain matches)
tryAutoInjectOverlay();

// Set up message listener immediately when script loads
console.log("PageSage setting up message listener");
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log("PageSage content script received message:", message?.type, message);
  if (message?.type === "PAGE_SAGE_SHOW_OVERLAY") {
    console.log("PageSage: SHOW_OVERLAY message received, document.readyState:", document.readyState, "body exists:", !!document.body);
    // Ensure DOM is ready before showing overlay
    const tryShowOverlay = async () => {
      try {
        // Wait for DOM to be ready if needed
        if (!document.body) {
          console.log("PageSage: Waiting for document.body...");
          if (document.readyState === "loading") {
            console.log("PageSage: Waiting for DOMContentLoaded event");
            await new Promise((resolve) => {
              document.addEventListener("DOMContentLoaded", resolve, { once: true });
            });
            console.log("PageSage: DOMContentLoaded fired");
          } else {
            // Wait a bit for body to appear
            console.log("PageSage: Polling for document.body");
            await new Promise((resolve) => {
              const checkBody = setInterval(() => {
                if (document.body) {
                  console.log("PageSage: document.body found");
                  clearInterval(checkBody);
                  resolve();
                }
              }, 50);
              // Timeout after 2 seconds
              setTimeout(() => {
                clearInterval(checkBody);
                console.log("PageSage: Timeout waiting for document.body");
                resolve();
              }, 2000);
            });
          }
        }
        
        console.log("PageSage: Calling showOverlay()");
        await showOverlay();
        console.log("PageSage: showOverlay() completed successfully");
        sendResponse({ ok: true });
      } catch (err) {
        console.error("PageSage show overlay error:", err);
        sendResponse({
          ok: false,
          error: err?.message || String(err)
        });
      }
    };
    tryShowOverlay();
    return true; // Keep channel open for async response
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
    const tryToggleOverlay = async () => {
      try {
        // Ensure DOM is ready
        if (!document.body) {
          if (document.readyState === "loading") {
            await new Promise((resolve) => {
              document.addEventListener("DOMContentLoaded", resolve, { once: true });
            });
          } else {
            await new Promise((resolve) => {
              const checkBody = setInterval(() => {
                if (document.body) {
                  clearInterval(checkBody);
                  resolve();
                }
              }, 50);
              setTimeout(() => {
                clearInterval(checkBody);
                resolve();
              }, 2000);
            });
          }
        }
        
        const isVisible = overlayElement && overlayElement.style.display !== "none";
        if (isVisible) {
          hideOverlay();
          sendResponse({ ok: true, visible: false });
        } else {
          await showOverlay();
          sendResponse({ ok: true, visible: true });
        }
      } catch (err) {
        console.error("PageSage toggle overlay error:", err);
        sendResponse({
          ok: false,
          error: err?.message || String(err)
        });
      }
    };
    tryToggleOverlay();
    return true; // Keep channel open for async response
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
      updatePreviewButtonState();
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
      updatePreviewButtonState();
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


