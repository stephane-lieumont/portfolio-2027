import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import type {
  AdminContent,
  AdminPage,
  AdminWork,
  PageKey,
  PageVersion,
  PagesPreview,
  PublishResult,
  WorkDraftInput,
  WorkVersion,
} from '@portfolio/shared-types/admin';
import type { Artwork, Project, WorkKind } from '@portfolio/shared-types';
import { firstValueFrom } from 'rxjs';

import { API_BASE_URL } from '@core/config/api.config';
import { AdminSessionService } from '@core/services/admin-session/admin-session.service';
import { PUBLISHED_CONTENT, type SiteContent } from '@core/stores/content/content.store';

/** Where a work's autosave stands, as its status line says it. */
export type SaveState = 'saved' | 'saving' | 'conflict' | 'signed-out' | 'offline' | 'refused';

export type AdminView = 'draft' | 'live';

/**
 * The back office's content (spec 04 §3b): every work with its draft, kept in
 * step with the API as autosave answers. Its `content` feeds the public pages
 * rendered inside the admin (ADR-0026), drafts in place of what is online.
 */
@Injectable()
export class AdminContentStore {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly session = inject(AdminSessionService);

  readonly works = signal<readonly AdminWork[]>([]);
  readonly tools = signal<AdminContent['tools']>([]);
  readonly pages = signal<readonly AdminPage[]>([]);
  private readonly pagesPreview = signal<PagesPreview | null>(null);
  private readonly pagesLive = signal<PagesPreview | null>(null);
  readonly loaded = signal(false);
  readonly failed = signal(false);
  readonly view = signal<AdminView>('draft');
  readonly saveState = signal<Readonly<Record<string, SaveState>>>({});

  readonly pending = computed(() => this.works().filter((work) => work.draft !== null));
  readonly pendingPages = computed(() => this.pages().filter((page) => page.draft !== null));
  readonly pendingCount = computed(() => this.pending().length + this.pendingPages().length);

  /** What the page shows: the drafts, or what is online when `view` asks for it. */
  readonly content = computed(() => this.contentOf(this.view()));
  /** What visitors see, to tell what the drafts change. */
  readonly live = computed(() => this.contentOf('live'));

  private contentOf(view: AdminView): SiteContent {
    const live = view === 'live';
    const shown = (work: AdminWork) => (live ? work.published?.visible === true : true);
    const projects: Project[] = [];
    const artworks: Artwork[] = [];
    for (const work of this.works().filter(shown)) {
      if (work.kind === 'dev') {
        projects.push(live && work.published ? work.published.preview : work.preview);
      } else {
        artworks.push(live && work.published ? work.published.preview : work.preview);
      }
    }
    const pages = (live ? this.pagesLive() : this.pagesPreview()) ?? {
      worlds: PUBLISHED_CONTENT.worlds,
      stack: PUBLISHED_CONTENT.stack,
      settings: PUBLISHED_CONTENT.settings,
      contact: PUBLISHED_CONTENT.contact,
      legal: PUBLISHED_CONTENT.legal,
    };
    return { ...PUBLISHED_CONTENT, ...pages, projects, artworks };
  }

  work(id: string): AdminWork | undefined {
    return this.works().find((work) => work.id === id);
  }

  async load(): Promise<void> {
    try {
      const content = await firstValueFrom(
        this.http.get<AdminContent>(`${this.api}/admin/content`),
      );
      this.works.set(content.works);
      this.tools.set(content.tools);
      this.pages.set(content.pages);
      this.pagesPreview.set(content.preview);
      this.pagesLive.set(content.live);
      this.failed.set(false);
    } catch {
      this.failed.set(true);
    }
    this.loaded.set(true);
  }

  async create(kind: WorkKind): Promise<AdminWork> {
    const work = await firstValueFrom(
      this.http.post<AdminWork>(`${this.api}/admin/works/${kind}`, null, this.writing()),
    );
    this.works.update((works) => [work, ...works]);
    return work;
  }

