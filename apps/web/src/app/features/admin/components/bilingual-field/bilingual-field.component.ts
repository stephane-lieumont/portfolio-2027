import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { WorkIssue } from '@portfolio/shared-types/admin';

import {
  type Pair,
  describeIssue,
  missingLanguage,
} from '@features/admin/utils/work-form/work-form';

let nextId = 0;

/**
 * One text in both languages, French above English, never one without the
 * other (spec 04 §3b): a language left empty is flagged as it is typed.
 */
@Component({
  selector: 'app-bilingual-field',
  template: `
    <fieldset class="bf" [attr.aria-describedby]="messageId">
      <legend class="bf__label">
        {{ label() }}
        @if (optional()) {
          <span class="bf__optional">facultatif</span>
        }
      </legend>
      @if (hint()) {
        <p class="bf__hint">{{ hint() }}</p>
      }
      @for (language of languages; track language.code) {
        <div class="bf__row">
          <label class="bf__lang" [for]="id + language.code">{{ language.label }}</label>
          @if (multiline()) {
            <textarea
              class="bf__control"
              rows="3"
              [id]="id + language.code"
              [attr.lang]="language.code"
              [value]="value()[language.code]"
              [attr.aria-invalid]="invalid(language.code)"
              [attr.aria-describedby]="messageId"
              (input)="edit(language.code, $event)"
            ></textarea>
          } @else {
            <input
              class="bf__control"
              [id]="id + language.code"
              [attr.lang]="language.code"
              [value]="value()[language.code]"
              [attr.aria-invalid]="invalid(language.code)"
              [attr.aria-describedby]="messageId"
              (input)="edit(language.code, $event)"
            />
          }
          <span
            class="bf__count"
            [class.is-over]="value()[language.code].length > max()"
            aria-hidden="true"
            >{{ value()[language.code].length }}/{{ max() }}</span
          >
        </div>
      }
      <p class="bf__message" [id]="messageId" aria-live="polite">
        @if (missing(); as language) {
          À écrire aussi en {{ language === 'en' ? 'anglais' : 'français' }}.
        }
        @for (message of messages(); track $index) {
          {{ message }}
        }
      </p>
    </fieldset>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BilingualFieldComponent {
  readonly label = input.required<string>();
  readonly value = input.required<Pair>();
  readonly max = input.required<number>();
  readonly multiline = input(false);
  readonly optional = input(false);
  readonly hint = input<string>();
  readonly issues = input<readonly WorkIssue[]>([]);
  readonly changed = output<Pair>();

  protected readonly id = `bf-${nextId++}-`;
  protected readonly messageId = `${this.id}message`;
  protected readonly languages = [
    { code: 'fr', label: 'FR' },
    { code: 'en', label: 'EN' },
  ] as const;

  protected readonly missing = computed(() => missingLanguage(this.value()));
  protected readonly messages = computed(() =>
    this.missing() ? [] : [...new Set(this.issues().map((issue) => describeIssue(issue).message))],
  );

  protected invalid(language: 'fr' | 'en'): boolean {
    return (
      this.missing() === language ||
      this.value()[language].length > this.max() ||
      this.issues().some((issue) => issue.path.includes(language))
    );
  }

  protected edit(language: 'fr' | 'en', event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
    this.changed.emit({ ...this.value(), [language]: target.value });
  }
}
