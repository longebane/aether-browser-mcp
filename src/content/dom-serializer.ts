import { DOMSerializerOptions, DOMSnapshot } from '../types/index.js';
import {
  cleanMarkdown,
  getAssociatedLabel,
  getInteractiveLabel,
  getTextContent,
  isBlockElement,
  isElementHidden,
  isElementInViewport,
  isInteractiveElement,
  sanitizeText,
  shouldIgnoreTag
} from './dom-utils.js';

export class DOMSerializer {
  private elementMap: Map<number, HTMLElement> = new Map();
  private nextId = 1;
  private options: Required<
    Pick<
      DOMSerializerOptions,
      'maxDepth' | 'viewportOnly' | 'maxTextLength' | 'filterHidden' | 'compactLists'
    >
  >;

  constructor(options?: DOMSerializerOptions) {
    this.options = {
      maxDepth: options?.maxDepth ?? 32,
      viewportOnly: options?.viewportOnly ?? false,
      maxTextLength: options?.maxTextLength ?? 400,
      filterHidden: options?.filterHidden ?? true,
      compactLists: options?.compactLists ?? true
    };
  }

  public setOptions(options?: DOMSerializerOptions): void {
    if (!options) return;
    if (options.maxDepth !== undefined) this.options.maxDepth = options.maxDepth;
    if (options.viewportOnly !== undefined) this.options.viewportOnly = options.viewportOnly;
    if (options.maxTextLength !== undefined) this.options.maxTextLength = options.maxTextLength;
    if (options.filterHidden !== undefined) this.options.filterHidden = options.filterHidden;
    if (options.compactLists !== undefined) this.options.compactLists = options.compactLists;
  }

  public reset(): void {
    this.elementMap.clear();
    this.nextId = 1;
  }

  public getElementById(id: number): HTMLElement | undefined {
    return this.elementMap.get(id);
  }

  public getInteractiveElements(): Map<number, HTMLElement> {
    return this.elementMap;
  }

  /**
   * Serializes a document or root element to a token-pruned Markdown snapshot.
   */
  public serialize(root: Document | HTMLElement = document): DOMSnapshot {
    this.reset();

    const targetElement = root instanceof Document ? root.body : root;
    if (!targetElement) {
      return {
        url: typeof window !== 'undefined' ? window.location?.href || '' : '',
        title: typeof document !== 'undefined' ? document.title || '' : '',
        markdown: '# Empty Document\n\nNo body content found.',
        elementCount: 0,
        interactiveCount: 0,
        estimatedTokens: 0,
        timestamp: Date.now()
      };
    }

    const rawMarkdown = this.traverseNode(targetElement, 0);
    const cleanedMarkdown = cleanMarkdown(rawMarkdown);

    const title = typeof document !== 'undefined' ? document.title : '';
    const url = typeof window !== 'undefined' ? window.location?.href || '' : '';

    const header = [
      url ? `**URL**: ${url}` : '',
      title ? `**Title**: ${title}` : '',
      '---',
      ''
    ]
      .filter(Boolean)
      .join('\n');

    const fullMarkdown = header ? `${header}\n${cleanedMarkdown}` : cleanedMarkdown;
    const estimatedTokens = Math.ceil(fullMarkdown.length / 4);

    return {
      url,
      title,
      markdown: fullMarkdown,
      elementCount: targetElement.getElementsByTagName('*').length,
      interactiveCount: this.elementMap.size,
      estimatedTokens,
      timestamp: Date.now()
    };
  }

