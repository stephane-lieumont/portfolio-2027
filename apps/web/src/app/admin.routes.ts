import { Routes } from '@angular/router';

import { SECTIONS, SITE_LOCALE } from '@core/i18n/site-locale/site-locale';
import { AdminContentStore } from '@features/admin/stores/admin-content/admin-content.store';
import { AdminComponent } from '@features/admin/views/admin/admin.component';

const worldPage = () =>
  import('@features/world/views/world-page/world-page.component').then((m) => m.WorldPageComponent);

/**
 * The back office (ADR-0026): signed in, the world pages themselves in edit
 * mode, the ContentStore showing the drafts. Loaded lazily: none
 * of it reaches the public bundle.
 */
export const ADMIN_ROUTES: Routes = [
  {
    path: '',
    component: AdminComponent,
    providers: [AdminContentStore],
    children: [
      { path: '', children: [] },
      { path: SECTIONS.dev[SITE_LOCALE], data: { world: 'dev' }, loadComponent: worldPage },
      {
        path: SECTIONS.contact[SITE_LOCALE],
        loadComponent: () =>
          import('@features/contact/views/contact/contact.component').then(
            (m) => m.ContactComponent,
          ),
      },
      {
        path: SECTIONS.legal[SITE_LOCALE],
        loadComponent: () =>
          import('@features/legal/views/legal-notice/legal-notice.component').then(
            (m) => m.LegalNoticeComponent,
          ),
      },
      {
        path: SECTIONS.cgi[SITE_LOCALE],
        data: { world: 'cgi' },
        loadComponent: worldPage,
        children: [{ path: '**', children: [] }],
      },
    ],
  },
];
