// PageSage AI Reader - Preview Mode
// Handles region selection mode for choosing specific page content

import { getVisibleText } from './content-extraction.js';
import { findIntelligentLists } from './content-extraction.js';

// Preview mode state
let previewModeActive = false;
let selectedElement = null;
let hoveredElement = null;
let previewStylesInjected = false;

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
function handleMouseClick(event, onSelectionComplete) {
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
    if (onSelectionComplete) {
      onSelectionComplete();
    }
  }, 300); // Small delay to show the selection briefly
}

/**
 * Handle keyboard (ESC to exit preview mode).
 */
function handleKeyDown(event, onExit) {
  if (!previewModeActive) return;
  
  if (event.key === "Escape") {
    disablePreviewMode();
    if (onExit) {
      onExit();
    }
  }
}

/**
 * Enable preview mode with intelligent list detection.
 */
export function enablePreviewMode(onSelectionComplete, onExit) {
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
  const mouseMoveHandler = (e) => handleMouseMove(e);
  const mouseClickHandler = (e) => handleMouseClick(e, onSelectionComplete);
  const keyDownHandler = (e) => handleKeyDown(e, onExit);
  
  document.addEventListener("mousemove", mouseMoveHandler, true);
  document.addEventListener("click", mouseClickHandler, true);
  document.addEventListener("keydown", keyDownHandler, true);
  
  // Store handlers for cleanup
  enablePreviewMode._handlers = {
    mousemove: mouseMoveHandler,
    click: mouseClickHandler,
    keydown: keyDownHandler
  };
}

/**
 * Disable preview mode, but keep the selected element highlighted.
 */
export function disablePreviewMode() {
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
  if (enablePreviewMode._handlers) {
    document.removeEventListener("mousemove", enablePreviewMode._handlers.mousemove, true);
    document.removeEventListener("click", enablePreviewMode._handlers.click, true);
    document.removeEventListener("keydown", enablePreviewMode._handlers.keydown, true);
    enablePreviewMode._handlers = null;
  }
}

/**
 * Get text content from the currently selected element.
 */
export function getSelectedContent() {
  if (!selectedElement) {
    return null;
  }
  return getVisibleText(selectedElement);
}

/**
 * Clear the selected region.
 */
export function clearSelectedRegion() {
  if (selectedElement) {
    unhighlightElement(selectedElement);
    selectedElement = null;
  }
}

/**
 * Check if preview mode is active.
 */
export function isPreviewModeActive() {
  return previewModeActive;
}

/**
 * Get the currently selected element.
 */
export function getSelectedElement() {
  return selectedElement;
}

/**
 * Set the selected element (for restoring state).
 */
export function setSelectedElement(element) {
  selectedElement = element;
  if (selectedElement) {
    highlightElementPersistent(selectedElement);
  }
}
