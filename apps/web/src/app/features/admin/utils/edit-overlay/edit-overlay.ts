import type { WorldKey } from '@portfolio/shared-types';
import type { AdminWork } from '@portfolio/shared-types/admin';

import type { SiteContent } from '@core/stores/content/content.store';

import type { Section } from '@features/admin/utils/page-form/page-form';

export type WorkState = 'new' | 'deleted' | 'hidden' | 'draft' | 'online';

/** What edit mode says about a work beside it: a label, never a tint alone (spec 04 §3c). */
export function workState(work: AdminWork | undefined): WorkState {
  if (!work) return 'online';
  if (!work.published) return 'new';
  if (work.draft?.deleted) return 'deleted';
  if (!(work.draft?.visible ?? work.published.visible)) return 'hidden';
  return work.draft ? 'draft' : 'online';
}

const LABELS: Readonly<Record<WorkState, string>> = {
  new: 'nouveau',
  deleted: 'supprimé',
  hidden: 'masqué',
  draft: 'brouillon',
  online: '',
};

/**
 * Gives every work the public page shows (`[data-work]`) a pencil and its
 * state. Idempotent, and writes only what changed, so the mutation observer
 * that calls it settles instead of looping.
 */
export function decorateWorks(
  root: ParentNode,
  find: (id: string) => AdminWork | undefined,
  world: 'dev' | 'cgi' = 'dev',
): void {
  // « + Ajouter » sits in the works' heading, as in the prototype.
  for (const head of root.querySelectorAll<HTMLElement>('.work__head')) {
    if (head.querySelector(':scope > .adm-add')) continue;
    const add = head.ownerDocument.createElement('button');
    add.type = 'button';
    add.className = 'adm-add';
    add.textContent = world === 'cgi' ? '+ Ajouter une œuvre' : '+ Ajouter un projet';
    head.append(add);
  }

  for (const element of root.querySelectorAll<HTMLElement>('[data-work]')) {
    const id = element.dataset['work'] ?? '';
    const work = find(id);
    const state = workState(work);
    if (element.dataset['admState'] !== state) element.dataset['admState'] = state;

    const title = work?.preview.title.fr || work?.preview.title.en || 'cette réalisation';
    const pencil =
      element.querySelector<HTMLButtonElement>(':scope > .adm-pencil') ?? appendPencil(element);
    const label = `Modifier « ${title} »${LABELS[state] ? `, ${LABELS[state]}` : ''}`;
    if (pencil.getAttribute('aria-label') !== label) {
      pencil.setAttribute('aria-label', label);
      pencil.dataset['label'] = `Modifier « ${title} »`;
    }

    const badge = element.querySelector<HTMLElement>(':scope > .adm-badge');
    if (!LABELS[state]) {
      badge?.remove();
    } else if (!badge) {
      const span = element.ownerDocument.createElement('span');
      span.className = 'adm-badge';
      span.setAttribute('aria-hidden', 'true');
      span.textContent = LABELS[state];
      element.append(span);
    } else if (badge.textContent !== LABELS[state]) {
      badge.textContent = LABELS[state];
    }
  }
}

function appendPencil(element: HTMLElement): HTMLButtonElement {
  const pencil = element.ownerDocument.createElement('button');
  pencil.type = 'button';
  pencil.className = 'adm-pencil';
  pencil.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  element.append(pencil);
  return pencil;
}

/** Where each page part sits in the public pages, and its pencil's label (the prototype's). */
const SECTIONS: readonly { selector: string; section: Section; label: string }[] = [
  { selector: '.top__who', section: 'brand', label: 'Modifier la ligne du header' },
  { selector: 'app-world-hero', section: 'hero', label: 'Modifier l’en-tête' },
  { selector: '.body > .text', section: 'intro', label: 'Modifier la présentation' },
  { selector: 'app-world-stack > .stack', section: 'stack', label: 'Modifier la stack' },
  { selector: '.contact__head', section: 'contact', label: 'Modifier la page contact' },
  { selector: 'article.legal', section: 'legal', label: 'Modifier les mentions légales' },
];

/** Marks the page parts edit mode can open (`data-edit`), each with its pencil. Idempotent. */
export function decorateSections(root: ParentNode): void {
  for (const { selector, section, label } of SECTIONS) {
    const element = root.querySelector<HTMLElement>(selector);
    if (!element) continue;
    if (element.dataset['edit'] !== section) element.dataset['edit'] = section;
    if (element.querySelector(':scope > .adm-pencil')) continue;
    const pencil = appendPencil(element);
    pencil.setAttribute('aria-label', label);
    pencil.dataset['label'] = label;
  }
}

