import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  type ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { Crop } from '@portfolio/shared-types/admin';
import { COVER_RATIO } from '@portfolio/shared-types/upload';

import { cropOf, viewOf } from '@features/admin/utils/crop-frame/crop-frame';

/** How far an arrow key moves the image, in screen pixels; with Shift, five times as far. */
const STEP = 10;

/**
 * The 4:3 cropper (spec 04 §3b): the frame stays put, the image moves under
 * it and zooms; what the crop leaves out stays visible, dimmed. Dragged, or
 * moved with the arrow keys.
 */
@Component({
  selector: 'app-image-cropper',
  templateUrl: './image-cropper.component.html',
  styleUrl: './image-cropper.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ImageCropperComponent {
  readonly src = input.required<string>();
  readonly label = input.required<string>();
  /** The crop to start from, when cropping again. */
  readonly initial = input<Crop | null>(null);
  readonly cropped = output<Crop>();
  readonly closed = output<void>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly frame = viewChild.required<ElementRef<HTMLElement>>('frame');

  protected readonly ratio = COVER_RATIO;
  /** The image's natural size, once loaded; the frame's, measured. */
  private readonly natural = signal<{ width: number; height: number } | null>(null);
  private readonly box = signal<{ width: number; height: number } | null>(null);
  protected readonly zoom = signal(1);
  /** The crop's centre, in fractions of the image. */
  protected readonly centre = signal({ x: 0.5, y: 0.5 });
  protected readonly failed = signal(false);
  private started = false;
  private readonly destroyRef = inject(DestroyRef);

  protected readonly view = computed(() => {
    const natural = this.natural();
    const box = this.box();
    if (!natural || !box) return null;
    return viewOf(natural, box, this.zoom(), this.centre());
  });

  constructor() {
    afterNextRender(() => {
      this.dialog().nativeElement.showModal();
      const frame = this.frame().nativeElement;
      frame.focus();
      // The frame follows the dialog's width: the image is laid out again with it.
      const resize = new ResizeObserver(() => {
        this.box.set({ width: frame.clientWidth, height: frame.clientHeight });
        this.start();
      });
      resize.observe(frame);
      this.destroyRef.onDestroy(() => resize.disconnect());
    });
  }

  protected loaded(event: Event): void {
    if (!(event.target instanceof HTMLImageElement)) return;
    this.natural.set({ width: event.target.naturalWidth, height: event.target.naturalHeight });
    this.start();
  }

  /** Once both sizes are known, the first time: where an earlier crop left the frame. */
  private start(): void {
    const natural = this.natural();
    const box = this.box();
    if (!natural || !box || box.width === 0 || this.started) return;
    this.started = true;
    const initial = this.initial();
    if (initial) {
      const base = Math.max(box.width / natural.width, box.height / natural.height);
      const scale = box.width / (initial.width * natural.width);
      this.zoom.set(Math.min(3, Math.max(1, scale / base)));
      this.centre.set({ x: initial.x + initial.width / 2, y: initial.y + initial.height / 2 });
    }
    this.settle();
  }

  protected setZoom(event: Event): void {
    if (!(event.target instanceof HTMLInputElement)) return;
    this.zoom.set(Number(event.target.value));
    this.settle();
  }

  protected grab(event: PointerEvent): void {
    const view = this.view();
    if (!view || event.button !== 0) return;
    const frame = this.frame().nativeElement;
    frame.setPointerCapture(event.pointerId);
    const start = { x: event.clientX, y: event.clientY, centre: this.centre() };
    const move = (moved: PointerEvent) => {
      this.centre.set({
        x: start.centre.x - (moved.clientX - start.x) / view.width,
        y: start.centre.y - (moved.clientY - start.y) / view.height,
      });
      this.settle();
    };
    const release = () => {
      frame.removeEventListener('pointermove', move);
      frame.removeEventListener('pointerup', release);
      frame.removeEventListener('pointercancel', release);
    };
    frame.addEventListener('pointermove', move);
    frame.addEventListener('pointerup', release);
    frame.addEventListener('pointercancel', release);
  }

  protected nudge(event: KeyboardEvent): void {
    const direction = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[event.key];
    const view = this.view();
    if (!direction || !view) return;
    event.preventDefault();
    const step = event.shiftKey ? STEP * 5 : STEP;
    const [dx = 0, dy = 0] = direction;
    this.centre.update(({ x, y }) => ({
      x: x + (dx * step) / view.width,
      y: y + (dy * step) / view.height,
    }));
    this.settle();
  }

  protected confirm(): void {
    const view = this.view();
    if (!view) return;
    this.cropped.emit(cropOf(view));
    this.close();
  }

  protected close(): void {
    this.dialog().nativeElement.close();
    this.closed.emit();
  }

  protected cancel(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.close();
  }

  /** The centre held where the frame never shows past the image's edge. */
  private settle(): void {
    const view = this.view();
    if (view) this.centre.set(view.centre);
  }
}
