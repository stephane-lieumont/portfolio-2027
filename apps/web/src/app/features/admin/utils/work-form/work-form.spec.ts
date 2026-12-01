import { describe, expect, it } from 'vitest';

import {
  describeIssue,
  documentOf,
  formOf,
  issueField,
  issuesAt,
  missingLanguage,
  slugify,
} from './work-form';

const PROJECT = {
  id: 'p1',
  slug: { fr: 'ledger', en: 'ledger' },
  title: { fr: 'Ledger', en: 'Ledger' },
  summary: { fr: 'Résumé', en: 'Summary' },
  context: { fr: 'Contexte', en: 'Context' },
  role: { fr: 'Lead', en: 'Lead' },
  missionSteps: [{ fr: 'Une étape', en: 'A step' }],
  technologies: ['t1', 't2'],
  websiteUrl: 'https://www.ledger.com/',
  releasedAt: null,
  logo: 'logo-id',
  logoTint: '#123456',
};

describe('formOf and documentOf', () => {
  it('give back the project they read, images and tint carried untouched', () => {
    expect(documentOf(formOf('dev', 'p1', PROJECT))).toEqual(PROJECT);
  });

  it('leave out the optional fields left empty, and mark a work still going on', () => {
    const form = formOf('dev', 'p1', PROJECT);
    const document = documentOf({
      ...form,
      texts: { ...form.texts, mission: { fr: '', en: '' } },
      links: { ...form.links, websiteUrl: '' },
      series: '',
      releasedAt: '',
    });
    expect(document).not.toHaveProperty('mission');
    expect(document).not.toHaveProperty('websiteUrl');
    expect(document).not.toHaveProperty('series');
    expect(document['releasedAt']).toBeNull();
  });

  it('keep a mission written in one language, so the form can say what is missing', () => {
    const form = formOf('dev', 'p1', PROJECT);
    const document = documentOf({
      ...form,
      texts: { ...form.texts, mission: { fr: 'Seule', en: '' } },
    });
    expect(document['mission']).toEqual({ fr: 'Seule', en: '' });
  });

  it('read a piece with its tools as software and its featured flag', () => {
    const piece = {
      id: 'a1',
      slug: { fr: 'gorgotte', en: 'gorgotte' },
      title: { fr: 'Gorgotte', en: 'Gorgotte' },
      image: 'render-id',
      software: ['t1'],
      releasedAt: '2015-03-01',
      featured: true,
      focal: { x: 0.4, y: 0.5 },
    };
    const form = formOf('cgi', 'a1', piece);
    expect(form.tools).toEqual(['t1']);
    expect(form.featured).toBe(true);
    expect(documentOf(form)).toEqual(piece);
  });

  it('save the chosen visual only, and keep the other slots for a change of mind', () => {
    const form = formOf('dev', 'p1', PROJECT);
    expect(form.visual).toBe('logo');
    const shown = {
      ...form,
      visual: 'cover' as const,
      images: { ...form.images, cover: 'cover-id', presentation: 'shot-id' },
      caption: { fr: 'Le produit', en: 'The product' },
    };
    const document = documentOf(shown);
    expect(document).not.toHaveProperty('logo');
    expect(document).toMatchObject({
      cover: 'cover-id',
      presentation: 'shot-id',
      presentationCaption: { fr: 'Le produit', en: 'The product' },
    });
    expect(documentOf({ ...shown, visual: 'logo' })).not.toHaveProperty('cover');
    expect(documentOf({ ...shown, visual: 'logo' })['logo']).toBe('logo-id');
  });

  it('read a piece with no focal point as centred, and leave it out', () => {
    const form = formOf('cgi', 'a1', { id: 'a1', focal: { x: 'left' } });
    expect(form.focal).toBeNull();
    expect(documentOf(form)).not.toHaveProperty('focal');
    expect(documentOf(form)).not.toHaveProperty('image');
  });

  it('start a new work from its id alone', () => {
    const form = formOf('dev', 'new', { id: 'new' });
    expect(form.texts['title']).toEqual({ fr: '', en: '' });
    expect(form.tools).toEqual([]);
    expect(documentOf(form)).toMatchObject({ id: 'new', missionSteps: [], technologies: [] });
  });
});

describe('missingLanguage', () => {
  it('names the language a text still needs, if any', () => {
    expect(missingLanguage({ fr: 'Titre', en: ' ' })).toBe('en');
    expect(missingLanguage({ fr: '', en: 'Title' })).toBe('fr');
    expect(missingLanguage({ fr: '', en: '' })).toBeNull();
    expect(missingLanguage({ fr: 'Titre', en: 'Title' })).toBeNull();
  });
});

describe('slugify', () => {
  it('turns a title into a page address', () => {
    expect(slugify('Écrire un « Hello World » !')).toBe('ecrire-un-hello-world');
    expect(slugify('  CIR — Scancir ')).toBe('cir-scancir');
  });
});

describe('describeIssue', () => {
  it('names the field, its position and its language in the form’s words', () => {
    expect(describeIssue({ path: ['title', 'en'], code: 'too_small', message: '' })).toEqual({
      field: 'Titre (EN)',
      message: 'À remplir.',
    });
    expect(
      describeIssue({ path: ['missionSteps', 1, 'fr'], code: 'too_big', message: '' }).field,
    ).toBe('Étapes de la mission 2 (FR)');
  });

  it('explains the visual rule, a taken address and a missing reference', () => {
    expect(
      describeIssue({
        path: [],
        code: 'custom',
        message: 'expected either a logo or a presentation visual',
      }).message,
    ).toMatch(/logo client, ou une couverture/);
    expect(
      describeIssue({
        path: [],
        code: 'custom',
        message: 'a cover goes with a presentation visual',
      }).field,
    ).toBe('Visuel du projet');
    expect(
      describeIssue({ path: ['cover', 'alt', 'en'], code: 'missing-alt', message: '' }),
    ).toEqual({
      field: 'Couverture (EN)',
      message: 'Texte alternatif à écrire : ce que montre l’image.',
    });
    expect(describeIssue({ path: ['slug'], code: 'slug-taken', message: 'x' }).message).toMatch(
      /déjà cette adresse/,
    );
    expect(describeIssue({ path: [], code: 'reference', message: 'x' }).message).toMatch(
      /n’existe plus/,
    );
    expect(
      describeIssue({ path: ['websiteUrl'], code: 'invalid_format', message: '' }).message,
    ).toBe('Format invalide.');
  });
});

describe('issueField', () => {
  it('reads the field from the path, the visual rule from its message', () => {
    expect(issueField({ path: ['logo', 'alt', 'fr'], code: 'missing-alt', message: '' })).toBe(
      'logo',
    );
    expect(
      issueField({ path: [], code: 'custom', message: 'a caption needs a presentation visual' }),
    ).toBe('visual');
    expect(issueField({ path: [], code: 'reference', message: 'no tool x' })).toBe('');
  });
});

describe('issuesAt', () => {
  it('keeps the issues of one field', () => {
    const issues = [
      { path: ['title', 'fr'], code: 'too_small', message: '' },
      { path: ['slug', 'fr'], code: 'too_small', message: '' },
    ];
    expect(issuesAt(issues, 'title')).toEqual([issues[0]]);
  });
});
