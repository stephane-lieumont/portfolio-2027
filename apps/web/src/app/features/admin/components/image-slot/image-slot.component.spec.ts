import { provideZonelessChangeDetection, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { AdminMedia, Crop } from '@portfolio/shared-types/admin';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AdminContentStore } from '@features/admin/stores/admin-content/admin-content.store';
import type { FocalPoint, ImageSlot } from '@features/admin/utils/work-form/work-form';
import { ImageSlotComponent } from './image-slot.component';

const RENDER: AdminMedia = {
  id: 'r1',
  purpose: 'render',
  src: '/api/admin/media/pending/r1.jpg',
  contentType: 'image/jpeg',
  width: 1600,
  height: 1000,
  alt: { fr: '', en: '' },
  pending: true,
  crop: null,
};
const COVER: AdminMedia = {
  ...RENDER,
  id: 'c1',
  purpose: 'cover',
  pending: false,
  src: '/medias/projects/a.jpg',
  crop: { x: 0, y: 0, width: 0.75, height: 1 },
};

let fixture: ComponentFixture<ImageSlotComponent>;
let host: HTMLElement;
let changed: string[];
let focal: FocalPoint[];
let altSaved: number;
const media = signal<readonly AdminMedia[]>([RENDER, COVER]);
const store = {
  media,
  upload: vi.fn(),
  recrop: vi.fn(),
  changeMedia: vi.fn(),
};

const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve));
  fixture.detectChanges();
  await fixture.whenStable();
};

async function mount(slot: ImageSlot, mediaId: string, point: FocalPoint | null = null) {
  fixture = TestBed.createComponent(ImageSlotComponent);
  fixture.componentRef.setInput('slot', slot);
  fixture.componentRef.setInput('mediaId', mediaId);
  fixture.componentRef.setInput('focal', point);
  changed = [];
  focal = [];
  altSaved = 0;
  fixture.componentInstance.changed.subscribe((id) => changed.push(id));
  fixture.componentInstance.focalChanged.subscribe((point) => focal.push(point));
  fixture.componentInstance.altSaved.subscribe(() => (altSaved += 1));
  host = fixture.nativeElement as HTMLElement;
  await settle();
}

function choose(file: File, selector = 'input[type=file]') {
  const input = host.querySelector<HTMLInputElement>(selector)!;
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change'));
}

const jpeg = () => new File(['x'], 'shot.jpg', { type: 'image/jpeg' });

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  globalThis.ResizeObserver = class {
    observe = () => undefined;
    disconnect = () => undefined;
  } as unknown as typeof ResizeObserver;
  URL.createObjectURL = () => 'blob:shot';
  URL.revokeObjectURL = () => undefined;
  store.upload.mockReset();
  store.recrop.mockReset();
  store.changeMedia.mockReset();
  TestBed.configureTestingModule({
    providers: [provideZonelessChangeDetection(), { provide: AdminContentStore, useValue: store }],
  });
});

afterEach(() => vi.useRealTimers());

describe('ImageSlotComponent', () => {
  it('offers to drop or choose a file of the slot’s types, and refuses another type here', async () => {
    await mount('logo', '');
    expect(host.textContent).toContain('Dépose l’image ici');
    expect(host.querySelector('input[type=file]')?.getAttribute('accept')).toBe(
      'image/svg+xml,image/png',
    );
    choose(jpeg());
    await settle();
    expect(host.querySelector('[role=alert]')?.textContent).toContain('SVG ou PNG');
    expect(store.upload).not.toHaveBeenCalled();
    expect((await axe.run(host)).violations).toEqual([]);
  });

  it('refuses a file over the limit before sending it', async () => {
    await mount('image', '');
    const big = jpeg();
    Object.defineProperty(big, 'size', { value: 16 * 1024 * 1024 });
    choose(big);
    await settle();
    expect(host.querySelector('[role=alert]')?.textContent).toContain('15 Mo');
  });

  it('sends a render, then shows it with its focal point and the mosaic’s crops', async () => {
    await mount('image', '');
    store.upload.mockResolvedValue({ done: RENDER });
    choose(jpeg());
    await settle();
    expect(store.upload).toHaveBeenCalledWith('render', expect.any(File));
    expect(changed).toEqual(['r1']);

    await mount('image', 'r1', { x: 0.25, y: 0.5 });
    const area = host.querySelector<HTMLElement>('.slot__focal')!;
    expect(area.getAttribute('aria-label')).toContain('25 % horizontal, 50 % vertical');
    expect(host.querySelector<HTMLElement>('.slot__box')?.style.backgroundPosition).toBe('25% 50%');
    expect(host.textContent).toContain('En attente de publication');

    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', shiftKey: true }));
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    vi.spyOn(area, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 100));
    area.dispatchEvent(new MouseEvent('click', { clientX: 150, clientY: 120 }));
    expect(focal).toEqual([
      { x: 0.27, y: 0.5 },
      { x: 0.25, y: 0.4 },
      { x: 0.75, y: 1 },
    ]);
  });

  it('says why the API refused a file', async () => {
    await mount('presentation', '');
    store.upload.mockResolvedValue({ failure: 'too-many-pixels' });
    choose(jpeg());
    await settle();
    expect(host.querySelector('[role=alert]')?.textContent).toContain('40 mégapixels');
    expect(changed).toEqual([]);
  });

  it('crops a new cover before sending it, and crops it again from its original', async () => {
    await mount('cover', '');
    choose(jpeg());
    await settle();
    expect(host.querySelector('app-image-cropper')).not.toBeNull();
    store.upload.mockResolvedValue({ done: COVER });
    const crop: Crop = { x: 0, y: 0, width: 0.75, height: 1 };
    fixture.componentInstance['cropped'](crop);
    await settle();
    expect(store.upload).toHaveBeenCalledWith('cover', expect.any(File), crop);
    expect(changed).toEqual(['c1']);

    await mount('cover', 'c1');
    [...host.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent?.trim() === 'Recadrer')!
      .click();
    await settle();
    expect(host.querySelector('.cropper__image')?.getAttribute('src')).toBe(
      '/api/admin/media/c1/original',
    );
    store.recrop.mockResolvedValue({ done: { ...COVER, id: 'c2' } });
    fixture.componentInstance['cropped'](crop);
    await settle();
    expect(store.recrop).toHaveBeenCalledWith('c1', crop);
    expect(changed).toEqual(['c2']);
  });

  it('saves the text alternative once the typing pauses, and empties the slot on « Retirer »', async () => {
    await mount('cover', 'c1');
    vi.useFakeTimers();
    store.changeMedia.mockResolvedValue('saved');
    const french = host.querySelector<HTMLInputElement>('.bf__control')!;
    french.value = 'Une capture';
    french.dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(700);
    expect(store.changeMedia).toHaveBeenCalledWith('c1', { alt: { fr: 'Une capture', en: '' } });
    expect(altSaved).toBe(1);

    store.changeMedia.mockResolvedValue('offline');
    french.value = 'Une autre';
    french.dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(700);
    vi.useRealTimers();
    await settle();
    expect(host.querySelector('[role=alert]')?.textContent).toContain('pas pu être enregistré');

    [...host.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent?.trim() === 'Retirer')!
      .click();
    expect(changed).toEqual(['']);
  });

  it('shows a placeholder for an online image this machine cannot load', async () => {
    await mount('cover', 'c1');
    host.querySelector('img')?.dispatchEvent(new Event('error'));
    await settle();
    expect(host.textContent).toContain('introuvable depuis ce poste');
  });
});
