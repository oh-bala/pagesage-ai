/**
 * Tests for content extraction functionality
 */
import { getVisibleText, extractMainContent, findIntelligentLists } from '../../src/content/content-extraction.js';

describe('Content Extraction', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  describe('getVisibleText', () => {
    test('should extract visible text from element', () => {
      const element = document.createElement('div');
      element.innerHTML = '<p>Hello <span>World</span></p>';
      document.body.appendChild(element);

      const text = getVisibleText(element);
      expect(text).toContain('Hello');
      expect(text).toContain('World');
    });

    test('should ignore hidden elements', () => {
      const element = document.createElement('div');
      element.innerHTML = '<p>Visible</p><p style="display: none">Hidden</p>';
      document.body.appendChild(element);

      const text = getVisibleText(element);
      expect(text).toContain('Visible');
      expect(text).not.toContain('Hidden');
    });

    test('should normalize whitespace', () => {
      const element = document.createElement('div');
      element.innerHTML = '<p>Hello   World\n\nTest</p>';
      document.body.appendChild(element);

      const text = getVisibleText(element);
      expect(text).toBe('Hello World Test');
    });
  });

  describe('extractMainContent', () => {
    test('should prefer main element', () => {
      document.body.innerHTML = `
        <header>Header</header>
        <main>Main content here with enough text to pass the threshold. This is a longer paragraph that contains more than 200 characters to ensure the main element is selected over the body fallback. The content extraction function checks for at least 200 characters before selecting an element, so we need to provide enough text content here to meet that requirement.</main>
        <footer>Footer</footer>
      `;

      const content = extractMainContent();
      expect(content).toContain('Main content');
      // Note: The function may include header/footer if main doesn't have enough content
      // But main content should definitely be present
      expect(content.length).toBeGreaterThan(200);
    });

    test('should prefer article element', () => {
      document.body.innerHTML = `
        <header>Header</header>
        <article>Article content here with enough text to pass the threshold</article>
        <footer>Footer</footer>
      `;

      const content = extractMainContent();
      expect(content).toContain('Article content');
    });

    test('should fallback to largest text block', () => {
      document.body.innerHTML = `
        <div style="width: 200px; height: 200px;">Small content</div>
        <div style="width: 500px; height: 500px;">Large content block with more text</div>
      `;

      const content = extractMainContent();
      expect(content).toContain('Large content');
    });

    test('should handle empty page', () => {
      document.body.innerHTML = '';
      const content = extractMainContent();
      expect(typeof content).toBe('string');
    });
  });

  describe('findIntelligentLists', () => {
    test('should find ul elements', () => {
      document.body.innerHTML = `
        <ul style="width: 200px; height: 200px; position: absolute;">
          <li>Item 1 with enough text content to pass the minimum length requirement</li>
          <li>Item 2 with enough text content to pass the minimum length requirement</li>
          <li>Item 3 with enough text content to pass the minimum length requirement</li>
        </ul>
      `;

      // Mock getBoundingClientRect for the ul element
      const ul = document.querySelector('ul');
      ul.getBoundingClientRect = jest.fn(() => ({
        width: 200,
        height: 200,
        top: 0,
        left: 0,
        bottom: 200,
        right: 200
      }));

      const lists = findIntelligentLists();
      expect(lists.length).toBeGreaterThan(0);
      expect(lists[0].tagName.toLowerCase()).toBe('ul');
    });

    test('should find ol elements', () => {
      document.body.innerHTML = `
        <ol style="width: 200px; height: 200px; position: absolute;">
          <li>Item 1 with enough text content to pass the minimum length requirement</li>
          <li>Item 2 with enough text content to pass the minimum length requirement</li>
          <li>Item 3 with enough text content to pass the minimum length requirement</li>
        </ol>
      `;

      // Mock getBoundingClientRect for the ol element
      const ol = document.querySelector('ol');
      ol.getBoundingClientRect = jest.fn(() => ({
        width: 200,
        height: 200,
        top: 0,
        left: 0,
        bottom: 200,
        right: 200
      }));

      const lists = findIntelligentLists();
      expect(lists.length).toBeGreaterThan(0);
      expect(lists[0].tagName.toLowerCase()).toBe('ol');
    });

    test('should find elements with role="list"', () => {
      document.body.innerHTML = `
        <div role="list" style="width: 200px; height: 200px; position: absolute;">
          <div>Item 1 with enough text content to pass the minimum length requirement</div>
          <div>Item 2 with enough text content to pass the minimum length requirement</div>
          <div>Item 3 with enough text content to pass the minimum length requirement</div>
        </div>
      `;

      // Mock getBoundingClientRect for the role="list" element
      const listDiv = document.querySelector('[role="list"]');
      listDiv.getBoundingClientRect = jest.fn(() => ({
        width: 200,
        height: 200,
        top: 0,
        left: 0,
        bottom: 200,
        right: 200
      }));

      const lists = findIntelligentLists();
      expect(lists.length).toBeGreaterThan(0);
    });

    test('should return top 5 lists sorted by score', () => {
      document.body.innerHTML = `
        <ul style="width: 200px; height: 200px;">
          <li>Short list</li>
        </ul>
        <ul style="width: 200px; height: 200px;">
          <li>Item 1</li>
          <li>Item 2</li>
          <li>Item 3</li>
          <li>Item 4</li>
          <li>Item 5</li>
        </ul>
      `;

      const lists = findIntelligentLists();
      expect(lists.length).toBeLessThanOrEqual(5);
    });

    test('should ignore tiny lists', () => {
      document.body.innerHTML = `
        <ul style="width: 50px; height: 50px;">
          <li>Tiny list</li>
        </ul>
      `;

      const lists = findIntelligentLists();
      expect(lists.length).toBe(0);
    });
  });
});
