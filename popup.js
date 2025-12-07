// PageSage AI Reader - popup logic (simplified - just toggles overlay)

const toggleOverlayButton = document.getElementById("toggleOverlay");
const openOptionsButton = document.getElementById("openOptions");
const statusEl = document.getElementById("status");

function setStatus(text, type = "info") {
  statusEl.textContent = text || "";
  statusEl.dataset.type = type;
}

async function getActiveTabId() {
  return new Promise((resolve) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (!tabs || !tabs.length) {
        resolve(null);
      } else {
        resolve(tabs[0].id);
      }
    });
  });
}

toggleOverlayButton.addEventListener("click", async () => {
  try {
    const tabId = await getActiveTabId();
    if (!tabId) {
      setStatus("No active tab found.", "error");
      return;
    }

    const response = await new Promise((resolve) => {
      chrome.tabs.sendMessage(
        tabId,
        { type: "PAGE_SAGE_TOGGLE_OVERLAY" },
        (response) => {
          if (chrome.runtime.lastError) {
            resolve({
              ok: false,
              error: chrome.runtime.lastError.message
            });
            return;
          }
          resolve(response);
        }
      );
    });

    if (response?.ok) {
      setStatus(response.visible ? "Overlay shown." : "Overlay hidden.", "success");
      toggleOverlayButton.textContent = response.visible ? "Hide Overlay" : "Show Overlay";
    } else {
      setStatus(`Could not toggle overlay. ${response?.error || ""}`.trim(), "error");
    }
  } catch (err) {
    console.error("Toggle overlay error:", err);
    setStatus(err?.message || String(err), "error");
  }
});

openOptionsButton.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

// Check overlay state on load
(async () => {
  const tabId = await getActiveTabId();
  if (tabId) {
    chrome.tabs.sendMessage(
      tabId,
      { type: "PAGE_SAGE_GET_OVERLAY_STATE" },
      (response) => {
        if (!chrome.runtime.lastError && response?.visible !== undefined) {
          toggleOverlayButton.textContent = response.visible ? "Hide Overlay" : "Show Overlay";
        }
      }
    );
  }
})();
