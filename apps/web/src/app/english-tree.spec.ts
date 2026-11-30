import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * The app's own modules as the English build evaluates them. SITE_LOCALE is
 * read from `$localize.locale` once, at import, as the localize step inlines
 * it per tree; re-importing under `en` gives the English tree's paths, slugs
 * and copy. Angular itself is shared, so TestBed renders them as usual. The
 * interface strings stay in the source language: the test runtime carries no
 * translations, and the prerender check covers those.
 */
async function english() {
  vi.resetModules();
  const previous = $localize.locale;
  $localize.locale = 'en';
  try {
    const [content, media, devWork, mosaic, hero] = await Promise.all([
      import('@core/data/content/content.generated'),
      import('@core/config/media-config/media.config'),
      import('@common/components/dev-work/dev-work.component'),
      import('@features/world/components/art-mosaic/art-mosaic.component'),
      import('@features/project/components/project-hero/project-hero.component'),
    ]);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: media.MEDIA_BASE_URL, useValue: '/medias' },
      ],
    });
    return { ...content, ...devWork, ...mosaic, ...hero };
  } finally {
    $localize.locale = previous;
  }
}

afterEach(() => vi.resetModules());

describe('the English tree', () => {
  it('leads every project card to its English slug, under its English title', async () => {
    const { DevWorkComponent, PROJECTS } = await english();
    const fixture = TestBed.createComponent(DevWorkComponent);
    fixture.detectChanges();
    const cards = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.row__link'));

    expect(cards.map((a) => a.getAttribute('href'))).toEqual(
      PROJECTS.map((p) => `/developer/${p.slug.en}`),
    );
    expect(cards.map((a) => a.querySelector('.row__title')?.textContent)).toEqual(
      PROJECTS.map((p) => p.title.en),
    );
    // The picture is decoration beside the title that names the link; only a
    // failed load shows its description, in English.
    expect(cards.map((a) => a.querySelector('img')?.getAttribute('alt'))).toEqual(
      PROJECTS.map(() => ''),
    );
    expect(cards.map((a) => a.querySelector('.plate__fallback-alt')?.textContent ?? '')).toEqual(
      PROJECTS.map((p) => p.cover?.alt.en ?? ''),
    );
  });

  it('leads every tile to the piece’s English slug, named by its English title', async () => {
    const { ArtMosaicComponent, ARTWORKS } = await english();
    const fixture = TestBed.createComponent(ArtMosaicComponent);
    fixture.detectChanges();
    const tiles = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.tile__btn'));

    expect(tiles.map((a) => a.getAttribute('href'))).toEqual(
      ARTWORKS.map((a) => `/3d-art/${a.slug.en}`),
    );
    tiles.forEach((tile, i) => {
      expect(tile.getAttribute('aria-label')).toContain(ARTWORKS[i].title.en);
    });
  });

  it('sets a project’s hero in English: title, role, and the back link to the English list', async () => {
    const { ProjectHeroComponent, PROJECTS } = await english();
    const project = PROJECTS.find((p) => p.slug.fr === 'linxea')!;
    const fixture = TestBed.createComponent(ProjectHeroComponent);
    fixture.componentRef.setInput('project', project);
    fixture.componentRef.setInput('rank', '04');
    fixture.componentRef.setInput('total', '07');
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelector('.back')?.getAttribute('href')).toBe('/developer');
    expect(host.querySelector('h1 .visually-hidden')?.textContent).toBe(project.title.en);
    expect(host.querySelector('.eyebrow')?.textContent).toContain(project.role.en);
    expect(host.querySelector('.eyebrow')?.textContent).toContain('2023 – 2024');
  });

  it('shares its pages in English, on the English cards, inside the English site', async () => {
    vi.resetModules();
    const previous = $localize.locale;
    $localize.locale = 'en';
    try {
      const [{ shareTags }, { structuredData }, { pageRef }, { PUBLISHED_CONTENT }] =
        await Promise.all([
          import('@core/services/page-metadata/page-metadata.service'),
          import('@core/services/page-metadata/structured-data'),
          import('@core/i18n/site-locale/site-locale'),
          import('@core/stores/content/content.store'),
        ]);
      const piece = pageRef('piece', 'living-room-night', 'en');
      const tags = shareTags(piece, 'x', 'x', null);

      expect(tags).toContainEqual({ property: 'og:locale', content: 'en_GB' });
      expect(tags).toContainEqual({ property: 'og:locale:alternate', content: 'fr_FR' });
      expect(tags).toContainEqual({
        property: 'og:image',
        content: 'https://stephane-lieumont.fr/og/cgi-en.png',
      });
      expect(
        structuredData({
          ref: piece,
          url: 'x',
          title: 'x',
          description: null,
          name: 'x',
          role: 'x',
          contact: PUBLISHED_CONTENT.contact,
          settings: PUBLISHED_CONTENT.settings,
        }),
      ).toMatchObject({
        '@graph': [
          { '@type': 'WebPage', inLanguage: 'en' },
          {
            '@type': 'WebSite',
            url: 'https://stephane-lieumont.fr/en/developer',
            inLanguage: 'en',
          },
        ],
      });
    } finally {
      $localize.locale = previous;
    }
  });
});
