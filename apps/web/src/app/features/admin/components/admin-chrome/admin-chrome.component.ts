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

import { SECTIONS, SITE_LOCALE } from '@core/i18n/site-locale/site-locale';
import { AdminSessionService } from '@core/services/admin-session/admin-session.service';
import {
  type DrawerTab,
  WorkDrawerComponent,
} from '@features/admin/components/work-drawer/work-drawer.component';
import { AdminContentStore } from '@features/admin/stores/admin-content/admin-content.store';
import { decorateWorks, workState } from '@features/admin/utils/edit-overlay/edit-overlay';

const DEV = SECTIONS.dev[SITE_LOCALE];
const CGI = SECTIONS.cgi[SITE_LOCALE];

/** A work's name in the admin, whatever is filled yet. */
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
  imports: [RouterOutlet, RouterLink, WorkDrawerComponent],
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
  protected readonly paths = { dev: DEV, cgi: CGI };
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
  protected readonly readyCount = computed(
    () => this.pendingRows().filter((row) => row.ready).length,
  );
  protected readonly workTitle = workTitle;

  constructor() {
    void this.store.load();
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
        decorateWorks(root, (id) => this.store.work(id));
      });
    };
    const observer = new MutationObserver(decorate);
    afterNextRender(() => observer.observe(root, { childList: true, subtree: true }));
    effect(() => {
      this.store.works();
      decorate();
    });

    const click = (event: MouseEvent) => {
      if (!(event.target instanceof Element) || !root.contains(event.target)) return;
      if (event.target.closest('dialog, .adm-bar')) return;
      const card = event.target.closest<HTMLElement>('[data-work]');
      const id = card?.dataset['work'];
      if (id) {
        event.preventDefault();
        event.stopPropagation();
        open(id);
        return;
      }
      // Links to the other world stay in edit mode; anything else leaves it.
      const link = event.target.closest('a[href]');
      if (!(link instanceof HTMLAnchorElement) || link.origin !== this.document.location.origin)
        return;
      const world = [DEV, CGI].find((path) => link.pathname.split('/').includes(path));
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

  protected async discardAll(): Promise<void> {
    await this.store.discardAll();
    this.confirmingDiscard.set(false);
    this.closePublish();
  }

  protected publishedSentence(result: PublishResult): string {
    const blocked = result.blocked.length;
    return `${result.published.length} modification(s) publiée(s)${blocked ? `, ${blocked} encore à compléter` : ''}.`;
  }

  protected setView(view: 'draft' | 'live'): void {
    this.store.view.set(view);
  }

  protected signOut(): void {
    void this.session.signOut();
  }

  protected stateOf = workState;
}
