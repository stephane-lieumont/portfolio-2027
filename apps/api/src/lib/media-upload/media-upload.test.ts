import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import sharp from 'sharp';

import { UploadError, cropRectangle, prepareImage, sanitizeSvg } from './media-upload.ts';

const refusalOf = async (run: () => unknown) => {
  try {
    await run();
  } catch (error) {
    return error instanceof UploadError ? error.refusal : 'other';
  }
  return null;
};

const svg = (markup: string) => sanitizeSvg(Buffer.from(markup)).body.toString();

describe('sanitizeSvg', () => {
  it('keeps references inside the file and drops those that leave it', () => {
    const kept = svg(
      '<svg viewBox="0 0 2 2"><defs><linearGradient id="g"/></defs><rect fill="url(#g)" width="2" height="2"/><use xlink:href="https://x.test/a.svg#b"/></svg>',
    );
    assert.match(kept, /fill="url\(#g\)"/);
    assert.doesNotMatch(kept, /x\.test/);
  });

  it('gives a viewBox to a file sized by width and height only', () => {
    const sized = sanitizeSvg(Buffer.from('<svg width="32px" height="16"><path d="M0 0"/></svg>'));
    assert.deepEqual([sized.width, sized.height], [32, 16]);
    assert.match(sized.body.toString(), /viewBox="0 0 32 16"/);
  });

  it('refuses what is not an SVG once cleaned, or has no size', async () => {
    assert.equal(await refusalOf(() => svg('<p>hello</p>')), 'unsafe-svg');
    assert.equal(await refusalOf(() => svg('<svg viewBox="0 0 0 4"/>')), 'svg-without-size');
    assert.equal(
      await refusalOf(() =>
        svg('<svg viewBox="0 0 1 1"><path style="fill:url(https://x.test)"/></svg>'),
      ),
      'unsafe-svg',
    );
  });
});

describe('cropRectangle', () => {
  it('holds the crop to 4:3 and inside the image', () => {
    assert.deepEqual(cropRectangle({ x: 0.9, y: 0.9, width: 0.5, height: 0.5 }, 1000, 1000), {
      left: 500,
      top: 625,
      width: 500,
      height: 375,
    });
    // Wider than the image is tall: the height bounds it.
    assert.deepEqual(cropRectangle({ x: 0, y: 0, width: 1, height: 1 }, 2000, 600), {
      left: 0,
      top: 0,
      width: 800,
      height: 600,
    });
  });
});

describe('prepareImage', () => {
  const transparent = () =>
    sharp({ create: { width: 300, height: 200, channels: 4, background: '#0000' } })
      .png()
      .toBuffer();

  it('keeps a transparent presentation visual or logo as PNG, without a tone for a logo', async () => {
    const presentation = await prepareImage(await transparent(), 'presentation');
    assert.equal(presentation.contentType, 'image/png');
    assert.match(presentation.averageColor ?? '', /^#[0-9a-f]{6}$/);
    const logo = await prepareImage(await transparent(), 'logo');
    assert.equal(logo.extension, 'png');
    assert.equal(logo.averageColor, null);
  });

  it('never widens an image past what its slot shows', async () => {
    const wide = await sharp({
      create: { width: 3000, height: 1000, channels: 3, background: '#808080' },
    })
      .webp()
      .toBuffer();
    const render = await prepareImage(wide, 'render');
    assert.deepEqual([render.width, render.height, render.extension], [2560, 853, 'jpg']);
  });

  it('refuses an SVG anywhere but a logo, and an SVG logo past its size', async () => {
    const tiny = Buffer.from('<svg viewBox="0 0 1 1"/>');
    assert.equal(await refusalOf(() => prepareImage(tiny, 'cover')), 'unsupported-type');
    const heavy = Buffer.from(`<svg viewBox="0 0 1 1"><desc>${'x'.repeat(110_000)}</desc></svg>`);
    assert.equal(await refusalOf(() => prepareImage(heavy, 'logo')), 'too-large');
  });

  it('refuses a GIF, whatever it says it is', async () => {
    const gif = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#000' } })
      .gif()
      .toBuffer();
    assert.equal(await refusalOf(() => prepareImage(gif, 'render')), 'unsupported-type');
  });
});
