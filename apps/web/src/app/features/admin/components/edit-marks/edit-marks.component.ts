import { ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';

/**
 * Carries the styles of what edit mode adds to the public pages: rendered
 * once by the chrome, it draws nothing itself.
 */
@Component({
  selector: 'app-edit-marks',
  template: '',
  styleUrl: './edit-marks.component.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EditMarksComponent {}
