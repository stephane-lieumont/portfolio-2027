import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { API_BASE_URL } from '@core/config/api.config';
import { AdminContentStore } from '@features/admin/stores/admin-content/admin-content.store';
import { AdminComponent } from './admin.component';

const SESSION = { email: 'owner@example.com', csrfToken: 'c'.repeat(43) };

let fixture: ComponentFixture<AdminComponent>;
let host: HTMLElement;
let http: HttpTestingController;

const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve));
  fixture.detectChanges();
  await fixture.whenStable();
};

async function render(open: boolean): Promise<void> {
  fixture = TestBed.createComponent(AdminComponent);
  host = fixture.nativeElement as HTMLElement;
  fixture.detectChanges();
  const check = http.expectOne('/api/admin/session');
  if (open) check.flush(SESSION);
  else check.flush(null, { status: 401, statusText: 'Unauthorized' });
  await settle();
  if (open) await editMode();
}

beforeEach(() => {
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: API_BASE_URL, useValue: '/api' },
      provideRouter([{ path: 'developpeur', children: [] }]),
      AdminContentStore,
    ],
  });
  http = TestBed.inject(HttpTestingController);
});

afterEach(() => http.verify());

function fill(values: Record<string, string>): void {
  for (const [name, value] of Object.entries(values)) {
    const input = host.querySelector<HTMLInputElement>(`input[name="${name}"]`);
    if (!input) throw new Error(`no ${name} field`);
    input.value = value;
  }
}

/** Edit mode loads the drafts as soon as it opens. */
async function editMode(): Promise<void> {
  http
    .expectOne('/api/admin/content')
    .flush({ works: [], tools: [], pages: [], preview: null, live: null });
  http
    .expectOne('/api/admin/publications')
    .flush({ latest: null, lastLive: null, builderSeenAt: null });
  await settle();
}

const submit = () =>
  host.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));

describe('AdminComponent', () => {
  it('asks for the email, the password and the code, each with its label', async () => {
    await render(false);

    for (const [name, label] of [
      ['email', 'Email'],
      ['password', 'Mot de passe'],
      ['code', 'Code de l’application'],
    ]) {
      const input = host.querySelector<HTMLInputElement>(`input[name="${name}"]`);
      expect(input?.labels?.[0]?.textContent?.trim()).toBe(label);
    }
    // Password managers and the phone's code autofill rely on these.
    expect(host.querySelector('input[name="email"]')?.getAttribute('autocomplete')).toBe(
      'username',
    );
    expect(host.querySelector('input[name="password"]')?.getAttribute('autocomplete')).toBe(
      'current-password',
    );
    expect(host.querySelector('input[name="code"]')?.getAttribute('autocomplete')).toBe(
      'one-time-code',
    );
  });

  it('has no accessibility violation', async () => {
    await render(false);
    const results = await axe.run(host, { rules: { region: { enabled: false } } });
    expect(results.violations).toEqual([]);
  });

  it('says the credentials are wrong without saying which, and clears the spent code', async () => {
    await render(false);
    fill({ email: SESSION.email, password: 'wrong', code: '123 456' });
    submit();
    const request = http.expectOne('/api/admin/session');
    expect(request.request.body).toEqual({
      email: SESSION.email,
      password: 'wrong',
      code: '123456',
    });
    request.flush(
      { error: 'unauthorized', message: 'Identifiants invalides.' },
      { status: 401, statusText: 'Unauthorized' },
    );
    await settle();

    expect(host.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      'Identifiants invalides.',
    );
    expect(host.querySelector<HTMLInputElement>('input[name="code"]')?.value).toBe('');
    expect(host.querySelector('input[name="email"]')?.getAttribute('aria-describedby')).toBe(
      'admin-error',
    );
  });

  it('says when too many attempts were made', async () => {
    await render(false);
    fill({ email: SESSION.email, password: 'x', code: '123456' });
    submit();
    http
      .expectOne('/api/admin/session')
      .flush(null, { status: 429, statusText: 'Too Many Requests' });
    await settle();

    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Trop de tentatives');
  });

  it('opens the session on edit mode, then signs out', async () => {
    await render(false);
    fill({ email: SESSION.email, password: 'a long password', code: '123456' });
    submit();
    http.expectOne('/api/admin/session').flush(SESSION);
    await settle();
    await editMode();
    expect(host.querySelector('app-admin-chrome .adm-bar')?.textContent).toContain('Mode édition');

    [...host.querySelectorAll('button')]
      .find((b) => b.getAttribute('aria-label') === 'Se déconnecter')
      ?.click();
    await settle();
    const out = http.expectOne('/api/admin/session');
    expect(out.request.method).toBe('DELETE');
    out.flush(null, { status: 204, statusText: 'No Content' });
    await settle();

    expect(host.querySelector('form')).not.toBeNull();
  });

  it('resumes an open session without asking again', async () => {
    await render(true);
    expect(host.querySelector('form')).toBeNull();
    expect(host.querySelector('app-admin-chrome')).not.toBeNull();
  });
});
