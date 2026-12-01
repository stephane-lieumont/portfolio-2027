import { z } from 'zod';

import {
  type Artwork,
  type ArtworkRecord,
  type Project,
  type ProjectRecord,
  type WorkKind,
  artworkRecordSchema,
  projectRecordSchema,
  workKindSchema,
} from '@portfolio/shared-types/project';
import { type LegalPage, legalPageSchema } from '@portfolio/shared-types/legal';
import { expertisePointSchema, type StackEntry } from '@portfolio/shared-types/stack';
import { ICON_CATALOG } from '@portfolio/shared-types/icon-catalog';
import { localized } from '@portfolio/shared-types/localized';
import type { MediaAsset, MediaPurpose } from '@portfolio/shared-types/media';
import { type Tool, toolSlugSchema } from '@portfolio/shared-types/tool';
import {
  type ContactPage,
  type SiteSettings,
  type WorldKey,
  type WorldPage,
  contactPageSchema,
  siteSettingsSchema,
  worldPageSchema,
} from '@portfolio/shared-types/world';

/** A draft holds at most this much JSON: far above any real record. */
export const DRAFT_MAX_BYTES = 64 * 1024;

export const workParamsSchema = z.object({ kind: workKindSchema, id: z.uuid() });

/**
 * What autosave sends. `revision` is the one the editor last read: a draft
 * written meanwhile, from another tab or device, answers 409 (spec 04 §3c).
 */
export const workDraftInputSchema = z.object({
  revision: z.int().min(0),
  visible: z.boolean(),
  deleted: z.boolean(),
  document: z.record(z.string(), z.unknown()),
});
export type WorkDraftInput = z.infer<typeof workDraftInputSchema>;

export interface WorkIssue {
  readonly path: readonly PropertyKey[];
  readonly code: string;
  readonly message: string;
}

const recordSchemas = { dev: projectRecordSchema, cgi: artworkRecordSchema } as const;

function valueAt(document: unknown, path: readonly PropertyKey[]): unknown {
  let value = document;
  for (const key of path) {
    if (typeof value !== 'object' || value === null) return undefined;
    value = Reflect.get(value, key);
  }
  return value;
}

/** Everything that keeps a work from being published: the full record schema. */
export function publishIssues(kind: WorkKind, document: unknown): WorkIssue[] {
  const result = recordSchemas[kind].strict().safeParse(document);
  if (result.success) return [];
  return result.error.issues.map(({ path, code, message }) => ({ path, code, message }));
}

/**
 * The issues a draft may not have even while it is being written: a value of
 * the wrong type, longer than the schema allows, or a key the record does not
 * have. Missing, empty, too short or not yet well formed is what a draft is.
 */
export function draftRefusals(kind: WorkKind, document: unknown): WorkIssue[] {
  return publishIssues(kind, document).filter(
    (issue) =>
      issue.code === 'too_big' ||
      issue.code === 'unrecognized_keys' ||
      (issue.code === 'invalid_type' && valueAt(document, issue.path) !== undefined),
  );
}

export interface WorkDraft {
  readonly revision: number;
  readonly visible: boolean;
  readonly deleted: boolean;
  readonly document: Record<string, unknown>;
  readonly updatedAt: number;
}

interface AdminWorkOf<K extends WorkKind, Shown, Stored> {
  readonly kind: K;
  readonly id: string;
  /** Null for a work never published. */
  readonly published: {
    readonly visible: boolean;
    readonly record: Stored;
    /** As visitors see it. */
    readonly preview: Shown;
  } | null;
  readonly draft: WorkDraft | null;
  /** The draft, else the published record, resolved as far as its references allow. */
  readonly preview: Shown;
  readonly issues: readonly WorkIssue[];
}

/** A work as the admin edits it: what is online, the draft over it, and how the page shows it. */
export type AdminWork =
  AdminWorkOf<'dev', Project, ProjectRecord> | AdminWorkOf<'cgi', Artwork, ArtworkRecord>;

/** The pages' content as the site renders it, drafts over what is online. */
export interface PagesPreview {
  readonly worlds: Readonly<Record<WorldKey, WorldPage>>;
  readonly stack: readonly StackEntry[];
  readonly settings: SiteSettings;
  readonly contact: ContactPage;
  readonly legal: LegalPage;
}

export interface AdminContent {
  readonly works: readonly AdminWork[];
  readonly pages: readonly AdminPage[];
  /** Drafts over what is online, and what is online alone. */
  readonly preview: PagesPreview;
  readonly live: PagesPreview;
  /** Every tool, for the pickers. */
  readonly tools: readonly Tool[];
  /** Every image, for the drawer's slots: their alt text and how they were cropped. */
  readonly media: readonly AdminMedia[];
}

