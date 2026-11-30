import { Directive, ElementRef, inject, output } from '@angular/core';

export interface Reorder {
  readonly from: number;
  readonly to: number;
}

const indexOf = (element: Element | null): number => {
  const item = element?.closest<HTMLElement>('[data-index]');
  return item ? Number(item.dataset['index']) : -1;
};

/**
 * A list reordered as in the prototype (spec 04 §3b): drag an item by its
 * ⋮⋮ handle (`[data-handle]`), or move it with the arrow keys on the handle;
 * no arrow on screen. Items carry `data-index`; the list emits each move.
 */
@Directive({
  selector: '[appSortable]',
  host: {
    '(dragstart)': 'start($event)',
    '(dragover)': 'over($event)',
    '(drop)': 'drop($event)',
    '(dragend)': 'dragged = -1',
    '(keydown)': 'key($event)',
  },
})
export class SortableDirective {
  readonly reorder = output<Reorder>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected dragged = -1;

  protected start(event: DragEvent): void {
    if (!(event.target instanceof Element) || !event.target.closest('[data-handle]')) return;
    this.dragged = indexOf(event.target);
    event.dataTransfer?.setData('text/plain', String(this.dragged));
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }

  protected over(event: DragEvent): void {
    if (this.dragged < 0 || !(event.target instanceof Element)) return;
    event.preventDefault();
    const to = indexOf(event.target);
    if (to >= 0 && to !== this.dragged) {
      this.reorder.emit({ from: this.dragged, to });
      this.dragged = to;
    }
  }

  protected drop(event: DragEvent): void {
    event.preventDefault();
    this.dragged = -1;
  }

  protected key(event: KeyboardEvent): void {
    if (!(event.target instanceof Element) || !event.target.closest('[data-handle]')) return;
    const step = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const from = indexOf(event.target);
    const count = this.host.nativeElement.querySelectorAll(':scope > [data-index]').length;
    const to = from + step;
    if (from < 0 || to < 0 || to >= count) return;
    this.reorder.emit({ from, to });
    // The item re-renders: its handle keeps the focus.
    const list = this.host.nativeElement;
    setTimeout(() =>
      list.querySelector<HTMLElement>(`:scope > [data-index="${to}"] [data-handle]`)?.focus(),
    );
  }
}

/** The list with one item moved. */
export function moved<T>(items: readonly T[], { from, to }: Reorder): T[] {
  const next = [...items];
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}
