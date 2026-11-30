import { z } from 'zod';

import { inlineRuns, isAllowedHref } from '@portfolio/shared-types/legal-text';
import { localized } from '@portfolio/shared-types/localized';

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
