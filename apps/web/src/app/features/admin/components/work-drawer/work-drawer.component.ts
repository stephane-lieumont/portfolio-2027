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
import type { AdminWork, WorkIssue, WorkVersion } from '@portfolio/shared-types/admin';

import { SmoothScrollService } from '@core/services/motion/smooth-scroll/smooth-scroll.service';

import { BilingualFieldComponent } from '@features/admin/components/bilingual-field/bilingual-field.component';
import { ImageSlotComponent } from '@features/admin/components/image-slot/image-slot.component';
import { ToolChipsComponent } from '@features/admin/components/tool-chips/tool-chips.component';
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
  ARTWORK_TEXTS,
  CAPTION_MAX,
  type FocalPoint,
  IMAGE_FIELDS,
  type ImageSlot,
  LINKS,
  type LinkKey,
  MISSION_STEPS_MAX,
  MISSION_STEP_MAX,
  PROJECT_TEXTS,
  type Pair,
  type WorkForm,
  describeIssue,
  documentOf,
  formOf,
  issueField,
  issuesAt,
  missingLanguage,
  slugify,
} from '@features/admin/utils/work-form/work-form';

export type DrawerTab =
  'essentiel' | 'textes' | 'technos' | 'images' | 'liens' | 'verifier' | 'historique';

/** Autosave waits for a pause in the typing. */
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

function documentFor(work: AdminWork): Readonly<Record<string, unknown>> {
  return work.draft?.document ?? { ...work.published?.record };
}

/**
 * A work's drawer (spec 04 §3b): its fields in tabs, saved as a draft as they
 * are typed, never published from here. A native modal dialog: the page is
 * inert behind it, Escape closes it, focus returns where it was.
 */
