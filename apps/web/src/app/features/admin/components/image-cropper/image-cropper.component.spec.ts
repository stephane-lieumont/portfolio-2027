import { provideZonelessChangeDetection } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { Crop } from '@portfolio/shared-types/admin';
import { beforeEach, describe, expect, it } from 'vitest';

import { ImageCropperComponent } from './image-cropper.component';

let fixture: ComponentFixture<ImageCropperComponent>;
let host: HTMLElement;
let crops: Crop[];
let closed: number;
let resized: () => void;

const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve));
  fixture.detectChanges();
  await fixture.whenStable();
};

async function mount(initial: Crop | null = null) {
  fixture = TestBed.createComponent(ImageCropperComponent);
  fixture.componentRef.setInput('src', 'blob:shot');
  fixture.componentRef.setInput('label', 'Couverture de la carte');
  fixture.componentRef.setInput('initial', initial);
  crops = [];
  closed = 0;
  fixture.componentInstance.cropped.subscribe((crop) => crops.push(crop));
  fixture.componentInstance.closed.subscribe(() => (closed += 1));
  host = fixture.nativeElement as HTMLElement;
  await settle();
  // A 400 × 300 frame over a 1600 × 1000 image.
  const frame = host.querySelector<HTMLElement>('.cropper__frame')!;
  Object.defineProperty(frame, 'clientWidth', { value: 400 });
  Object.defineProperty(frame, 'clientHeight', { value: 300 });
  frame.setPointerCapture = () => undefined;
  resized();
  const image = host.querySelector<HTMLImageElement>('.cropper__image')!;
  Object.defineProperty(image, 'naturalWidth', { value: 1600 });
  Object.defineProperty(image, 'naturalHeight', { value: 1000 });
  image.dispatchEvent(new Event('load'));
  await settle();
}

const confirm = () =>
  [...host.querySelectorAll<HTMLButtonElement>('button')]
    .find((button) => button.textContent?.includes('Valider'))!
    .click();

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  globalThis.ResizeObserver = class {
    constructor(callback: () => void) {
      resized = callback;
    }
    observe = () => undefined;
    disconnect = () => undefined;
  } as unknown as typeof ResizeObserver;
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
});

describe('ImageCropperComponent', () => {
  it('opens on the whole height, centred, and gives that crop', async () => {
    await mount();
    expect(host.querySelector('dialog')?.hasAttribute('open')).toBe(true);
    expect(host.querySelector('#cropper-title')?.textContent).toContain('Couverture de la carte');
    confirm();
    expect(crops).toEqual([{ x: 0.0833, y: 0, width: 0.8333, height: 1 }]);
    expect(closed).toBe(1);
  });

  it('moves with the arrow keys and zooms, never past the image’s edge', async () => {
    await mount();
    const frame = host.querySelector<HTMLElement>('.cropper__frame')!;
    frame.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true }));
    for (let i = 0; i < 20; i += 1) {
      frame.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    }
    frame.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
    const zoom = host.querySelector<HTMLInputElement>('input[type=range]')!;
    zoom.value = '2';
    zoom.dispatchEvent(new Event('input'));
    await settle();
    confirm();
    // Pushed to the left edge at zoom 1, the centre stays put as the frame tightens.
    expect(crops[0]).toEqual({ x: 0.2083, y: 0.25, width: 0.4167, height: 0.5 });
  });

  it('follows a drag', async () => {
    await mount();
    const frame = host.querySelector<HTMLElement>('.cropper__frame')!;
    frame.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: 200, clientY: 100 }));
    frame.dispatchEvent(new PointerEvent('pointermove', { clientX: 300, clientY: 100 }));
    frame.dispatchEvent(new PointerEvent('pointerup'));
    frame.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 100 }));
    confirm();
    expect(crops[0]?.x).toBe(0);
  });

  it('starts where an earlier crop left the frame', async () => {
    await mount({ x: 0.5, y: 0.2, width: 0.5, height: 0.6 });
    expect(Number(host.querySelector<HTMLInputElement>('input[type=range]')?.value)).toBeCloseTo(
      5 / 3,
    );
    confirm();
    expect(crops[0]).toEqual({ x: 0.5, y: 0.2, width: 0.5, height: 0.6 });
  });

  it('cancels without a crop, and says when the image cannot be read', async () => {
    await mount();
    host.querySelector('.cropper__image')?.dispatchEvent(new Event('error'));
    await settle();
    expect(host.querySelector('[role=alert]')?.textContent).toContain('pas pu être lue');
    host.querySelector('dialog')?.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(crops).toEqual([]);
    expect(closed).toBe(1);
  });
});
