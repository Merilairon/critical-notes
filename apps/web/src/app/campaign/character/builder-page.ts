import { ChangeDetectionStrategy, Component } from '@angular/core';
import { CharacterBuilder } from './builder';

/**
 * The routed entry of the builder (`/c/:id/character/new`, docs/design/character-builder-ui.md §1):
 * a GM arrives from "New character" (and may assign a player at save, D9); a player arrives through
 * `?for=me` — the same screen, without the assignment pick (the server re-checks the D9 switch and cap).
 * The campaign shell provides the store; the builder inside owns everything else.
 */
@Component({
  selector: 'cn-character-builder-page',
  imports: [CharacterBuilder],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="mx-auto w-full max-w-5xl p-4 sm:p-6"><cn-character-builder /></div>`,
})
export class BuilderPage {}
