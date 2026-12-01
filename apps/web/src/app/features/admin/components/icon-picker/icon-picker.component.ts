import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  afterNextRender,
  computed,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { ICON_FAMILIES, type IconFamily } from '@portfolio/shared-types/icon-catalog';

import { DEFAULT_TOOL_MARK } from '@core/data/tool-marks/tool-marks';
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

/**
 * A tool's icon, picked from the catalog (spec 04 §3b): searched by name or
 * alias, filtered by family, or the default mark. Choosing closes it.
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
  readonly closed = output<void>();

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
