import {
  DestroyRef,
  Directive,
  ElementRef,
  Injector,
  afterNextRender,
  inject,
  output,
} from '@angular/core';

import { ReducedMotionService } from '@core/services/motion/reduced-motion/reduced-motion.service';

export interface Reorder {
  readonly from: number;
  readonly to: number;
}

/** A press becomes a drag past this many pixels, so a plain click stays a click. */
const DRAG_THRESHOLD = 4;
const SHIFT_MS = 180;

/** Where the item now at `index` was before `move`. */
export function previousIndex(index: number, { from, to }: Reorder): number {
  if (index === to) return from;
  if (from < to && index >= from && index < to) return index + 1;
  if (to < from && index > to && index <= from) return index - 1;
  return index;
}

/** The list with one item moved. */
export function moved<T>(items: readonly T[], { from, to }: Reorder): T[] {
  const next = [...items];
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}

interface Drag {
  readonly pointer: number;
  readonly startX: number;
  readonly startY: number;
  index: number;
  item: HTMLElement;
  ghost: HTMLElement | null;
  offsetX: number;
  offsetY: number;
}

/**
 * A list reordered as in the prototype (spec 04 §3b), by the ⋮⋮ handle of
 * each item (`[data-handle]`, items carry `data-index`): the item picked up
 * follows the pointer, the others slide aside to make room, and it settles
 * where it is dropped. The arrow keys on the handle move it too; nothing on
 * screen is an arrow.
 */
@Directive({
  selector: '[appSortable]',
  host: {
    '(pointerdown)': 'press($event)',
    '(keydown)': 'key($event)',
  },
})
export class SortableDirective {
  readonly reorder = output<Reorder>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  private readonly motion = inject(ReducedMotionService);
  private drag: Drag | null = null;

  constructor() {
    const move = (event: PointerEvent) => this.move(event);
    const release = (event: PointerEvent) => this.release(event);
    const view = this.host.ownerDocument.defaultView;
    view?.addEventListener('pointermove', move);
    view?.addEventListener('pointerup', release);
    view?.addEventListener('pointercancel', release);
    inject(DestroyRef).onDestroy(() => {
      view?.removeEventListener('pointermove', move);
      view?.removeEventListener('pointerup', release);
      view?.removeEventListener('pointercancel', release);
      this.drop();
    });
  }

  protected press(event: PointerEvent): void {
    if (event.button !== 0 || !(event.target instanceof Element)) return;
    if (!event.target.closest('[data-handle]')) return;
    const item = this.itemOf(event.target);
    if (!item) return;
    event.preventDefault();
    this.drag = {
      pointer: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      index: Number(item.dataset['index']),
      item,
      ghost: null,
      offsetX: 0,
      offsetY: 0,
    };
  }

  private move(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointer) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.ghost) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      this.pickUp(drag, event);
    }
    event.preventDefault();
    if (drag.ghost) {
      drag.ghost.style.translate = `${event.clientX - drag.offsetX}px ${event.clientY - drag.offsetY}px`;
    }
    // While the others slide, their boxes are moving: wait until they settle.
    if (this.items().some((item) => item.getAnimations?.().length)) return;
    const under = this.host.ownerDocument.elementFromPoint(event.clientX, event.clientY);
    const target = under ? this.itemOf(under) : null;
    const to = target ? Number(target.dataset['index']) : -1;
    if (!target || to < 0 || to === drag.index) return;
    // Swap once the pointer would sit inside the place the dragged item takes
    // there: an item wider than the one dragged would otherwise swap straight back.
    const box = target.getBoundingClientRect();
    const own = drag.item.getBoundingClientRect();
    const sameRow = Math.abs(box.top - own.top) < box.height / 2;
    const forward = to > drag.index;
    const past = sameRow
      ? forward
        ? event.clientX > box.right - own.width
        : event.clientX < box.left + own.width
      : forward
        ? event.clientY > box.bottom - own.height
        : event.clientY < box.top + own.height;
    if (past) this.shift({ from: drag.index, to });
  }

  private release(event: PointerEvent): void {
    if (this.drag && event.pointerId === this.drag.pointer) this.drop();
  }

  protected key(event: KeyboardEvent): void {
    if (!(event.target instanceof Element) || !event.target.closest('[data-handle]')) return;
    const step = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const from = Number(this.itemOf(event.target)?.dataset['index'] ?? -1);
    const to = from + step;
    if (from < 0 || to < 0 || to >= this.items().length) return;
    this.shift({ from, to });
    // The item re-renders: its handle keeps the focus.
    afterNextRender(() => this.items()[to]?.querySelector<HTMLElement>('[data-handle]')?.focus(), {
      injector: this.injector,
    });
  }

  /** The item lifted: a copy follows the pointer, the item itself leaves a gap. */
  private pickUp(drag: Drag, event: PointerEvent): void {
    const rect = drag.item.getBoundingClientRect();
    const ghost = drag.item.cloneNode(true);
    if (!(ghost instanceof HTMLElement)) return;
    ghost.removeAttribute('data-index');
    ghost.classList.add('sortable-ghost');
    ghost.setAttribute('aria-hidden', 'true');
    Object.assign(ghost.style, {
      position: 'fixed',
      insetBlockStart: '0',
      insetInlineStart: '0',
      inlineSize: `${rect.width}px`,
      blockSize: `${rect.height}px`,
      margin: '0',
      pointerEvents: 'none',
      zIndex: '1000',
    });
    drag.offsetX = event.clientX - rect.left;
    drag.offsetY = event.clientY - rect.top;
    ghost.style.translate = `${rect.left}px ${rect.top}px`;
    this.host.append(ghost);
    drag.ghost = ghost;
    drag.item.classList.add('sortable-placeholder');
    this.host.classList.add('is-sorting');
  }

  /** Moves an item, then slides every item from where it was to where it is (FLIP). */
  private shift(move: Reorder): void {
    const before = this.items().map((item) => item.getBoundingClientRect());
    this.reorder.emit(move);
    if (this.drag) this.drag.index = move.to;
    afterNextRender(
      () => {
        const items = this.items();
        if (this.drag) {
          this.drag.item.classList.remove('sortable-placeholder');
          this.drag.item = items[move.to] ?? this.drag.item;
          this.drag.item.classList.add('sortable-placeholder');
        }
        if (this.motion.reduced()) return;
        items.forEach((item, index) => {
          const was = before[previousIndex(index, move)];
          if (!was || typeof item.animate !== 'function') return;
          const now = item.getBoundingClientRect();
          const dx = was.left - now.left;
          const dy = was.top - now.top;
          if (dx === 0 && dy === 0) return;
          item.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], {
            duration: SHIFT_MS,
            easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
          });
        });
      },
      { injector: this.injector },
    );
  }

  private drop(): void {
    const drag = this.drag;
    this.drag = null;
    if (!drag) return;
    drag.ghost?.remove();
    drag.item.classList.remove('sortable-placeholder');
    this.host.classList.remove('is-sorting');
  }

  private items(): HTMLElement[] {
    return [...this.host.querySelectorAll<HTMLElement>(':scope > [data-index]')];
  }

  private itemOf(element: Element): HTMLElement | null {
    const item = element.closest<HTMLElement>('[data-index]');
    return item?.parentElement === this.host ? item : null;
  }
}
