import type { Crop } from '@portfolio/shared-types/admin';

interface Size {
  readonly width: number;
  readonly height: number;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

/** The image as the cropper lays it under its frame. */
export interface CropView {
  /** The image's displayed size, in screen pixels. */
  readonly width: number;
  readonly height: number;
  /** Where its corner sits in the frame. */
  readonly left: number;
  readonly top: number;
  /** The crop's centre in fractions of the image, held inside it. */
  readonly centre: Point;
  readonly frame: Size;
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/**
 * The image covering the frame at zoom 1, larger as it zooms, its centre
 * held so the frame never shows past an edge.
 */
export function viewOf(natural: Size, frame: Size, zoom: number, centre: Point): CropView {
  const scale = Math.max(frame.width / natural.width, frame.height / natural.height) * zoom;
  const width = natural.width * scale;
  const height = natural.height * scale;
  const halfX = frame.width / width / 2;
  const halfY = frame.height / height / 2;
  const held = { x: clamp(centre.x, halfX, 1 - halfX), y: clamp(centre.y, halfY, 1 - halfY) };
  return {
    width,
    height,
    left: frame.width / 2 - held.x * width,
    top: frame.height / 2 - held.y * height,
    centre: held,
    frame,
  };
}

const round = (value: number) => Math.round(value * 10_000) / 10_000;

/** What the frame shows, in fractions of the image: the crop the API cuts. */
export function cropOf(view: CropView): Crop {
  const width = round(Math.min(1, view.frame.width / view.width));
  const height = round(Math.min(1, view.frame.height / view.height));
  return {
    x: clamp(round(view.centre.x - width / 2), 0, 1 - width),
    y: clamp(round(view.centre.y - height / 2), 0, 1 - height),
    width,
    height,
  };
}
