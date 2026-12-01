import type { AdminWork } from '@portfolio/shared-types/admin';
import { describe, expect, it } from 'vitest';

import { PUBLISHED_CONTENT } from '@core/stores/content/content.store';
import { decorateSections, decorateWorks, markChanges, workState } from './edit-overlay';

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

describe('decorateSections', () => {
  it('marks each page part with its pencil and label, once', () => {
    const root = document.createElement('div');
    root.innerHTML = `
      <p class="top__who"><a>Lead Tech</a></p>
      <app-world-hero></app-world-hero>
      <section class="body"><div class="text"></div></section>
      <app-world-stack><section class="stack"></section></app-world-stack>`;
    decorateSections(root);
    decorateSections(root);

    const parts = [...root.querySelectorAll<HTMLElement>('[data-edit]')];
    expect(parts.map((part) => part.dataset['edit'])).toEqual(['brand', 'hero', 'intro', 'stack']);
    expect(parts.every((part) => part.querySelectorAll(':scope > .adm-pencil').length === 1)).toBe(
      true,
    );
    expect(root.querySelector('app-world-hero > .adm-pencil')?.getAttribute('aria-label')).toBe(
      'Modifier l’en-tête',
    );
  });

  it('adds « + Ajouter » to the works heading, by world', () => {
    const root = document.createElement('div');
    root.innerHTML = '<div class="work__head"></div>';
    decorateWorks(root, () => undefined, 'cgi');
    decorateWorks(root, () => undefined, 'cgi');
    expect(root.querySelectorAll('.adm-add')).toHaveLength(1);
    expect(root.querySelector('.adm-add')?.textContent).toBe('+ Ajouter une œuvre');
  });
});

describe('markChanges on the legal notice', () => {
  const changed = (order: readonly number[]) => {
    const live = PUBLISHED_CONTENT;
    const sections = order.map((i) =>
      i < 0
        ? { ...live.legal.sections[0]!, heading: { fr: 'Nouvelle', en: 'New' } }
        : live.legal.sections[i]!,
    );
    const root = document.createElement('div');
    root.innerHTML = sections.map(() => '<section class="legal__section"></section>').join('');
    markChanges(root, { ...live, legal: { ...live.legal, sections } }, live, [], 'dev');
    return [...root.querySelectorAll('.legal__section')].map((s) =>
      s.classList.contains('adm-changed'),
    );
  };

  it('marks a section added, not the sections it pushed down', () => {
    expect(changed([-1, 0, 1, 2])).toEqual([true, false, false, false]);
  });

  it('marks the section moved, not the ones it passed', () => {
    expect(changed([0, 2, 3, 1])).toEqual([false, false, false, true]);
    expect(changed([0, 1, 2])).toEqual([false, false, false]);
  });
});
