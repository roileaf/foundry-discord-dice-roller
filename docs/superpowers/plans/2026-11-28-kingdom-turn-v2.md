# Kingdom Turn v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Structure bonuses and settlement consumption/RD/storage in kingdom math; event checks in Discord; activity costs and "choose one" options as GM buttons; a per-turn tracker message.

**Architecture:** The module reads settlement scenes' structure tokens in Foundry and ports KMT's evaluation into a new pure lib (`scripts/lib/kingdom-settlements.js`), feeding the existing `buildKingdom` math. Events, costs and choice groups are added to the snapshot and to `applyKingdomOps` (new ops). The bot gains `/kingdom eventroll`, `/kingdom turn`, option and cost buttons, and a tracker in `bot/src/kingdom-turn.js`.

**Tech Stack:** Node 22 ESM, `node:test`, discord.js 14 raw JSON, Foundry v14 module JS.

**Spec:** `docs/superpowers/specs/2026-11-28-kingdom-turn-v2-design.md` (builds on `2026-11-28-kingdom-turn-design.md`).

## Global Constraints

- KMT reference: `C:/Users/User/AppData/Local/FoundryVTT/Data/modules/pf2e-kingmaker-tools/dist/` (`main.js.map` sourcesContent = Kotlin; `structures.json`, `events.json`). Port faithfully: `EvaluateStructures.kt` (combineBonuses, highestUniqueBonuses, evaluateSettlement), `bonuses/*.kt` (createStructureBonuses, createRulerBonus, createLeaderEventBonus, createStructureEventBonuses), `Scenes.kt` (getStructures, parseStructure), `Consumption.kt`, `CalculateIncome.kt` (getResourceDiceAmount), `Storage.kt`, `KingdomCheckDialog.kt` (HandleEvent), `KingdomRoll.kt` (resolve button rule). Extract Kotlin with script files (inline `node -e` loses regex backslashes here).
- A structure counts only when built: `!slowed && hp.value >= hp.max`. Structure refs `{ref}` resolve against `structures.json`.
- Settlement data is read-only. Writes stay on the kingdom flag through `applyKingdomOps`.
- Write whitelist additions (exact): array `ongoingEvents` via ops `addOngoingEvent`, `setEventStage`, `resolveEvent` only. Everything in v1's whitelist is unchanged.
- Never show GM-set DCs to players. Control DC and event DC are public kingdom-sheet values (v1 ruling).
- Every Discord message stays within limits: ≤5 buttons per row, ≤5 rows, labels ≤80 chars, custom_id ≤100, embed field ≤1024.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Root `npm test` runs module and bot tests.

## Review Focus

1. **A kingdom with no settlements, a missing scene, or a structure token whose actor was deleted.** The snapshot still builds, bonuses are 0, and nothing throws. Test in Task 1 and Task 2.
2. **A choice group whose text doesn't match "either … or".** Fall back to independent buttons and add the note "check the outcome text: it may be a choice". Test in Task 6.
3. **Pressing a second option after one was applied.** It is refused ("Another option was chosen"). Test in Task 6.
4. **An event roll for an event that is no longer ongoing** (resolved since the last sync). It is refused with "That event isn't ongoing anymore". Test in Task 5.
5. **The tracker message was deleted, or the bot lost access.** The next update reposts it silently and never fails the roll. Test in Task 7.

---

### Task 1: Settlement and structure evaluation (module lib)

**Files:**
- Create: `scripts/lib/kingdom-settlements.js`
- Test: `scripts/lib/kingdom-settlements.test.js`

**Interfaces:**
- Produces:
  - `settlementsOf(kingdom, sceneInfo, structuresById)`, where `sceneInfo = {[sceneId]: {name, structures:[{data, slowed, hp:{value,max}}], blockLevel?}}`.
    - Returns `[{sceneId, name, type:'settlement'|'capital', level, size:'village'|'town'|'city'|'metropolis', built:[structureData]}]`.
    - The level follows KMT: `manualSettlementLevel`/`lots` vs `blockLevel` when `settings.autoCalculateSettlementLevel`.
    - The size follows KMT's level bands.
  - `structureBonuses(current, capital, kingdom)` → `[{type:'item', value, applyIf}]`. KMT stacking and caps, plus the capital when `settings.includeCapitalItemModifier`.
  - `rulerBonus(settlements)` → number (highest `leadershipActivityRules` value, else 0).
  - `structureEventBonus(current, kingdom)` → number.
  - `leaderEventBonus(level)` → 1/2/3.
  - `settlementConsumption(settlements)` → `{total, surplus}`.
  - `settlementResourceDice(settlements, kingdom)` → number (0 unless `settings.settlementsGenerateRd`).
  - `settlementStorage(settlements)` → `{food, lumber, luxuries, ore, stone}`.