export interface WorkVersion {
  readonly id: string;
  readonly publishedAt: string;
  readonly record: ProjectRecord | ArtworkRecord;
}

export interface PublishResult {
  readonly published: readonly { readonly kind: WorkKind; readonly id: string }[];
  readonly blocked: readonly {
    readonly kind: WorkKind;
    readonly id: string;
    readonly issues: readonly WorkIssue[];
  }[];
  readonly publishedPages: readonly PageKey[];
  readonly blockedPages: readonly {
    readonly key: PageKey;
    readonly issues: readonly WorkIssue[];
  }[];
}

/**
 * The single records the back office edits beside the works: each world's
 * top content and Stack, the site settings (the header's role line, the
 * socials) and the contact page. Edited without `updatedAt`, which publishing
 * stamps.
 */
export const pageKeySchema = z.enum([
  'world-dev',
  'world-cgi',
  'stack-dev',
  'stack-cgi',
  'settings',
  'contact',
  'legal',
]);
export type PageKey = z.infer<typeof pageKeySchema>;

/** A world's Stack section as one document: its entries in order, each a tool by id. */
export const stackSectionSchema = z.object({
  entries: z
    .array(
      z.object({
        id: z.uuid(),
        tool: z.uuid(),
        points: z.array(expertisePointSchema).min(2).max(6),
      }),
    )
    .min(1)
    .max(12)
    .refine(
      (entries) => new Set(entries.map((entry) => entry.tool)).size === entries.length,
      'each tool appears once',
    ),
});
export type StackSection = z.infer<typeof stackSectionSchema>;

const pageSchemas = {
  'world-dev': worldPageSchema.omit({ updatedAt: true }).strict(),
  'world-cgi': worldPageSchema.omit({ updatedAt: true }).strict(),
  'stack-dev': stackSectionSchema.strict(),
  'stack-cgi': stackSectionSchema.strict(),
  settings: siteSettingsSchema.omit({ updatedAt: true }).strict(),
  contact: contactPageSchema.omit({ updatedAt: true }).strict(),
  legal: legalPageSchema.omit({ updatedAt: true }).strict(),
} as const;

function issuesWith(schema: z.ZodType, document: unknown): WorkIssue[] {
  const result = schema.safeParse(document);
  return result.success
    ? []
    : result.error.issues.map(({ path, code, message }) => ({ path, code, message }));
}

/** Everything that keeps a page from being published. */
export function pagePublishIssues(key: PageKey, document: unknown): WorkIssue[] {
  return issuesWith(pageSchemas[key], document);
}

/** A page ready to publish, as its schema cleans it (trimmed text). Throws if it is not ready. */
export function publishablePage(key: PageKey, document: unknown): Record<string, unknown> {
  return pageSchemas[key].parse(document);
}

/** What a page draft may not hold even while it is written: as for a work. */
export function pageDraftRefusals(key: PageKey, document: unknown): WorkIssue[] {
  return pagePublishIssues(key, document).filter(
    (issue) =>
      issue.code === 'too_big' ||
      issue.code === 'unrecognized_keys' ||
      (issue.code === 'invalid_type' && valueAt(document, issue.path) !== undefined),
  );
}

export const pageDraftInputSchema = z.object({
  revision: z.int().min(0),
  document: z.record(z.string(), z.unknown()),
});

/** A page as the admin edits it: what is online, the draft over it. */
export interface AdminPage {
  readonly key: PageKey;
  readonly published: Record<string, unknown>;
  readonly draft: { readonly revision: number; readonly document: Record<string, unknown> } | null;
  readonly issues: readonly WorkIssue[];
}

export interface PageVersion {
  readonly id: string;
  readonly publishedAt: string;
  readonly document: Record<string, unknown>;
}

/**
 * Where a crop sits in its original, each value a fraction of the original's
 * width or height, so it survives the original being read at any size.
 */
export const cropSchema = z
  .object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: z.number().gt(0).max(1),
    height: z.number().gt(0).max(1),
  })
  .strict()
  .refine(
    (crop) => crop.x + crop.width <= 1.0001 && crop.y + crop.height <= 1.0001,
    'inside the image',
  );
export type Crop = z.infer<typeof cropSchema>;

