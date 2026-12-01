import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { inlineRuns } from '@portfolio/shared-types/legal-text';

import { inLocale } from '@core/i18n/in-locale.pipe';
import { SECTIONS, SITE_LOCALE } from '@core/i18n/site-locale/site-locale';
import { ContentStore } from '@core/stores/content/content.store';

type Run =
  | { readonly kind: 'text'; readonly text: string }
  | {
      readonly kind: 'page';
      readonly text: string;
      readonly path: string;
      readonly fragment: string | undefined;
    }
  | { readonly kind: 'external'; readonly text: string; readonly href: string };

/**
 * A link written with a French path (`/contact`, `/mentions-legales`) goes to
 * that page in this tree; anything else is an external address.
 */
export function runsOf(paragraph: string): Run[] {
  return inlineRuns(paragraph).map((run): Run => {
    if (run.kind === 'text') return run;
    if (!run.href.startsWith('/')) return { kind: 'external', text: run.text, href: run.href };
    const [route = '', fragment] = run.href.split('#');
    const [first = '', ...rest] = route.slice(1).split('/');
    const section = Object.values(SECTIONS).find((paths) => paths.fr === first);
    const local = section ? section[SITE_LOCALE] : first;
    return {
      kind: 'page',
      text: run.text,
      path: `/${[local, ...rest].join('/')}`,
      fragment: fragment || undefined,
    };
  });
}

/**
 * The legal notice and privacy page (LCEN, GDPR), content edited from the back
 * office (spec 04 §3b). No postal address, phone number or email: a
 * non-professional publisher leaves them with the host (LCEN art. 6 III-2),
 * and the contact form is the way in (ADR-0007).
 */
@Component({
  selector: 'app-legal-notice',
  imports: [RouterLink, NgTemplateOutlet],
  templateUrl: './legal-notice.component.html',
  styleUrl: './legal-notice.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LegalNoticeComponent {
  private readonly page = inject(ContentStore).legal;

  protected readonly title = computed(() => inLocale(this.page().title));
  protected readonly lede = computed(() => inLocale(this.page().lede));
  protected readonly sections = computed(() =>
    this.page().sections.map((section) => ({
      heading: inLocale(section.heading),
      list: section.list,
      paragraphs: section.paragraphs.map((paragraph) => runsOf(inLocale(paragraph))),
    })),
  );
}