- [ ] **Step 1: Write failing tests**, with exact values derived from the Kotlin and real `structures.json` entries:
  - A town with two built structures sharing a `stacksWith` group and the same skill bonus: summed, capped at the town's max item bonus.
  - A third, unbuilt structure (`slowed`, or `hp.value < hp.max`) is ignored.
  - The capital is included only with `includeCapitalItemModifier`.
  - Consumption for a village, town, city and metropolis, with and without `consumptionReduction` (stacking and non-stacking).
  - Resource dice: 0 when the setting is off; town/city/metropolis values per `maximumCivicRdLimit` when on.
  - Storage sums the built structures.
  - No settlements → all zero, empty bonuses (Review Focus 1).
- [ ] **Step 2:** Run `node --test scripts/lib/kingdom-settlements.test.js`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** by porting the Kotlin. Note any brief-vs-Kotlin difference in the report.
- [ ] **Step 4:** Run. Expected: PASS. Then run the full `npm test`.
- [ ] **Step 5: Commit** "Kingdom settlements: structure bonuses, consumption, RD, storage".

### Task 2: Feed settlements into the snapshot and apply context (module)

**Files:**
- Modify: `scripts/lib/kingdom.js` (`buildKingdom`, `skillModifiers`/activity mods, `consumptionOf`, resource dice, storage, `skippedModifiers`), `scripts/adapters/pf2e-kingdom.js` (gather `sceneInfo`, load `structures.json`, `kingdomApplyContext` storage)
- Test: `scripts/lib/kingdom.test.js`, `scripts/adapters/pf2e-kingdom.test.js`

**Interfaces:**
- Consumes: Task 1 exports.
- Produces:
  - `buildKingdom(..., { settlements })` option: the output of `settlementsOf` plus the current and capital settlements.
  - Snapshot fields:
    - `settlement: {name, type} | null` (the active settlement);
    - `leaderMods: {ruler: n}`, applied to leadership-phase activities when the leader is the ruler;
    - `skills[*].mod` and `activities[*].mods` include structure ITEM bonuses, stacked with the existing modifiers through `stack`;
    - `consumption` includes settlement consumption;
    - `resourceDiceCount` includes settlement RD;
    - `storage` is a per-commodity object `{food,…}` (base + settlement storage).
  - The settlement entries in `collectUnknown` and the consumption unknowns are removed.
  - `kingdomApplyContext(flag)` → `storage` is a per-commodity object. `applyKingdomOps` accepts a number or a per-commodity object.

- [ ] **Step 1: Failing tests:**
  - `buildKingdom` with a settlement whose built structure gives +1 item to Trade → `skills.trade.mod` +1. An existing item bonus of +1 does not stack (the highest wins).
  - An activity bonus → `activities[id].mods`.
  - The ruler bonus → `leaderMods.ruler`.
  - Consumption, RD and storage include settlements.
  - Adapter: `sceneInfo` is built from stub scenes/tokens. A missing scene or deleted actor is skipped (Review Focus 1).
  - `applyKingdomOps` with per-commodity storage clamps each commodity separately.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** "Kingdom: settlement bonuses, consumption, RD and storage in the snapshot".

### Task 3: Bot uses settlement data

**Files:**
- Modify: `bot/src/kingdom.js` (`kingdomRoll` adds `leaderMods[leader]` when `act.phase === 'leadership'`; `statusLines` shows the settlement and per-commodity storage; `NOT_APPLIED` drops "Structure bonuses"; `collectPartial`/`upkeepPartial` read the new fields), `bot/src/kingdom-handlers.js` (pass the leader into `kingdomRoll`), `bot/src/embeds.js` (the card names the settlement when structure bonuses applied), `bot/test/fixtures/worlds.json`
- Test: `bot/test/kingdom.test.js`, `bot/test/kingdom-handlers.test.js`

**Interfaces:**
- Consumes: Task 2 snapshot fields.
- Produces: `kingdomRoll(kingdom, activityId, skill, {modifier, groupIndex, leader, rng})`.

