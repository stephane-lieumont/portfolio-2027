import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import { Client as MinioClient } from 'minio';

/**
 * The bucket's prefixes visitors never read (spec 04 §3c): a draft's uploads
 * until they are published, and the originals kept to crop again.
 */
export const PRIVATE_PREFIXES = ['pending/', 'originals/'] as const;

export interface Storage {
  readonly bucket: string;
  ready(): Promise<boolean>;
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  copy(from: string, to: string): Promise<void>;
  remove(keys: readonly string[]): Promise<void>;
}

declare module 'fastify' {
  interface FastifyInstance {
    storage: Storage;
  }
}

/**
 * Readable by anyone, writable by nobody but the API (CLAUDE.md), the private
 * prefixes excepted: an explicit Deny wins over the Allow. Production sets the
 * same policy from Infra_vps-ovh `portfolio-2027/minio-setup.sh`: change both.
 */
export function publicReadPolicy(bucket: string): string {
  return JSON.stringify({
    Version: '2012-10-17',
    Statement: [
      {
        Effect: 'Allow',
        Principal: { AWS: ['*'] },
        Action: ['s3:GetObject'],
        Resource: [`arn:aws:s3:::${bucket}/*`],
      },
      {
        Effect: 'Deny',
        Principal: { AWS: ['*'] },
        Action: ['s3:GetObject'],
        Resource: PRIVATE_PREFIXES.map((prefix) => `arn:aws:s3:::${bucket}/${prefix}*`),
      },
    ],
  });
}

const PUBLIC_CACHE = 'public, max-age=31536000, immutable';

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};

export function minioStorage(client: MinioClient, bucket: string): Storage {
  return {
    bucket,
    ready: () => client.bucketExists(bucket),
    async put(key, body, contentType) {
      const isPrivate = PRIVATE_PREFIXES.some((prefix) => key.startsWith(prefix));
      await client.putObject(bucket, key, body, body.length, {
        'Content-Type': contentType,
        'Cache-Control': isPrivate ? 'private, no-store' : PUBLIC_CACHE,
      });
    },
    async get(key) {
      const chunks: Buffer[] = [];
      for await (const chunk of await client.getObject(bucket, key)) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      return Buffer.concat(chunks);
    },
    // Written again rather than copied server-side, so a public copy of a
    // pending file takes the public cache rule.
    async copy(from, to) {
      const extension = to.slice(to.lastIndexOf('.') + 1);
      await this.put(to, await this.get(from), CONTENT_TYPES[extension] ?? 'image/jpeg');
    },
    async remove(keys) {
      if (keys.length > 0) await client.removeObjects(bucket, [...keys]);
    },
  };
}

async function storagePlugin(app: FastifyInstance): Promise<void> {
  const { config } = app;

  const client = new MinioClient({
    endPoint: config.MINIO_ENDPOINT,
    port: config.MINIO_PORT,
    useSSL: config.MINIO_USE_SSL,
    accessKey: config.MINIO_ACCESS_KEY,
    secretKey: config.MINIO_SECRET_KEY,
  });

  // The API's MinIO user reads and writes objects, nothing more: the bucket
  // and its policy are set up beside it (Infra_vps-ovh `minio-setup.sh` in
  // production, `media:mock` on `pnpm infra:up` locally).
  const bucket = config.MINIO_BUCKET;
  if (!(await client.bucketExists(bucket))) {
    throw new Error(`bucket ${bucket} missing: set MinIO up first (pnpm infra:up locally)`);
  }

  app.decorate('storage', minioStorage(client, bucket));
}

export default fp(storagePlugin, { name: 'storage', dependencies: ['config'] });
