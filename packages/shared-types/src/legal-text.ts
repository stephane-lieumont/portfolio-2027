// Kept apart from the schemas, free of Zod: the public legal notice reads its
// paragraphs with it, and must not ship a validation library to visitors.

/** A run of a paragraph: plain text, or a link (spec 04 §3c: no other markup). */
export type Inline =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'link'; readonly text: string; readonly href: string };

const LINK = /\[([^\]\n]+)\]\(([^)\s]+)\)/g;

/**
 * A paragraph read into text and links: `[texte](/chemin)` or
 * `[texte](https://…)`. Anything else stays text, brackets included, and so
 * does a link to an address that is not allowed.
 */
export function inlineRuns(paragraph: string): Inline[] {
  const runs: Inline[] = [];
  let last = 0;
  for (const match of paragraph.matchAll(LINK)) {
    const [whole, text = '', href = ''] = match;
    if (!isAllowedHref(href)) continue;
    if (match.index > last) runs.push({ kind: 'text', text: paragraph.slice(last, match.index) });
    runs.push({ kind: 'link', text, href });
    last = match.index + whole.length;
  }
  if (last < paragraph.length) runs.push({ kind: 'text', text: paragraph.slice(last) });
  return runs;
}

/** A site path (`/contact`, never `//host` nor a backslash) or an https address. */
export function isAllowedHref(href: string): boolean {
  if (href.startsWith('/')) return !href.startsWith('//') && !href.includes('\\');
  return /^https:\/\/[^/\s]+/.test(href);
}
