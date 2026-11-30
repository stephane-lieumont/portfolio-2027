import type { MediaPurpose } from '@portfolio/shared-types/media';
import type {
  Artwork,
  ClientLogo,
  ContentImage,
  Project,
  WorkKind,
} from '@portfolio/shared-types/project';
import type { LocalizedText } from '@portfolio/shared-types/localized';
import type { Tool } from '@portfolio/shared-types/tool';

import { type References, resolveTool } from '../resolve-content/resolve-content.ts';

// A draft may be incomplete (spec 04 §3c), yet the admin renders it in the
// real page: every field falls back to an empty value of its type, and a
// reference that resolves to nothing is left out, so the page shows the gap
// instead of failing.

const fields = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {};

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

function localized(value: unknown): LocalizedText {
  const { fr, en } = fields(value);
  return { fr: text(fr), en: text(en) };
}

function optionalLocalized(value: unknown): LocalizedText | undefined {
  const pair = localized(value);
  return pair.fr || pair.en ? pair : undefined;
}

const optionalText = (value: unknown): string | undefined => text(value) || undefined;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function tools(references: References, value: unknown): Tool[] {
  return list(value).flatMap((id) => {
    const tool = typeof id === 'string' ? references.tools.get(id) : undefined;
    return tool ? [resolveTool(references, tool)] : [];
  });
}

function asset(references: References, id: unknown, purpose: MediaPurpose) {
  const found = typeof id === 'string' ? references.media.get(id) : undefined;
  return found?.purpose === purpose ? found : undefined;
}

function image(references: References, id: unknown, purpose: MediaPurpose) {
  const found = asset(references, id, purpose);
  if (!found) return undefined;
  const { key, alt, width, height, averageColor } = found;
  const resolved: ContentImage = { key, alt, width, height, ...(averageColor && { averageColor }) };
  return resolved;
}

function logo(references: References, id: unknown): ClientLogo | undefined {
  const found = asset(references, id, 'logo');
  if (!found) return undefined;
  const { key, width, height, variants, alt } = found;
  return { src: key, width, height, alt, ...(variants && { variants }) };
}

function date(value: unknown): string | null {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

export function previewProject(references: References, document: unknown): Project {
  const d = fields(document);
  return {
    id: text(d['id']),
    slug: localized(d['slug']),
    title: localized(d['title']),
    summary: localized(d['summary']),
    context: localized(d['context']),
    role: localized(d['role']),
    mission: optionalLocalized(d['mission']),
    missionSteps: list(d['missionSteps']).map(localized),
    technologies: tools(references, d['technologies']),
    series: optionalText(d['series']),
    websiteUrl: optionalText(d['websiteUrl']),
    videoUrl: optionalText(d['videoUrl']),
    googlePlayUrl: optionalText(d['googlePlayUrl']),
    cover: image(references, d['cover'], 'cover'),
    presentation: image(references, d['presentation'], 'presentation'),
    presentationCaption: optionalLocalized(d['presentationCaption']),
    logo: logo(references, d['logo']),
    logoTint: optionalText(d['logoTint']),
    logoPlate: d['logoPlate'] === 'dark' ? 'dark' : undefined,
    startedAt: date(d['startedAt']) ?? undefined,
    releasedAt: date(d['releasedAt']),
  };
}

export function previewArtwork(references: References, document: unknown): Artwork {
  const d = fields(document);
  const { x, y } = fields(d['focal']);
  return {
    id: text(d['id']),
    slug: localized(d['slug']),
    title: localized(d['title']),
    // A piece without its render has nothing to show: an empty image, sized so
    // the mosaic keeps its tile.
    image: image(references, d['image'], 'render') ?? {
      key: '',
      alt: { fr: '', en: '' },
      width: 4,
      height: 3,
    },
    software: tools(references, d['software']),
    releasedAt: date(d['releasedAt']) ?? '',
    featured: d['featured'] === true,
    focal: typeof x === 'number' && typeof y === 'number' ? { x, y } : undefined,
  };
}

export function previewWork(
  references: References,
  kind: WorkKind,
  document: unknown,
): Project | Artwork {
  return kind === 'dev'
    ? previewProject(references, document)
    : previewArtwork(references, document);
}
