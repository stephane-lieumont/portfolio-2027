import type { AdminWork } from '@portfolio/shared-types/admin';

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
export function decorateWorks(root: ParentNode, find: (id: string) => AdminWork | undefined): void {
  for (const element of root.querySelectorAll<HTMLElement>('[data-work]')) {
    const id = element.dataset['work'] ?? '';
    const work = find(id);
    const state = workState(work);
    if (element.dataset['admState'] !== state) element.dataset['admState'] = state;

    const title = work?.preview.title.fr || work?.preview.title.en || 'cette réalisation';
    const pencil =
      element.querySelector<HTMLButtonElement>(':scope > .adm-pencil') ?? appendPencil(element);
    const label = `Modifier « ${title} »${LABELS[state] ? `, ${LABELS[state]}` : ''}`;
    if (pencil.getAttribute('aria-label') !== label) pencil.setAttribute('aria-label', label);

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
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4Zm11-15 4 4"/></svg>';
  element.append(pencil);
  return pencil;
}