/** The slots a work's images go into (spec 04 §3b): the cover is the one cropped, to 4:3. */
export const uploadPurposeSchema = z.enum(['cover', 'presentation', 'render', 'logo']);
export type UploadPurpose = z.infer<typeof uploadPurposeSchema>;

export { COVER_RATIO, UPLOAD_LIMITS } from '@portfolio/shared-types/upload';

/** `?purpose=cover&crop=x,y,width,height`: the file itself is the request's body. */
export const mediaUploadQuerySchema = z
  .object({
    purpose: uploadPurposeSchema,
    crop: z
      .string()
      .max(100)
      .transform((value) => {
        const [x, y, width, height] = value.split(',').map(Number);
        return { x, y, width, height };
      })
      .pipe(cropSchema)
      .optional(),
  })
  .strict();

export const recropInputSchema = z.object({ crop: cropSchema }).strict();

/**
 * An image's text alternative as it is typed: each language on its own, so
 * one may be written before the other. Publishing asks for both.
 */
export const mediaChangeSchema = z
  .object({ alt: z.object({ fr: z.string().trim().max(200), en: z.string().trim().max(200) }) })
  .strict();
export type MediaChange = z.infer<typeof mediaChangeSchema>;

/** An image as the drawer shows it. */
export interface AdminMedia {
  readonly id: string;
  readonly purpose: MediaPurpose;
  /** Where the admin loads it from: the bucket, the site, or the admin's route while pending. */
  readonly src: string;
  readonly contentType: MediaAsset['contentType'];
  readonly width: number;
  readonly height: number;
  readonly alt: { readonly fr: string; readonly en: string };
  /** Not yet published: only the admin can see it. */
  readonly pending: boolean;
  /** Its crop in the original kept beside it; null for an image never cropped. */
  readonly crop: Crop | null;
}

/** Why an upload was refused, for the drawer to say so. */
export type UploadRefusal =
  | 'unsupported-type'
  | 'too-large'
  | 'too-many-pixels'
  | 'unsafe-svg'
  | 'svg-without-size'
  | 'crop-required';

const catalogSlugSchema = z
  .string()
  .refine((slug) => ICON_CATALOG.some((icon) => icon.slug === slug), 'not in the icon catalog');

/**
 * A new tool (spec 04 §3c): both labels, its slug, and an icon from the
 * catalog or imported, or none for the default mark. Created at once, not as a draft: a
 * tool shows nowhere until a work or the Stack names it.
 */
export const toolInputSchema = z
  .object({
    slug: toolSlugSchema,
    label: localized(z.string().max(40)),
    /** A catalog icon by slug, an imported SVG by asset id, or null for the default mark. */
    icon: z.union([catalogSlugSchema, z.object({ asset: z.uuid() }).strict()]).nullable(),
  })
  .strict();
export type ToolInput = z.infer<typeof toolInputSchema>;

/** A tool's change: its labels or its icon, never its slug, which links name it by. */
export const toolChangeSchema = toolInputSchema.omit({ slug: true }).partial().strict();
export type ToolChange = z.infer<typeof toolChangeSchema>;

/** Where a tool is used, for the tool form to say so. */
export interface ToolUsage {
  readonly works: readonly {
    readonly id: string;
    readonly kind: WorkKind;
    readonly slug: string;
  }[];
  readonly stack: readonly { readonly id: string; readonly domain: WorkKind }[];
}

/** Why a new tool was refused: one with that slug or that name already exists. */
export interface ToolDuplicate {
  readonly error: 'duplicate';
  readonly tool: Tool;
}

/**
 * A rebuild of the static site after « Publier le site » (ADR-0025): queued
 * by the publish, built by the builder on the VPS, live once its release is
 * the one nginx serves.
 */
export type PublicationStatus = 'queued' | 'building' | 'live' | 'failed';

export interface Publication {
  readonly id: number;
  readonly status: PublicationStatus;
  readonly requestedAt: string;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
  /** The end of the build's output, when it failed. */
  readonly log: string | null;
}

/** The latest rebuild, the last one that went live, and when the builder last asked for work. */
export interface PublicationsState {
  readonly latest: Publication | null;
  readonly lastLive: Publication | null;
  readonly builderSeenAt: string | null;
}

/** What the builder reports once a build is over. */
export const buildReportSchema = z
  .object({
    id: z.number().int().positive(),
    ok: z.boolean(),
    release: z
      .string()
      .regex(/^[0-9A-Za-z._-]{1,64}$/)
      .optional(),
    log: z.string().max(8000).optional(),
  })
  .strict();
export type BuildReport = z.infer<typeof buildReportSchema>;
