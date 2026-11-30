import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';

import { AdminChromeComponent } from '@features/admin/components/admin-chrome/admin-chrome.component';
import {
  AdminSessionService,
  type SignInFailure,
} from '@core/services/admin-session/admin-session.service';

const MESSAGES: Readonly<Record<SignInFailure, string>> = {
  refused: 'Identifiants invalides.',
  throttled: 'Trop de tentatives. Réessaie dans un quart d’heure.',
  unavailable: 'Le serveur ne répond pas. Réessaie dans un instant.',
};

/**
 * The back office's entry (ADR-0019): sign in with the email, the password and
 * the authenticator's code, then edit mode. Its interface is French in both
 * trees (ADR-0026).
 */
@Component({
  selector: 'app-admin',
  imports: [AdminChromeComponent],
  host: { '[class.is-editing]': "session.state() === 'signed-in'" },
  templateUrl: './admin.component.html',
  styleUrl: './admin.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminComponent {
  protected readonly session = inject(AdminSessionService);
  protected readonly error = signal<string | null>(null);
  protected readonly pending = signal(false);
  private readonly codeInput = viewChild<ElementRef<HTMLInputElement>>('code');

  constructor() {
    void this.session.load();
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    const target = event.currentTarget;
    if (this.pending() || !(target instanceof HTMLFormElement)) return;
    const form = new FormData(target);
    const read = (name: string) => String(form.get(name) ?? '');
    this.pending.set(true);
    this.error.set(null);
    const failure = await this.session.signIn({
      email: read('email').trim(),
      password: read('password'),
      code: read('code').replace(/\s/g, ''),
    });
    this.pending.set(false);
    if (failure) {
      this.error.set(MESSAGES[failure]);
      // A code lasts thirty seconds: the next try needs a fresh one.
      const code = this.codeInput()?.nativeElement;
      if (code) {
        code.value = '';
        code.focus();
      }
    }
  }
}
