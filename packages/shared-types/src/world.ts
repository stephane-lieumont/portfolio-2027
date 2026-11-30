import { z } from 'zod';

import { LOCALES, localized } from '@portfolio/shared-types/localized';
import { toolSlugSchema } from '@portfolio/shared-types/tool';

/**
 * Editorial content of the two worlds and the contact page — see spec 03,
 * « World content ». Everything here is administrable; anything that is
 * presentation (the name, the switch labels, the cloud glyph, colours, section
 * headings, form labels) stays in the app and out of these schemas.
 *
 * Every text field is plain text, never markup, written in each of the site's
 * languages (ADR-0017) and held to the same rule in each. Order is array
 * order: facts, tools and points have no date to sort on, and their order is
 * the argument.
 */

export const worldKeySchema = z.enum(['dev', 'cgi']);
export type WorldKey = z.infer<typeof worldKeySchema>;

const text = (min: number, max: number) => z.string().trim().min(min).max(max);

const uniqueBy =
  <T>(key: (item: T) => string) =>
  (items: readonly T[]) =>
    new Set(items.map(key)).size === items.length;

/** Unique in every language: two facts may not share a label in either tree. */
const uniqueInEachLocale =
  <T>(key: (item: T) => { readonly fr: string; readonly en: string }) =>
  (items: readonly T[]) =>
    LOCALES.every((locale) => uniqueBy((item: T) => key(item)[locale])(items));

export const factSchema = z.object({
  label: localized(text(1, 24)),
  value: localized(text(1, 80)),
});
export type Fact = z.infer<typeof factSchema>;

export const ledeSchema = z.object({
  /** Set in bold before the rest of the line. */
  lead: localized(text(1, 80)),
  text: localized(text(1, 200)),
});
export type Lede = z.infer<typeof ledeSchema>;

const worldPageFields = {
  /**
   * The word that flips under the name, set in capitals — « LEAD TECH »,
   * « GRAPHISTE 3D ». Short, because it is set at display size on one line.
   */
  roleWord: localized(
    z
      .string()
      .trim()
      .min(2)
      .max(16)
      .regex(
        /^[A-ZÀ-ÖØ-ÝŒŸ0-9]+( [A-ZÀ-ÖØ-ÝŒŸ0-9]+)*$/,
        'expected capitals or digits, single spaces between words',
      ),
  ),
  /**
   * The letters of the role word set in the italic accent, by position, in
   * each language: the A of LEAD (spec 04 §3b).
   */
  roleAccents: z.object({
    fr: z.array(z.int().min(0).max(15)).max(4),
    en: z.array(z.int().min(0).max(15)).max(4),
  }),
  lede: ledeSchema,
  /** The large sentence coloured word by word on scroll. */
  scrub: localized(text(20, 220).refine((s) => s.split(/\s+/).length <= 35, 'at most 35 words')),
  facts: z
    .array(factSchema)
    .min(3)
    .max(6)
    .refine(
      uniqueInEachLocale((f: Fact) => f.label),
      'fact labels must be unique',
    ),
  updatedAt: z.iso.datetime(),
};

/** One record per world. Its eyebrow names tools by slug (spec 04 §2). */
export const worldPageSchema = z.object({
  world: worldKeySchema,
  eyebrowTools: z
    .array(toolSlugSchema)
    .min(1)
    .max(4)
    .refine(uniqueBy(String), 'each tool appears once'),
  ...worldPageFields,
});
export type WorldPage = z.infer<typeof worldPageSchema>;

export const contactPageSchema = z.object({
  title: localized(text(1, 120)),
  lede: localized(text(1, 280)),
  /** A cut-out with a transparent background: it stands on the diagonal plate. */
  portraitAssetId: z.uuid(),
  portraitCaption: localized(text(1, 60)),
  updatedAt: z.iso.datetime(),
});
export type ContactPage = z.infer<typeof contactPageSchema>;

/**
 * No `email` kind on purpose: the address is never published in the HTML, so
 * harvesters cannot collect it. Visitors write through the contact form, which
 * the API relays (ADR-0007).
 */
export const socialKindSchema = z.enum(['linkedin', 'github', 'artstation']);
export type SocialKind = z.infer<typeof socialKindSchema>;

/** The accessible name is derived from `kind`, so the link must really go there. */
const SOCIAL_HOSTS: Readonly<Record<SocialKind, readonly string[]>> = {
  linkedin: ['www.linkedin.com', 'linkedin.com'],
  github: ['github.com'],
  artstation: ['www.artstation.com', 'artstation.com'],
};

// A regex rather than `new URL()`: this package compiles without DOM or Node
// types. It also rejects `https:host` without slashes, which z.url accepts.
const hostOf = (url: string): string | undefined =>
  /^https:\/\/([^/?#:]+)/i.exec(url)?.[1]?.toLowerCase();

export const socialLinkSchema = z
  .object({
    kind: socialKindSchema,
    url: z.url({ protocol: /^https$/ }),
  })
  .refine((s) => SOCIAL_HOSTS[s.kind].includes(hostOf(s.url) ?? ''), {
    message: 'the url does not belong to that network',
    path: ['url'],
  });
export type SocialLink = z.infer<typeof socialLinkSchema>;

export const siteSettingsSchema = z.object({
  /** The header's line on every page, « Lead Tech & graphiste 3D »; also in every title (spec 04 §3b). */
  roleLine: localized(text(3, 32)),
  socials: z
    .array(socialLinkSchema)
    .max(socialKindSchema.options.length)
    .refine(
      uniqueBy((s: { kind: string }) => s.kind),
      'each network appears once',
    ),
  /** The CV is a file, not a network. */
  cvAssetId: z.uuid(),
  updatedAt: z.iso.datetime(),
});
export type SiteSettings = z.infer<typeof siteSettingsSchema>;
