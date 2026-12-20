/**
 * Rules content readers (C1.2): the typed options model over the 5etools class, subclass, class
 * feature, species, background, feat, spell and equipment data. Pure readers — no I/O; callers pass
 * loaded dataset objects. Both data shapes and reprints go through the `edition` module; anything the
 * data does not describe is a typed "choose by hand" marker (docs/design/character-rules.md §14.3),
 * and unknown shapes produce markers, not exceptions.
 */
export * from './types';
export * from './markers';
export * from './parse';
export * from './proficiencies';
export * from './spellcasting';
export * from './equipment';
export * from './offer-map';
export * from './content';
export * from './class';
export * from './subclass';
export * from './species';
export * from './background';
export * from './feat';
export * from './spell-item';
export * from './build';
export * from './validate';
export * from './levelup';
export * from './rest';
