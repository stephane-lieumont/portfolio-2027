import { ICON_CATALOG } from '@portfolio/shared-types/icon-catalog';
import { describe, expect, it } from 'vitest';

import { iconAt, matchIcon, plainName, searchIcons } from './icon-match';

describe('matchIcon', () => {
  it('finds a new tool’s icon by its name, an alias or one of its parts', () => {
    expect(matchIcon('Angular')).toBe('angular');
    expect(matchIcon('Node.js')).toBe('nodedotjs');
    expect(matchIcon('.NET / C#')).toBe('dotnet');
    expect(matchIcon('Outil maison')).toBeNull();
    expect(matchIcon('')).toBeNull();
  });
});

describe('searchIcons', () => {
  it('searches the whole query, then its words, in a family or all', () => {
    expect(searchIcons('', null)).toHaveLength(ICON_CATALOG.length);
    expect(searchIcons('', '3d').every((icon) => icon.family === '3d')).toBe(true);
    expect(searchIcons('docker', null).map((icon) => icon.slug)).toContain('docker');
    expect(searchIcons('react zzz', null).map((icon) => icon.slug)).toContain('react');
    expect(searchIcons('docker', '3d')).toEqual([]);
  });
});

describe('iconAt', () => {
  it('names the catalog icon a file is', () => {
    expect(iconAt('/logos/simple-icons/angular.svg')?.title).toBe('Angular');
    expect(iconAt('/logos/elsewhere.svg')).toBeUndefined();
    expect(iconAt(undefined)).toBeUndefined();
  });

  it('compares names without case, accents or punctuation', () => {
    expect(plainName('Éclair C++')).toBe('eclaircplusplus');
  });
});