/** Two values the same, for a comparison of content. */
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The positions of the longest run of known (≥ 0), rising values: the items that did not move. */
function longestRising(values: readonly number[]): Set<number> {
  const runs: number[][] = [];
  values.forEach((value, i) => {
    let best: number[] = [];
    if (value >= 0) {
      runs.forEach((run, j) => {
        const last = values[j] ?? -1;
        if (last >= 0 && last < value && run.length > best.length) best = run;
      });
    }
    runs.push(value >= 0 ? [...best, i] : []);
  });
  const longest = runs.reduce((a, b) => (b.length > a.length ? b : a), []);
  return new Set(longest);
}

function mark(element: Element | null | undefined, changed: boolean): void {
  if (element && element.classList.contains('adm-changed') !== changed) {
    element.classList.toggle('adm-changed', changed);
  }
}

/**
 * Highlights what the drafts change on the page, as the prototype does: each
 * text, list or figure that differs from what is online, and every new work.
 */
export function markChanges(
  root: ParentNode,
  shown: SiteContent,
  live: SiteContent,
  works: readonly AdminWork[],
  world: WorldKey,
): void {
  mark(
    root.querySelector('.top__who-text'),
    !same(shown.settings.roleLine, live.settings.roleLine),
  );

  const page = shown.worlds[world];
  const online = live.worlds[world];
  mark(
    root.querySelector('app-world-hero .eyebrow'),
    !same(page.eyebrowTools, online.eyebrowTools),
  );
  mark(
    root.querySelector('app-world-hero .word'),
    !same([page.roleWord, page.roleAccents], [online.roleWord, online.roleAccents]),
  );
  mark(root.querySelector('.text > .lede'), !same(page.lede, online.lede));
  mark(root.querySelector('.text app-scrub-sentence'), !same(page.scrub, online.scrub));
  root.querySelectorAll('.facts__row').forEach((row, i) => {
    mark(row, !same(page.facts[i], online.facts[i]));
  });

  const entries = (content: SiteContent) =>
    content.stack
      .filter((entry) => entry.domain === world)
      .map((entry) => ({ tool: entry.tool.id, points: entry.points }));
  const stack = entries(shown);
  const stackOnline = entries(live);
  mark(
    root.querySelector('app-world-stack .marks'),
    !same(
      stack.map((entry) => entry.tool),
      stackOnline.map((entry) => entry.tool),
    ),
  );
  // Each tool's points against the same tool online, wherever it now sits.
  root.querySelectorAll('app-world-stack .mastery__list').forEach((list, i) => {
    const entry = stack[i];
    const before = stackOnline.find((candidate) => candidate.tool === entry?.tool);
    mark(list, !same(entry, before));
  });

  mark(root.querySelector('.contact__title'), !same(shown.contact.title, live.contact.title));
  mark(root.querySelector('.contact__lede'), !same(shown.contact.lede, live.contact.lede));
  mark(root.querySelector('.legal__title'), !same(shown.legal.title, live.legal.title));
  mark(root.querySelector('.legal__lede'), !same(shown.legal.lede, live.legal.lede));
  // New, rewritten or moved: a section pushed down by one added above it, or
  // passed by one dragged over it, keeps its place among the others.
  const was = shown.legal.sections.map((section) =>
    live.legal.sections.findIndex((candidate) => same(candidate, section)),
  );
  const kept = longestRising(was);
  root.querySelectorAll('.legal__section').forEach((section, i) => {
    mark(section, !kept.has(i));
  });

  for (const work of works) {
    const card = root.querySelector(`[data-work="${work.id}"]`);
    if (!card) continue;
    const before = work.published?.preview;
    if (!before) {
      mark(card, true);
      continue;
    }
    const after = work.preview;
    mark(card.querySelector('.row__title'), !same(after.title, before.title));
    mark(card.querySelector('.row__year'), !same(after.releasedAt, before.releasedAt));
    mark(
      card.querySelector('.row__tools'),
      !same(
        'technologies' in after ? after.technologies : after.software,
        'technologies' in before ? before.technologies : before.software,
      ),
    );
    if ('role' in after && 'role' in before) {
      mark(
        card.querySelector('.row__role'),
        !same(
          [after.role, after.series, after.startedAt],
          [before.role, before.series, before.startedAt],
        ),
      );
    }
  }
}
