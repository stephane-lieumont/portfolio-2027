import type { LocalizedText } from '@portfolio/shared-types';

/**
 * The files the site ships from public/ that pages name by asset id. The
 * pages' copy itself comes from the API (`GET /api/pages`, content.mjs).
 */

/** An image shipped from public/, served from the site's own origin. */
export interface PublicImage {
  /** Root-relative; never under /medias, which is the bucket's. */
  readonly src: string;
  readonly alt: LocalizedText;
  readonly width: number;
  readonly height: number;
  /**
   * The widths of its WebP variants beside it (`<name>-<width>.webp`, apps/api
   * `media:public`), never above the source's own.
   */
  readonly variants: readonly number[];
}

/**
 * Assets referenced by id, as the API will. Until media are records, the ids
 * are fixed placeholders resolved here. The portrait ships from public/ until
 * the media pipeline (ADR-0012) takes it over.
 */
export const STATIC_ASSETS: Readonly<Record<string, PublicImage>> = {
  '6b7c2a0e-1f3d-4c5a-9e8b-2d4f6a8c0e11': {
    src: '/images/portrait-stephane-pensif.png',
    alt: {
      fr: 'Stéphane Lieumont, pensif, la main au menton',
      en: 'Stéphane Lieumont, thoughtful, his hand on his chin',
    },
    width: 500,
    height: 392,
    // The 2022 cut-out is 500px wide: no larger variant until a larger master.
    variants: [500],
  },
};

const CV_ID = '9a1e5d3c-7b2f-4e6a-8c0d-1f3b5d7e9a22';

/** Files that are not images, by the same placeholder ids. The CV ships from public/. */
export const STATIC_FILES: Readonly<Record<string, string>> = {
  [CV_ID]: '/cv-stephane-lieumont.pdf',
};
