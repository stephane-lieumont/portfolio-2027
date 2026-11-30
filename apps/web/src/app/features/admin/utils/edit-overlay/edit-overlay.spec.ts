import type { AdminWork } from '@portfolio/shared-types/admin';
import { describe, expect, it } from 'vitest';

import { PUBLISHED_CONTENT } from '@core/stores/content/content.store';
import { decorateWorks, workState } from './edit-overlay';

const [project] = PUBLISHED_CONTENT.projects;

type ProjectWork = Extract<AdminWork, { kind: 'dev' }>;

function work(change: Partial<ProjectWork> = {}): ProjectWork {
  return {
    kind: 'dev',
    id: project.id,
    published: {
      visible: true,
      record: {
        ...project,
        technologies: [],
        cover: undefined,
        presentation: undefined,
        logo: undefined,
      },
      preview: project,
    },
    draft: null,
    preview: project,
    issues: [],
    ...change,
  };
}

const draft = (visible = true, deleted = false) => ({
  revision: 1,
  visible,
  deleted,
  document: {},
  updatedAt: 0,
});

describe('workState', () => {
  it('says what edit mode shows beside a work', () => {
    expect(workState(undefined)).toBe('online');
    expect(workState(work())).toBe('online');
    expect(workState(work({ draft: draft() }))).toBe('draft');
    expect(workState(work({ draft: draft(false) }))).toBe('hidden');
    expect(workState(work({ draft: draft(true, true) }))).toBe('deleted');
    expect(workState(work({ published: null, draft: draft() }))).toBe('new');
  });
});

describe('decorateWorks', () => {
  it('gives each work one labelled pencil and its state, and stays put when run again', () => {
    const root = document.createElement('ul');
    root.innerHTML = `<li data-work="${project.id}"><a href="/x">card</a></li>`;
    const find = (id: string) => (id === project.id ? work({ draft: draft() }) : undefined);

    decorateWorks(root, find);
    decorateWorks(root, find);

    const card = root.querySelector<HTMLElement>('[data-work]')!;
    expect(card.querySelectorAll('.adm-pencil')).toHaveLength(1);
    expect(card.querySelector('.adm-pencil')?.getAttribute('aria-label')).toBe(
      `Modifier « ${project.title.fr} », brouillon`,
    );
    expect(card.dataset['admState']).toBe('draft');
    expect(card.querySelector('.adm-badge')?.textContent).toBe('brouillon');

    decorateWorks(root, () => work());
    expect(card.querySelector('.adm-badge')).toBeNull();
    expect(card.dataset['admState']).toBe('online');
  });
});