- [ ] **Step 1: Failing tests:**
  - Ruler rolling a leadership activity with `leaderMods.ruler = 2` → total +2. Counselor → +0. A non-leadership activity → +0.
  - Status shows "Settlement: <name>" and per-commodity storage.
  - The not-applied list no longer has "Structure bonuses".
- [ ] **Step 2–4:** RED, implement, GREEN (`npm test`).
- [ ] **Step 5: Commit** "Kingdom bot: ruler bonus, settlement on status".

### Task 4: Events in the snapshot and event ops (module)

**Files:**
- Modify: `scripts/lib/kingdom.js` (`kingdomEvents` → full event shape; `ongoingEvents`; `eventBonuses`), `scripts/lib/kingdom-apply.js` (ops)
- Test: `scripts/lib/kingdom.test.js`, `scripts/lib/kingdom-apply.test.js`

**Interfaces:**
- Produces:
  - `events[]`: `{id, title, text, modifier, traits, continuous, settlementTrait, resolvedOn, stages:[{leader, skills, outcomes:{criticalSuccess…: {text, effects, modifiers}}}], mods:{[skill]: number}}`. `mods` comes from the event's own `modifiers` whose `applyIf` the evaluator supports in the event phase; the rest are listed in `skipped`.
  - `ongoingEvents: [{id, stage, settlementSceneId?}]` (only ids found in `events`).
  - `eventBonuses: {structure: n, leader: leaderEventBonus(level)}`.
  - `globalModifiers` of ongoing events join the skill mods.
  - `applyKingdomOps` ops:
    - `{op:'addOngoingEvent', id, settlementSceneId?}`: push `{id, stage:0, …}`, unless already there.
    - `{op:'setEventStage', id, stage}`.
    - `{op:'resolveEvent', id}`: remove.
    - Each throws on an unknown id where relevant.

- [ ] **Step 1: Failing tests:**
  - The `cult-activity` shape from real `events.json` builds, with stages and outcomes parsed.
  - `addOngoingEvent` twice adds it once.
  - `setEventStage` / `resolveEvent` work by id; an unknown id throws "event not ongoing".
  - An ongoing plague's `globalModifiers` affect the skill mods.
- [ ] **Step 2–4:** RED, implement, GREEN.
- [ ] **Step 5: Commit** "Kingdom events: stages, ongoing events and event ops".

### Task 5: Event checks in Discord (bot)

**Files:**
- Create: none
- Modify: `bot/src/commands.js` (`eventroll` subcommand: `event` STRING autocomplete required, `skill` STRING autocomplete required, `modifier`, `secret`), `bot/src/kingdom.js` (`eventRoll(kingdom, eventId, skill, {stage, leader, modifier, rng})`; `eventPartial` names the event), `bot/src/kingdom-handlers.js` (eventroll, autocomplete, buttons `dr:kevadd`, `dr:kevstage`, `dr:kevresolve`, `dr:kevping`), `bot/src/embeds.js`, fixture
- Test: `bot/test/kingdom.test.js`, `bot/test/kingdom-handlers.test.js`

**Interfaces:**
- Consumes: Task 4 snapshot fields and ops.
- Produces:
  - `eventRoll` partial: `{kind:'kingdom-eventcheck', eventId, stage, skill, dc: controlDC + event.modifier, presetDc:true, …judge, outcomes: stage.outcomes}`. The modifier is `skills[skill].mod + event.mods[skill] + eventBonuses.structure + (leader === stage.leader ? eventBonuses.leader : 0) + modifier`.
  - Event choices: the current event (from the last `kingdom-event` roll this turn) plus `ongoingEvents`.

Behaviour:
- **`/kingdom event` with an event:** the GM DM gets **Ping <stage leader>** (`dr:kevping`) and, for continuous or settlement events, **Add as ongoing event** (`dr:kevadd`).
- **Event check GM DM:**
  - Apply buttons as for activities.
  - **Next stage** (`dr:kevstage`) when there is a further stage and the event is ongoing.
  - **Resolve** (`dr:kevresolve`) on the last stage when the degree is in `resolvedOn` or the event isn't continuous (KMT's rule).
- **A stale event** (not current and not ongoing) → ephemeral "That event isn't ongoing anymore." (Review Focus 4).

