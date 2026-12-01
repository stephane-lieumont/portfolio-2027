import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  ViewEncapsulation,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { PageVersion, ToolInput } from '@portfolio/shared-types/admin';

import { DEFAULT_TOOL_MARK, toolView } from '@core/data/tool-marks/tool-marks';
import { SmoothScrollService } from '@core/services/motion/smooth-scroll/smooth-scroll.service';
import { BilingualFieldComponent } from '@features/admin/components/bilingual-field/bilingual-field.component';
import { IconPickerComponent } from '@features/admin/components/icon-picker/icon-picker.component';
import { ToolChipsComponent } from '@features/admin/components/tool-chips/tool-chips.component';
import { iconAt } from '@features/admin/utils/icon-match/icon-match';
import {
  type Reorder,
  SortableDirective,
  moved,
} from '@features/admin/directives/sortable/sortable.directive';
import {
  AdminContentStore,
  type SaveState,
} from '@features/admin/stores/admin-content/admin-content.store';
import {
  type Doc,
  type PageTarget,
  blankFact,
  blankParagraph,
  blankPoint,
  blankSection,
  capitals,
  keyOf,
  listAt,
  pairAt,
  sectionTitle,
  setIn,
  valueAt,
} from '@features/admin/utils/page-form/page-form';
import {
  type Pair,
  describeIssue,
  issuesAt,
  missingLanguage,
} from '@features/admin/utils/work-form/work-form';

type Tab = 'main' | 'verifier' | 'historique';

const SAVE_DELAY_MS = 700;

const STATUS: Readonly<Record<SaveState | 'waiting', string>> = {
  waiting: 'Modifications en attente…',
  saving: 'Enregistrement…',
  saved: 'Brouillon enregistré',
  conflict: 'Modifié ailleurs entre-temps : recharge avant de continuer.',
  'signed-out': 'Session expirée : reconnecte-toi, tes dernières modifications sont gardées ici.',
  offline: 'Hors ligne : non enregistré.',
  refused: 'Refusé par le serveur : un champ dépasse sa longueur.',
};

/**
 * The drawer of a page's part (spec 04 §3b, the prototype's « En-tête »,
 * « Présentation », « Stack », « Header », « Contact »): its fields in both
 * languages, saved as a draft as they are typed.
 */
