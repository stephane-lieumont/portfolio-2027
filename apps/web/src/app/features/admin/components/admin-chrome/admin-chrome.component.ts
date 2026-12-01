import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  ViewEncapsulation,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import type { AdminWork, PublishResult } from '@portfolio/shared-types/admin';
import type { WorkKind } from '@portfolio/shared-types';
import { filter, map } from 'rxjs';

import {
  SECTIONS,
  SITE_LOCALE,
  otherLocale,
  pageAt,
  pageHref,
} from '@core/i18n/site-locale/site-locale';
import { AdminSessionService } from '@core/services/admin-session/admin-session.service';
import { ContentStore } from '@core/stores/content/content.store';
import {
  type DrawerTab,
  WorkDrawerComponent,
} from '@features/admin/components/work-drawer/work-drawer.component';
import { AdminContentStore } from '@features/admin/stores/admin-content/admin-content.store';
import { EditMarksComponent } from '@features/admin/components/edit-marks/edit-marks.component';
import { PageDrawerComponent } from '@features/admin/components/page-drawer/page-drawer.component';
import {
  decorateSections,
  decorateWorks,
  markChanges,
  workState,
} from '@features/admin/utils/edit-overlay/edit-overlay';
import {
  type PageTarget,
  type Section,
  pageTitle,
} from '@features/admin/utils/page-form/page-form';

const DEV = SECTIONS.dev[SITE_LOCALE];
const BUILDER_SILENT_MS = 60_000;
const CGI = SECTIONS.cgi[SITE_LOCALE];

/** A work's name in the admin, whatever is filled yet. */
const PAGE_PARTS: readonly string[] = [
  'legal',
  'hero',
  'intro',
  'stack',
  'brand',
  'contact',
] satisfies Section[];
const isSection = (value: string | undefined): value is Section =>
  value !== undefined && PAGE_PARTS.includes(value);

