import { Injectable, type Signal, computed, signal } from '@angular/core';
import type {
  Artwork,
  ContactPage,
  LegalPage,
  Project,
  SiteSettings,
  StackEntry,
  Tool,
  WorldKey,
  WorldPage,
} from '@portfolio/shared-types';

import {
  ARTWORKS,
  CONTACT_PAGE,
  LEGAL_PAGE,
  PROJECTS,
  SITE_SETTINGS,
  STACK,
  TOOLS,
  WORLD_PAGES,
} from '@core/data/content/content.generated';

export interface SiteContent {
  readonly projects: readonly Project[];
  readonly artworks: readonly Artwork[];
  readonly tools: readonly Tool[];
  readonly stack: readonly StackEntry[];
  readonly worlds: Readonly<Record<WorldKey, WorldPage>>;
  readonly contact: ContactPage;
  readonly settings: SiteSettings;
  readonly legal: LegalPage;
}

export const PUBLISHED_CONTENT: SiteContent = {
  projects: PROJECTS,
  artworks: ARTWORKS,
  tools: TOOLS,
  stack: STACK,
  worlds: WORLD_PAGES,
  contact: CONTACT_PAGE,
  settings: SITE_SETTINGS,
  legal: LEGAL_PAGE,
};

/**
 * What every page renders, the layout included: the published build, which
 * holds no draft, unless edit mode shows its drafts through it (ADR-0026).
 */
@Injectable({ providedIn: 'root' })
export class ContentStore {
  private readonly drafts = signal<Signal<SiteContent> | null>(null);
  private readonly content = computed(() => this.drafts()?.() ?? PUBLISHED_CONTENT);

  readonly projects = computed(() => this.content().projects);
  readonly artworks = computed(() => this.content().artworks);
  readonly worlds = computed(() => this.content().worlds);
  readonly contact = computed(() => this.content().contact);
  readonly settings = computed(() => this.content().settings);
  readonly legal = computed(() => this.content().legal);

  /** Edit mode's drafts, shown through every page until it hands back with null. */
  showDrafts(source: Signal<SiteContent> | null): void {
    this.drafts.set(source);
  }

  /** A world's Stack section, in its order. */
  stackOf(world: WorldKey): readonly StackEntry[] {
    return this.content()
      .stack.filter((entry) => entry.domain === world)
      .sort((a, b) => a.position - b.position);
  }

  /** A tool named by slug, as the world pages' eyebrow does. */
  toolBySlug(slug: string): Tool {
    const tool = this.content().tools.find((candidate) => candidate.slug === slug);
    if (!tool) throw new Error(`no tool ${slug}`);
    return tool;
  }
}
