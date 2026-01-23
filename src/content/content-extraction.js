// PageSage AI Reader - Content Extraction
// Handles extraction of visible text and main content from web pages

/**
 * Extract visible text from an element.
 */
export function getVisibleText(root) {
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
export function extractMainContent() {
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
export function findIntelligentLists() {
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