  private traverseNode(node: Node, depth: number): string {
    if (depth > this.options.maxDepth) return '';

    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent?.replace(/\s+/g, ' ') || '';
      return text.trim() ? `${text} ` : '';
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const el = node as HTMLElement;
    const tagName = el.tagName.toLowerCase();

    if (shouldIgnoreTag(tagName)) return '';
    if (this.options.filterHidden && isElementHidden(el)) return '';
    if (this.options.viewportOnly && !isElementInViewport(el)) return '';

    let assignedId: number | null = null;
    if (isInteractiveElement(el)) {
      assignedId = this.nextId++;
      this.elementMap.set(assignedId, el);
      try {
        el.setAttribute('data-ag-id', String(assignedId));
      } catch {
        // Ignore if read-only attribute
      }
    }

    return this.renderElement(el, tagName, assignedId, depth);
  }

  private renderElement(
    el: HTMLElement,
    tagName: string,
    id: number | null,
    depth: number
  ): string {
    const idPrefix = id !== null ? `[${id}] ` : '';
    const maxLen = this.options.maxTextLength;

    switch (tagName) {
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4':
      case 'h5':
      case 'h6': {
        const level = '#'.repeat(Number(tagName[1]));
        return `\n\n${level} ${idPrefix}${getTextContent(el, maxLen).trim()}\n\n`;
      }

      case 'p':
        return `\n\n${this.renderChildren(el, depth + 1).trim()}\n\n`;

      case 'a': {
        const href = el.getAttribute('href') || '';
        const linkText =
          getTextContent(el, maxLen).trim() ||
          el.getAttribute('title') ||
          el.getAttribute('aria-label') ||
          href;
        if (!href && !linkText) return '';
        const cleanHref = href.startsWith('javascript:') ? '' : href;
        return `${idPrefix}[${sanitizeText(linkText)}](${cleanHref}) `;
      }

      case 'button':
        return `${idPrefix}[Button: ${getInteractiveLabel(el, 'Button', maxLen)}] `;

      case 'input':
        return this.renderInput(el as HTMLInputElement, idPrefix);

      case 'textarea': {
        const textEl = el as HTMLTextAreaElement;
        const val = textEl.value ? ` value="${sanitizeText(textEl.value)}"` : '';
        const ph = textEl.placeholder ? ` placeholder="${sanitizeText(textEl.placeholder)}"` : '';
        return `${idPrefix}[Textarea${ph}${val}] `;
      }

      case 'select': {
        const selectEl = el as HTMLSelectElement;
        const selectedOption = selectEl.options?.[selectEl.selectedIndex]?.text || '';
        const optionsList = Array.from(selectEl.options || [])
          .slice(0, 8)
          .map((opt) => opt.text.trim())
          .filter(Boolean)
          .join(', ');
        return `${idPrefix}[Select: "${selectedOption}" (options: ${optionsList})] `;
      }

      case 'ul':
      case 'ol':
        return `\n${this.renderChildren(el, depth + 1)}\n`;

      case 'li': {
        const content = this.renderChildren(el, depth + 1).trim();
        return content ? `\n- ${idPrefix}${content}` : '';
      }

      case 'table':
        return `\n\n${this.renderTable(el as HTMLTableElement)}\n\n`;

      case 'img': {
        const alt = el.getAttribute('alt') || el.getAttribute('aria-label') || '';
        const src = el.getAttribute('src') || '';
        if ((!alt && !src) || (src.startsWith('data:') && !alt)) return '';
        return alt ? `![${sanitizeText(alt)}] ` : '';
      }

      case 'blockquote':
        return `\n\n> ${this.renderChildren(el, depth + 1).trim()}\n\n`;

      case 'code':
      case 'pre': {
        const text = getTextContent(el, maxLen).trim();
        if (tagName === 'pre' || text.includes('\n')) {
          return `\n\n\`\`\`\n${text}\n\`\`\`\n\n`;
        }
        return ` \`${text}\` `;
      }

      case 'hr':
        return '\n\n---\n\n';

      case 'br':
        return '\n';

      case 'slot': {
        const slotEl = el as HTMLSlotElement;
        const assigned =
          typeof slotEl.assignedNodes === 'function'
            ? slotEl.assignedNodes({ flatten: true })
            : [];
        if (assigned.length > 0) {
          return assigned.map((n) => this.traverseNode(n, depth + 1)).join('');
        }
        return this.renderChildren(el, depth + 1);
      }

      case 'iframe': {
        try {
          const doc = (el as HTMLIFrameElement).contentDocument;
          if (doc?.body) {
            return `\n${this.traverseNode(doc.body, depth + 1)}\n`;
          }
        } catch {
          // Cross-origin iframe; ignore
        }
        return '';
      }

      default:
        return this.renderGenericElement(el, tagName, id, idPrefix, depth);
    }
  }

