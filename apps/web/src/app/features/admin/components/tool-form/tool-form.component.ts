import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { Tool } from '@portfolio/shared-types';
import { ICON_CATALOG } from '@portfolio/shared-types/icon-catalog';

import { DEFAULT_TOOL_MARK, toolView } from '@core/data/tool-marks/tool-marks';
import { BilingualFieldComponent } from '@features/admin/components/bilingual-field/bilingual-field.component';
import { IconPickerComponent } from '@features/admin/components/icon-picker/icon-picker.component';
import {
  AdminContentStore,
  type ImportedMark,
} from '@features/admin/stores/admin-content/admin-content.store';
import { matchIcon } from '@features/admin/utils/icon-match/icon-match';
import { type Pair, slugify } from '@features/admin/utils/work-form/work-form';

const FAILURES = {
  refused: 'Le nom, l’identifiant ou l’icône n’est pas accepté : vérifie-les.',
  'signed-out': 'Session expirée : reconnecte-toi, puis recommence.',
  offline: 'Le serveur ne répond pas. Réessaie dans un instant.',
} as const;

/**
 * A new tool (spec 04 §3c), opened by Enter on a name no tool has: both
 * labels, its slug, its icon found by name. One that exists under that name
 * or slug is offered instead of a twin.
 */
@Component({
  selector: 'app-tool-form',
  imports: [BilingualFieldComponent, IconPickerComponent],
  templateUrl: './tool-form.component.html',
  styleUrl: './tool-form.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToolFormComponent {
  /** What was typed in the search. */
  readonly name = input.required<string>();
  readonly created = output<Tool>();
  readonly closed = output<void>();

  private readonly store = inject(AdminContentStore);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly label = signal<Pair>({ fr: '', en: '' });
  protected readonly slug = signal('');
  private readonly slugEdited = signal(false);
  protected readonly icon = signal<string | null>(null);
  /** An SVG imported in the picker, in place of a catalog icon. */
  protected readonly mark = signal<ImportedMark | null>(null);
  protected readonly picking = signal(false);
  protected readonly pending = signal(false);
  protected readonly failure = signal<string | null>(null);
  protected readonly existing = signal<Tool | null>(null);

  protected readonly iconTitle = computed(() =>
    this.mark()
      ? 'SVG importé'
      : (ICON_CATALOG.find((icon) => icon.slug === this.icon())?.title ?? 'icône par défaut'),
  );
  protected readonly iconMask = computed(
    () =>
      `url('${this.mark()?.src ?? ICON_CATALOG.find((icon) => icon.slug === this.icon())?.src ?? DEFAULT_TOOL_MARK}')`,
  );
  protected readonly existingName = computed(() => {
    const tool = this.existing();
    return tool ? toolView(tool).label : '';
  });
  protected readonly ready = computed(
    () => this.label().fr.trim() !== '' && this.label().en.trim() !== '' && this.slug() !== '',
  );

  constructor() {
    afterNextRender(() => {
      const name = this.name().trim();
      this.label.set({ fr: name, en: name });
      this.slug.set(slugify(name).slice(0, 60));
      this.icon.set(matchIcon(name));
      this.dialog().nativeElement.showModal();
    });
  }

  protected chooseIcon(slug: string | null): void {
    this.mark.set(null);
    this.icon.set(slug);
  }

  protected rename(label: Pair): void {
    this.label.set(label);
    this.existing.set(null);
    if (!this.slugEdited()) this.slug.set(slugify(label.fr).slice(0, 60));
  }

  protected editSlug(event: Event): void {
    if (!(event.target instanceof HTMLInputElement)) return;
    this.slugEdited.set(true);
    this.existing.set(null);
    this.slug.set(event.target.value);
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.ready() || this.pending()) return;
    this.pending.set(true);
    this.failure.set(null);
    const mark = this.mark();
    const result = await this.store.createTool({
      slug: this.slug(),
      label: this.label(),
      icon: mark ? { asset: mark.id } : this.icon(),
    });
    this.pending.set(false);
    if ('failure' in result) {
      this.failure.set(
        result.failure === 'signed-out' || result.failure === 'offline'
          ? FAILURES[result.failure]
          : FAILURES.refused,
      );
    } else if (result.existed) {
      this.existing.set(result.tool);
    } else {
      this.done(result.tool);
    }
  }

  protected useExisting(): void {
    const tool = this.existing();
    if (tool) this.done(tool);
  }

  protected close(): void {
    this.dialog().nativeElement.close();
    this.closed.emit();
  }

  protected cancel(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    if (!this.picking()) this.close();
  }

  private done(tool: Tool): void {
    this.created.emit(tool);
    this.close();
  }
}
