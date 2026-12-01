import type { LegalPage } from '@portfolio/shared-types/legal';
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

/**
 * The legal notice, moved from the web app's template (Stéphane's facts of
 * 2026-11-15, the English from its xlf). A link is `[texte](/chemin)` or
 * `[texte](https://…)`; French paths, which each tree localises.
 */
export const LEGAL_PAGE: Omit<LegalPage, 'updatedAt'> = {
  title: { fr: 'Mentions légales', en: 'Legal notice' },
  lede: {
    fr: 'Qui publie ce site, qui l’héberge, et ce qu’il fait de vos données.',
    en: 'Who publishes this site, who hosts it, and what it does with your data.',
  },
  sections: [
    {
      heading: { fr: 'Éditeur', en: 'Publisher' },
      list: false,
      paragraphs: [
        {
          fr: 'Ce site est édité par Stéphane Lieumont, particulier, à titre personnel et sans aucune activité commerciale.',
          en: 'This site is published by Stéphane Lieumont, a private individual, on a personal basis and without any commercial activity.',
        },
        {
          fr: 'Directeur de la publication : Stéphane Lieumont.',
          en: 'Publication director: Stéphane Lieumont.',
        },
        {
          fr: 'Éditeur non professionnel, il ne publie ni son adresse postale ni son numéro de téléphone, comme le permet l’article 6, III, 2 de la loi n° 2004-575 du 21 juin 2004 pour la confiance dans l’économie numérique : son hébergeur les détient.',
          en: 'As a non-professional publisher, he does not publish his postal address or phone number, as article 6, III, 2 of French law no. 2004-575 of 21 June 2004 on confidence in the digital economy allows: his host holds them.',
        },
        {
          fr: 'Pour le joindre : [le formulaire de contact](/contact).',
          en: 'To reach him: [the contact form](/contact).',
        },
      ],
    },
    {
      heading: { fr: 'Hébergement', en: 'Hosting' },
      list: false,
      paragraphs: [
        {
          fr: 'Le site est hébergé par OVH SAS, 2 rue Kellermann, 59100 Roubaix, France. Téléphone : 1007.',
          en: 'The site is hosted by OVH SAS, 2 rue Kellermann, 59100 Roubaix, France. Phone: 1007 (from France).',
        },
      ],
    },
    {
      heading: { fr: 'Propriété intellectuelle', en: 'Intellectual property' },
      list: false,
      paragraphs: [
        {
          fr: 'Les textes, les rendus 3D et les visuels de ce site sont l’œuvre de Stéphane Lieumont. Toute réutilisation, même partielle, demande son autorisation préalable.',
          en: 'The texts, 3D renders and visuals on this site are the work of Stéphane Lieumont. Any reuse, even in part, requires his prior permission.',
        },
        {
          fr: 'Les noms et logos des clients appartiennent à leurs titulaires respectifs. Ils figurent ici pour illustrer les missions auxquelles il a participé.',
          en: 'Client names and logos belong to their respective owners. They appear here to illustrate the missions he worked on.',
        },
      ],
    },
    {
      heading: { fr: 'Données personnelles', en: 'Personal data' },
      list: false,
      paragraphs: [
        {
          fr: 'Le formulaire de contact recueille votre nom, votre adresse email et votre message, dans le seul but de répondre à votre demande. Ce traitement repose sur l’intérêt légitime à répondre aux demandes reçues (article 6.1.f du RGPD).',
          en: 'The contact form collects your name, email address and message, solely to answer your request. This processing rests on the legitimate interest in answering the requests received (GDPR, article 6(1)(f)).',
        },
        {
          fr: 'Les messages sont reçus dans la boîte mail de Stéphane Lieumont (Gmail) et conservés trois ans au plus. Il est le responsable de ce traitement.',
          en: 'Messages are received in Stéphane Lieumont’s mailbox (Gmail) and kept for three years at most. He is the controller of this processing.',
        },
        {
          fr: 'Le serveur tient des journaux d’accès techniques (adresse IP, page demandée, date), conservés douze mois au plus pour sa sécurité.',
          en: 'The server keeps technical access logs (IP address, page requested, date) for twelve months at most, for its security.',
        },
      ],
    },
    {
      heading: { fr: 'Protection contre le spam', en: 'Spam protection' },
      list: false,
      paragraphs: [
        {
          fr: 'Le formulaire est protégé par Cloudflare Turnstile, qui analyse des données techniques transmises par votre navigateur pour distinguer un humain d’un robot. Son script ne se charge que sur la page de contact. Cloudflare décrit ce traitement dans [l’avenant de confidentialité de Turnstile](https://www.cloudflare.com/turnstile-privacy-policy/).',
          en: 'The form is protected by Cloudflare Turnstile, which analyses technical data sent by your browser to tell a human from a bot. Its script only loads on the contact page. Cloudflare describes this processing in its [Turnstile privacy addendum](https://www.cloudflare.com/turnstile-privacy-policy/).',
        },
      ],
    },
    {
      heading: { fr: 'Cookies', en: 'Cookies' },
      list: false,
      paragraphs: [
        {
          fr: 'Le site ne dépose qu’un cookie, lang, quand vous changez de langue avec le sélecteur : il retient ce choix pendant un an et ne contient rien d’autre. Strictement fonctionnel, il ne demande pas de consentement.',
          en: 'The site sets a single cookie, lang, when you change language with the switcher: it remembers that choice for a year and holds nothing else. Being strictly functional, it needs no consent.',
        },
        {
          fr: 'Le même geste garde votre position de lecture dans le stockage de session du navigateur, le temps d’afficher la page traduite.',
          en: 'The same click keeps your reading position in the browser’s session storage, just long enough to open the translated page.',
        },
        {
          fr: 'Aucune mesure d’audience à ce jour.',
          en: 'No audience measurement to date.',
        },
      ],
    },
    {
      heading: { fr: 'Vos droits', en: 'Your rights' },
      list: false,
      paragraphs: [
        {
          fr: 'Vous pouvez accéder à vos données, les faire rectifier ou effacer en écrivant via le [formulaire de contact](/contact). Vous pouvez aussi adresser une réclamation à la CNIL, sur [cnil.fr](https://www.cnil.fr/).',
          en: 'You can access your data, or have it corrected or erased, by writing through the [contact form](/contact). You can also lodge a complaint with the CNIL, the French data protection authority, at [cnil.fr](https://www.cnil.fr/).',
        },
      ],
    },
    {
      heading: { fr: 'Crédits', en: 'Credits' },
      list: true,
      paragraphs: [
        {
          fr: 'Instrument Sans, de The Instrument Sans Project Authors, sous licence SIL Open Font License 1.1.',
          en: 'Instrument Sans, by The Instrument Sans Project Authors, under the SIL Open Font License 1.1.',
        },
        {
          fr: 'Instrument Serif, de The Instrument Serif Project Authors, sous licence SIL Open Font License 1.1.',
          en: 'Instrument Serif, by The Instrument Serif Project Authors, under the SIL Open Font License 1.1.',
        },
        {
          fr: 'JetBrains Mono, de The JetBrains Mono Project Authors, sous licence SIL Open Font License 1.1.',
          en: 'JetBrains Mono, by The JetBrains Mono Project Authors, under the SIL Open Font License 1.1.',
        },
        {
          fr: 'Icônes des réseaux et des outils : Simple Icons, sous licence CC0 1.0.',
          en: 'Network and tool icons: Simple Icons, under CC0 1.0.',
        },
        {
          fr: 'Icône de Segment : gilbarbara/logos, sous licence CC0 1.0.',
          en: 'Segment icon: gilbarbara/logos, under CC0 1.0.',
        },
        {
          fr: 'Icônes génériques (CI/CD, tests unitaires) : Lucide, sous licence ISC.',
          en: 'Generic icons (CI/CD, unit tests): Lucide, under the ISC licence.',
        },
        {
          fr: 'Logos de V-Ray, ZBrush, Substance Painter et Illustrator : ceux de leurs éditeurs, pour désigner les outils.',
          en: 'V-Ray, ZBrush, Substance Painter and Illustrator logos: their publishers’ own, to name the tools.',
        },
        {
          fr: 'Les marques citées restent la propriété de leurs titulaires.',
          en: 'The trademarks named remain the property of their owners.',
        },
      ],
    },
  ],
};