/** « à 14:32 » today, « le 01/12 » before. */
function when(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  return date.toDateString() === new Date().toDateString()
    ? `à ${date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
    : `le ${date.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })}`;
}

export function workTitle(work: AdminWork): string {
  const title = work.preview.title;
  return title.fr || title.en || (work.kind === 'dev' ? 'Projet sans titre' : 'Œuvre sans titre');
}

/**
 * Edit mode (spec 04 §3b): the world page as visitors see it, rendered from
 * the drafts, a pencil on every work, the admin bar at the bottom, the drawer
 * and « Publier le site ». In edit mode a click on a work opens its drawer.
 */
@Component({
  selector: 'app-admin-chrome',
  imports: [RouterOutlet, RouterLink, WorkDrawerComponent, PageDrawerComponent, EditMarksComponent],
  templateUrl: './admin-chrome.component.html',
  styleUrl: './admin-chrome.component.scss',
  // The pencils are added to the public pages' own elements, which this
  // component's scoped styles could not reach; every rule sits under `.adm`.
  encapsulation: ViewEncapsulation.None,
  host: { class: 'adm' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminChromeComponent {
  protected readonly store = inject(AdminContentStore);
  private readonly session = inject(AdminSessionService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly publishDialog = viewChild<ElementRef<HTMLDialogElement>>('publishDialog');

  protected readonly editing = signal<{ id: string; tab: DrawerTab } | null>(null);
  protected readonly editedWork = computed(() => {
    const editing = this.editing();
    return editing ? this.store.work(editing.id) : undefined;
  });
  protected readonly editingPage = signal<PageTarget | null>(null);
  protected readonly publishing = signal(false);
  protected readonly confirmingDiscard = signal(false);
  protected readonly result = signal<PublishResult | null>(null);

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );
  protected readonly world = computed<WorkKind>(() =>
    this.url().split(/[/?#]/).includes(CGI) ? 'cgi' : 'dev',
  );
  protected readonly paths = {
    dev: DEV,
    cgi: CGI,
    contact: SECTIONS.contact[SITE_LOCALE],
    legal: SECTIONS.legal[SITE_LOCALE],
  };
  protected readonly page = computed(() => {
    const segments = this.url().split(/[/?#]/);
    return (['contact', 'legal', 'cgi', 'dev'] as const).find((key) =>
      segments.includes(this.paths[key]),
    );
  });
  /**
   * The same page in the other tree, each with its own compiled interface
   * strings (ADR-0026): a full load, since the other language is another build.
   */
  protected readonly preview = computed(() => {
    const locale = otherLocale(SITE_LOCALE);
    return {
      locale,
      href: pageHref(pageAt(this.url().split(/[?#]/)[0] ?? '', SITE_LOCALE), locale),
      label: `Aperçu ${locale.toUpperCase()}`,
    };
  });
  /** Where the public site stands after « Publier le site » (ADR-0025). */
  protected readonly siteLine = computed(() => {
    const state = this.store.publications();
    const latest = state?.latest;
    // The builder asks every 5 s: a request it has not taken for a minute is stuck.
    const seen = state?.builderSeenAt ? Date.parse(state.builderSeenAt) : 0;
    if (latest?.status === 'queued' && Date.now() - seen > BUILDER_SILENT_MS) {
      return {
        text: 'Mise en ligne bloquée',
        title: 'Le builder ne répond plus : le site public n’a pas changé',
        failed: true,
      };
    }
    switch (latest?.status) {
      case 'queued':
      case 'building':
        return {
          text: 'Mise en ligne…',
          title: 'Le site public se reconstruit',
          failed: false,
          busy: true,
        };
      case 'live':
        return {
          text: 'Tout est en ligne',
          title: `Site public à jour ${when(latest.finishedAt)}`,
          failed: false,
        };
      case 'failed':
        return {
          text: 'Mise en ligne échouée',
          title: 'Le site public n’a pas changé : détails dans « Publier le site »',
          failed: true,
        };
      default:
        return null;
    }
  });
  protected readonly rebuilding = computed(() => {
    const status = this.store.publications()?.latest?.status;
    return status === 'queued' || status === 'building';
  });
  protected readonly pendingRows = computed(() =>
    this.store.pending().map((work) => ({
      work,
      title: workTitle(work),
      state: work.draft?.deleted
        ? 'Suppression'
        : work.issues.length > 0
          ? `${work.issues.length} à compléter`
          : 'Prête',
      ready: work.draft?.deleted === true || work.issues.length === 0,
    })),
  );
  protected readonly pageRows = computed(() =>
    this.store.pendingPages().map((page) => ({
      page,
      title: pageTitle(page.key),
      state: page.issues.length > 0 ? `${page.issues.length} à compléter` : 'Prête',
      ready: page.issues.length === 0,
    })),
  );
  protected readonly readyCount = computed(
    () =>
      this.pendingRows().filter((row) => row.ready).length +
      this.pageRows().filter((row) => row.ready).length,
  );
  protected readonly workTitle = workTitle;

  constructor() {
    void this.store.load();
    void this.store.refreshPublications();
    const content = inject(ContentStore);
    content.showDrafts(this.store.content);
    inject(DestroyRef).onDestroy(() => content.showDrafts(null));
    if (!this.route.firstChild?.routeConfig?.path) {
      void this.router.navigate([DEV], { relativeTo: this.route, replaceUrl: true });
    }

    const root = this.host.nativeElement;
    const open = (id: string) => this.editing.set({ id, tab: 'essentiel' });
    let scheduled = false;
    const decorate = () => {
      if (scheduled) return;
      scheduled = true;
      setTimeout(() => {
        scheduled = false;
        decorateWorks(root, (id) => this.store.work(id), this.world());
        // The header's line sits in the site's layout, outside this component.
        decorateSections(this.document);
        if (this.store.view() === 'draft') {
          markChanges(
            this.document,
            this.store.content(),
            this.store.live(),
            this.store.works(),
            this.world(),
          );
        } else {
          this.document.querySelectorAll('.adm-changed').forEach((element) => {
            element.classList.remove('adm-changed');
          });
        }
      });
    };
    const observer = new MutationObserver(decorate);
    afterNextRender(() => observer.observe(this.document.body, { childList: true, subtree: true }));
    effect(() => {
      this.store.content();
      decorate();
    });

    const click = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest('dialog, .adm-bar')) return;
      // A page part opens from its pencil only: the page stays usable around it.
      const part = event.target.closest<HTMLElement>('[data-edit]');
      const section = part?.dataset['edit'];
      if (part && isSection(section) && event.target.closest('.adm-pencil')) {
        event.preventDefault();
        event.stopPropagation();
        this.editingPage.set({ section, world: this.world() });
        return;
      }
      if (!root.contains(event.target)) return;
      if (event.target.closest('.adm-add')) {
        event.preventDefault();
        void this.add();
        return;
      }
      const card = event.target.closest<HTMLElement>('[data-work]');
      const id = card?.dataset['work'];
      if (id) {
        event.preventDefault();
        event.stopPropagation();
        open(id);
        return;
      }
      // Links to the site's pages stay in edit mode.
      const link = event.target.closest('a[href]');
      if (!(link instanceof HTMLAnchorElement) || link.origin !== this.document.location.origin)
        return;
      const world = Object.values(this.paths).find((path) =>
        link.pathname.split('/').includes(path),
      );
      if (world) {
        event.preventDefault();
        event.stopPropagation();
        void this.router.navigate([world], { relativeTo: this.route });
      }
    };
    this.document.addEventListener('click', click, true);
    inject(DestroyRef).onDestroy(() => {
      observer.disconnect();
      this.document.removeEventListener('click', click, true);
    });
  }

  protected async add(): Promise<void> {
    const work = await this.store.create(this.world());
    this.editing.set({ id: work.id, tab: 'essentiel' });
  }

  protected openPublish(): void {
    this.result.set(null);
    this.confirmingDiscard.set(false);
    this.publishDialog()?.nativeElement.showModal();
  }

  protected closePublish(): void {
    this.publishDialog()?.nativeElement.close();
  }

  protected complete(work: AdminWork): void {
    this.closePublish();
    this.editing.set({ id: work.id, tab: 'verifier' });
  }

  protected async publish(): Promise<void> {
    this.publishing.set(true);
    try {
      this.result.set(await this.store.publish());
    } finally {
      this.publishing.set(false);
    }
  }

  protected async retryPublication(): Promise<void> {
    await this.store.retryPublication();
  }

  protected async discardAll(): Promise<void> {
    await this.store.discardAll();
    this.confirmingDiscard.set(false);
    this.closePublish();
  }

  protected publishedSentence(result: PublishResult): string {
    const blocked = result.blocked.length + result.blockedPages.length;
    const published = result.published.length + result.publishedPages.length;
    return `${published} modification(s) publiée(s)${blocked ? `, ${blocked} encore à compléter` : ''}.`;
  }

  protected setView(view: 'draft' | 'live'): void {
    this.store.view.set(view);
  }

  protected signOut(): void {
    void this.session.signOut();
  }

  protected stateOf = workState;
}
