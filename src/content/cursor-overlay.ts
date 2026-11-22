import { dispatchMouseEvent, sleep } from './dom-events.js';

/**
 * Visual agent cursor overlay and human-like Bezier mouse trajectory engine.
 */
export class CursorOverlay {
  private currentPos: { x: number; y: number } | null = null;
  private cursorElement: HTMLElement | null = null;

  public async glideMouseTo(targetEl: HTMLElement, label?: string): Promise<void> {
    try {
      const doc = targetEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
      if (!doc || !doc.body) return;

      const rect = targetEl.getBoundingClientRect();
      const scrollX = doc.defaultView?.scrollX || 0;
      const scrollY = doc.defaultView?.scrollY || 0;

      // Safe inner landing boundary (10-12% padding from border so click never misses clickable area)
      const padX = Math.max(3, Math.min(rect.width * 0.12, 14));
      const padY = Math.max(3, Math.min(rect.height * 0.12, 8));

      const availableW = Math.max(2, rect.width - padX * 2);
      const availableH = Math.max(2, rect.height - padY * 2);

      // Natural Gaussian (normal) distribution centered around element's visual center
      const rawOffsetX = this.gaussianRandom() * (availableW * 0.18);
      const rawOffsetY = this.gaussianRandom() * (availableH * 0.18);

      const clampedOffsetX = Math.max(-availableW / 2, Math.min(availableW / 2, rawOffsetX));
      const clampedOffsetY = Math.max(-availableH / 2, Math.min(availableH / 2, rawOffsetY));

      const destX = rect.left + scrollX + rect.width / 2 + clampedOffsetX;
      const destY = rect.top + scrollY + rect.height / 2 + clampedOffsetY;

      if (!this.currentPos) {
        const viewW = doc.defaultView?.innerWidth || 1200;
        const viewH = doc.defaultView?.innerHeight || 800;
        this.currentPos = { x: scrollX + viewW * 0.5, y: scrollY + viewH * 0.4 };
      }

      const startX = this.currentPos.x;
      const startY = this.currentPos.y;
      const dx = destX - startX;
      const dy = destY - startY;
      const distance = Math.hypot(dx, dy);

      this.ensureCursorElement(doc, label);

      const steps = Math.max(12, Math.min(28, Math.floor(distance / 35)));
      const curveStrength = (Math.random() - 0.5) * 60;

      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const easeT = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

        const cx = startX + dx * 0.5 + curveStrength;
        const cy = startY + dy * 0.5 - curveStrength;
        const currentX = (1 - easeT) * (1 - easeT) * startX + 2 * (1 - easeT) * easeT * cx + easeT * easeT * destX;
        const currentY = (1 - easeT) * (1 - easeT) * startY + 2 * (1 - easeT) * easeT * cy + easeT * easeT * destY;

        this.updateCursorPosition(currentX, currentY);

        const viewportX = currentX - scrollX;
        const viewportY = currentY - scrollY;
        const hoveredNode = typeof doc.elementFromPoint === 'function'
          ? (doc.elementFromPoint(viewportX, viewportY) as HTMLElement | null)
          : null;
        if (hoveredNode) {
          dispatchMouseEvent(hoveredNode, 'mousemove', { clientX: viewportX, clientY: viewportY });
        }

        await sleep(12 + Math.random() * 8);
      }

      this.currentPos = { x: destX, y: destY };
      this.updateCursorPosition(destX, destY);

      this.highlightElement(targetEl);
      await sleep(40 + Math.random() * 50);
    } catch {
      // Ignore visual overlay errors in test/mock environments
    }
  }

  public triggerClickRipple(): void {
    if (this.cursorElement) {
      this.cursorElement.style.transform = 'scale(0.82)';
      setTimeout(() => {
        if (this.cursorElement) {
          this.cursorElement.style.transform = 'scale(1)';
        }
      }, 120);
    }
  }

  private ensureCursorElement(doc: Document, label?: string): HTMLElement {
    if (!this.cursorElement || !doc.body.contains(this.cursorElement)) {
      const el = doc.createElement('div');
      el.id = '__ag_agent_cursor';
      el.style.cssText = `
        position: absolute;
        left: ${this.currentPos?.x || 0}px;
        top: ${this.currentPos?.y || 0}px;
        pointer-events: none;
        z-index: 2147483647;
        transition: transform 0.1s ease;
        display: flex;
        align-items: flex-start;
      `;

      el.innerHTML = `
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" style="filter: drop-shadow(0 2px 6px rgba(0,0,0,0.6));">
          <path d="M5.5 3.5L11.5 20.5L14.5 13.5L21.5 10.5L5.5 3.5Z" fill="#38bdf8" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/>
        </svg>
        <div id="__ag_cursor_badge" style="
          margin-left: 4px;
          margin-top: 10px;
          background: #0f172a;
          color: #38bdf8;
          font-family: -apple-system, sans-serif;
          font-size: 11px;
          font-weight: 700;
          padding: 2px 7px;
          border-radius: 5px;
          border: 1px solid #38bdf8;
          white-space: nowrap;
          box-shadow: 0 0 10px rgba(56,189,248,0.5);
        ">${label || 'Aether'}</div>
      `;

      doc.body.appendChild(el);
      this.cursorElement = el;
    } else if (label) {
      const badge = this.cursorElement.querySelector('#__ag_cursor_badge');
      if (badge) badge.textContent = label;
    }

    return this.cursorElement;
  }

  private updateCursorPosition(x: number, y: number): void {
    if (this.cursorElement) {
      this.cursorElement.style.left = `${x}px`;
      this.cursorElement.style.top = `${y}px`;
    }
  }

  private highlightElement(el: HTMLElement): void {
    const originalOutline = el.style.outline;
    const originalTransition = el.style.transition;
    el.style.transition = 'outline 0.15s ease-in-out';
    el.style.outline = '2px solid #38bdf8';

    setTimeout(() => {
      el.style.outline = originalOutline;
      el.style.transition = originalTransition;
    }, 800);
  }

  /**
   * Generates a normal (Gaussian) distributed random float (mean 0, stdDev 1)
   * using the Box-Muller transform.
   */
  private gaussianRandom(): number {
    let u = 0;
    let v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  }
}
