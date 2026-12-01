/**
 * The upload rules the back office's browser code needs, kept free of Zod:
 * importing a value from a module that loads Zod ships it in the admin
 * bundle, where its eval probe breaks the site's CSP.
 */

/** A project's card ratio: the cover is cropped to it. */
export const COVER_RATIO = 4 / 3;

/**
 * What an upload may weigh (spec 04 §3c). The pixel count is checked before
 * anything is decoded: a small file can hold a huge image.
 */
export const UPLOAD_LIMITS = {
  rasterBytes: 15 * 1024 * 1024,
  svgBytes: 100 * 1024,
  pixels: 40_000_000,
} as const;
