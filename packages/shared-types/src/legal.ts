import { z } from 'zod';

import { localized } from '@portfolio/shared-types/localized';

/** A run of a paragraph: plain text, or a link (spec 04 §3c: no other markup). */
export type Inline =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'link'; readonly text: string; readonly href: string };

const LINK = /\[([^\]\n]+)\]\(([^)\s]+)\)/g;

/**
 * A paragraph read into text and links: `[texte](/chemin)` or
 * `[texte](https://…)`. Anything else stays text, brackets included.
 */
export function inlineRuns(paragraph: string): Inline[] {
  const runs: Inline[] = [];
  let last = 0;
  for (const match of paragraph.matchAll(LINK)) {
    const [whole, text = '', href = ''] = match;
    if (match.index > last) runs.push({ kind: 'text', text: paragraph.slice(last, match.index) });
    runs.push({ kind: 'link', text, href });
    last = match.index + whole.length;
  }
  if (last < paragraph.length) runs.push({ kind: 'text', text: paragraph.slice(last) });
  return runs;
}

/** A site path (`/contact`, never `//host` nor a backslash) or an https address. */
export function isAllowedHref(href: string): boolean {
  if (href.startsWith('/')) return !href.startsWith('//') && !href.includes('\\');
  return /^https:\/\/[^/\s]+/.test(href);
}

const paragraph = z
  .string()
  .trim()
  .min(1)
  .max(700)
  .refine(
    (text) => inlineRuns(text).every((run) => run.kind === 'text' || isAllowedHref(run.href)),
    'a link goes to /a-path or https://',
  );

export const legalSectionSchema = z.object({
  heading: localized(z.string().max(60)),
  paragraphs: z
    .array(z.object({ fr: paragraph, en: paragraph }))
    .min(1)
    .max(12),
  /** Set as a bulleted list, as the credits are. */
  list: z.boolean(),
});
export type LegalSection = z.infer<typeof legalSectionSchema>;

/** The legal notice (LCEN, GDPR), edited from the back office (spec 04 §3b). */
export const legalPageSchema = z.object({
  title: localized(z.string().max(60)),
  lede: localized(z.string().max(200)),
  sections: z.array(legalSectionSchema).min(2).max(16),
  updatedAt: z.iso.datetime(),
});
export type LegalPage = z.infer<typeof legalPageSchema>;
