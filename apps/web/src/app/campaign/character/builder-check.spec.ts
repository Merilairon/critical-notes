import { getRuleset, indexCharacterContent, type CharacterBuild, type ResolvedEntity, type RulesetId } from '@cn/fivetools';
import { anchorFieldOf, checkCounts, checkSentence, fieldAnchor, fieldWarnings, runCheck, saveBlocked, technicallyInvalid, type CheckEntry, type RuleCheck } from './builder-check';

const ent = (kind: string, uid: string, name: string, data: Record<string, unknown> = {}): ResolvedEntity =>
  ({ kind, prop: kind, identity: uid, uid, name, source: 'xphb', data, raw: {}, file: null }) as unknown as ResolvedEntity;

/** The browser's world: identifiers only (the options route) plus the engine-side skills. */
const content = () =>
  indexCharacterContent([
    ent('class', 'class:fighter|xphb', 'Fighter'),
    ent('race', 'race:human|xphb', 'Human'),
    ent('background', 'background:soldier|xphb', 'Soldier'),
    ent('item', 'item:chain-mail|xphb', 'Chain Mail'),
    ent('language', 'language:common', 'Common'),
    ent('language', 'language:elvish', 'Elvish'),
    ...Object.entries({ athletics: 'str', arcana: 'int', perception: 'wis' }).map(([name, ability]) => ent('skill', `skill:${name}`, name, { ability })),
  ]);

const build = (over: Partial<CharacterBuild> = {}): CharacterBuild => ({
  abilityMethod: 'standard',
  baseAbilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
  speciesUid: 'race:human|xphb',
  backgroundUid: 'background:soldier|xphb',
  classes: [{ classUid: 'class:fighter|xphb', level: 1 }],
  ...over,
});

const rules = getRuleset('2024' as RulesetId);

describe('the panel grammar under D11 warn-only (§3)', () => {
  it('a complete-enough build leaves the required choices alone: their warnings are gone', () => {
    const check = runCheck(build({ languages: ['common', 'elvish'] }), rules, content());
    expect(check.warnings.some((w) => w.field === 'speciesUid' || w.field === 'backgroundUid')).toBe(false);
    expect(check.warnings.some((w) => w.field === 'languages')).toBe(false);
    // What stays is the honest marker of the browser's world: the stub class carries no hit die
    expect(checkSentence(check)).toBe('Rule check: 1 marker.');
  });

  it('an unknown uid is a TECHNICAL error — the one thing that can disable Save (D7)', () => {
    const check = runCheck(build({ classes: [{ classUid: 'class:nope|xphb', level: 1 }] }), rules, content());
    expect(check.technical.some((e) => e.message.includes('unknown class'))).toBe(true);
    expect(saveBlocked(check).blocked).toBe(true);
    expect(saveBlocked(check).reason).toContain('unknown class');
  });

  it('a rule violation is a warning: it never blocks anything and its sentence says so', () => {
    // 28 points spent: the point-buy method violated
    const overspent = runCheck(
      build({ abilityMethod: 'pointBuy', baseAbilities: { str: 15, dex: 15, con: 15, int: 15, wis: 10, cha: 8 } }),
      rules,
      content(),
    );
    expect(overspent.warnings.some((w) => w.message.includes('above the 27-point budget'))).toBe(true);
    expect(saveBlocked(overspent).blocked).toBe(false); // D11: warn only — Save stays enabled
  });

  it('reader markers are the ◇ group, rule findings the △ group (the codes decide, never a colour)', () => {
    // An unfetched class: its hit die is unknown — an honest marker, not a warning
    const stubOnly = indexCharacterContent([ent('class', 'class:fighter|xphb', 'Fighter')]);
    const check = runCheck(build(), rules, stubOnly);
    expect(check.markers.some((m) => m.message.includes('no hit die'))).toBe(true);
    expect(check.warnings.some((w) => w.message.includes('no hit die'))).toBe(false);
  });

  it('a missing required choice is a warning that stays (unmade choices never disappear)', () => {
    const check = runCheck(build({ speciesUid: null }), rules, content());
    expect(check.warnings.some((w) => w.message === 'no species chosen' && w.field === 'speciesUid')).toBe(true);
  });

  it('the counts line and the live-region sentence are words first', () => {
    // A synthetic grouped check (the grammar helpers read the groups only; the sheet is not under test)
    const check = runCheck(build(), rules, content());
    const note = (message: string, kind: 'warning' | 'marker'): CheckEntry => ({ message, field: null, anchor: null, kind });
    const synthetic: RuleCheck = { ...check, technical: [], warnings: [note('a', 'warning')], markers: [note('b', 'marker')] };
    expect(checkSentence(synthetic)).toBe('Rule check: 1 warning, 1 marker.');
    expect(checkCounts(synthetic)).toBe('1 warning · 1 marker');
  });
});

describe('field targeting (§10.2: inline first, aria-invalid only for technical errors)', () => {
  it('a build field maps onto a stable DOM anchor', () => {
    expect(fieldAnchor('baseAbilities.str')).toBe('cn-bld-f-baseabilities-str');
    expect(fieldAnchor('equipmentChoice')).toBe('cn-bld-f-equipmentchoice');
    // 1.6.3 (D41): a per-class prepared warning field anchors to the one prepared grid the stepper edits
    expect(anchorFieldOf('spells.preparedByClass.class:cleric|phb')).toBe('spells.prepared');
    expect(fieldAnchor(anchorFieldOf('spells.preparedByClass.class:cleric|phb'))).toBe(fieldAnchor('spells.prepared'));
    expect(anchorFieldOf('spells.prepared')).toBe('spells.prepared');
    expect(anchorFieldOf('spells.cantrips')).toBe('spells.cantrips');
  });

  it('aria-invalid marks only technical errors — a warned field is legal to save', () => {
    const overspent = runCheck(build({ abilityMethod: 'pointBuy', baseAbilities: { str: 15, dex: 15, con: 15, int: 15, wis: 10, cha: 8 } }), rules, content());
    expect(technicallyInvalid(overspent, 'baseAbilities')).toBe(false);
    const broken = runCheck(build({ classes: [{ classUid: 'class:nope|xphb', level: 1 }] }), rules, content());
    expect(technicallyInvalid(broken, 'classes')).toBe(true);
  });

  it('the inline notes of a field are its warnings and markers, keyed for aria-describedby', () => {
    const overspent = runCheck(build({ abilityMethod: 'pointBuy', baseAbilities: { str: 15, dex: 15, con: 15, int: 15, wis: 10, cha: 8 } }), rules, content());
    const notes = fieldWarnings(overspent, 'baseAbilities');
    expect(notes.length).toBeGreaterThan(0);
    expect(notes.every((n) => n.kind === 'warning' || n.kind === 'marker')).toBe(true);
  });

  it('the derived snapshot rides along, so the scores step shows honest totals', () => {
    const check = runCheck(build(), rules, content());
    expect(check.sheet.derived.abilities.str).toBe(15);
    expect(check.sheet.derived.level).toBe(1);
  });
});
