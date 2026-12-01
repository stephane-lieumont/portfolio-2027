import {
  type CatalogIcon,
  ICON_CATALOG,
  type IconFamily,
} from '@portfolio/shared-types/icon-catalog';

/** A name as the catalog compares it: « Node.js », « node js » and « NodeJS » meet. */
export function plainName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\+/g, 'plus')
    .replace(/\./g, 'dot')
    .replace(/[^a-z0-9]/g, '');
}

const named = (icon: CatalogIcon, name: string) =>
  plainName(icon.title) === name ||
  icon.slug === name ||
  icon.aliases.some((alias) => plainName(alias) === name);

/**
 * The catalog icon a new tool gets by its name: « .NET / C# » tries .NET then
 * C#, « React Native » finds React by its alias. Null keeps the default mark.
 */
export function matchIcon(name: string): string | null {
  const parts = [name, ...name.split('/')].map((part) => plainName(part)).filter(Boolean);
  for (const part of parts) {
    const hit = ICON_CATALOG.find((icon) => named(icon, part));
    if (hit) return hit.slug;
  }
  return null;
}

/** The catalog icon drawn from this file, if any. */
export function iconAt(src: string | undefined): CatalogIcon | undefined {
  return src ? ICON_CATALOG.find((icon) => icon.src === src) : undefined;
}

/**
 * The icons a search shows, in one family or all: the whole query first, and
 * if it finds nothing, any of its words (« React Native » → React).
 */
export function searchIcons(query: string, family: IconFamily | null): readonly CatalogIcon[] {
  const inFamily = ICON_CATALOG.filter((icon) => family === null || icon.family === family);
  const has = (part: string) => (icon: CatalogIcon) =>
    plainName(icon.title).includes(part) ||
    icon.slug.includes(part) ||
    icon.aliases.some((alias) => plainName(alias).includes(part));
  const whole = plainName(query);
  if (!whole) return inFamily;
  const found = inFamily.filter(has(whole));
  if (found.length > 0) return found;
  const words = query
    .split(/[\s/]+/)
    .map(plainName)
    .filter((word) => word.length > 1);
  return inFamily.filter((icon) => words.some((word) => has(word)(icon)));
}
