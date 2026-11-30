import type { Tool } from '@portfolio/shared-types';

import { inLocale } from '@core/i18n/in-locale.pipe';

/**
 * The stack's names where the mockup groups a tool with its companion. Labels,
 * not content: the tool keeps one name.
 */
const STACK_NAMES: Readonly<Record<string, string>> = {
  rxjs: 'RxJS / Signals',
  dotnet: '.NET / C#',
};

export interface ToolView {
  readonly slug: string;
  readonly label: string;
  /** `url(...)` for a `--mask` custom property, or null when the tool has no mark. */
  readonly mask: string | null;
}

/** A tool as a chip or a mark shows it, in this build's language. */
export function toolView(tool: Tool, names: 'registry' | 'stack' = 'registry'): ToolView {
  return {
    slug: tool.slug,
    label: (names === 'stack' ? STACK_NAMES[tool.slug] : undefined) ?? inLocale(tool.label),
    mask: tool.icon ? `url('${tool.icon.src}')` : null,
  };
}
