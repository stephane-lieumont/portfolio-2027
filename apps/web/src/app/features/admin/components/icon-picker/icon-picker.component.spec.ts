import { provideZonelessChangeDetection } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import axe from 'axe-core';
import { beforeEach, describe, expect, it } from 'vitest';

import { IconPickerComponent } from './icon-picker.component';

let fixture: ComponentFixture<IconPickerComponent>;
let host: HTMLElement;
let chosen: (string | null)[];
let closed: number;

const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve));
  fixture.detectChanges();
  await fixture.whenStable();
};
const names = () =>
  [...host.querySelectorAll('.picker__name')].map((name) => name.textContent?.trim());

beforeEach(async () => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  fixture = TestBed.createComponent(IconPickerComponent);
  fixture.componentRef.setInput('name', 'React Native / Expo');
  fixture.componentRef.setInput('current', 'react');
  chosen = [];
  closed = 0;
  fixture.componentInstance.chosen.subscribe((slug) => chosen.push(slug));
  fixture.componentInstance.closed.subscribe(() => (closed += 1));
  host = fixture.nativeElement as HTMLElement;
  await settle();
});

describe('IconPickerComponent', () => {
  it('opens on a search for the tool’s name, the current icon checked', () => {
    expect(host.querySelector('dialog')?.hasAttribute('open')).toBe(true);
    expect(host.querySelector<HTMLInputElement>('#picker-search')?.value).toBe('React Native');
    expect(names()).toContain('React');
    const checked = host.querySelector('[aria-checked="true"] .picker__name');
    expect(checked?.textContent?.trim()).toBe('React');
  });

  it('narrows by family and by search, and says when nothing matches', async () => {
    const search = host.querySelector<HTMLInputElement>('#picker-search')!;
    search.value = '';
    search.dispatchEvent(new Event('input'));
    [...host.querySelectorAll<HTMLButtonElement>('.picker__family')]
      .find((button) => button.textContent?.trim() === '3D')!
      .click();
    await settle();
    expect(names()).toContain('Blender');
    expect(names()).not.toContain('Angular');

    search.value = 'zzzz';
    search.dispatchEvent(new Event('input'));
    await settle();
    expect(host.textContent).toContain('Aucune icône pour « zzzz »');
  });

  it('chooses an icon, or the default, and closes', () => {
    [...host.querySelectorAll<HTMLButtonElement>('.picker__icon')]
      .find((button) => button.textContent?.includes('React'))!
      .click();
    expect(chosen).toEqual(['react']);
    expect(closed).toBe(1);
    host.querySelector<HTMLButtonElement>('.picker__icon')!.click();
    expect(chosen).toEqual(['react', null]);
  });

  it('closes on Escape without choosing', () => {
    host.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(chosen).toEqual([]);
    expect(closed).toBe(1);
  });

  it('has no accessibility violation', async () => {
    const results = await axe.run(host, { rules: { region: { enabled: false } } });
    expect(results.violations).toEqual([]);
  });
});
