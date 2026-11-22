import { ActionResult, BrowserAction } from '../types/index.js';
import { CursorOverlay } from './cursor-overlay.js';
import {
  dispatchMouseEvent,
  dispatchSyntheticEvent,
  scrollIntoViewIfNeeded,
  sleep
} from './dom-events.js';
import { DOMSerializer } from './dom-serializer.js';

const KEY_CODE_MAP: Record<string, number> = {
  Enter: 13,
  Tab: 9,
  Escape: 27,
  Backspace: 8,
  ArrowDown: 40,
  ArrowUp: 38,
  Space: 32
};

export class ActionDispatcher {
  private readonly cursor = new CursorOverlay();

  constructor(private serializer: DOMSerializer) {}

  /**
   * Dispatches a browser automation action with human-like mouse glide.
   */
  public async execute(action: BrowserAction): Promise<ActionResult> {
    try {
      switch (action.action) {
        case 'click':
          return await this.handleClick(action.elementId);
        case 'type':
          return await this.handleType(
            action.elementId,
            action.text ?? action.value ?? '',
            action.clearExisting ?? true,
            action.pressEnter ?? false
          );
        case 'select':
          return await this.handleSelect(action.elementId, action.value ?? action.text ?? '');
        case 'scroll':
          return await this.handleScroll(action);
        case 'hover':
          return await this.handleHover(action.elementId);
        case 'press_key':
          return await this.handlePressKey(action.elementId, action.key || 'Enter');
        case 'focus':
          return await this.handleFocus(action.elementId);
        case 'clear':
          return await this.handleClear(action.elementId);
        default:
          return {
            success: false,
            action: action.action,
            error: `Unsupported action: ${(action as any).action}`
          };
      }
    } catch (err: any) {
      return {
        success: false,
        action: action.action,
        elementId: action.elementId,
        error: err?.message || String(err)
      };
    }
  }

  private getElement(elementId?: number): HTMLElement {
    if (elementId === undefined || elementId === null) {
      throw new Error('Element ID is required for this action.');
    }
    let el = this.serializer.getElementById(elementId);
    if (!el && typeof document !== 'undefined') {
      el = document.querySelector(`[data-ag-id="${elementId}"]`) as HTMLElement;
    }
    if (!el) {
      throw new Error(`Element with ID [${elementId}] not found or is no longer in the DOM.`);
    }
    return el;
  }

  private async handleClick(elementId?: number): Promise<ActionResult> {
    const el = this.getElement(elementId);

    scrollIntoViewIfNeeded(el);
    await this.cursor.glideMouseTo(el, `[${elementId}] Click`);

    el.focus?.();

    this.cursor.triggerClickRipple();
    dispatchMouseEvent(el, 'pointerover');
    dispatchMouseEvent(el, 'mouseover');
    dispatchMouseEvent(el, 'pointerdown');
    dispatchMouseEvent(el, 'mousedown');

    await sleep(40 + Math.random() * 40);

    dispatchMouseEvent(el, 'pointerup');
    dispatchMouseEvent(el, 'mouseup');
    el.click();

    const tagName = el.tagName.toLowerCase();
    if (tagName === 'input') {
      const type = (el as HTMLInputElement).type?.toLowerCase();
      if (type === 'checkbox' || type === 'radio') {
        dispatchSyntheticEvent(el, 'input');
        dispatchSyntheticEvent(el, 'change');
      }
    }

    return {
      success: true,
      action: 'click',
      elementId,
      details: `Clicked [${elementId}] <${tagName}>`
    };
  }

  private async handleType(
    elementId?: number,
    text: string = '',
    clearExisting: boolean = true,
    pressEnter: boolean = false
  ): Promise<ActionResult> {
    const el = this.getElement(elementId);
    scrollIntoViewIfNeeded(el);
    await this.cursor.glideMouseTo(el, `[${elementId}] Type`);

    el.focus?.();
    this.cursor.triggerClickRipple();
    dispatchMouseEvent(el, 'click');

    const tagName = el.tagName.toLowerCase();
    const defaultView = el.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);

