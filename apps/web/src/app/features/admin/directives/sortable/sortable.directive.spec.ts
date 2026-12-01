import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { type Reorder, SortableDirective, moved, previousIndex } from './sortable.directive';

@Component({
  imports: [SortableDirective],
  template: `
    <ol appSortable (reorder)="items.set(move(items(), $event))">
      @for (item of items(); track item; let i = $index) {
        <li [attr.data-index]="i"><button type="button" data-handle>⋮⋮</button>{{ item }}</li>
      }
    </ol>
  `,
})
class ListComponent {
  readonly items = signal(['a', 'b', 'c']);
  protected readonly move = (items: readonly string[], change: Reorder) => moved(items, change);
}

function render() {
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(ListComponent);
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  const handle = (i: number) => host.querySelectorAll<HTMLButtonElement>('[data-handle]')[i]!;
  return { fixture, host, handle };
}

describe('previousIndex', () => {
  it('says where each item was before a move', () => {
    const move = { from: 0, to: 2 };
    expect([0, 1, 2].map((i) => previousIndex(i, move))).toEqual([1, 2, 0]);
    expect([0, 1, 2].map((i) => previousIndex(i, { from: 2, to: 0 }))).toEqual([2, 0, 1]);
  });
});

describe('moved', () => {
  it('moves one item and keeps the others in order', () => {
    expect(moved(['a', 'b', 'c'], { from: 0, to: 2 })).toEqual(['b', 'c', 'a']);
    expect(moved(['a', 'b', 'c'], { from: 2, to: 0 })).toEqual(['c', 'a', 'b']);
  });
});

describe('SortableDirective', () => {
  it('moves an item with the arrow keys on its handle, within the list', () => {
    const { fixture, handle } = render();
    handle(0).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(fixture.componentInstance.items()).toEqual(['b', 'a', 'c']);

    handle(0).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(fixture.componentInstance.items()).toEqual(['b', 'a', 'c']);

    handle(0).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(fixture.componentInstance.items()).toEqual(['b', 'a', 'c']);
  });

  it('lifts an item dragged by its handle, follows the pointer, and drops it in its new place', async () => {
    const { fixture, host, handle } = render();
    document.body.appendChild(host);
    const pointer = (type: string, x: number, y: number) =>
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        button: 0,
        clientX: x,
        clientY: y,
      });
    const third = host.querySelectorAll('li')[2]!;
    const original = document.elementFromPoint;
    document.elementFromPoint = () => third;
    third.getBoundingClientRect = () => new DOMRect(0, 0, 10, 10);

    handle(0).dispatchEvent(pointer('pointerdown', 0, 0));
    window.dispatchEvent(pointer('pointermove', 2, 0));
    expect(host.querySelector('.sortable-ghost')).toBeNull();

    window.dispatchEvent(pointer('pointermove', 12, 0));
    expect(host.querySelector('.sortable-ghost')).not.toBeNull();
    expect(fixture.componentInstance.items()).toEqual(['b', 'c', 'a']);

    window.dispatchEvent(pointer('pointerup', 12, 0));
    expect(host.querySelector('.sortable-ghost')).toBeNull();
    expect(host.querySelector('ol')?.classList.contains('is-sorting')).toBe(false);
    document.elementFromPoint = original;
    host.remove();
  });

  it('ignores a press that does not start on a handle', () => {
    const { fixture, host } = render();
    host
      .querySelector('li')!
      .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 2 }));
    window.dispatchEvent(
      new PointerEvent('pointermove', { pointerId: 2, clientX: 50, clientY: 50 }),
    );
    expect(host.querySelector('.sortable-ghost')).toBeNull();
    expect(fixture.componentInstance.items()).toEqual(['a', 'b', 'c']);
  });
});
