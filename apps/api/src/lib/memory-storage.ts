import type { Storage } from '../plugins/storage.ts';

/** The bucket as the tests see it: a map of keys to files and their types. */
export function memoryStorage(): Storage & {
  readonly objects: Map<string, { body: Buffer; contentType: string }>;
} {
  const objects = new Map<string, { body: Buffer; contentType: string }>();
  const get = (key: string) => {
    const object = objects.get(key);
    if (!object) throw new Error(`no object ${key}`);
    return object;
  };
  return {
    bucket: 'memory',
    objects,
    ready: async () => true,
    put: async (key, body, contentType) => void objects.set(key, { body, contentType }),
    get: async (key) => get(key).body,
    copy: async (from, to) => void objects.set(to, get(from)),
    remove: async (keys) => keys.forEach((key) => objects.delete(key)),
  };
}