    if (tagName === 'input' || tagName === 'textarea') {
      const proto =
        tagName === 'input'
          ? (defaultView as any)?.HTMLInputElement?.prototype ||
            (typeof HTMLInputElement !== 'undefined' ? HTMLInputElement.prototype : null)
          : (defaultView as any)?.HTMLTextAreaElement?.prototype ||
            (typeof HTMLTextAreaElement !== 'undefined' ? HTMLTextAreaElement.prototype : null);

      const valueSetter = proto ? Object.getOwnPropertyDescriptor(proto, 'value')?.set : null;
      const inputEl = el as HTMLInputElement | HTMLTextAreaElement;
      const newValue = clearExisting ? text : (inputEl.value || '') + text;

      if (valueSetter) {
        valueSetter.call(el, newValue);
      } else {
        inputEl.value = newValue;
      }

      dispatchSyntheticEvent(el, 'input');
      dispatchSyntheticEvent(el, 'change');
    } else if (el.isContentEditable) {
      el.innerText = clearExisting ? text : el.innerText + text;
      dispatchSyntheticEvent(el, 'input');
    } else {
      throw new Error(`Element [${elementId}] is not an input, textarea, or editable element.`);
    }

    if (pressEnter) {
      await sleep(80);
      await this.handlePressKey(elementId, 'Enter');
    }

