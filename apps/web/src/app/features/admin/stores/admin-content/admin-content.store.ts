import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import type {
  AdminContent,
  AdminMedia,
  AdminPage,
  Crop,
  MediaChange,
  AdminWork,
  PageKey,
  PageVersion,
  PagesPreview,
  PublicationsState,
  PublishResult,
  ToolChange,
  ToolDuplicate,
  ToolInput,
  ToolUsage,
  UploadPurpose,
  UploadRefusal,
  WorkDraftInput,
  WorkVersion,
} from '@portfolio/shared-types/admin';
import type { Artwork, Project, Tool, ToolIcon, WorkKind } from '@portfolio/shared-types';
import { type Observable, firstValueFrom } from 'rxjs';

import { API_BASE_URL } from '@core/config/api.config';
import { AdminSessionService } from '@core/services/admin-session/admin-session.service';
import { PUBLISHED_CONTENT, type SiteContent } from '@core/stores/content/content.store';

/** A new tool: made, or the one that already had that name, or why neither. */
export type ToolCreation =
  { readonly tool: Tool; readonly existed: boolean } | { readonly failure: SaveState };

/** Why a file did not go up: the API's refusal, or the line or the session. */
export type UploadFailure = UploadRefusal | 'offline' | 'signed-out';

export type Uploaded<T> = { readonly done: T } | { readonly failure: UploadFailure };

