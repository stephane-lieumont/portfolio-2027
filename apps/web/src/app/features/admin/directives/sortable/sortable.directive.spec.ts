import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { type Reorder, SortableDirective, moved } from './sortable.directive';

@Component({
  imports: [SortableDirective],
  template: `
    <ol appSortable (reorder)="items.set(move(items(), $event))">
      @for (item of items(); track item; let i = $index) {
        <li [attr.data-index]="i">
          <button type="button" data-handle draggable="true">⋮⋮</button>{{ item }}
        </li>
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

  it('moves an item dragged by its handle over another', () => {
    const { fixture, host, handle } = render();
    handle(0).dispatchEvent(new Event('dragstart', { bubbles: true }));
    const third = host.querySelectorAll('li')[2]!;
    const over = new Event('dragover', { bubbles: true, cancelable: true });
    third.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    expect(fixture.componentInstance.items()).toEqual(['b', 'c', 'a']);
    third.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
  });

  it('ignores a drag that does not start on a handle', () => {
    const { fixture, host } = render();
    host.querySelector('li')!.dispatchEvent(new Event('dragstart', { bubbles: true }));
    host.querySelectorAll('li')[2]!.dispatchEvent(new Event('dragover', { bubbles: true }));
    expect(fixture.componentInstance.items()).toEqual(['a', 'b', 'c']);
  });
});