    return {
      success: true,
      action: 'type',
      elementId,
      details: `Typed "${text}" into [${elementId}]`
    };
  }

  private async handleSelect(elementId?: number, valueOrText: string = ''): Promise<ActionResult> {
    const el = this.getElement(elementId);
    if (el.tagName.toLowerCase() !== 'select') {
      throw new Error(`Element [${elementId}] is not a <select> element.`);
    }

    scrollIntoViewIfNeeded(el);
    await this.cursor.glideMouseTo(el, `[${elementId}] Select`);
    el.focus?.();

    const selectEl = el as HTMLSelectElement;
    let matched = false;
    const target = valueOrText.toLowerCase().trim();

    for (let i = 0; i < selectEl.options.length; i++) {
      const opt = selectEl.options[i];
      if (
        opt.value.toLowerCase() === target ||
        opt.text.toLowerCase() === target ||
        opt.text.toLowerCase().includes(target)
      ) {
        selectEl.selectedIndex = i;
        opt.selected = true;
        matched = true;
        break;
      }
    }

    if (!matched && selectEl.options.length > 0) {
      const index = parseInt(valueOrText, 10);
      if (!isNaN(index) && index >= 0 && index < selectEl.options.length) {
        selectEl.selectedIndex = index;
        selectEl.options[index].selected = true;
        matched = true;
      }
    }

    if (!matched) {
      throw new Error(`Could not find option "${valueOrText}" in select [${elementId}].`);
    }

    dispatchSyntheticEvent(el, 'input');
    dispatchSyntheticEvent(el, 'change');

    return {
      success: true,
      action: 'select',
      elementId,
      details: `Selected "${selectEl.options[selectEl.selectedIndex].text}" in [${elementId}]`
    };
  }

  private async handleScroll(action: BrowserAction): Promise<ActionResult> {
    const amount = action.scrollAmount ?? 500;
    let targetEl: any = typeof window !== 'undefined' ? window : null;

    if (action.elementId) {
      targetEl = this.getElement(action.elementId);
      await this.cursor.glideMouseTo(targetEl, 'Scroll');
    }

    if (targetEl && typeof targetEl.scrollBy === 'function') {
      if (action.scrollDelta) {
        targetEl.scrollBy({
          left: action.scrollDelta.x,
          top: action.scrollDelta.y,
          behavior: 'smooth'
        });
        return {
          success: true,
          action: 'scroll',
          details: `Scrolled by delta (${action.scrollDelta.x}, ${action.scrollDelta.y})`
        };
      }

      switch (action.scrollDirection) {
        case 'up':
          targetEl.scrollBy({ top: -amount, behavior: 'smooth' });
          break;
        case 'down':
          targetEl.scrollBy({ top: amount, behavior: 'smooth' });
          break;
        case 'top':
          targetEl.scrollTo({ top: 0, behavior: 'smooth' });
          break;
        case 'bottom':
          targetEl.scrollTo({ top: targetEl.scrollHeight || 999999, behavior: 'smooth' });
          break;
        default:
          targetEl.scrollBy({ top: amount, behavior: 'smooth' });
      }
    }

    return {
      success: true,
      action: 'scroll',
      details: `Scrolled ${action.scrollDirection || 'down'} by ${amount}px`
    };
  }

  private async handleHover(elementId?: number): Promise<ActionResult> {
    const el = this.getElement(elementId);
    scrollIntoViewIfNeeded(el);
    await this.cursor.glideMouseTo(el, `[${elementId}] Hover`);

    dispatchMouseEvent(el, 'pointerover');
    dispatchMouseEvent(el, 'mouseover');
    dispatchMouseEvent(el, 'pointerenter');
    dispatchMouseEvent(el, 'mouseenter');

    return {
      success: true,
      action: 'hover',
      elementId,
      details: `Hovered over [${elementId}]`
    };
  }

  private async handlePressKey(elementId?: number, key: string = 'Enter'): Promise<ActionResult> {
    const defaultDoc = typeof document !== 'undefined' ? document : null;
    const target = elementId
      ? this.getElement(elementId)
      : (defaultDoc?.activeElement as HTMLElement) || defaultDoc?.body;

    if (!target) {
      throw new Error('No target element available to receive key event.');
    }

    const keyCode = KEY_CODE_MAP[key] || key.charCodeAt(0) || 0;
    const keyEventInit: KeyboardEventInit = {
      key,
      code: key,
      keyCode,
      which: keyCode,
      bubbles: true,
      cancelable: true
    };

    const KeyboardEventClass =
      target.ownerDocument?.defaultView?.KeyboardEvent ||
      (typeof KeyboardEvent !== 'undefined' ? KeyboardEvent : null);
    if (KeyboardEventClass) {
      target.dispatchEvent(new KeyboardEventClass('keydown', keyEventInit));
      target.dispatchEvent(new KeyboardEventClass('keypress', keyEventInit));
      target.dispatchEvent(new KeyboardEventClass('keyup', keyEventInit));
    }

    if (key === 'Enter' && target.tagName.toLowerCase() === 'input') {
      const form = (target as HTMLInputElement).form;
      if (form) {
        const submitBtn = form.querySelector('button[type="submit"], input[type="submit"]') as HTMLElement;
        if (submitBtn) {
          submitBtn.click();
        } else if (typeof form.requestSubmit === 'function') {
          form.requestSubmit();
        }
      }
    }

    return {
      success: true,
      action: 'press_key',
      elementId,
      details: `Pressed key "${key}" on [${elementId ?? 'active'}]`
    };
  }

  private async handleFocus(elementId?: number): Promise<ActionResult> {
    const el = this.getElement(elementId);
    scrollIntoViewIfNeeded(el);
    await this.cursor.glideMouseTo(el, `[${elementId}] Focus`);
    el.focus?.();
    return {
      success: true,
      action: 'focus',
      elementId,
      details: `Focused [${elementId}]`
    };
  }

  private async handleClear(elementId?: number): Promise<ActionResult> {
    const el = this.getElement(elementId);
    await this.cursor.glideMouseTo(el, `[${elementId}] Clear`);

    const tagName = el.tagName.toLowerCase();
    if (tagName === 'input' || tagName === 'textarea') {
      (el as HTMLInputElement | HTMLTextAreaElement).value = '';
      dispatchSyntheticEvent(el, 'input');
      dispatchSyntheticEvent(el, 'change');
    } else if (el.isContentEditable) {
      el.innerText = '';
      dispatchSyntheticEvent(el, 'input');
    }
    return {
      success: true,
      action: 'clear',
      elementId,
      details: `Cleared content of [${elementId}]`
    };
  }
}