/** An imported SVG mark, ready for a tool to take. */
export type ImportedMark = ToolIcon & { readonly id: string };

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
  readonly media = signal<readonly AdminMedia[]>([]);
  readonly pages = signal<readonly AdminPage[]>([]);
  private readonly pagesPreview = signal<PagesPreview | null>(null);
  private readonly pagesLive = signal<PagesPreview | null>(null);
  readonly loaded = signal(false);
  readonly failed = signal(false);
  readonly view = signal<AdminView>('draft');
  readonly saveState = signal<Readonly<Record<string, SaveState>>>({});
  private readonly saving = new Map<string, Promise<SaveState>>();
  /** The static site's rebuilds (ADR-0025): null until read, or where no builder runs. */
  readonly publications = signal<PublicationsState | null>(null);
  private publicationsTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.publicationsTimer));
  }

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
    // The API's tools, not the build's: a tool added since the last build can
    // already be picked, and the pages look it up by slug.
    const tools = this.tools().length > 0 ? this.tools() : PUBLISHED_CONTENT.tools;
    return { ...PUBLISHED_CONTENT, ...pages, tools, projects, artworks };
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
      this.media.set(content.media);
      this.pages.set(content.pages);
      this.pagesPreview.set(content.preview);
      this.pagesLive.set(content.live);
      // What a status line said was about the drafts just replaced.
      this.saveState.set({});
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
  save(work: AdminWork, change: Omit<WorkDraftInput, 'revision'>): Promise<SaveState> {
    this.setState(work.id, 'saving');
    return this.inTurn(work.id, () => this.put(work, change));
  }

  private async put(work: AdminWork, change: Omit<WorkDraftInput, 'revision'>): Promise<SaveState> {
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

  /** A tool made at once (spec 04 §3c), or the one already named so. */
  async createTool(input: ToolInput): Promise<ToolCreation> {
    try {
      const tool = await firstValueFrom(
        this.http.post<Tool>(`${this.api}/admin/tools`, input, this.writing()),
      );
      this.tools.update((tools) => [...tools, tool]);
      return { tool, existed: false };
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 409) {
        const duplicate: ToolDuplicate = error.error;
        return { tool: duplicate.tool, existed: true };
      }
      return { failure: failureOf(error) };
    }
  }

  /** A tool's icon or labels, changed in place: every work and Stack showing it follows. */
  async changeTool(id: string, change: ToolChange): Promise<SaveState> {
    try {
      const tool = await firstValueFrom(
        this.http.patch<Tool>(`${this.api}/admin/tools/${id}`, change, this.writing()),
      );
      this.tools.update((tools) =>
        tools.map((candidate) => (candidate.id === id ? tool : candidate)),
      );
      // The works' previews carry their tools resolved: fetch them with the new mark.
      await this.load();
      return 'saved';
    } catch (error) {
      return failureOf(error);
    }
  }

  /**
   * A file into a work's slot (spec 04 §3c): private under `pending/` until
   * the work is published. A cover goes with its crop.
   */
  async upload(purpose: UploadPurpose, file: Blob, crop?: Crop): Promise<Uploaded<AdminMedia>> {
    const query = `purpose=${purpose}${crop ? `&crop=${crop.x},${crop.y},${crop.width},${crop.height}` : ''}`;
    return this.added(
      this.http.post<AdminMedia>(`${this.api}/admin/media?${query}`, file, this.sending(file)),
    );
  }

  /** « Recadrer »: a new cover from the kept original; the published one stays until publication. */
  recrop(id: string, crop: Crop): Promise<Uploaded<AdminMedia>> {
    return this.added(
      this.http.post<AdminMedia>(`${this.api}/admin/media/${id}/crop`, { crop }, this.writing()),
    );
  }

  /** An image's text alternative, changed in place as it is typed. */
  async changeMedia(id: string, change: MediaChange): Promise<SaveState> {
    try {
      const media = await firstValueFrom(
        this.http.patch<AdminMedia>(`${this.api}/admin/media/${id}`, change, this.writing()),
      );
      this.media.update((all) => all.map((candidate) => (candidate.id === id ? media : candidate)));
      return 'saved';
    } catch (error) {
      return failureOf(error);
    }
  }

  /** « Importer un SVG »: a sanitized mark, public at once, for a tool to take. */
  async importMark(file: Blob): Promise<Uploaded<ImportedMark>> {
    try {
      return {
        done: await firstValueFrom(
          this.http.post<ImportedMark>(`${this.api}/admin/marks`, file, this.sending(file)),
        ),
      };
    } catch (error) {
      return { failure: uploadFailureOf(error) };
    }
  }

  private async added(request: Observable<AdminMedia>): Promise<Uploaded<AdminMedia>> {
    try {
      const media = await firstValueFrom(request);
      this.media.update((all) => [...all, media]);
      return { done: media };
    } catch (error) {
      return { failure: uploadFailureOf(error) };
    }
  }

  toolUsage(id: string): Promise<ToolUsage> {
    return firstValueFrom(this.http.get<ToolUsage>(`${this.api}/admin/tools/${id}/usage`));
  }

  page(key: PageKey): AdminPage | undefined {
    return this.pages().find((page) => page.key === key);
  }

  /** A page's autosave: its draft, and the pages' preview with it. */
  savePage(key: PageKey, document: Record<string, unknown>): Promise<SaveState> {
    this.setState(key, 'saving');
    return this.inTurn(key, () => this.putPage(key, document));
  }

  private async putPage(key: PageKey, document: Record<string, unknown>): Promise<SaveState> {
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
    await Promise.all([this.load(), this.refreshPublications()]);
    return result;
  }

  /** « Relancer » after a failed rebuild: what was published is already online in the API. */
  async retryPublication(): Promise<void> {
    this.publications.set(
      await firstValueFrom(
        this.http.post<PublicationsState>(`${this.api}/admin/publications`, null, this.writing()),
      ),
    );
    await this.refreshPublications();
  }

  /** Reads the rebuild's state, again every few seconds while one is under way. */
  async refreshPublications(): Promise<void> {
    clearTimeout(this.publicationsTimer);
    try {
      this.publications.set(
        await firstValueFrom(this.http.get<PublicationsState>(`${this.api}/admin/publications`)),
      );
    } catch {
      // A blip: what was under way still is, so it is asked again.
    }
    const status = this.publications()?.latest?.status;
    if (status === 'queued' || status === 'building') {
      this.publicationsTimer = setTimeout(() => void this.refreshPublications(), 4_000);
    }
  }

  /**
   * One save at a time per work or page: each carries the revision the one
   * before it returned, or a slow answer would make the next save conflict
   * with its own predecessor.
   */
  private inTurn(id: string, save: () => Promise<SaveState>): Promise<SaveState> {
    const before = this.saving.get(id);
    const next = before ? before.then(save) : save();
    this.saving.set(id, next);
    void next.then(() => {
      if (this.saving.get(id) === next) this.saving.delete(id);
    });
    return next;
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

  /** A file as the request's body, typed as the browser read it: the API checks its bytes. */
  private sending(file: Blob) {
    return {
      headers: {
        'X-CSRF-Token': this.session.csrfToken() ?? '',
        'Content-Type': file.type || 'application/octet-stream',
      },
    };
  }
}

const REFUSALS: readonly UploadRefusal[] = [
  'unsupported-type',
  'too-large',
  'too-many-pixels',
  'unsafe-svg',
  'svg-without-size',
  'crop-required',
];

const isRefusal = (value: unknown): value is UploadRefusal =>
  REFUSALS.some((refusal) => refusal === value);

function uploadFailureOf(error: unknown): UploadFailure {
  if (!(error instanceof HttpErrorResponse) || error.status === 0) return 'offline';
  if (error.status === 401 || error.status === 403) return 'signed-out';
  if (error.status === 413) return 'too-large';
  const body: unknown = error.error;
  const refusal = typeof body === 'object' && body !== null ? Reflect.get(body, 'error') : null;
  return isRefusal(refusal) ? refusal : 'unsupported-type';
}

function failureOf(error: unknown): SaveState {
  if (!(error instanceof HttpErrorResponse) || error.status === 0) return 'offline';
  if (error.status === 409) return 'conflict';
  if (error.status === 401 || error.status === 403) return 'signed-out';
  if (error.status === 422 || error.status === 400) return 'refused';
  return 'offline';
}
