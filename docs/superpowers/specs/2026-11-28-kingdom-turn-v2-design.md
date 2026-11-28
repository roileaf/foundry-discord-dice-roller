# Kingdom Turn v2: settlements, events, costs, choices, turn tracker

Builds on `2026-11-28-kingdom-turn-design.md` (v1, shipped in 0.4.0). The same model applies: the module reads Kingmaker Tools (KMT) data in Foundry and syncs it; the bot rolls, judges and offers GM Apply buttons; Foundry applies approved changes when a GM has the world open.

## Intent

Close the remaining gaps between a Discord kingdom roll and the KMT sheet, and make the rest of the turn playable from Discord: event checks, activity costs, "choose one" outcomes, and a visible turn tracker.

## Goals

1. **Structure bonuses** count in kingdom checks, as KMT computes them.
2. **Settlement consumption, settlement resource dice and settlement storage** count in upkeep, collect and the storage cap.
3. **Event checks** can be rolled in Discord, stage by stage, with Apply buttons, including continuous events.
4. **Activity costs** written in an activity's description (Claim Hex, Establish Work Site, …) are offered as Apply buttons with the roll.
5. **"Choose one" outcomes** show their alternatives as separate options; applying one closes the others.
6. **A turn tracker** message shows the turn's steps and which leaders have acted.

## Non-goals