@Component({
  selector: 'app-work-drawer',
  imports: [BilingualFieldComponent, ImageSlotComponent, ToolChipsComponent, SortableDirective],
  templateUrl: './work-drawer.component.html',
  styleUrls: ['./work-drawer.component.scss', './work-drawer-images.component.scss'],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkDrawerComponent {
  readonly work = input.required<AdminWork>();
  readonly startTab = input<DrawerTab>('essentiel');
  readonly closed = output<void>();

  protected readonly store = inject(AdminContentStore);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly form = signal<WorkForm>({
    kind: 'dev',
    id: '',
    texts: {},
    slug: { fr: '', en: '' },
    missionSteps: [],
    tools: [],
    links: { websiteUrl: '', videoUrl: '', googlePlayUrl: '' },
    series: '',
    startedAt: '',
    releasedAt: '',
    featured: false,
    images: { cover: '', presentation: '', logo: '', image: '' },
    visual: 'cover',
    caption: { fr: '', en: '' },
    focal: null,
    kept: {},
  });
  protected readonly visible = signal(true);
  protected readonly tab = signal<DrawerTab>('essentiel');
  protected readonly waiting = signal(false);
  protected readonly confirmingDelete = signal(false);
  protected readonly versions = signal<readonly WorkVersion[] | null>(null);

  protected readonly current = computed(() => this.store.work(this.work().id) ?? this.work());
  protected readonly isProject = computed(() => this.work().kind === 'dev');
  protected readonly slugHint = computed(
    () =>
      `En minuscules et tirets : /${this.isProject() ? 'developpeur/mon-projet' : 'graphisme-3d/mon-oeuvre'}. La changer casse les liens déjà partagés.`,
  );
  protected readonly texts = computed(() => (this.isProject() ? PROJECT_TEXTS : ARTWORK_TEXTS));
  protected readonly issues = computed(() => this.current().issues);
  protected readonly described = computed(() => {
    const seen = new Set<string>();
    return this.issues()
      .map((issue) => ({ issue, ...describeIssue(issue) }))
      .filter(
        ({ field, message }) =>
          !seen.has(`${field}|${message}`) && !!seen.add(`${field}|${message}`),
      );
  });
  protected readonly status = computed(() => {
    const state = this.store.saveState()[this.work().id];
    if (this.waiting()) return STATUS.waiting;
    return state ? STATUS[state] : this.current().draft ? STATUS.saved : 'À jour avec le site';
  });
  protected readonly conflict = computed(
    () => this.store.saveState()[this.work().id] === 'conflict',
  );
  protected readonly unpaired = computed(() => {
    const form = this.form();
    return [...Object.values(form.texts), form.slug, ...form.missionSteps].some(
      (pair) => missingLanguage(pair) !== null,
    );
  });
  protected readonly title = computed(() => {
    const title = this.form().texts['title'];
    return title?.fr || title?.en || (this.isProject() ? 'Nouveau projet' : 'Nouvelle œuvre');
  });
  protected readonly visualIssues = computed(() =>
    this.issues()
      .filter((issue) => issueField(issue) === 'visual')
      .map((issue) => describeIssue(issue).message),
  );
  protected readonly tabs = computed(() => {
    const issues = this.issues();
    const count = (keys: readonly string[]) =>
      issues.filter((issue) => keys.includes(issueField(issue))).length;
    const all: { id: DrawerTab; label: string; issues: number }[] = [
      {
        id: 'essentiel',
        label: 'Essentiel',
        issues: count(['title', 'slug', 'releasedAt', 'startedAt', 'series']),
      },
      {
        id: 'textes',
        label: 'Textes',
        issues: count(['summary', 'context', 'role', 'mission', 'missionSteps']),
      },
      {
        id: 'technos',
        label: this.isProject() ? 'Technos' : 'Logiciels',
        issues: count(['technologies', 'software']),
      },
      { id: 'images', label: 'Images', issues: count(IMAGE_FIELDS) },
      { id: 'liens', label: 'Liens', issues: count(LINKS.map((link) => link.key)) },
      { id: 'verifier', label: 'Vérifier', issues: issues.length },
      { id: 'historique', label: 'Historique', issues: 0 },
    ];
    if (this.isProject()) return all;
    // A piece's render comes before its software, as in the prototype.
    const [essentiel, , technos, images, , ...rest] = all;
    return [essentiel, images, technos, ...rest].filter((tab) => tab !== undefined);
  });

  protected readonly links = LINKS;
  protected readonly captionMax = CAPTION_MAX;
  protected readonly stepMax = MISSION_STEP_MAX;
  protected readonly stepsMax = MISSION_STEPS_MAX;
  protected readonly issuesAt = issuesAt;

  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    afterNextRender(() => {
      this.reset(this.work());
      this.tab.set(this.startTab());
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

  protected select(tab: DrawerTab): void {
    this.tab.set(tab);
    if (tab === 'historique' && this.versions() === null) void this.loadVersions();
  }

  protected tabKey(event: KeyboardEvent, index: number): void {
    const tabs = this.tabs();
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = tabs[(index + step + tabs.length) % tabs.length];
    if (!next) return;
    this.select(next.id);
    const list =
      event.currentTarget instanceof HTMLElement ? event.currentTarget.parentElement : null;
    list?.querySelector<HTMLButtonElement>(`#tab-${next.id}`)?.focus();
  }

  protected textOf(key: string): Pair {
    return this.form().texts[key] ?? { fr: '', en: '' };
  }

  protected setText(key: string, value: Pair): void {
    this.change((form) => ({ ...form, texts: { ...form.texts, [key]: value } }));
  }

  protected setSlug(value: Pair): void {
    this.change((form) => ({ ...form, slug: value }));
  }

  protected slugFromTitle(): void {
    const title = this.form().texts['title'] ?? { fr: '', en: '' };
    this.setSlug({ fr: slugify(title.fr), en: slugify(title.en || title.fr) });
  }

  protected setStep(index: number, value: Pair): void {
    this.change((form) => ({
      ...form,
      missionSteps: form.missionSteps.map((step, i) => (i === index ? value : step)),
    }));
  }

  protected addStep(): void {
    this.change((form) => ({ ...form, missionSteps: [...form.missionSteps, { fr: '', en: '' }] }));
  }

  protected removeStep(index: number): void {
    this.change((form) => ({
      ...form,
      missionSteps: form.missionSteps.filter((_, i) => i !== index),
    }));
  }

  protected reorderSteps(move: Reorder): void {
    this.change((form) => ({ ...form, missionSteps: moved(form.missionSteps, move) }));
  }

  protected setTools(tools: readonly string[]): void {
    this.change((form) => ({ ...form, tools }));
  }

  protected setField(key: 'series' | 'startedAt' | 'releasedAt', event: Event): void {
    if (!(event.target instanceof HTMLInputElement)) return;
    const value = event.target.value;
    this.change((form) => ({ ...form, [key]: value }));
  }

  protected setLink(key: LinkKey, event: Event): void {
    if (!(event.target instanceof HTMLInputElement)) return;
    const value = event.target.value.trim();
    this.change((form) => ({ ...form, links: { ...form.links, [key]: value } }));
  }

  protected setOngoing(event: Event): void {
    if (!(event.target instanceof HTMLInputElement)) return;
    const today = new Date().toISOString().slice(0, 10);
    const ongoing = event.target.checked;
    this.change((form) => ({ ...form, releasedAt: ongoing ? '' : today }));
  }

  protected setFeatured(event: Event): void {
    if (!(event.target instanceof HTMLInputElement)) return;
    const featured = event.target.checked;
    this.change((form) => ({ ...form, featured }));
  }

  protected setImage(slot: ImageSlot, id: string): void {
    this.change((form) => ({ ...form, images: { ...form.images, [slot]: id } }));
  }

  protected setVisual(visual: 'logo' | 'cover'): void {
    this.change((form) => ({ ...form, visual }));
  }

  protected setCaption(caption: Pair): void {
    this.change((form) => ({ ...form, caption }));
  }

  protected setFocal(focal: FocalPoint): void {
    this.change((form) => ({ ...form, focal }));
  }

  /** A text alternative changed on its image: saving the draft again brings its checks up to date. */
  protected recheck(): void {
    this.schedule();
  }

  protected setVisible(event: Event): void {
    if (!(event.target instanceof HTMLInputElement)) return;
    this.visible.set(event.target.checked);
    this.schedule();
  }

  /** « Compléter » from « Vérifier »: the tab that holds the field, focused. */
  protected fix(issue: WorkIssue): void {
    const key = issueField(issue);
    const tab = this.tabs().find((candidate) =>
      candidate.id === 'textes'
        ? ['summary', 'context', 'role', 'mission', 'missionSteps'].includes(key)
        : candidate.id === 'technos'
          ? ['technologies', 'software'].includes(key)
          : candidate.id === 'images'
            ? IMAGE_FIELDS.includes(key)
            : candidate.id === 'liens'
              ? LINKS.some((link) => link.key === key)
              : false,
    );
    this.select(tab?.id ?? 'essentiel');
  }

  protected async revert(): Promise<void> {
    clearTimeout(this.timer);
    this.waiting.set(false);
    const work = this.current();
    await this.store.discardDraft(work);
    if (!work.published) {
      this.close();
      return;
    }
    this.reset(this.store.work(work.id) ?? work);
  }

  protected async remove(): Promise<void> {
    clearTimeout(this.timer);
    this.waiting.set(false);
    const work = this.current();
    if (!work.published) {
      await this.store.discardDraft(work);
    } else {
      const state = await this.store.save(work, {
        document: documentOf(this.form()),
        visible: this.visible(),
        deleted: true,
      });
      // The status line says why the deletion did not go through.
      if (state !== 'saved') return;
    }
    this.close();
  }

  protected async restore(version: WorkVersion): Promise<void> {
    await this.flush();
    await this.store.restore(this.current(), version);
    this.reset(this.current());
    this.tab.set('essentiel');
  }

  protected async reload(): Promise<void> {
    await this.store.load();
    this.reset(this.current());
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

  private reset(work: AdminWork): void {
    this.form.set(formOf(work.kind, work.id, documentFor(work)));
    this.visible.set(work.draft?.visible ?? work.published?.visible ?? true);
    this.confirmingDelete.set(false);
    this.versions.set(null);
  }

  private change(update: (form: WorkForm) => WorkForm): void {
    this.form.update(update);
    this.schedule();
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
    if (this.conflict()) return;
    await this.store.save(this.current(), {
      document: documentOf(this.form()),
      visible: this.visible(),
      deleted: false,
    });
  }

  private async loadVersions(): Promise<void> {
    this.versions.set(this.current().published ? await this.store.versions(this.current()) : []);
  }
}
