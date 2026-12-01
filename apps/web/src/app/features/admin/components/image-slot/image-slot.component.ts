import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
} from '@angular/core';
import type { AdminMedia, Crop, UploadPurpose, WorkIssue } from '@portfolio/shared-types/admin';
import { UPLOAD_LIMITS } from '@portfolio/shared-types/upload';

import { BilingualFieldComponent } from '@features/admin/components/bilingual-field/bilingual-field.component';
import { ImageCropperComponent } from '@features/admin/components/image-cropper/image-cropper.component';
import {
  AdminContentStore,
  type UploadFailure,
} from '@features/admin/stores/admin-content/admin-content.store';
import {
  type FocalPoint,
  type ImageSlot,
  type Pair,
  describeIssue,
} from '@features/admin/utils/work-form/work-form';

interface SlotDefinition {
  readonly purpose: UploadPurpose;
  readonly label: string;
  readonly types: readonly string[];
  readonly typeNames: string;
  readonly help: string;
  /** Cropped to 4:3 before it goes up. */
  readonly crop?: boolean;
  readonly focal?: boolean;
  readonly logo?: boolean;
  /** How the site crops it elsewhere: [ratio, where]. */
  readonly previews?: readonly (readonly [number, string])[];
}

const RASTER = ['image/jpeg', 'image/png', 'image/webp'];

/** What each slot takes and how the site shows it (shared-types project.ts, ADR-0015). */
export const SLOTS: Readonly<Record<ImageSlot, SlotDefinition>> = {
  logo: {
    purpose: 'logo',
    label: 'Logo client',
    types: ['image/svg+xml', 'image/png'],
    typeNames: 'SVG ou PNG',
    help: 'SVG, ou PNG transparent : centré sur le fond clair de la carte et de la page.',
    logo: true,
  },
  cover: {
    purpose: 'cover',
    label: 'Couverture de la carte',
    types: RASTER,
    typeNames: 'JPEG, PNG ou WebP',
    help: 'Recadrée en 4:3, le format des cartes de la liste.',
    crop: true,
  },
  presentation: {
    purpose: 'presentation',
    label: 'Visuel de présentation',
    types: RASTER,
    typeNames: 'JPEG, PNG ou WebP',
    help: 'Affiché entier sur grand écran, le produit mis en scène sur fond clair. Sur tablette et téléphone, la page le recadre au centre :',
    previews: [
      [2, '2:1, tablette'],
      [1.5, '3:2, téléphone'],
    ],
  },
  image: {
    purpose: 'render',
    label: 'Rendu',
    types: RASTER,
    typeNames: 'JPEG, PNG ou WebP',
    help: 'Entier dans la visionneuse. La mosaïque le recadre entre 4:3 et 2:1 autour du point focal : clique sur l’image (ou flèches du clavier) pour le placer.',
    focal: true,
    previews: [
      [4 / 3, '4:3'],
      [2, '2:1'],
    ],
  },
};

/** The text alternative is saved once the typing pauses. */
const ALT_DELAY_MS = 600;
/** How far an arrow key moves the focal point; with Shift, five times as far. */
const FOCAL_STEP = 0.02;

function failureText(failure: UploadFailure, slot: SlotDefinition): string {
  switch (failure) {
    case 'unsupported-type':
      return `Format refusé : ${slot.typeNames}.`;
    case 'too-large':
      return slot.logo
        ? 'Fichier trop lourd : 100 Ko au plus pour un SVG, 15 Mo pour un PNG.'
        : 'Fichier trop lourd : 15 Mo au plus.';
    case 'too-many-pixels':
      return 'Image trop grande : 40 mégapixels au plus.';
    case 'unsafe-svg':
      return 'Ce SVG va chercher des ressources ailleurs : réexporte-le sans liens ni polices externes.';
    case 'svg-without-size':
      return 'Ce SVG n’a pas de dimensions (viewBox) : réexporte-le.';
    case 'crop-required':
      return 'La couverture doit être recadrée.';
    case 'signed-out':
      return 'Session expirée : reconnecte-toi, puis renvoie le fichier.';
    case 'offline':
      return 'Envoi impossible : vérifie la connexion.';
  }
}

const clamp = (value: number) => Math.min(1, Math.max(0, Math.round(value * 1000) / 1000));

/**
 * One image slot of a work (spec 04 §3b): a file dropped or chosen, cropped
 * first for a cover, sent up, then shown with how the site crops it, its
 * focal point for a render, and its text alternative in both languages.
 */
