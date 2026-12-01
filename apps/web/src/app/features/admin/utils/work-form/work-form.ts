import type { WorkIssue } from '@portfolio/shared-types/admin';
import type { WorkKind } from '@portfolio/shared-types';

export interface Pair {
  fr: string;
  en: string;
}

/** The text fields a drawer shows, with the schema's limits (spec 04 §3b). */
export interface TextField {
  readonly key: string;
  readonly label: string;
  readonly max: number;
  readonly multiline: boolean;
  readonly optional?: boolean;
  readonly hint?: string;
}

export const PROJECT_TEXTS: readonly TextField[] = [
  { key: 'title', label: 'Titre', max: 160, multiline: false },
  {
    key: 'summary',
    label: 'Résumé',
    max: 320,
    multiline: true,
    hint: 'La ligne de la carte et la description pour les moteurs de recherche.',
  },
  { key: 'context', label: 'Contexte', max: 400, multiline: true },
  { key: 'role', label: 'Rôle', max: 80, multiline: false },
  { key: 'mission', label: 'Mission', max: 600, multiline: true, optional: true },
];

export const ARTWORK_TEXTS: readonly TextField[] = [
  { key: 'title', label: 'Titre', max: 160, multiline: false },
];

export const MISSION_STEP_MAX = 240;
export const MISSION_STEPS_MAX = 10;

/** The drawer's model of a work: every field as an input holds it, strings never absent. */
export interface WorkForm {
  readonly kind: WorkKind;
  readonly id: string;
  readonly texts: Readonly<Record<string, Pair>>;
  readonly slug: Pair;
  readonly missionSteps: readonly Pair[];
  readonly tools: readonly string[];
  readonly links: Readonly<Record<LinkKey, string>>;
  readonly series: string;
  readonly startedAt: string;
  /** Empty while the work is still going on, for a project. */
  readonly releasedAt: string;
  readonly featured: boolean;
  /** Each image slot's media id, empty when nothing is in it. */
  readonly images: Readonly<Record<ImageSlot, string>>;
  /** A project shows a client's logo, or a cover with a presentation visual (spec 04 §3b). */
  readonly visual: 'logo' | 'cover';
  readonly caption: Pair;
  /** Where the mosaic crops a 3D render around; the centre when null. */
  readonly focal: FocalPoint | null;
  /** What the drawer does not edit yet (logo tint…), carried as it is. */
  readonly kept: Readonly<Record<string, unknown>>;
}

export const IMAGE_SLOTS = ['cover', 'presentation', 'logo', 'image'] as const;
export type ImageSlot = (typeof IMAGE_SLOTS)[number];

export interface FocalPoint {
  readonly x: number;
  readonly y: number;
}

export const CAPTION_MAX = 160;

/** The fields « Images » holds, for its tab's count and « Corriger ». */
export const IMAGE_FIELDS: readonly string[] = [
  ...IMAGE_SLOTS,
  'presentationCaption',
  'focal',
  'visual',
];

export const LINKS = [
  { key: 'websiteUrl', label: 'Site' },
  { key: 'videoUrl', label: 'Vidéo YouTube' },
  { key: 'googlePlayUrl', label: 'Google Play' },
] as const;
export type LinkKey = (typeof LINKS)[number]['key'];

const EDITED_PROJECT = new Set([
  'id',
  'slug',
  ...PROJECT_TEXTS.map((field) => field.key),
  'missionSteps',
  'technologies',
  ...LINKS.map((link) => link.key),
  'series',
  'startedAt',
  'releasedAt',
  'cover',
  'presentation',
  'logo',
  'presentationCaption',
]);
const EDITED_ARTWORK = new Set([
  'id',
  'slug',
  'title',
  'software',
  'releasedAt',
  'featured',
  'image',
  'focal',
]);

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

function pair(value: unknown): Pair {
  if (typeof value !== 'object' || value === null) return { fr: '', en: '' };
  return { fr: text(Reflect.get(value, 'fr')), en: text(Reflect.get(value, 'en')) };
}

