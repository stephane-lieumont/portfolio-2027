import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { API_BASE_URL } from '@core/config/api.config';
import { AdminSessionService, signInFailureOf } from './admin-session.service';

const SESSION = { email: 'owner@example.com', csrfToken: 'c'.repeat(43) };
const INPUT = { email: SESSION.email, password: 'a long password', code: '123456' };

let service: AdminSessionService;
let http: HttpTestingController;

beforeEach(() => {
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: API_BASE_URL, useValue: '/api' },
    ],
  });
  service = TestBed.inject(AdminSessionService);
  http = TestBed.inject(HttpTestingController);
});

afterEach(() => http.verify());

const flushed = () => new Promise((resolve) => setTimeout(resolve));

describe('signInFailureOf', () => {
  it('tells a refusal, too many attempts and an unreachable API apart', () => {
    expect(signInFailureOf(new HttpErrorResponse({ status: 401 }))).toBe('refused');
    expect(signInFailureOf(new HttpErrorResponse({ status: 429 }))).toBe('throttled');
    expect(signInFailureOf(new HttpErrorResponse({ status: 0 }))).toBe('unavailable');
    expect(signInFailureOf(new HttpErrorResponse({ status: 502 }))).toBe('unavailable');
    expect(signInFailureOf(new TypeError('Failed to fetch'))).toBe('unavailable');
  });
});

describe('AdminSessionService', () => {
  it('is checking until the API has said whether a session is open', async () => {
    expect(service.state()).toBe('checking');
    const loading = service.load();
    http.expectOne('/api/admin/session').flush(SESSION);
    await loading;

    expect(service.state()).toBe('signed-in');
    expect(service.email()).toBe(SESSION.email);
    expect(service.csrfToken()).toBe(SESSION.csrfToken);
  });

  it('is signed out when the API answers 401', async () => {
    const loading = service.load();
    http.expectOne('/api/admin/session').flush(null, { status: 401, statusText: 'Unauthorized' });
    await loading;

    expect(service.state()).toBe('signed-out');
  });

  it('signs in with both factors in one request', async () => {
    const signing = service.signIn(INPUT);
    const request = http.expectOne('/api/admin/session');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(INPUT);
    request.flush(SESSION);

    expect(await signing).toBeNull();
    expect(service.state()).toBe('signed-in');
  });

  it('reports a refused sign-in and stays signed out', async () => {
    const loading = service.load();
    http.expectOne('/api/admin/session').flush(null, { status: 401, statusText: 'Unauthorized' });
    await loading;

    const signing = service.signIn(INPUT);
    http.expectOne('/api/admin/session').flush(null, { status: 401, statusText: 'Unauthorized' });

    expect(await signing).toBe('refused');
    expect(service.state()).toBe('signed-out');
  });

  it('signs out with the CSRF token every write must carry', async () => {
    const signing = service.signIn(INPUT);
    http.expectOne('/api/admin/session').flush(SESSION);
    await signing;

    const out = service.signOut();
    await flushed();
    const request = http.expectOne('/api/admin/session');
    expect(request.request.method).toBe('DELETE');
    expect(request.request.headers.get('X-CSRF-Token')).toBe(SESSION.csrfToken);
    request.flush(null, { status: 204, statusText: 'No Content' });
    await out;

    expect(service.state()).toBe('signed-out');
  });
});
