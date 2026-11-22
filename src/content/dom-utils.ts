const IGNORED_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'meta',
  'link',
  'head',
  'svg', // Handled via aria-label or parent button
  'path',
  'canvas'
]);

const INTERACTIVE_TAGS = new Set(['button', 'select', 'textarea']);

const INTERACTIVE_ROLES = new Set([
  'button',
  'link',
  'checkbox',
  'radio',
  'tab',
  'menuitem',
  'switch',
  'combobox',
  'option'
]);

const BLOCK_TAGS = new Set([
  'div', 'section', 'article', 'main', 'header', 'footer', 'nav',
  'aside', 'form', 'fieldset', 'details', 'summary'
]);

export function shouldIgnoreTag(tagName: string): boolean {
  return IGNORED_TAGS.has(tagName);
}

export function isBlockElement(tagName: string): boolean {
  return BLOCK_TAGS.has(tagName);
}

export function isElementHidden(el: HTMLElement): boolean {
  if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') {
    return true;
  }

  if (typeof window !== 'undefined' && window.getComputedStyle) {
    try {
      const style = window.getComputedStyle(el);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.opacity === '0'
      ) {
        return true;
      }
    } catch {
      // getComputedStyle may fail in non-browser/detached environments
    }
  }

  const styleAttr = el.getAttribute('style') || '';
  if (
    /display\s*:\s*none/i.test(styleAttr) ||
    /visibility\s*:\s*hidden/i.test(styleAttr) ||
    /opacity\s*:\s*0(\.0*)?(;|$)/i.test(styleAttr)
  ) {
    return true;
  }

  return false;
}

export function isElementInViewport(el: HTMLElement): boolean {
  if (typeof window === 'undefined' || !el.getBoundingClientRect) {
    return true;
  }
  try {
    const rect = el.getBoundingClientRect();
    const windowHeight = window.innerHeight || document.documentElement.clientHeight;
    const windowWidth = window.innerWidth || document.documentElement.clientWidth;

    return (
      rect.top < windowHeight &&
      rect.bottom > 0 &&
      rect.left < windowWidth &&
      rect.right > 0 &&
      rect.width > 0 &&
      rect.height > 0
    );
  } catch {
    return true;
  }
}

export function isInteractiveElement(el: HTMLElement): boolean {
  const tagName = el.tagName.toLowerCase();

  if (tagName === 'a' && (el.hasAttribute('href') || el.hasAttribute('tabindex'))) {
    return true;
  }

  if (INTERACTIVE_TAGS.has(tagName)) {
    return true;
  }

  if (tagName === 'input') {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    return type !== 'hidden';
  }

  const role = el.getAttribute('role')?.toLowerCase();
  if (role && INTERACTIVE_ROLES.has(role)) {
    return true;
  }

  if (el.hasAttribute('onclick') || el.getAttribute('contenteditable') === 'true') {
    return true;
  }

  const tabindex = el.getAttribute('tabindex');
  if (tabindex !== null && parseInt(tabindex, 10) >= 0) {
    return true;
  }

  return false;
}

export function getTextContent(el: HTMLElement, maxTextLength: number): string {
  let text = el.innerText || el.textContent || '';
  text = text.replace(/\s+/g, ' ').trim();
  if (text.length > maxTextLength) {
    return text.slice(0, maxTextLength) + '...';
  }
  return text;
}

export function sanitizeText(str: string): string {
  return str
    .replace(/[\r\n]+/g, ' ')
    .replace(/\[/g, '(')
    .replace(/\]/g, ')')
    .trim();
}

export function getInteractiveLabel(
  el: HTMLElement,
  defaultFallback: string,
  maxTextLength: number
): string {
  const text = getTextContent(el, maxTextLength).trim();
  if (text) return sanitizeText(text);

  const ariaLabel = el.getAttribute('aria-label') || el.getAttribute('title');
  if (ariaLabel) return sanitizeText(ariaLabel);

  const img = el.querySelector('img');
  if (img && img.getAttribute('alt')) {
    return sanitizeText(img.getAttribute('alt')!);
  }

  return defaultFallback;
}

export function getAssociatedLabel(input: HTMLInputElement, maxTextLength: number): string {
  if (input.id && typeof document !== 'undefined') {
    try {
      const root = typeof input.getRootNode === 'function' ? input.getRootNode() : null;
      const queryRoot =
        root && typeof (root as ShadowRoot | Document).querySelector === 'function'
          ? (root as ShadowRoot | Document)
          : document;
      const label = queryRoot.querySelector(`label[for="${input.id}"]`);
      if (label) return getTextContent(label as HTMLElement, maxTextLength).trim();
    } catch {
      // Query selector failed
    }
  }

  const parentLabel = input.closest('label');
  if (parentLabel) {
    return getTextContent(parentLabel, maxTextLength).trim();
  }

  const ariaLabel = input.getAttribute('aria-label') || input.getAttribute('title');
  if (ariaLabel) return ariaLabel.trim();

  return input.name || input.value || '';
}

export function cleanMarkdown(md: string): string {
  return md
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s+\n/g, '\n\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
