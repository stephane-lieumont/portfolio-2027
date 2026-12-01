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

/** A tool with no mark of its own shows Lucide's box (spec 04 §3b). */
export const DEFAULT_TOOL_MARK = '/logos/other/box.svg';

export interface ToolView {
  readonly slug: string;
  readonly label: string;
  /** `url(...)` for a `--mask` custom property: the tool's mark, or the default one. */
  readonly mask: string;
}

/** A tool as a chip or a mark shows it, in this build's language. */
export function toolView(tool: Tool, names: 'registry' | 'stack' = 'registry'): ToolView {
  return {
    slug: tool.slug,
    label: (names === 'stack' ? STACK_NAMES[tool.slug] : undefined) ?? inLocale(tool.label),
    mask: `url('${tool.icon?.src ?? DEFAULT_TOOL_MARK}')`,
  };
}
