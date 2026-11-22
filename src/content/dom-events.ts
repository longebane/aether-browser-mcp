export function scrollIntoViewIfNeeded(el: HTMLElement): void {
  try {
    if (typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
    }
  } catch {
    // Fallback in non-browser environments
  }
}

export function dispatchMouseEvent(
  el: HTMLElement,
  eventType: string,
  coords?: { clientX: number; clientY: number }
): void {
  try {
    const MouseEventClass =
      el.ownerDocument?.defaultView?.MouseEvent ||
      (typeof MouseEvent !== 'undefined' ? MouseEvent : null);
    if (MouseEventClass) {
      const event = new MouseEventClass(eventType, {
        bubbles: true,
        cancelable: true,
        view: el.ownerDocument?.defaultView || undefined,
        clientX: coords?.clientX,
        clientY: coords?.clientY
      });
      el.dispatchEvent(event);
    }
  } catch {
    // Fallback
  }
}

export function dispatchSyntheticEvent(el: HTMLElement, eventType: string): void {
  try {
    const EventClass =
      el.ownerDocument?.defaultView?.Event ||
      (typeof Event !== 'undefined' ? Event : null);
    if (EventClass) {
      const event = new EventClass(eventType, {
        bubbles: true,
        cancelable: true
      });
      el.dispatchEvent(event);
    }
  } catch {
    // Fallback
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
