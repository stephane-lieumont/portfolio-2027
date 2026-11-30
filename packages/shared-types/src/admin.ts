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
import type { Tool } from '@portfolio/shared-types/tool';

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

export interface AdminContent {
  readonly works: readonly AdminWork[];
  /** Every tool, for the pickers. */
  readonly tools: readonly Tool[];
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
}