@Component({
  selector: 'app-page-drawer',
  imports: [BilingualFieldComponent, ToolChipsComponent, IconPickerComponent, SortableDirective],
  templateUrl: './page-drawer.component.html',
  // The drawers share one sheet, unscoped under `.adm` like the chrome's.
  styleUrls: ['../work-drawer/work-drawer.component.scss', './page-drawer.component.scss'],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PageDrawerComponent {
  readonly target = input.required<PageTarget>();
  readonly closed = output<void>();

  protected readonly store = inject(AdminContentStore);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly doc = signal<unknown>({});
  protected readonly tab = signal<Tab>('main');
  protected readonly waiting = signal(false);
  protected readonly versions = signal<readonly PageVersion[] | null>(null);

  protected readonly key = computed(() => keyOf(this.target()));
  protected readonly heading = computed(() => sectionTitle(this.target()));
  protected readonly section = computed(() => this.target().section);
  protected readonly page = computed(() => this.store.page(this.key()));
  protected readonly issues = computed(() => this.page()?.issues ?? []);
  protected readonly shownIssues = computed(() => {
    const fields: Readonly<Record<string, readonly string[]>> = {
      hero: ['eyebrowTools', 'roleWord', 'roleAccents'],
      intro: ['lede', 'scrub', 'facts'],
      contact: ['title', 'lede', 'portraitCaption'],
    };
    const keep = fields[this.section()];
    return keep
      ? this.issues().filter((issue) => keep.includes(String(issue.path[0] ?? '')))
      : this.issues();
  });
  protected readonly described = computed(() => {
    const seen = new Set<string>();
    return this.shownIssues()
      .map((issue) => describeIssue(issue))
      .filter(({ field, message }) => {
        const id = `${field}|${message}`;
        return !seen.has(id) && !!seen.add(id);
      });
  });
  protected readonly status = computed(() => {
    if (this.waiting()) return STATUS.waiting;
    const state = this.store.saveState()[this.key()];
    return state ? STATUS[state] : this.page()?.draft ? STATUS.saved : 'À jour avec le site';
  });
  protected readonly unpaired = computed(() => this.findUnpaired(this.doc()));
  protected readonly tabs = computed((): { id: Tab; label: string; issues: number }[] => [
    { id: 'main', label: this.heading().tab, issues: 0 },
    { id: 'verifier', label: 'Vérifier', issues: this.shownIssues().length },
    { id: 'historique', label: 'Historique', issues: 0 },
  ]);
  protected readonly languages = ['fr', 'en'] as const;

  // ---- what the fields show ----
  protected readonly toolIds = computed(() => {
    const slugs = listAt(this.doc(), ['eyebrowTools']);
    return slugs.flatMap((slug) => this.store.tools().find((tool) => tool.slug === slug)?.id ?? []);
  });
  protected readonly roleWord = computed(() => pairAt(this.doc(), ['roleWord']));
  protected readonly facts = computed(() =>
    listAt(this.doc(), ['facts']).map((_, i) => ({
      label: pairAt(this.doc(), ['facts', i, 'label']),
      value: pairAt(this.doc(), ['facts', i, 'value']),
    })),
  );
  protected readonly entries = computed(() =>
    listAt(this.doc(), ['entries']).map((entry, i) => {
      const toolId = valueAt(entry, ['tool']);
      const tool = this.store.tools().find((candidate) => candidate.id === toolId);
      const icon = iconAt(tool?.icon?.src);
      return {
        toolId: tool?.id ?? null,
        name: tool ? toolView(tool, 'stack').label : 'Outil inconnu',
        mask: tool ? toolView(tool).mask : `url('${DEFAULT_TOOL_MARK}')`,
        icon: icon?.slug ?? null,
        iconTitle: icon?.title ?? (tool?.icon ? 'marque du site' : 'icône par défaut'),
        points: listAt(this.doc(), ['entries', i, 'points']).map((_, j) => ({
          strongLine: pairAt(this.doc(), ['entries', i, 'points', j, 'strongLine']),
          secondLine: pairAt(this.doc(), ['entries', i, 'points', j, 'secondLine']),
        })),
      };
    }),
  );
  protected readonly sections = computed(() =>
    listAt(this.doc(), ['sections']).map((section, i) => ({
      heading: pairAt(this.doc(), ['sections', i, 'heading']),
      list: valueAt(section, ['list']) === true,
      paragraphs: listAt(this.doc(), ['sections', i, 'paragraphs']).map((_, j) =>
        pairAt(this.doc(), ['sections', i, 'paragraphs', j]),
      ),
    })),
  );
  protected readonly blankParagraph = blankParagraph;
  protected readonly freeTools = computed(() => {
    const used = new Set(listAt(this.doc(), ['entries']).map((entry) => valueAt(entry, ['tool'])));
    return this.store
      .tools()
      .filter((tool) => !used.has(tool.id))
      .map((tool) => ({ id: tool.id, label: toolView(tool).label }))
      .sort((a, b) => a.label.localeCompare(b.label, 'fr'));
  });
  protected readonly open = signal<ReadonlySet<number>>(new Set());
  /** The Stack entry whose tool's icon is being picked. */
  protected readonly picking = signal<{ toolId: string; name: string; icon: string | null } | null>(
    null,
  );
  protected readonly iconFailure = signal(false);

  protected readonly pairAt = (path: readonly (string | number)[]) => pairAt(this.doc(), path);
  protected readonly issuesAt = issuesAt;

  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    afterNextRender(() => {
      this.reset();
      this.dialog().nativeElement.showModal();
    });
    // The page under the drawer must not move: the drawer's own scroll wins.
    const scroll = inject(SmoothScrollService);
    scroll.pause();
    inject(DestroyRef).onDestroy(() => {
      scroll.resume();
      void this.flush();
    });
  }

  protected select(tab: Tab): void {
    this.tab.set(tab);
    if (tab === 'historique' && this.versions() === null) void this.loadVersions();
  }

  protected set(path: readonly (string | number)[], value: unknown): void {
    this.doc.update((doc) => setIn(doc, path, value));
    this.schedule();
  }

  protected setRoleWord(value: Pair): void {
    this.set(['roleWord'], { fr: capitals(value.fr), en: capitals(value.en) });
  }

  protected letters(language: 'fr' | 'en'): { char: string; index: number; on: boolean }[] {
    const accents = listAt(this.doc(), ['roleAccents', language]);
    return [...this.roleWord()[language]].map((char, index) => ({
      char,
      index,
      on: accents.includes(index),
    }));
  }

  protected toggleAccent(language: 'fr' | 'en', index: number): void {
    const accents = listAt(this.doc(), ['roleAccents', language]).filter(
      (value): value is number => typeof value === 'number',
    );
    const next = accents.includes(index)
      ? accents.filter((value) => value !== index)
      : [...accents, index].sort((a, b) => a - b);
    this.set(['roleAccents', language], next);
  }

  protected setEyebrow(ids: readonly string[]): void {
    const slugs = ids.flatMap(
      (id) => this.store.tools().find((tool) => tool.id === id)?.slug ?? [],
    );
    this.set(['eyebrowTools'], slugs);
  }

  protected reorderList(path: readonly (string | number)[], move: Reorder): void {
    this.set(path, moved(listAt(this.doc(), path), move));
  }

  protected addTo(path: readonly (string | number)[], item: unknown): void {
    this.set(path, [...listAt(this.doc(), path), item]);
  }

  /** A tool's icon changes in the tool itself (spec 04 §3c): every page showing it follows. */
  protected async pickIcon(toolId: string, icon: ToolInput['icon']): Promise<void> {
    this.iconFailure.set((await this.store.changeTool(toolId, { icon })) !== 'saved');
  }

  protected removeFrom(path: readonly (string | number)[], index: number): void {
    this.set(
      path,
      listAt(this.doc(), path).filter((_, i) => i !== index),
    );
  }

  protected setChecked(path: readonly (string | number)[], event: Event): void {
    if (event.target instanceof HTMLInputElement) this.set(path, event.target.checked);
  }

  protected addSection(): void {
    const index = listAt(this.doc(), ['sections']).length;
    this.addTo(['sections'], blankSection());
    this.open.update((open) => new Set([...open, index]));
  }

  protected addFact(): void {
    this.addTo(['facts'], blankFact());
  }

  protected addPoint(entry: number): void {
    this.addTo(['entries', entry, 'points'], blankPoint());
  }

  protected toggle(entry: number): void {
    this.open.update((open) => {
      const next = new Set(open);
      if (next.has(entry)) next.delete(entry);
      else next.add(entry);
      return next;
    });
  }

  protected addEntry(event: Event): void {
    if (!(event.target instanceof HTMLSelectElement) || !event.target.value) return;
    const tool = event.target.value;
    event.target.value = '';
    const index = listAt(this.doc(), ['entries']).length;
    this.addTo(['entries'], {
      id: crypto.randomUUID(),
      tool,
      points: [blankPoint(), blankPoint()],
    });
    this.open.update((open) => new Set([...open, index]));
  }

  protected async revert(): Promise<void> {
    clearTimeout(this.timer);
    this.waiting.set(false);
    await this.store.discardPage(this.key());
    this.reset();
  }

  protected async restore(version: PageVersion): Promise<void> {
    await this.flush();
    await this.store.restorePage(this.key(), version);
    this.reset();
    this.tab.set('main');
  }

  protected close(): void {
    void this.flush();
    this.dialog().nativeElement.close();
    this.closed.emit();
  }

  protected cancel(event: Event): void {
    event.preventDefault();
    this.close();
  }

  private reset(): void {
    const page = this.page();
    const doc: Doc = page?.draft?.document ?? page?.published ?? {};
    this.doc.set(doc);
    this.versions.set(null);
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.waiting.set(true);
    this.timer = setTimeout(() => void this.flush(), SAVE_DELAY_MS);
  }

  private async flush(): Promise<void> {
    if (!this.waiting()) return;
    clearTimeout(this.timer);
    this.waiting.set(false);
    const doc = this.doc();
    if (typeof doc !== 'object' || doc === null) return;
    await this.store.savePage(this.key(), Object.fromEntries(Object.entries(doc)));
  }

  private async loadVersions(): Promise<void> {
    this.versions.set(await this.store.pageVersions(this.key()));
  }

  private findUnpaired(value: unknown): boolean {
    if (typeof value !== 'object' || value === null) return false;
    const fr = Reflect.get(value, 'fr');
    const en = Reflect.get(value, 'en');
    if (typeof fr === 'string' && typeof en === 'string') {
      return missingLanguage({ fr, en }) !== null;
    }
    return Object.values(value).some((child) => this.findUnpaired(child));
  }
}
