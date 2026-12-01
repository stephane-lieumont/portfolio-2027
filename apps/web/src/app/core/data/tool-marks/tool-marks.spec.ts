import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { STACK, TOOLS } from '@core/data/content/content.generated';
import { WORLD_PAGES } from '@core/data/content/content.generated';
import { DEFAULT_TOOL_MARK, toolView } from './tool-marks';

const toolBySlug = (slug: string) => {
  const tool = TOOLS.find((candidate) => candidate.slug === slug);
  if (!tool) throw new Error(`no tool ${slug}`);
  return tool;
};

const PUBLIC = join(process.cwd(), 'public');

describe('toolView', () => {
  const all = TOOLS.map((tool) => toolView(tool));

  it('points every mark at a root-relative file the app actually ships', () => {
    for (const { mask } of all) {
      if (!mask) continue;
      const path = /^url\('(\/[^']+)'\)$/.exec(mask)?.[1];
      expect(path, mask).toBeDefined();
      expect(existsSync(join(PUBLIC, path!)), path).toBe(true);
    }
  });

  it('has a mark for every tool of both stacks and both eyebrows', () => {
    const shown = [
      ...STACK.map((entry) => entry.tool),
      ...WORLD_PAGES.dev.eyebrowTools.map(toolBySlug),
      ...WORLD_PAGES.cgi.eyebrowTools.map(toolBySlug),
    ];
    for (const tool of shown) expect(toolView(tool).mask, tool.slug).not.toBeNull();
  });

  it('uses the mockup’s grouped names in the stack only', () => {
    expect(toolView(toolBySlug('dotnet'), 'stack').label).toBe('.NET / C#');
    expect(toolView(toolBySlug('dotnet')).label).toBe('.NET');
  });

  it('reads a translated label in this build’s language', () => {
    expect(toolView(toolBySlug('unit-tests')).label).toBe('Tests unitaires');
  });

  it('shows a tool without a mark of its own with the default one', () => {
    expect(toolView(toolBySlug('csharp')).mask).toBe(`url('${DEFAULT_TOOL_MARK}')`);
  });
});
