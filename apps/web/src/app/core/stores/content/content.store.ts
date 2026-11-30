import { Injectable, InjectionToken, type Signal, computed, inject, signal } from '@angular/core';
import type {
  Artwork,
  ContactPage,
  Project,
  SiteSettings,
  StackEntry,
  Tool,
  WorldKey,
  WorldPage,
} from '@portfolio/shared-types';

import { ARTWORKS, PROJECTS, STACK, TOOLS } from '@core/data/content/content.generated';
import { CONTACT_PAGE, SITE_SETTINGS, WORLD_PAGES } from '@core/data/world-content/world-content';

export interface SiteContent {
  readonly projects: readonly Project[];
  readonly artworks: readonly Artwork[];
  readonly tools: readonly Tool[];
  readonly stack: readonly StackEntry[];
  readonly worlds: Readonly<Record<WorldKey, WorldPage>>;
  readonly contact: ContactPage;
  readonly settings: SiteSettings;
}

export const PUBLISHED_CONTENT: SiteContent = {
  projects: PROJECTS,
  artworks: ARTWORKS,
  tools: TOOLS,
  stack: STACK,
  worlds: WORLD_PAGES,
  contact: CONTACT_PAGE,
  settings: SITE_SETTINGS,
};

/**
 * What the pages render. Public routes get the published build, which holds no
 * draft; the admin provides this token and a `ContentStore` of its own, fed
 * with the drafts, on its routes (ADR-0026).
 */
export const SITE_CONTENT = new InjectionToken<Signal<SiteContent>>('SITE_CONTENT', {
  factory: () => signal(PUBLISHED_CONTENT).asReadonly(),
});

@Injectable({ providedIn: 'root' })
export class ContentStore {
  private readonly content = inject(SITE_CONTENT);

  readonly projects = computed(() => this.content().projects);
  readonly artworks = computed(() => this.content().artworks);
  readonly worlds = computed(() => this.content().worlds);
  readonly contact = computed(() => this.content().contact);
  readonly settings = computed(() => this.content().settings);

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
