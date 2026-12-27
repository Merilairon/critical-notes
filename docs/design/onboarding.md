# Guided first campaign and empty states — design note (release 1.7, task I10.1)

Signed decision: **D59** (onboarding guide shape, plan OD7(a)). Plan: `docs/plans/1.7.md`. PRD: §10 I10. Supports the "first evening" goal (the G4.3 first-evening test).

## 1. Current state (verified at `ec82400`)

- Campaign creation already captures name, description, **rules edition** (radio cards with core books) and the cross-edition toggle (`apps/web/src/app/campaigns/campaign-list.ts`); `create()` navigates straight to the campaign overview. Edition choice is NOT rebuilt by this release.
- The overview's empty state is one line ("Nothing yet — create a page to get started.", `apps/web/src/app/campaign/views/overview.ts:55–56`); other views have similar minimal or no empty states.
- Invites live in the members panel (`apps/web/src/app/campaign/members-panel.ts`).

## 2. First-run checklist contract (D59)

Shown on the campaign **overview** for a new campaign, until completed or dismissed:

1. **Create a session** — deep-link into the existing page-creation flow with type `session`.
2. **Create an NPC** — deep-link into page creation with type `npc`.
3. **Invite a player** — deep-link into the members panel's invite flow.

Each step is a link into the flow that already exists — the checklist adds no new creation machinery. Progress is **derived from real state, not stored flags**: a step reads complete when its artifact exists (a session page exists; an NPC page exists; a second member exists). This keeps D54's `last_seen_at` the release's **only** app-schema migration — no second marker column.

- **Dismissal** is client-side (`localStorage`, keyed per campaign + user): no server state, no migration; the honest limit (per-browser) is stated in the UI copy. The checklist also auto-hides once all three artifacts exist.
- Completed steps stay completed (derived state cannot regress unless the artifact is deleted — deletion un-completes the step honestly).
- Phone (390 px): steps stack, targets ≥ 44 px, axe clean, light and dark.

## 3. Empty states

Each view's empty state names the one action that fills it (copy confirmed by the owner at the wave-1 review 2026-12-26, D61):

| View | Empty-state copy (draft) | Action link |
|---|---|---|
| Overview | "This campaign is empty. Start with a session page for your next game night." | Create a session |
| Sessions | "No sessions yet. A session page holds the night's notes and recaps." | Create a session |
| NPCs | "No NPCs yet. Add the innkeeper, the quest giver, the rival." | Create an NPC |
| Locations | "No locations yet. Pin down where the story happens." | Create a location |
| Quests | "No quests yet. Track what the party has promised." | Create a quest |
| Members (solo DM) | "You're the only one here. Invite a player to share the table." | Invite a player |

## 4. First-evening measure

The G4.3 harness (three outside players, timed) can be re-run against the new onboarding as an extra release-gate leg — **owner call**, not assumed (plan §7). The checklist's success measure: a new DM reaches a created session + NPC + invited player without outside help.

## 5. Out of scope

A multi-step modal wizard (D59's option (c)); server-side progress storage; onboarding for players joining by invite (the invite page already carries its own flow — flag to the UX Researcher if it needs love).
