import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import type { Tool } from '@portfolio/shared-types';

import { toolView } from '@core/data/tool-marks/tool-marks';
import { ToolFormComponent } from '@features/admin/components/tool-form/tool-form.component';
import { SortableDirective, moved } from '@features/admin/directives/sortable/sortable.directive';
import { plainName } from '@features/admin/utils/icon-match/icon-match';

/**
 * The tools a work credits, in order: picked by search, reordered by dragging
 * their handle or with its arrow keys (no arrow on screen, spec 04 §3b),
 * removed with their ×.
 */
@Component({
  selector: 'app-tool-chips',
  imports: [SortableDirective, ToolFormComponent],
  template: `
    <ol
      class="chips"
      aria-label="Outils retenus, dans l’ordre"
      appSortable
      (reorder)="changed.emit(moved(value(), $event))"
    >
      @for (tool of chosen(); track tool.id; let i = $index) {
        <li class="chip" [attr.data-index]="i">
          <button
            type="button"
            class="chip__handle"
            data-handle
            [attr.aria-label]="
              'Déplacer ' + tool.label + ', position ' + (i + 1) + ' sur ' + chosen().length
            "
            aria-describedby="chips-help"
          >
            ⋮⋮
          </button>
          <span class="chip__mark" [style.--mask]="tool.mask" aria-hidden="true"></span>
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
        }
        @if (!exact()) {
          <li>
            <button
              type="button"
              class="chips__result chips__result--new"
              (click)="creating.set(true)"
            >
              Créer « {{ query().trim() }} »
            </button>
          </li>
        }
      </ul>
    }
    @if (creating()) {
      <app-tool-form [name]="query()" (created)="created($event)" (closed)="creating.set(false)" />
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
  protected readonly creating = signal(false);
  protected readonly moved = moved;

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

  /** A tool already has the name typed, chosen or not: nothing to create. */
  protected readonly exact = computed(() => {
    const typed = plainName(this.query());
    return this.tools().some((tool) => plainName(toolView(tool).label) === typed);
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
    else if (this.query().trim() && !this.exact()) this.creating.set(true);
  }

  protected created(tool: Tool): void {
    if (this.value().includes(tool.id)) this.query.set('');
    else this.add(tool.id);
  }

  protected remove(index: number): void {
    this.changed.emit(this.value().filter((_, i) => i !== index));
  }
}
