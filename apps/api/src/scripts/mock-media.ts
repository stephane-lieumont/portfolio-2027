/**
 * Fills a local bucket with one demo image, so the site and the back office
 * show something in development where the real renders are not available.
 * Every bucket image the database names and the bucket lacks gets the
 * placeholder at its own size, with its WebP variants; real files are never
 * replaced. Run by `pnpm infra:up`; safe to run again.
 *
 *   pnpm --filter @portfolio/api media:mock
 */
import { Client as MinioClient } from 'minio';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';

import { loadConfig } from '../config.ts';
import { openDatabase } from '../db/open-database.ts';
import { mediaAssets } from '../db/schema.ts';
import { buildVariants } from '../lib/media-variants.ts';
import { minioStorage, publicReadPolicy } from '../plugins/storage.ts';

const PLACEHOLDER = resolve(import.meta.dirname, 'fixtures/placeholder.jpg');

/** A bucket SVG (an imported logo or mark) gets a plain frame of its size. */
const svgOf = (width: number, height: number) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" rx="${Math.min(width, height) / 8}" fill="#c9bcae"/></svg>`,
  );

async function main(): Promise<void> {
  const config = loadConfig();
  if (config.NODE_ENV === 'production') throw new Error('media:mock is for development only');
  const client = new MinioClient({
    endPoint: config.MINIO_ENDPOINT,
    port: config.MINIO_PORT,
    useSSL: config.MINIO_USE_SSL,
    accessKey: config.MINIO_ACCESS_KEY,
    secretKey: config.MINIO_SECRET_KEY,
  });
  const bucket = config.MINIO_BUCKET;
  if (!(await client.bucketExists(bucket))) await client.makeBucket(bucket);
  await client.setBucketPolicy(bucket, publicReadPolicy(bucket));
  const storage = minioStorage(client, bucket);

  const database = openDatabase(config.DATABASE_FILE);
  const assets = database.db.select().from(mediaAssets).all();
  database.close();
  const placeholder = await readFile(PLACEHOLDER);

  let written = 0;
  for (const asset of assets) {
    if (asset.storage !== 'bucket') continue;
    const exists = await client.statObject(bucket, asset.key).then(
      () => true,
      () => false,
    );
    if (exists) continue;
    const width = Math.round(asset.width);
    const height = Math.round(asset.height);
    if (asset.contentType === 'image/svg+xml') {
      await storage.put(asset.key, svgOf(width, height), asset.contentType);
    } else {
      const body = await sharp(placeholder)
        .resize(width, height, { fit: 'cover' })
        .toFormat(asset.contentType === 'image/png' ? 'png' : 'jpeg')
        .toBuffer();
      await storage.put(asset.key, body, asset.contentType);
      for (const variant of await buildVariants(asset.key, body)) {
        await storage.put(variant.key, variant.body, 'image/webp');
      }
    }
    written += 1;
  }
  console.log(
    assets.length === 0
      ? 'No image in the database yet: run `pnpm --filter @portfolio/api db:seed` first.'
      : `${written} demo image(s) written to ${bucket}; ${assets.length - written} left as they were.`,
  );
}

await main();
