import { describe, expect, it } from 'vitest';

import {
  blankFact,
  blankPoint,
  capitals,
  keyOf,
  listAt,
  pageTitle,
  pairAt,
  sectionTitle,
  setIn,
  valueAt,
} from './page-form';

describe('keyOf', () => {
  it('names the page each part belongs to', () => {
    expect(keyOf({ section: 'hero', world: 'dev' })).toBe('world-dev');
    expect(keyOf({ section: 'intro', world: 'cgi' })).toBe('world-cgi');
    expect(keyOf({ section: 'stack', world: 'cgi' })).toBe('stack-cgi');
    expect(keyOf({ section: 'stack', world: 'dev' })).toBe('stack-dev');
    expect(keyOf({ section: 'brand', world: 'cgi' })).toBe('settings');
    expect(keyOf({ section: 'contact', world: 'dev' })).toBe('contact');
  });
});

describe('titles', () => {
  it('use the prototype’s words', () => {
    expect(sectionTitle({ section: 'hero', world: 'cgi' })).toEqual({
      title: 'En-tête de la page · Graphisme 3D',
      tab: 'En-tête',
    });
    expect(sectionTitle({ section: 'intro', world: 'dev' }).tab).toBe('Présentation');
    expect(sectionTitle({ section: 'stack', world: 'dev' }).tab).toBe('Stack');
    expect(sectionTitle({ section: 'brand', world: 'dev' }).title).toBe('Ligne du header');
    expect(sectionTitle({ section: 'contact', world: 'dev' }).title).toBe('Page contact');
    expect(
      (['world-dev', 'world-cgi', 'stack-dev', 'stack-cgi', 'settings', 'contact'] as const).map(
        pageTitle,
      ),
    ).toHaveLength(6);
    expect(pageTitle('stack-cgi')).toBe('Stack · Graphisme 3D');
  });
});

describe('reading and writing a page document', () => {
  const doc = { lede: { lead: { fr: 'Angular', en: 'Angular' } }, facts: [blankFact()] };

  it('reads values, pairs and lists at a path, empty where nothing is', () => {
    expect(valueAt(doc, ['lede', 'lead', 'fr'])).toBe('Angular');
    expect(pairAt(doc, ['lede', 'lead'])).toEqual({ fr: 'Angular', en: 'Angular' });
    expect(pairAt(doc, ['scrub'])).toEqual({ fr: '', en: '' });
    expect(listAt(doc, ['facts'])).toHaveLength(1);
    expect(listAt(doc, ['entries'])).toEqual([]);
    expect(valueAt('text', ['x'])).toBeUndefined();
  });

  it('replaces one value and shares the rest', () => {
    const next = setIn(doc, ['facts', 0, 'label', 'fr'], 'Rôle');
    expect(valueAt(next, ['facts', 0, 'label', 'fr'])).toBe('Rôle');
    expect(valueAt(doc, ['facts', 0, 'label', 'fr'])).toBe('');
    expect(valueAt(next, ['lede'])).toBe(doc.lede);
    expect(setIn(undefined, ['entries', 0], 'x')).toEqual({ entries: ['x'] });
  });

  it('sets a role word in capitals and starts blank items', () => {
    expect(capitals('lead tech')).toBe('LEAD TECH');
    expect(blankPoint().strongLine).toEqual({ fr: '', en: '' });
  });
});
