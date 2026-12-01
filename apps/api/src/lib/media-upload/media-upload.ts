import {
  COVER_RATIO,
  type Crop,
  UPLOAD_LIMITS,
  type UploadPurpose,
  type UploadRefusal,
} from '@portfolio/shared-types/admin';
import createDOMPurify from 'dompurify';
import { JSDOM } from 'jsdom';
import sharp from 'sharp';

export class UploadError extends Error {
  readonly refusal: UploadRefusal;

  constructor(refusal: UploadRefusal) {
    super(refusal);
    this.refusal = refusal;
  }
}

export interface PreparedImage {
  readonly body: Buffer;
  readonly extension: 'jpg' | 'png' | 'svg';
  readonly contentType: 'image/jpeg' | 'image/png' | 'image/svg+xml';
  readonly width: number;
  readonly height: number;
  readonly averageColor: string | null;
}

const RASTER_FORMATS = new Set(['jpeg', 'png', 'webp']);
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/** The widest each slot keeps: past it, no screen the site serves shows more. */
const MAX_WIDTH: Readonly<Record<UploadPurpose, number>> = {
  cover: 1920,
  presentation: 2560,
  render: 2560,
  logo: 1200,
};

const looksLikeSvg = (body: Buffer) => /^\s*</.test(body.subarray(0, 512).toString('utf8'));

const { window } = new JSDOM('');
const purify = createDOMPurify(window);
// Only references inside the file itself: an SVG never fetches anything.
purify.addHook('uponSanitizeAttribute', (_node, data) => {
  if (/^(?:xlink:)?href$/i.test(data.attrName) && !data.attrValue.trim().startsWith('#')) {
    data.keepAttr = false;
  }
});

/** A url() that leaves the file, or an import, in what styling DOMPurify keeps. */
const EXTERNAL_STYLE = /@import|url\(\s*['"]?\s*(?!#)/i;

function svgSize(root: Element): { width: number; height: number } | null {
  const box = (root.getAttribute('viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (box.length === 4 && box.every(Number.isFinite) && box[2] > 0 && box[3] > 0) {
    return { width: box[2], height: box[3] };
  }
  const length = (name: string) => Number.parseFloat(root.getAttribute(name) ?? '');
  const width = length('width');
  const height = length('height');
  if (!(width > 0 && height > 0)) return null;
  // Masks and plates scale the mark: it needs a viewBox to scale by.
  root.setAttribute('viewBox', `0 0 ${width} ${height}`);
  return { width, height };
}

/**
 * An uploaded SVG, kept only as far as it draws (spec 04 §3c): no script, no
 * event handler, no foreign content, nothing fetched from elsewhere. What is
 * left is parsed again as XML and must still be an SVG with a size.
 */
export function sanitizeSvg(body: Buffer): PreparedImage {
  if (body.length > UPLOAD_LIMITS.svgBytes) throw new UploadError('too-large');
  const clean = purify.sanitize(body.toString('utf8'), {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['a', 'foreignObject', 'image', 'animate', 'set'],
  });
  if (EXTERNAL_STYLE.test(clean)) throw new UploadError('unsafe-svg');

  let markup = clean.trim();
  if (!/^<svg[\s>]/.test(markup)) throw new UploadError('unsafe-svg');
  if (!/^<svg[^>]*\sxmlns=/.test(markup))
    markup = markup.replace('<svg', `<svg xmlns="${SVG_NAMESPACE}"`);
  if (/\sxlink:/.test(markup) && !/xmlns:xlink=/.test(markup)) {
    markup = markup.replace('<svg', '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
  }
  const document = new window.DOMParser().parseFromString(markup, 'image/svg+xml');
  const root = document.documentElement;
  if (root.namespaceURI !== SVG_NAMESPACE || root.localName !== 'svg') {
    throw new UploadError('unsafe-svg');
  }
  const size = svgSize(root);
  if (!size) throw new UploadError('svg-without-size');
  const svg = Buffer.from(new window.XMLSerializer().serializeToString(document), 'utf8');
  return { body: svg, extension: 'svg', contentType: 'image/svg+xml', ...size, averageColor: null };
}

async function averageColorOf(image: Buffer): Promise<string> {
  const pixel = await sharp(image).resize(1, 1, { fit: 'fill' }).removeAlpha().raw().toBuffer();
  return `#${[...pixel.subarray(0, 3)].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The crop's rectangle in pixels, held to 4:3 whatever rounding the browser
 * did, and inside the image.
 */
export function cropRectangle(
  crop: Crop,
  width: number,
  height: number,
): { left: number; top: number; width: number; height: number } {
  let w = Math.max(1, Math.round(crop.width * width));
  let h = Math.round(w / COVER_RATIO);
  if (h > height) {
    h = height;
    w = Math.round(h * COVER_RATIO);
  }
  w = Math.min(w, width);
  const left = Math.min(Math.max(0, Math.round(crop.x * width)), width - w);
  const top = Math.min(Math.max(0, Math.round(crop.y * height)), height - h);
  return { left, top, width: w, height: h };
}

/** What sharp reads of a raster's header, before decoding a single pixel. */
export async function rasterInfo(body: Buffer) {
  let metadata: sharp.Metadata;
  try {
    metadata = await sharp(body).metadata();
  } catch {
    throw new UploadError('unsupported-type');
  }
  if (!metadata.format || !RASTER_FORMATS.has(metadata.format)) {
    throw new UploadError('unsupported-type');
  }
  const { width = 0, height = 0 } = metadata.autoOrient;
  if (width * height > UPLOAD_LIMITS.pixels) throw new UploadError('too-many-pixels');
  return { format: metadata.format, width, height, hasAlpha: metadata.hasAlpha === true };
}

/**
 * An uploaded file made ready for its slot: its real type read from its
 * bytes, never from what the browser said; turned upright and re-encoded,
 * which drops its metadata (a photo's location among them); cropped to 4:3
 * for a cover; never wider than the slot shows.
 */
export async function prepareImage(
  body: Buffer,
  purpose: UploadPurpose,
  crop?: Crop,
): Promise<PreparedImage> {
  if (looksLikeSvg(body)) {
    if (purpose !== 'logo') throw new UploadError('unsupported-type');
    return sanitizeSvg(body);
  }
  const info = await rasterInfo(body);
  if (purpose === 'logo' && info.format !== 'png') throw new UploadError('unsupported-type');
  if (purpose === 'cover' && !crop) throw new UploadError('crop-required');

  let pipeline = sharp(body, { limitInputPixels: UPLOAD_LIMITS.pixels }).rotate();
  if (purpose === 'cover' && crop) {
    pipeline = sharp(
      await pipeline.extract(cropRectangle(crop, info.width, info.height)).toBuffer(),
    );
  }
  pipeline = pipeline.resize({ width: MAX_WIDTH[purpose], withoutEnlargement: true });
  const png = purpose === 'logo' || (purpose === 'presentation' && info.hasAlpha);
  const { data, info: written } = await (
    png
      ? pipeline.png()
      : pipeline.flatten({ background: '#ffffff' }).jpeg({ quality: 86, mozjpeg: true })
  ).toBuffer({ resolveWithObject: true });
  return {
    body: data,
    extension: png ? 'png' : 'jpg',
    contentType: png ? 'image/png' : 'image/jpeg',
    width: written.width,
    height: written.height,
    averageColor: purpose === 'logo' ? null : await averageColorOf(data),
  };
}
