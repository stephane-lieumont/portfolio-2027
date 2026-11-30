import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import type { AdminSession, LoginInput } from '@portfolio/shared-types/auth';
import { firstValueFrom } from 'rxjs';

import { API_BASE_URL } from '@core/config/api.config';

export type AdminSessionState = 'checking' | 'signed-out' | 'signed-in';

/**
 * - `refused`: wrong credentials, whichever factor (ADR-0019: the API never says).
 * - `throttled`: too many attempts from this address; wait a quarter of an hour.
 * - `unavailable`: nothing answered, or the API failed.
 */
export type SignInFailure = 'refused' | 'throttled' | 'unavailable';

export function signInFailureOf(error: unknown): SignInFailure {
  if (!(error instanceof HttpErrorResponse)) return 'unavailable';
  if (error.status === 401) return 'refused';
  if (error.status === 429) return 'throttled';
  return 'unavailable';
}

/**
 * The admin's session. The cookie is httpOnly, so the browser only ever holds
 * what the API returns: who is signed in and the CSRF token writes must echo.
 */
@Injectable({ providedIn: 'root' })
export class AdminSessionService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);
  private readonly session = signal<AdminSession | null>(null);
  private readonly checked = signal(false);

  readonly state = computed<AdminSessionState>(() => {
    if (this.session()) return 'signed-in';
    return this.checked() ? 'signed-out' : 'checking';
  });
  readonly email = computed(() => this.session()?.email ?? null);
  readonly csrfToken = computed(() => this.session()?.csrfToken ?? null);

  /** Reads an open session, if the browser has one. */
  async load(): Promise<void> {
    try {
      this.session.set(
        await firstValueFrom(this.http.get<AdminSession>(`${this.baseUrl}/admin/session`)),
      );
    } catch {
      this.session.set(null);
    }
    this.checked.set(true);
  }

  async signIn(input: LoginInput): Promise<SignInFailure | null> {
    // Whatever it answers, the API has now said where the session stands.
    this.checked.set(true);
    try {
      this.session.set(
        await firstValueFrom(this.http.post<AdminSession>(`${this.baseUrl}/admin/session`, input)),
      );
      return null;
    } catch (error) {
      return signInFailureOf(error);
    }
  }

  async signOut(): Promise<void> {
    const token = this.csrfToken();
    this.checked.set(true);
    try {
      if (token) {
        await firstValueFrom(
          this.http.delete(`${this.baseUrl}/admin/session`, { headers: { 'X-CSRF-Token': token } }),
        );
      }
    } finally {
      // Signed out here whatever the API answered; if the request never
      // reached it, the next load() finds the session still open.
      this.session.set(null);
    }
  }
}