  /** Autosave. Resolves with the state its status line shows. */
  async save(work: AdminWork, change: Omit<WorkDraftInput, 'revision'>): Promise<SaveState> {
    this.setState(work.id, 'saving');
    const current = this.work(work.id) ?? work;
    try {
      const saved = await firstValueFrom(
        this.http.put<AdminWork>(
          `${this.api}/admin/works/${work.kind}/${work.id}/draft`,
          { ...change, revision: current.draft?.revision ?? 0 },
          this.writing(),
        ),
      );
      this.replace(saved);
      return this.setState(work.id, 'saved');
    } catch (error) {
      return this.setState(work.id, failureOf(error));
    }
  }

  page(key: PageKey): AdminPage | undefined {
    return this.pages().find((page) => page.key === key);
  }

  /** A page's autosave: its draft, and the pages' preview with it. */
  async savePage(key: PageKey, document: Record<string, unknown>): Promise<SaveState> {
    this.setState(key, 'saving');
    try {
      const saved = await firstValueFrom(
        this.http.put<{ page: AdminPage; preview: PagesPreview }>(
          `${this.api}/admin/pages/${key}/draft`,
          { document, revision: this.page(key)?.draft?.revision ?? 0 },
          this.writing(),
        ),
      );
      this.pages.update((pages) => pages.map((page) => (page.key === key ? saved.page : page)));
      this.pagesPreview.set(saved.preview);
      return this.setState(key, 'saved');
    } catch (error) {
      return this.setState(key, failureOf(error));
    }
  }

  async discardPage(key: PageKey): Promise<void> {
    await firstValueFrom(this.http.delete(`${this.api}/admin/pages/${key}/draft`, this.writing()));
    await this.load();
  }

  pageVersions(key: PageKey): Promise<PageVersion[]> {
    return firstValueFrom(this.http.get<PageVersion[]>(`${this.api}/admin/pages/${key}/versions`));
  }

  async restorePage(key: PageKey, version: PageVersion): Promise<void> {
    await firstValueFrom(
      this.http.post(
        `${this.api}/admin/pages/${key}/versions/${version.id}/restore`,
        null,
        this.writing(),
      ),
    );
    await this.load();
  }

  async discardDraft(work: AdminWork): Promise<void> {
    await firstValueFrom(
      this.http.delete(`${this.api}/admin/works/${work.kind}/${work.id}/draft`, this.writing()),
    );
    await this.load();
  }

  versions(work: AdminWork): Promise<WorkVersion[]> {
    return firstValueFrom(
      this.http.get<WorkVersion[]>(`${this.api}/admin/works/${work.kind}/${work.id}/versions`),
    );
  }

  async restore(work: AdminWork, version: WorkVersion): Promise<void> {
    this.replace(
      await firstValueFrom(
        this.http.post<AdminWork>(
          `${this.api}/admin/works/${work.kind}/${work.id}/versions/${version.id}/restore`,
          null,
          this.writing(),
        ),
      ),
    );
  }

  async discardAll(): Promise<void> {
    await firstValueFrom(this.http.delete(`${this.api}/admin/drafts`, this.writing()));
    await this.load();
  }

  async publish(): Promise<PublishResult> {
    const result = await firstValueFrom(
      this.http.post<PublishResult>(`${this.api}/admin/publish`, null, this.writing()),
    );
    await this.load();
    return result;
  }

  private replace(saved: AdminWork): void {
    this.works.update((works) => works.map((work) => (work.id === saved.id ? saved : work)));
  }

  private setState(id: string, state: SaveState): SaveState {
    this.saveState.update((states) => ({ ...states, [id]: state }));
    return state;
  }

  private writing() {
    return { headers: { 'X-CSRF-Token': this.session.csrfToken() ?? '' } };
  }
}

function failureOf(error: unknown): SaveState {
  if (!(error instanceof HttpErrorResponse) || error.status === 0) return 'offline';
  if (error.status === 409) return 'conflict';
  if (error.status === 401) return 'signed-out';
  if (error.status === 422 || error.status === 400) return 'refused';
  return 'offline';
}