function focalOf(value: unknown): FocalPoint | null {
  if (typeof value !== 'object' || value === null) return null;
  const x: unknown = Reflect.get(value, 'x');
  const y: unknown = Reflect.get(value, 'y');
  return typeof x === 'number' && typeof y === 'number' ? { x, y } : null;
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

export function formOf(kind: WorkKind, id: string, document: Readonly<Record<string, unknown>>) {
  const edited = kind === 'dev' ? EDITED_PROJECT : EDITED_ARTWORK;
  const fields = kind === 'dev' ? PROJECT_TEXTS : ARTWORK_TEXTS;
  const form: WorkForm = {
    kind,
    id,
    texts: Object.fromEntries(fields.map((field) => [field.key, pair(document[field.key])])),
    slug: pair(document['slug']),
    missionSteps: (Array.isArray(document['missionSteps']) ? document['missionSteps'] : []).map(
      pair,
    ),
    tools: strings(document[kind === 'dev' ? 'technologies' : 'software']),
    links: {
      websiteUrl: text(document['websiteUrl']),
      videoUrl: text(document['videoUrl']),
      googlePlayUrl: text(document['googlePlayUrl']),
    },
    series: text(document['series']),
    startedAt: text(document['startedAt']),
    releasedAt: text(document['releasedAt']),
    featured: document['featured'] === true,
    images: {
      cover: text(document['cover']),
      presentation: text(document['presentation']),
      logo: text(document['logo']),
      image: text(document['image']),
    },
    visual: document['logo'] ? 'logo' : 'cover',
    caption: pair(document['presentationCaption']),
    focal: focalOf(document['focal']),
    kept: Object.fromEntries(Object.entries(document).filter(([key]) => !edited.has(key))),
  };
  return form;
}

const filled = ({ fr, en }: Pair) => fr.trim() !== '' || en.trim() !== '';

/** The draft document a form saves: optional fields left empty are left out. */
export function documentOf(form: WorkForm): Record<string, unknown> {
  const optional = <T>(key: string, value: T, keep: boolean) => (keep ? { [key]: value } : {});
  if (form.kind === 'cgi') {
    return {
      ...form.kept,
      id: form.id,
      slug: form.slug,
      title: form.texts['title'],
      software: form.tools,
      ...optional('releasedAt', form.releasedAt, form.releasedAt !== ''),
      featured: form.featured,
      ...optional('image', form.images.image, form.images.image !== ''),
      ...optional('focal', form.focal, form.focal !== null),
    };
  }
  // Only the chosen visual is saved: the other slots' images wait in the
  // form, should the choice come back before the drawer closes.
  const visuals =
    form.visual === 'logo'
      ? optional('logo', form.images.logo, form.images.logo !== '')
      : {
          ...optional('cover', form.images.cover, form.images.cover !== ''),
          ...optional('presentation', form.images.presentation, form.images.presentation !== ''),
          ...optional('presentationCaption', form.caption, filled(form.caption)),
        };
  const texts = PROJECT_TEXTS.map((field) => {
    const value = form.texts[field.key] ?? { fr: '', en: '' };
    return optional(field.key, value, !field.optional || filled(value));
  });
  return {
    ...form.kept,
    id: form.id,
    slug: form.slug,
    ...Object.assign({}, ...texts),
    missionSteps: form.missionSteps,
    technologies: form.tools,
    ...Object.assign(
      {},
      ...LINKS.map(({ key }) => optional(key, form.links[key], form.links[key] !== '')),
    ),
    ...optional('series', form.series, form.series !== ''),
    ...optional('startedAt', form.startedAt, form.startedAt !== ''),
    releasedAt: form.releasedAt === '' ? null : form.releasedAt,
    ...visuals,
  };
}

/** A text written in one language only: it cannot be published, and the form says so at once. */
export function missingLanguage({ fr, en }: Pair): 'fr' | 'en' | null {
  if (fr.trim() !== '' && en.trim() === '') return 'en';
  if (en.trim() !== '' && fr.trim() === '') return 'fr';
  return null;
}

/** A readable French slug from a title: « Mon Projet » → « mon-projet ». */
export function slugify(title: string): string {
  return title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
}

const LABELS: Readonly<Record<string, string>> = {
  slug: 'Adresse',
  title: 'Titre',
  summary: 'Résumé',
  context: 'Contexte',
  role: 'Rôle',
  mission: 'Mission',
  missionSteps: 'Étapes de la mission',
  technologies: 'Technos',
  software: 'Logiciels',
  websiteUrl: 'Site',
  videoUrl: 'Vidéo YouTube',
  googlePlayUrl: 'Google Play',
  series: 'Série',
  startedAt: 'Début',
  releasedAt: 'Fin',
  image: 'Rendu',
  cover: 'Couverture',
  presentation: 'Visuel de présentation',
  logo: 'Logo client',
  presentationCaption: 'Légende du visuel',
  focal: 'Point focal',
};

const CUSTOM: Readonly<Record<string, string>> = {
  'expected either a logo or a presentation visual':
    'Il faut un logo client, ou une couverture et un visuel de présentation.',
  'a cover goes with a presentation visual': 'La couverture va avec un visuel de présentation.',
  'a caption needs a presentation visual': 'Une légende demande un visuel de présentation.',
};

/** An issue the API reported, in the words of the form. */
export function describeIssue(issue: WorkIssue): { field: string; message: string } {
  const [key, ...rest] = issue.path.map(String);
  const language = rest.find((part) => part === 'fr' || part === 'en');
  const index = rest.find((part) => /^\d+$/.test(part));
  const field = [
    key
      ? (LABELS[key] ?? key)
      : issueField(issue) === 'visual'
        ? 'Visuel du projet'
        : 'Réalisation',
    index === undefined ? '' : ` ${Number(index) + 1}`,
    language ? ` (${language.toUpperCase()})` : '',
  ].join('');
  const message =
    issue.code === 'slug-taken'
      ? 'Une autre réalisation a déjà cette adresse.'
      : issue.code === 'missing-alt'
        ? 'Texte alternatif à écrire : ce que montre l’image.'
        : issue.code === 'reference'
          ? 'Un outil ou une image n’existe plus.'
          : issue.code === 'custom'
            ? (CUSTOM[issue.message] ?? issue.message)
            : issue.code === 'invalid_format'
              ? 'Format invalide.'
              : issue.code === 'too_big'
                ? 'Trop long.'
                : 'À remplir.';
  return { field, message };
}

const VISUAL_RULES = new Set(Object.keys(CUSTOM));

/**
 * The field an issue belongs to: its path's first key, or `visual` for the
 * rule between a project's logo and its own visuals, which the record carries
 * as a whole.
 */
export function issueField(issue: WorkIssue): string {
  const key = issue.path[0];
  if (key !== undefined) return String(key);
  return issue.code === 'custom' && VISUAL_RULES.has(issue.message) ? 'visual' : '';
}

/** Whether an issue concerns a field, so the field shows it. */
export function issuesAt(issues: readonly WorkIssue[], key: string): WorkIssue[] {
  return issues.filter((issue) => issue.path[0] === key);
}