  private renderInput(inputEl: HTMLInputElement, idPrefix: string): string {
    const type = (inputEl.getAttribute('type') || 'text').toLowerCase();
    const maxLen = this.options.maxTextLength;

    if (type === 'hidden') return '';
    if (type === 'checkbox') {
      return `${idPrefix}[${inputEl.checked ? 'x' : ' '}] ${getAssociatedLabel(inputEl, maxLen)} `;
    }
    if (type === 'radio') {
      return `${idPrefix}(${inputEl.checked ? '*' : ' '}) ${getAssociatedLabel(inputEl, maxLen)} `;
    }
    if (type === 'submit' || type === 'button' || type === 'reset') {
      const val = inputEl.value || inputEl.getAttribute('aria-label') || 'Submit';
      return `${idPrefix}[Button: ${val}] `;
    }

    const value = inputEl.value ? ` value="${sanitizeText(inputEl.value)}"` : '';
    const placeholder = inputEl.placeholder
      ? ` placeholder="${sanitizeText(inputEl.placeholder)}"`
      : '';
    const name = inputEl.name ? ` name="${inputEl.name}"` : '';
    return `${idPrefix}[Input (${type}${name}${placeholder}${value})] `;
  }

  private renderGenericElement(
    el: HTMLElement,
    tagName: string,
    id: number | null,
    idPrefix: string,
    depth: number
  ): string {
    const role = el.getAttribute('role')?.toLowerCase();
    const maxLen = this.options.maxTextLength;

    if (id !== null) {
      if (role === 'button') return `${idPrefix}[Button: ${getInteractiveLabel(el, 'Button', maxLen)}] `;
      if (role === 'tab') return `${idPrefix}[Tab: ${getInteractiveLabel(el, 'Tab', maxLen)}] `;
      if (role === 'link') return `${idPrefix}[${getInteractiveLabel(el, 'Link', maxLen)}] `;
      if (role === 'checkbox') {
        const checked = el.getAttribute('aria-checked') === 'true' ? 'x' : ' ';
        return `${idPrefix}[${checked}] ${getInteractiveLabel(el, 'Checkbox', maxLen)} `;
      }
    }

    const childContent = this.renderChildren(el, depth + 1);
    return isBlockElement(tagName) ? `\n${childContent}\n` : childContent;
  }

  /**
   * Renders child nodes (piercing open Shadow DOM when present).
   */
  private renderChildren(el: HTMLElement, depth: number): string {
    const childNodes = el.shadowRoot
      ? Array.from(el.shadowRoot.childNodes)
      : Array.from(el.childNodes);
    let result = '';
    for (const child of childNodes) {
      result += this.traverseNode(child, depth);
    }
    return result;
  }

  private renderTable(table: HTMLTableElement): string {
    const rows = Array.from(table.querySelectorAll('tr'));
    if (rows.length === 0) return '';

    const lines: string[] = [];
    rows.forEach((row, index) => {
      const cells = Array.from(row.querySelectorAll('th, td'));
      if (cells.length === 0) return;

      const rowText = cells
        .map((c) => getTextContent(c as HTMLElement, this.options.maxTextLength).replace(/\|/g, '\\|').trim())
        .join(' | ');
      lines.push(`| ${rowText} |`);

      if (index === 0) {
        lines.push(`| ${cells.map(() => '---').join(' | ')} |`);
      }
    });

    return lines.join('\n');
  }
}