@Component({
  selector: 'app-image-slot',
  imports: [BilingualFieldComponent, ImageCropperComponent],
  templateUrl: './image-slot.component.html',
  styleUrl: './image-slot.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ImageSlotComponent {
  readonly slot = input.required<ImageSlot>();
  /** The media id in the slot, empty when there is none. */
  readonly mediaId = input.required<string>();
  readonly issues = input<readonly WorkIssue[]>([]);
  readonly focal = input<FocalPoint | null>(null);
  readonly changed = output<string>();
  readonly focalChanged = output<FocalPoint>();
  /** The text alternative was saved: the draft's checks are out of date. */
  readonly altSaved = output<void>();

  private readonly store = inject(AdminContentStore);

  protected readonly definition = computed(() => SLOTS[this.slot()]);
  protected readonly media = computed<AdminMedia | null>(
    () => this.store.media().find((media) => media.id === this.mediaId()) ?? null,
  );
  protected readonly accept = computed(() => this.definition().types.join(','));
  protected readonly busy = signal(false);
  protected readonly failure = signal<string | null>(null);
  protected readonly over = signal(false);
  protected readonly broken = signal(false);
  /** The cropper, open on a new file or on the kept original. */
  protected readonly cropping = signal<{
    readonly src: string;
    readonly file: File | null;
    readonly initial: Crop | null;
  } | null>(null);
  /** As typed: the store's copy comes back trimmed and would undo a trailing space. */
  protected readonly alt = linkedSignal<string, Pair>({
    source: () => this.mediaId(),
    computation: () => untracked(() => ({ ...(this.media()?.alt ?? { fr: '', en: '' }) })),
  });
  protected readonly altIssues = computed(() =>
    this.issues().filter((issue) => issue.code === 'missing-alt'),
  );
  protected readonly otherIssues = computed(() =>
    this.issues()
      .filter((issue) => issue.code !== 'missing-alt')
      .map((issue) => describeIssue(issue).message),
  );
  protected readonly point = computed(() => this.focal() ?? { x: 0.5, y: 0.5 });
  protected readonly focalLabel = computed(
    () =>
      `Point focal : ${Math.round(this.point().x * 100)} % horizontal, ${Math.round(this.point().y * 100)} % vertical`,
  );

  private altTimer: ReturnType<typeof setTimeout> | undefined;
  private objectUrl: string | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      void this.flushAlt();
      this.revoke();
    });
  }

  protected chose(event: Event): void {
    if (!(event.target instanceof HTMLInputElement)) return;
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) this.take(file);
  }

  protected dragOver(event: DragEvent): void {
    event.preventDefault();
    this.over.set(true);
  }

  protected dropped(event: DragEvent): void {
    event.preventDefault();
    this.over.set(false);
    const file = event.dataTransfer?.files[0];
    if (file) this.take(file);
  }

  protected recrop(): void {
    const media = this.media();
    if (!media?.crop) return;
    this.cropping.set({
      src: `/api/admin/media/${media.id}/original`,
      file: null,
      initial: media.crop,
    });
  }

  protected async cropped(crop: Crop): Promise<void> {
    const cropping = this.cropping();
    if (!cropping) return;
    const media = this.media();
    await this.send(() =>
      cropping.file
        ? this.store.upload('cover', cropping.file, crop)
        : this.store.recrop(media?.id ?? '', crop),
    );
  }

  protected closeCropper(): void {
    this.cropping.set(null);
    this.revoke();
  }

  protected remove(): void {
    this.failure.set(null);
    this.changed.emit('');
  }

  protected editAlt(value: Pair): void {
    this.alt.set(value);
    clearTimeout(this.altTimer);
    this.altTimer = setTimeout(() => void this.flushAlt(), ALT_DELAY_MS);
  }

  protected placeFocal(event: MouseEvent): void {
    if (!(event.currentTarget instanceof HTMLElement)) return;
    const box = event.currentTarget.getBoundingClientRect();
    this.focalChanged.emit({
      x: clamp((event.clientX - box.left) / box.width),
      y: clamp((event.clientY - box.top) / box.height),
    });
  }

  protected moveFocal(event: KeyboardEvent): void {
    const direction = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[event.key];
    if (!direction) return;
    event.preventDefault();
    const step = event.shiftKey ? FOCAL_STEP * 5 : FOCAL_STEP;
    const [dx = 0, dy = 0] = direction;
    const { x, y } = this.point();
    this.focalChanged.emit({ x: clamp(x + dx * step), y: clamp(y + dy * step) });
  }

  /** A file is checked here first, then by the API, which alone decides. */
  private take(file: File): void {
    const definition = this.definition();
    this.failure.set(null);
    if (!definition.types.includes(file.type)) {
      this.failure.set(failureText('unsupported-type', definition));
      return;
    }
    const limit =
      file.type === 'image/svg+xml' ? UPLOAD_LIMITS.svgBytes : UPLOAD_LIMITS.rasterBytes;
    if (file.size > limit) {
      this.failure.set(failureText('too-large', definition));
      return;
    }
    if (definition.crop) {
      this.revoke();
      this.objectUrl = URL.createObjectURL(file);
      this.cropping.set({ src: this.objectUrl, file, initial: null });
      return;
    }
    void this.send(() => this.store.upload(definition.purpose, file));
  }

  private async send(upload: () => ReturnType<AdminContentStore['upload']>): Promise<void> {
    this.busy.set(true);
    const result = await upload();
    this.busy.set(false);
    if ('failure' in result) {
      this.failure.set(failureText(result.failure, this.definition()));
      return;
    }
    this.broken.set(false);
    this.changed.emit(result.done.id);
  }

  private async flushAlt(): Promise<void> {
    if (this.altTimer === undefined) return;
    clearTimeout(this.altTimer);
    this.altTimer = undefined;
    const id = this.mediaId();
    if (!id) return;
    const state = await this.store.changeMedia(id, { alt: this.alt() });
    if (state === 'saved') this.altSaved.emit();
    else this.failure.set('Le texte alternatif n’a pas pu être enregistré.');
  }

  private revoke(): void {
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = null;
  }
}
