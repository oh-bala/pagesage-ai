// PageSage AI Reader - Panel Utilities
// Handles panel position and size management

import { STORAGE_KEYS } from '../utils/storage-keys.js';

/**
 * Get panel position preference from storage.
 */
export async function getPanelPosition() {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.PANEL_POSITION], (result) => {
      resolve(result[STORAGE_KEYS.PANEL_POSITION] || "top-right");
    });
  });
}

/**
 * Get saved panel position (custom dragged position).
 */
export async function getSavedPanelPosition() {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.PANEL_SAVED_POSITION], (result) => {
      resolve(result[STORAGE_KEYS.PANEL_SAVED_POSITION] || null);
    });
  });
}

/**
 * Save panel position (custom dragged position).
 */
export async function savePanelPosition(position) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEYS.PANEL_SAVED_POSITION]: position }, () => {
      resolve();
    });
  });
}

/**
 * Get saved panel size.
 */
export async function getSavedPanelSize() {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.PANEL_SAVED_SIZE], (result) => {
      resolve(result[STORAGE_KEYS.PANEL_SAVED_SIZE] || null);
    });
  });
}

/**
 * Save panel size.
 */
export async function savePanelSize(size) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEYS.PANEL_SAVED_SIZE]: size }, () => {
      resolve();
    });
  });
}

/**
 * Apply position styles to overlay based on preference or saved position.
 */
export async function applyPanelPosition(overlayElement) {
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
