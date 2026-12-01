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
import { ICON_FAMILIES, type IconFamily } from '@portfolio/shared-types/icon-catalog';

import { DEFAULT_TOOL_MARK } from '@core/data/tool-marks/tool-marks';
import {
  AdminContentStore,
  type ImportedMark,
  type UploadFailure,
} from '@features/admin/stores/admin-content/admin-content.store';
import { searchIcons } from '@features/admin/utils/icon-match/icon-match';

const FAMILY_NAMES: Readonly<Record<IconFamily, string>> = {
  web: 'Web',
  mobile: 'Mobile',
  data: 'Données',
  infra: 'Infra',
  tools: 'Outils',
  '2d': '2D',
  '3d': '3D',
};

const IMPORT_FAILURES: Readonly<Record<UploadFailure, string>> = {
  'unsupported-type': 'Ce fichier n’est pas un SVG.',
  'too-large': 'SVG trop lourd : 100 Ko au plus.',
  'too-many-pixels': 'SVG trop lourd : 100 Ko au plus.',
  'unsafe-svg': 'Ce SVG va chercher des ressources ailleurs : réexporte-le sans liens externes.',
  'svg-without-size': 'Ce SVG n’a pas de dimensions (viewBox) : réexporte-le.',
  'crop-required': 'Ce fichier n’est pas un SVG.',
  'signed-out': 'Session expirée : reconnecte-toi.',
  offline: 'Envoi impossible : vérifie la connexion.',
};

/**
 * A tool's icon, picked from the catalog (spec 04 §3b): searched by name or
 * alias, filtered by family, or the default mark; or an SVG of one's own,
 * sanitized by the API. Choosing closes it.
 */
@Component({
  selector: 'app-icon-picker',
  templateUrl: './icon-picker.component.html',
  styleUrl: './icon-picker.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IconPickerComponent {
  /** The tool's name: the title, and the first search. */
  readonly name = input.required<string>();
  /** The catalog slug it shows now, null for the default mark. */
  readonly current = input.required<string | null>();
  readonly chosen = output<string | null>();
  readonly imported = output<ImportedMark>();
  readonly closed = output<void>();

  private readonly store = inject(AdminContentStore);
  protected readonly importing = signal(false);
  protected readonly importFailure = signal<string | null>(null);

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly search = viewChild.required<ElementRef<HTMLInputElement>>('search');

  protected readonly families = ICON_FAMILIES.map((key) => ({ key, name: FAMILY_NAMES[key] }));
  protected readonly defaultMask = `url('${DEFAULT_TOOL_MARK}')`;
  protected readonly family = signal<IconFamily | null>(null);
  protected readonly query = signal('');
  protected readonly icons = computed(() =>
    searchIcons(this.query(), this.family()).map((icon) => ({
      ...icon,
      mask: `url('${icon.src}')`,
    })),
  );
  protected readonly total = searchIcons('', null).length;

  constructor() {
    afterNextRender(() => {
      this.query.set(this.name().split('/')[0]?.trim() ?? '');
      this.dialog().nativeElement.showModal();
      const search = this.search().nativeElement;
      search.value = this.query();
      search.select();
    });
  }

  protected type(event: Event): void {
    if (event.target instanceof HTMLInputElement) this.query.set(event.target.value);
  }

  protected choose(slug: string | null): void {
    this.chosen.emit(slug);
    this.close();
  }

  protected async importSvg(event: Event): Promise<void> {
    if (!(event.target instanceof HTMLInputElement)) return;
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    this.importFailure.set(null);
    this.importing.set(true);
    const result = await this.store.importMark(file);
    this.importing.set(false);
    if ('failure' in result) {
      this.importFailure.set(IMPORT_FAILURES[result.failure]);
      return;
    }
    this.imported.emit(result.done);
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
}
