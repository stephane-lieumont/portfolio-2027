import type { ContactPage, SiteSettings, WorldKey, WorldPage } from '@portfolio/shared-types/world';

/**
 * The pages' content (spec 04 §3b): each world's top, the site settings and
 * the contact page, moved from the web app (world-content.ts) when the back
 * office came. The seed writes a page only while the database has none: from
 * then on it is the back office's.
 *
 * French copy approved with Stéphane on the « Bascule Dev / 3D » mockup,
 * 2026-11-14; the English written from it (ADR-0017).
 */

export const WORLD_PAGES: Readonly<Record<WorldKey, Omit<WorldPage, 'updatedAt'>>> = {
  dev: {
    world: 'dev',
    roleWord: { fr: 'LEAD TECH', en: 'LEAD TECH' },
    roleAccents: { fr: [2], en: [2] },
    eyebrowTools: ['angular', 'dotnet', 'typescript'],
    lede: {
      lead: { fr: 'Angular et .NET.', en: 'Angular and .NET.' },
      text: {
        fr: 'Une rigueur d’ingénieur, un œil de graphiste 3D.',
        en: 'An engineer’s rigour, a 3D artist’s eye.',
      },
    },
    scrub: {
      fr: 'J’arbitre les choix techniques, j’encadre et je challenge les équipes. Le code, je continue à l’écrire.',
      en: 'I make the technical calls, I mentor and challenge teams. And I still write code.',
    },
    facts: [
      {
        label: { fr: 'Rôle', en: 'Role' },
        value: {
          fr: 'Aujourd’hui — Lead Tech front & back, équipe de 5 à 8',
          en: 'Currently — front & back-end Lead Tech, team of five to eight',
        },
      },
      {
        label: { fr: 'Références', en: 'Clients' },
        value: {
          fr: 'Ledger, Linxea, immobilier.ch',
          en: 'Ledger, Linxea, immobilier.ch',
        },
      },
      {
        label: { fr: 'Aussi', en: 'Also' },
        value: { fr: 'React, AWS, Docker, CI/CD', en: 'React, AWS, Docker, CI/CD' },
      },
      {
        label: { fr: 'Avant', en: 'Before' },
        value: { fr: 'Quatorze ans dans l’aéronautique', en: 'Fourteen years in aerospace' },
      },
    ],
  },
  cgi: {
    world: 'cgi',
    roleWord: { fr: 'GRAPHISTE 3D', en: '3D ARTIST' },
    roleAccents: { fr: [10, 11], en: [0, 1] },
    eyebrowTools: ['3dsmax', 'vray', 'zbrush'],
    lede: {
      lead: { fr: 'Une pratique d’autodidacte.', en: 'A self-taught practice.' },
      text: {
        fr: 'Apprise seul, avant le code.',
        en: 'Learned alone, before code.',
      },
    },
    scrub: {
      fr: 'De la forme à la lumière, je construis l’image jusqu’au moindre reflet. Le détail, c’est là que tout se joue.',
      en: 'From form to light, I build the image down to the last reflection. Detail is where it is won or lost.',
    },
    facts: [
      {
        label: { fr: 'Modélisation', en: 'Modelling' },
        value: { fr: '3ds Max, ZBrush', en: '3ds Max, ZBrush' },
      },
      { label: { fr: 'Rendu', en: 'Rendering' }, value: { fr: 'V-Ray', en: 'V-Ray' } },
      {
        label: { fr: 'Texture', en: 'Texturing' },
        value: { fr: 'Substance Painter, Photoshop', en: 'Substance Painter, Photoshop' },
      },
      {
        label: { fr: 'Depuis', en: 'Since' },
        value: { fr: '2010, en autodidacte', en: '2010, self-taught' },
      },
      {
        label: { fr: 'Distinction', en: 'Recognition' },
        value: { fr: 'Escart Wild, primé par TDT3D en 2015', en: 'Escart Wild, TDT3D award, 2015' },
      },
    ],
  },
};
export const CONTACT_PAGE: Omit<ContactPage, 'updatedAt'> = {
  title: {
    fr: 'Un projet, une question ou juste un Hello World ?',
    en: 'A project, a question or just a Hello World?',
  },
  lede: {
    fr: 'Une idée à confronter, un retour d’expérience ou simplement l’envie d’échanger\u00a0: écrivez-moi ici ou sur LinkedIn.',
    en: 'An idea to challenge, lessons learned to share or just a chat: write to me here or on LinkedIn.',
  },
  portraitAssetId: '6b7c2a0e-1f3d-4c5a-9e8b-2d4f6a8c0e11',
  portraitCaption: { fr: 'Fontenilles, France', en: 'Fontenilles, France' },
};
export const SITE_SETTINGS: Omit<SiteSettings, 'updatedAt'> = {
  roleLine: { fr: 'Lead Tech & graphiste 3D', en: 'Lead Tech & 3D artist' },
  socials: [
    { kind: 'linkedin', url: 'https://www.linkedin.com/in/stephane-lieumont/' },
    { kind: 'github', url: 'https://github.com/stephane-lieumont' },
    { kind: 'artstation', url: 'https://www.artstation.com/s-lieumont' },
  ],
  cvAssetId: '9a1e5d3c-7b2f-4e6a-8c0d-1f3b5d7e9a22',
};