- [ ] **Step 1: Failing tests:**
  - An event roll's DC = controlDC + modifier.
  - The leader bonus applies only for the stage's leader.
  - Resolve shows per the rule; Next stage queues `setEventStage`; Add queues `addOngoingEvent`.
  - The stale event is refused.
  - Event autocomplete lists the current and ongoing events.
- [ ] **Step 2–4:** RED, implement, GREEN.
- [ ] **Step 5: Commit** "/kingdom eventroll with stage, ongoing and resolve buttons".

### Task 6: Activity costs and "choose one" options

**Files:**
- Modify: `scripts/lib/kingdom.js` (`parseEffects` tags choice groups; `buildKingdom` adds `activities[].costs` from description tokens), `bot/src/kingdom.js` (`effectsOf` includes costs, tagged `cost:true`), `bot/src/kingdom-handlers.js` (`dr:kopt:<rollId>:<group>:<option>`; refusal after one option), `bot/src/embeds.js` (option and cost buttons; Apply all skips choice groups; fallback note)
- Test: `scripts/lib/kingdom.test.js`, `bot/test/kingdom.test.js`, `bot/test/kingdom-handlers.test.js`

**Interfaces:**
- Produces:
  - Effect field `choice: {group: number, option: number}` when the outcome text matches `/choose one/i` with `either … or` (effects before "or" are option 1, after are option 2).
  - `parseEffects` returns `possibleChoice: true` when the text says "choose one" but doesn't split cleanly (Review Focus 2).
  - `activities[].costs: Effect[]`, from the description's `@lose…`/`@gain…` tokens. When there is more than one cost, they share a choice group with one option per cost.

- [ ] **Step 1: Failing tests:**
  - Capital Investment critical failure (real en.json text) → two options: option 1 = rolled RD + Crime, option 2 = 1 Crime.
  - Establish Work Site description → costs as one choice group, one option per terrain.
  - Claim Hex → a single cost, no group.
  - Bot:
    - option buttons appear;
    - choosing option 2 queues its effects and marks option 1 "not chosen";
    - pressing option 1 afterwards → "Another option was chosen" (Review Focus 3);
    - Apply all skips choice groups;
    - a possibleChoice outcome shows the note.
- [ ] **Step 2–4:** RED, implement, GREEN.
- [ ] **Step 5: Commit** "Kingdom: activity costs and choose-one options".

### Task 7: Turn tracker (bot)

**Files:**
- Create: `bot/src/kingdom-turn.js`
- Modify: `bot/src/store.js` (`kingdomTurn` get/set per world), `bot/src/kingdom-handlers.js` (update hooks after each kingdom action; `/kingdom turn` subcommand reposts), `bot/src/commands.js`
- Test: `bot/test/kingdom-turn.test.js`, `bot/test/kingdom-handlers.test.js`

**Interfaces:**
- Produces:
  - `turnSummary(rolls, kingdom)` → embed. It is pure, built from the kingdom rolls since the last `kingdom-endturn`:
    - Upkeep ✅/⏳;
    - Collect ✅/⏳;
    - Commerce: Collect Taxes, Improve Lifestyle and Trade Commodities with outcome icons;
    - Activities grouped by leader (role: name), each with an outcome icon;
    - Event: none, rolled or happened (name);
    - End turn ✅ closes it.
  - `updateTracker(worldId, channelId)` in handlers.
    - It edits the stored message, or posts a new one when there's none or the message is gone.
    - It never throws to the caller (try/catch + `log.warn`, Review Focus 5).

- [ ] **Step 1: Failing tests:**
  - `turnSummary` for a sequence (upkeep, two activities by two leaders, event) has the right lines.
  - After End turn, the next kingdom action starts a new tracker.
  - A deleted tracker message (the fake client's edit throws) → a repost; the roll still succeeds.
  - `/kingdom turn` reposts.
- [ ] **Step 2–4:** RED, implement, GREEN.
- [ ] **Step 5: Commit** "Kingdom turn tracker".

### Task 8: Docs, deploy (controller, after the final review)

- [ ] **Step 1:**
  - Wiki `Kingdom-Turn.md`: structure bonuses and the settlement used; events and `eventroll`; costs; choose-one; tracker. Commands.md: `eventroll` and `turn`. Remove the gaps now closed from Limits.
  - `CHANGELOG.md`: `## 0.5.0`.
- [ ] **Step 2:** Copy `bot/src`, run `npm run register`, restart the bot.
- [ ] **Step 3:** Commit and push both repos.