- Building structures, paying structure construction costs, claiming hexes on the map, settlements and armies. These stay in Foundry (as in v1).
- Leadership-modifier mode.
- Auto-advancing event stages (KMT doesn't either; the GM moves stages).

## Anti-goals

- Writing into structure actors, scenes or settlement data. Settlement data is read-only.
- Enforcing turn limits. The tracker shows; it doesn't block.

## What the research found (KMT 6.4.1)

- **Settlements:** `kingdom.settlements[] {sceneId, type: 'settlement'|'capital', lots, level, manualSettlementLevel, …}` and `kingdom.activeSettlement` (a sceneId). Structures are NPC tokens on the settlement scene carrying the `pf2e-kingmaker-tools.structureData` flag: either a full structure or `{ref}` resolved against `dist/structures.json`. A structure counts only when it is built (`!slowed && hp.value >= hp.max`).
- **Structure bonuses** (`EvaluateStructures.kt`, `combineBonuses`, `highestUniqueBonuses`, `createStructureBonuses`):
  - They are grouped by `stacksWith ?: id` (or all stack, under a setting) and capped by the settlement size's max item bonus (optionally capped by kingdom level).
  - The highest bonus per (skill, activity) is kept.
  - Only the **active settlement** counts, plus the capital when `includeCapitalItemModifier` is on.
  - The bonuses become ITEM modifiers with `applyIf` on `@skill`/`@activity`.
  - The ruler bonus (highest `leadershipActivityRules` across all settlements) applies to the ruler in the leadership phase.
  - The structure event bonus (current settlement) and the leader event bonus (+1/+2/+3 when the roller is the event's leader) apply in the event phase.
- **Consumption:** per settlement, `max(0, size consumption − reductions)`, with sizes village 1, town 2, city 4, metropolis 6.
- **Resource dice:** extra resource dice per settlement only when the setting `settlementsGenerateRd` is on: town ≤1, city 1–2, metropolis 1–4 (`maximumCivicRdLimit`).
- **Storage:** the kingdom-size base plus the storage of each settlement's built structures.
- **Events:** `{id, name, description, modifier, traits[], stages[{leader, skills[], criticalSuccess…: {msg, modifiers}}], modifiers, globalModifiers, resolution, resolvedOn[]}`.
  - The DC is the Control DC + `modifier`.
  - Ongoing events live in `kingdom.ongoingEvents[] {id, stage, settlementSceneId?, becameContinuous?}`.
  - The resolve button shows on the last stage when the degree is in `resolvedOn`, or when the event isn't continuous.
- **Costs:** there is no cost field. Costs are `@lose…` tokens in the activity **description**, and are often alternatives (work-site terrain costs). KMT never deducts them automatically; it shows buttons.
- **"Choose one":** plain prose ("Choose one of the following: either … or …"). KMT gives independent buttons and no grouping.
- **Turn progress:** KMT stores none.

## Approaches and choices (author's calls, for approval)

1. **Which settlement's structures count.**
   - (a) KMT's active settlement, plus the capital per its setting. *Chosen:* it's what the sheet shows, so Discord matches it exactly. The card names the settlement.
   - (b) A `settlement:` option on rolls. Deferred; easy to add later.
2. **Activity costs.**
   - (a) Apply buttons in the GM DM, labelled "Cost: …". *Chosen:* costs are often alternatives, and KMT itself never deducts them.
   - (b) Deduct automatically on roll. Rejected: it would charge the wrong alternative.
3. **Event stages.**
   - (a) The GM DM offers **Add as ongoing event**, **Next stage** and **Resolve** buttons, following KMT's own rules for when each shows. *Chosen.*
   - (b) Auto-advance. Rejected, because KMT doesn't.
4. **"Choose one".**
   - (a) Detect the "Choose one … either … or …" text and split its effects into options. *Chosen:* the GM DM shows "Option 1: …" and "Option 2: …" buttons; applying one closes the others, and Apply all skips choice groups.
   - (b) A warning note only. Rejected as too weak.
5. **Turn tracker.**
   - (a) One message in the channel per turn, edited as steps happen. *Chosen.* It's posted on the first kingdom action after End Turn, or with `/kingdom turn`, and it shows Upkeep ✅, Commerce, Activities (by leader), Event ✅ and End turn.
   - (b) An ephemeral status only. Rejected: nobody would see the progress.

## The design

### Module (read-only Foundry data → snapshot)

New pure lib `scripts/lib/kingdom-settlements.js`, ported from the KMT functions above:
- `settlementsOf(kingdom, scenesData, structuresData)` → `[{sceneId, name, type, size, level, structures:[built structure data]}]`.
- `structureBonuses(settlement, capital, kingdom, settings)` → ITEM modifiers `{type:'item', value, applyIf}`.
- `settlementConsumption(settlements)`, `settlementResourceDice(settlements, settings)`, `settlementStorage(settlements)`.
- `rulerBonus(settlements)`, `structureEventBonus(current, settings)`.

The adapter gathers each settlement scene's structure tokens. A structure counts as built when `!slowed && hp.value >= hp.max`, and refs are resolved against `structures.json`. The lib's output then feeds the existing math:
- **Structure bonuses** join the existing modifier stack: skill bonuses go into `skills[skill].mod`, activity bonuses into `activities[].mods`, so stacking stays right.
- **The ruler bonus** goes into a new `leaderMods: {ruler: n}`, applied to leadership-phase activities when the roll's leader is the ruler.
- **The snapshot** gains `settlement: {name, type}` (the active settlement); consumption, `resourceDiceCount` and `storage` include settlements. The "not counted" notes for these go away.
- **Storage for Apply:** `kingdomApplyContext` storage includes settlement storage.

### Events (items 3)

- **Snapshot:** `events[]` gains `{modifier, traits, stages:[{leader, skills, outcomes:{…: {text, effects, modifiers}}}], resolvedOn, continuous}`, parsed like activity outcomes. `ongoingEvents:[{id, stage, settlement?}]` is added, with `eventBonuses: {structure, leaderBonus}`.
- **`/kingdom event`:** when an event happens, the card and the GM DM name it. The GM DM gets **Roll event check**, which pings the stage's leader with a button, plus **Add as ongoing event** for events with the continuous or settlement trait.
- **`/kingdom eventroll event:<ongoing or current> skill:`** (linked players and GMs):
  - DC = Control DC + event modifier.
  - The modifier is the skill mod, plus the event's own modifiers whose `applyIf` the evaluator supports, plus the leader event bonus when the roller holds the stage's leader role, plus the structure event bonus.
  - The outcome text and Apply buttons work as for activities.
  - On the last stage, **Resolve** appears when KMT would show it; **Next stage** appears for ongoing events.
- **New ops** (module whitelist):
  - `{op:'addOngoingEvent', id, settlementSceneId?}`: pushes `{id, stage:0, …}`.
  - `{op:'setEventStage', id, stage}`.
  - `{op:'resolveEvent', id}`: removes the entry.
  - Arrays written: `ongoingEvents` (push, update by id, remove by id) and `modifiers` (as before).

### Costs (item 4)

`buildKingdom` parses `@lose…`/`@gain…` tokens in each activity's **description** into `costs` (the same effect shape). On a roll, the GM DM lists them as "Cost: lose 1 RP" Apply buttons, independent of the outcome. When an activity has more than one cost, they are shown as alternatives (choose one), as below.

### "Choose one" (item 5)

`parseEffects` detects an outcome text matching `/choose one/i` with `either … or …`. Effects before the "or" are option 1 and effects after it are option 2, each tagged `choice: {group, option}`; a description with several costs forms one choice group.
- The GM DM shows one button per option ("Option 1: gain 1 rolled RD + Crime", "Option 2: gain 1 Crime").
- Applying an option applies all its effects and marks the other options "not chosen".
- Apply all skips choice groups.

### Turn tracker (item 6)

The bot store keeps `kingdomTurn[worldId] = {messageId, channelId, startedAfterRollId, steps}`.
- The tracker is created on the first kingdom action after the last `kingdom-endturn` (or with `/kingdom turn`, which reposts it), in the channel of that action.
- It is updated on: upkeep ✅, collect ✅, commerce rolls (Collect Taxes, Improve Lifestyle, Trade Commodities: listed), activity rolls (listed per leader with outcome icons), event ✅, end turn ✅ (which closes the tracker).
- It only shows progress and never blocks a roll.

## Left to the builder

- The tracker and button layouts, within Discord limits (5 buttons a row, 5 rows).
- Exact Kotlin-faithful details of the stacking and caps, verified against KMT sources (`EvaluateStructures.kt`, `Consumption.kt`, `CalculateIncome.kt`, `Storage.kt`, `KingdomCheckDialog.kt`, `KingdomRoll.kt`).
- The heuristics' wording for "choose one" when the text doesn't match the pattern. In that case, fall back to plain independent buttons plus a note.
