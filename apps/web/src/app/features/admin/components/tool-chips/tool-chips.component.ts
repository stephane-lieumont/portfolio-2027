import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import type { Tool } from '@portfolio/shared-types';

import { toolView } from '@core/data/tool-marks/tool-marks';

/**
 * The tools a work credits, in order: picked by search, reordered by dragging
 * their handle or with its arrow keys (no arrow on screen, spec 04 §3b),
 * removed with their ×.
 */
@Component({
  selector: 'app-tool-chips',
  template: `
    <ol class="chips" aria-label="Outils retenus, dans l’ordre">
      @for (tool of chosen(); track tool.id; let i = $index) {
        <li
          class="chip"
          [class.is-dragged]="dragged() === i"
          (dragover)="over($event, i)"
          (drop)="dropped($event)"
        >
          <button
            type="button"
            class="chip__handle"
            draggable="true"
            [attr.aria-label]="
              'Déplacer ' + tool.label + ', position ' + (i + 1) + ' sur ' + chosen().length
            "
            aria-describedby="chips-help"
            (dragstart)="start($event, i)"
            (dragend)="dragged.set(null)"
            (keydown)="key($event, i)"
          >
            ⋮⋮
          </button>
          @if (tool.mask) {
            <span class="chip__mark" [style.--mask]="tool.mask" aria-hidden="true"></span>
          }
          <span class="chip__label">{{ tool.label }}</span>
          <button
            type="button"
            class="chip__remove"
            [attr.aria-label]="'Retirer ' + tool.label"
            (click)="remove(i)"
          >
            ×
          </button>
        </li>
      } @empty {
        <li class="chips__empty">Aucun outil pour l’instant.</li>
      }
    </ol>
    <p class="chips__help" id="chips-help">
      Glisser la poignée ⋮⋮ pour réordonner, ou la flèche gauche ou droite sur elle.
    </p>
    <label class="chips__search-label" for="chips-search">Ajouter un outil</label>
    <input
      id="chips-search"
      class="chips__search"
      type="search"
      autocomplete="off"
      placeholder="Angular, Blender…"
      [value]="query()"
      (input)="search($event)"
      (keydown.enter)="addFirst($event)"
    />
    @if (query()) {
      <ul class="chips__results" aria-label="Outils trouvés">
        @for (tool of results(); track tool.id) {
          <li>
            <button type="button" class="chips__result" (click)="add(tool.id)">
              {{ tool.label }}
            </button>
          </li>
        } @empty {
          <li class="chips__empty">
            Aucun outil de ce nom. La création d’un outil, avec son icône, arrive avec une prochaine
            étape.
          </li>
        }
      </ul>
    }
  `,
  styleUrl: './tool-chips.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToolChipsComponent {
  readonly tools = input.required<readonly Tool[]>();
  readonly value = input.required<readonly string[]>();
  readonly changed = output<readonly string[]>();

  protected readonly query = signal('');
  protected readonly dragged = signal<number | null>(null);

  protected readonly chosen = computed(() =>
    this.value().flatMap((id) => {
      const tool = this.tools().find((candidate) => candidate.id === id);
      return tool ? [{ id, ...toolView(tool) }] : [];
    }),
  );

  protected readonly results = computed(() => {
    const query = this.query().trim().toLowerCase();
    return this.tools()
      .filter((tool) => !this.value().includes(tool.id))
      .map((tool) => ({ id: tool.id, label: toolView(tool).label }))
      .filter((tool) => tool.label.toLowerCase().includes(query))
      .slice(0, 8);
  });

  protected search(event: Event): void {
    if (event.target instanceof HTMLInputElement) this.query.set(event.target.value);
  }

  protected add(id: string): void {
    this.changed.emit([...this.value(), id]);
    this.query.set('');
  }

  protected addFirst(event: Event): void {
    event.preventDefault();
    const [first] = this.results();
    if (first) this.add(first.id);
  }

  protected remove(index: number): void {
    this.changed.emit(this.value().filter((_, i) => i !== index));
  }

  protected start(event: DragEvent, index: number): void {
    this.dragged.set(index);
    event.dataTransfer?.setData('text/plain', String(index));
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }

  protected over(event: DragEvent, index: number): void {
    const from = this.dragged();
    if (from === null) return;
    event.preventDefault();
    if (from !== index) {
      this.move(from, index);
      this.dragged.set(index);
    }
  }

  protected dropped(event: DragEvent): void {
    event.preventDefault();
    this.dragged.set(null);
  }

  protected key(event: KeyboardEvent, index: number): void {
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const to = index + step;
    if (to < 0 || to >= this.value().length) return;
    this.move(index, to);
    // The list re-renders: the handle that moved keeps the focus.
    const list =
      event.currentTarget instanceof HTMLElement ? event.currentTarget.closest('ol') : null;
    setTimeout(() => list?.querySelectorAll<HTMLButtonElement>('.chip__handle')[to]?.focus());
  }

  private move(from: number, to: number): void {
    const next = [...this.value()];
    const [tool] = next.splice(from, 1);
    if (tool !== undefined) next.splice(to, 0, tool);
    this.changed.emit(next);
  }
}
