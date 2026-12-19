# Accessibility pass — the character screens (task G4.2, release 1.5 wave 10)

**Date:** 2026-12-19 · **Auditor:** Accessibility Auditor · **QA:** Evidence Collector

WCAG 2.1 AA on the sheet, the builder, the level-up wizard and the rule-check panel: keyboard path, focus,
live regions, contrast in both themes, text at 200%, 320 px. Evidence below; defects fixed or filed with an
owner; what was not tested is listed at the end, per the acceptance criteria.

## Method

- **Automated axe runs** — `e2e/characters-a11y.spec.ts` (axe-core 4.14.1 via `@axe-core/playwright`, a dev
  dependency, never shipped), scoped to the character components, in BOTH themes (light and dark via `cn.theme`,
  asserting the `.dark` class is really on). The C3.1/C3.2 runs (sheet and builder at 1280/390/320 px) were
  re-run for this pass and extended with the states they did not name (below) — including, after the QA rounds,
  every wizard choice step analyzed separately at 1280/390/320 px, the findings panel at all three widths with
  the panel expanded, and the persisted-findings sheet in both themes. Full file: **31/31 passed, 0 violations
  in every analysis** (`/tmp/a11y-g42h.log`, the final run after the last assertion-placement fix; earlier
  fix-pass runs: `/tmp/a11y-g42e.log` 26/26 and `/tmp/a11y-g42g.log` 31/31). Two red runs from the spec's development are kept for auditability:
  `/tmp/a11y-g42.log` (a strict-mode label collision) and `/tmp/a11y-g42b.log` (a badge locator that missed
  list-rendered markers) — both were test bugs, fixed in the spec.
- **Keyboard, focus, live regions** — the existing specs, re-run for this pass: `e2e/characters-builder.spec.ts`
  **12/12** (including "the keyboard and focus contract: a step change moves focus to the heading and announces
  it, the panel focuses fields" and "keyboard-only completion: a whole build through arrows, Space, Enter and
  typing — never a mouse"), `e2e/characters-levelup.spec.ts` **16/16** (including "keyboard-only: Escape
  closes with the opener refocused, and a Fighter 2 to 3 levels up without a mouse")
  (`/tmp/kb-g42.log`), and `e2e/characters-sheet.spec.ts` **10/10** — among them "a stale tracking edit (409)
  shows the fresh values and keeps focus", "the viewer-permission states (D18) and focus handling" and "a peer
  tracking change reaches a second viewer live, announced as a diff" (`/tmp/a11y-g42f.log`).
- **Contrast** — axe's `color-contrast` rule runs inside every axe analysis above, in both themes; the property
  delete `✕` was measured in the browser during F1.1 (4.11:1 light, 3.56:1 dark, both ≥ 3:1).

## States covered (axe 0 violations in each)

| State | Widths | Themes | Run |
|---|---|---|---|
| Sheet view, settled (derived rows, tracking band open) | 1280 / 390 / 320 | light + dark | 6 runs |
| Builder, step 1 | 1280 / 390 / 320 | light + dark | 6 runs |
| Level-up wizard: entry, What changes, Subclass, Spells, Hit points, Summary — **each state analyzed separately** | 1280 / 390 / 320 | light + dark | 6 runs × 6 analyses |
| **Builder with rule findings in the panel** (walked until the △ Warnings heading shows; below lg the collapsed panel is opened first; panel included explicitly) | 1280 / 390 / 320 | light + dark | 6 runs (G4.2) |
| **Sheet with persisted findings** — a warn-only save with an unmade choice; the △ badge asserted by its own message ("skill choices not made") and ◇ "not checked" badges asserted present before the run | 1280 | light + dark | 2 runs (G4.2) |
| **Properties panel** (open, two definitions listed) — no standing axe coverage before this pass (F1.1's note) | 1280 | light + dark | 2 runs (G4.2) |
| **200% text-resize proxy** — 640 px viewport (half of 1280, the 200%-zoom equivalent); sheet and builder keep their content and reflow, checked with the standing `expectNoSidewaysScroll` helper (documentElement, main, per-element right edge) | 640 | light | 1 run (G4.2) |

## Defects found this pass

None in the app. Every run above returned 0 violations; the keyboard, focus and live-region specs passed
unchanged. The QA round found **coverage gaps in this pass's own evidence** — the wizard's choice steps were
clicked through but never analyzed, the findings panel was only axed at 1280, and the sheet spec's
focus/live-region tests were not re-run — plus test-quality issues (no theme-class assertion, a non-specific △
locator, a hand-rolled overflow check). All were fixed in `e2e/characters-a11y.spec.ts` and re-run green; the
table above is the corrected coverage. The second QA round found one residual gap — the findings panel was still
not axed at 320 px — and three nits (the proxy test's missing theme assertion, the light-only persisted-findings
sheet, the wizard missing 390 px); all four were closed by extending the coverage (31/31), not by dispositioning.
The two red runs kept in `/tmp` (`a11y-g42.log`, `a11y-g42b.log`) were
test-expectation bugs found while extending the spec (a strict-mode label collision, a badge locator that
missed list-rendered markers), not app defects.

## Previously filed gaps — dispositioned

- **Facet-form phone reference links under 44 px** (class, species, background, subclass; measured 46–93 × 20 px
  during C7.1; the phone e2e legs skip `cn-facet-form` for target size): confirmed as a real gap, **filed in
  PROJECT.md §7 with the Frontend Developer as owner** (a phone target-size treatment for those links). Not
  fixed in 1.5 — a layout change this late in certification needs its own pass.
- **§14.2 editor-distance figure not re-measured with the tracking band** (filed from C7.1): still not
  re-measured; remains filed with the Frontend Developer (noted in the same §7 entry).

## What was not tested (listed per the acceptance criteria)

- **A screen reader pass** — no screen reader exists in this environment (no orca, no NVDA; speech-dispatcher
  and espeak are present but are text-to-speech, not a screen reader). The stepper and the rule-check panel
  were therefore verified through their ARIA structure (axe) and the keyboard/focus/live-region specs, not
  through a real screen reader. Recommended before or at the first external demo.
- **A real 200% browser zoom** — the 200% check above is a viewport-halving proxy (640 CSS px), not an actual
  zoom; text-only zoom (without layout change) was not exercised.
- **Windows High Contrast / forced-colors mode**, voice control, and switch access.
- **The app chrome outside the character components** — owned by the screens that own it (their own axe
  evidence); this pass scoped to `cn-character-sheet`, `cn-character-builder`, `cn-rule-check-panel`,
  `cn-level-up` and `cn-properties-panel`.
- **Cognitive-accessibility review** beyond the automated rules (plain-language review of the builder's
  messages) — not performed.

## Conclusion

axe 0 violations in every state run — 31/31 in the axe spec, every wizard step analyzed separately at 1280,
390 and 320 px in both themes, the findings panel at all three widths with the panel expanded, the
persisted-findings sheet in both themes — plus keyboard-only
completion, focus handling and live-region announcements verified by their specs (builder 12/12, level-up
16/16, sheet 10/10). No app defects; the two previously filed gaps are dispositioned (one filed in §7 with an
owner, one still filed). The not-tested list above is the honest boundary of this pass.
