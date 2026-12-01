import type { PageKey } from '@portfolio/shared-types/admin';
import type { WorldKey } from '@portfolio/shared-types';

import type { Pair } from '@features/admin/utils/work-form/work-form';

/** A part of a page edit mode puts a pencil on, as in the prototype. */
export type Section = 'hero' | 'intro' | 'stack' | 'brand' | 'contact' | 'legal';

export interface PageTarget {
  readonly section: Section;
  readonly world: WorldKey;
}

export function keyOf({ section, world }: PageTarget): PageKey {
  if (section === 'stack') return world === 'cgi' ? 'stack-cgi' : 'stack-dev';
  if (section === 'brand') return 'settings';
  if (section === 'contact') return 'contact';
  if (section === 'legal') return 'legal';
  return world === 'cgi' ? 'world-cgi' : 'world-dev';
}

const WORLD_NAMES: Readonly<Record<WorldKey, string>> = {
  dev: 'Développement',
  cgi: 'Graphisme 3D',
};

/** The drawer's title and its first tab, the prototype's words. */
export function sectionTitle({ section, world }: PageTarget): { title: string; tab: string } {
  switch (section) {
    case 'hero':
      return { title: `En-tête de la page · ${WORLD_NAMES[world]}`, tab: 'En-tête' };
    case 'intro':
      return {
        title: `Présentation et chiffres clés · ${WORLD_NAMES[world]}`,
        tab: 'Présentation',
      };
    case 'stack':
      return { title: `Stack et maîtrise · ${WORLD_NAMES[world]}`, tab: 'Stack' };
    case 'brand':
      return { title: 'Ligne du header', tab: 'Header' };
    case 'contact':
      return { title: 'Page contact', tab: 'Contact' };
    case 'legal':
      return { title: 'Mentions légales', tab: 'Mentions' };
  }
}

/** A page's name in « Publier le site ». */
export function pageTitle(key: PageKey): string {
  switch (key) {
    case 'world-dev':
      return 'En-tête et présentation · Développement';
    case 'world-cgi':
      return 'En-tête et présentation · Graphisme 3D';
    case 'stack-dev':
      return 'Stack · Développement';
    case 'stack-cgi':
      return 'Stack · Graphisme 3D';
    case 'settings':
      return 'Ligne du header';
    case 'contact':
      return 'Page contact';
    case 'legal':
      return 'Mentions légales';
  }
}

export type Doc = Readonly<Record<string, unknown>>;

const record = (value: unknown): Doc =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};

/** The value at a path of a page document, or undefined. */
export function valueAt(doc: unknown, path: readonly (string | number)[]): unknown {
  let value = doc;
  for (const key of path) {
    if (typeof value !== 'object' || value === null) return undefined;
    value = Reflect.get(value, key);
  }
  return value;
}

export function pairAt(doc: unknown, path: readonly (string | number)[]): Pair {
  const value = record(valueAt(doc, path));
  return {
    fr: typeof value['fr'] === 'string' ? value['fr'] : '',
    en: typeof value['en'] === 'string' ? value['en'] : '',
  };
}

export function listAt(doc: unknown, path: readonly (string | number)[]): unknown[] {
  const value = valueAt(doc, path);
  return Array.isArray(value) ? value : [];
}

/** The document with one value replaced, everything else shared. */
export function setIn(doc: unknown, path: readonly (string | number)[], value: unknown): unknown {
  const [key, ...rest] = path;
  if (key === undefined) return value;
  if (typeof key === 'number') {
    const list = Array.isArray(doc) ? [...doc] : [];
    list[key] = setIn(list[key], rest, value);
    return list;
  }
  return { ...record(doc), [key]: setIn(record(doc)[key], rest, value) };
}

/** A role word set in capitals as it is typed, as the schema wants it. */
export const capitals = (text: string): string => text.toLocaleUpperCase('fr');

export const blankSection = () => ({
  heading: { fr: '', en: '' },
  paragraphs: [{ fr: '', en: '' }],
  list: false,
});
export const blankParagraph = () => ({ fr: '', en: '' });

export const blankFact = () => ({ label: { fr: '', en: '' }, value: { fr: '', en: '' } });
export const blankPoint = () => ({
  strongLine: { fr: '', en: '' },
  secondLine: { fr: '', en: '' },
});
