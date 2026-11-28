# Kingdom Turn in Discord — Design

## Intent

Run a whole PF2e Kingmaker kingdom turn from Discord, between sessions, with the same model as the rest of Discord Roller: Foundry may be closed; rolls use real numbers synced from the world; the GM approves changes from a DM; Foundry applies them the next time a GM has the world open.

The kingdom lives in **PF2e Kingmaker Tools** (v6.x), optionally extended by **V&K Kingdom Turn Helper**. We read its data and write simple numeric changes back. We never replace its sheet.

## Goals

- Players roll kingdom activities from Discord with the kingdom's modifier, judged against the right DC, with the outcome text shown.
- The GM gets a DM per activity roll with **Apply** buttons for the numeric effects in the outcome (Unrest, RP, Resource Dice, Fame, commodities, ruins, and the outcome's modifiers).
- The GM can drive the non-activity turn steps from Discord: collect resources, pay consumption, adjust unrest, event check, end turn.
- `/kingdom` shows the kingdom's current state (level, Control DC, RP, Unrest, ruins, commodities, Fame).
- Everything is imported into Foundry chat, like other rolls.

## Non-goals

- Building structures, claiming hexes, settlement changes, army activities, leveling the kingdom and choosing feats. Those stay in Foundry.
- Exact parity with every Kingmaker Tools modifier source (see Modifiers).
- Any kingdom system other than Kingmaker Tools.

## Anti-goals

- Corrupting the kingdom sheet. Writes are small deltas on known fields, applied to a fresh copy of the flag, never a stale snapshot.
- Kingdom DCs leaking to players (same rule as other rolls).

## Constraints

- Kingmaker Tools has no public API for computed modifiers. The kingdom is the `pf2e-kingmaker-tools.kingdom-sheet` flag on the **party actor**. Activities come from its `dist/kingdom-activities.json` plus `kingdom.homebrewActivities` (which overrides by id), minus `kingdom.activityBlacklist`. Text comes from its i18n keys.
- A direct `setFlag` skips Kingmaker Tools' `beforeKingdomUpdate`, so we handle ruin overflow ourselves.
- The module only acts while a GM has the world open. The bot only knows what was last synced.

## Approaches

1. **Rolls and outcomes only.** The GM applies effects by hand. Smallest, but the GM does all the bookkeeping.
2. **Rolls plus Apply buttons for numeric changes, plus the turn steps (chosen).** Covers most of a turn's work. Writes stay small and predictable.
3. **Full automation, including building and claiming hexes.** Writes deep into Kingmaker Tools' structures and settlements. Large and fragile across its updates.

The user picked 2.

## The design

### Snapshot (module → bot)

When the world is a PF2e world with Kingmaker Tools active and a party actor carries the flag, the sync adds `kingdom` to the world snapshot:

- `name, level, controlDC, size, unrest, fame {now, type}, resourcePoints {now, next}, resourceDice {now, next}, consumption`
- `resourceDie` (d4–d12 by size), `resourceDiceCount` (4 + level + `resourceDice.now`)
- `commodities {food, lumber, luxuries, ore, stone}` with `storage`
- `ruin {corruption, crime, decay, strife: {value, threshold, penalty}}`
- `leaders {role: {name, discordId?, vacant, invested}}` (names only, matched to linked players where possible)
- `skills {agriculture…wilderness: {mod, rank, ability, breakdown}}`
- `groups [{name, negotiationDC}]`, `eventDC`
- `activities [{id, title, phase, skills {skill: minRank}, dc: number|'custom'|null, outcomes {criticalSuccess…criticalFailure: {text, effects[], modifiers[]}}}]`

The DC is resolved in the module: control → Control DC; negotiation → per group (the activity's DC becomes "pick a group"); `negotiationOrControl` → the higher; `custom`/`scouting`/`event` → `custom` (the GM sets it); plus `dcAdjustment`.

`effects` are parsed from Kingmaker Tools' resource tokens in the outcome text (`@gain1Unrest`, `@lose2ResourcePoints`, `@gain1d4ResourcePointsNextTurn`, …), using the same pattern as its `ResourceButton` regex. Dice amounts are rolled by the bot when the GM clicks Apply. The tokens are stripped to readable text ("gain 1 Unrest").

A change to the party actor's flag triggers a re-sync (the existing debounced auto-sync).

### Modifiers

Computed in the module from the flag, following Kingmaker Tools' rules:
- ability mod; proficiency by rank and `settings.proficiencyMode`;
- invested leader status bonus;
- vacancy penalties (with the vacant-Ruler extra);
- Unrest status penalty;
- ruin item penalties;
- `kingdom.modifiers` whose `applyIf` only uses `@skill`, `@ability` and `@phase`;
- stacking: highest bonus and lowest penalty per type, untyped all stack.

With `settings.automateStats` on (Kingmaker Tools' default), ability scores, skill ranks and ruin thresholds are computed as Kingmaker Tools does (`parseAbilityScores`, `parseSkillRanks`, `parseRuins`) from its charters, heartlands, governments, features and feats JSON; the module passes the computed ruin thresholds to the apply step.

**Left out of v1, and shown as such in `/kingdom`:** structure bonuses, feat and feature modifiers, leadership-modifier mode, army penalties and activity-specific modifiers. Each roll also takes a `modifier:` option (as `/roll` does), so the table can add a missing bonus by hand.

### Discord commands

- `/kingdom` (anyone in a linked channel): status card.
- `/kingdom roll activity:<autocomplete> skill:<autocomplete> [group:] [modifier:] [secret:]` (linked players and GMs):
  - Activities are filtered to the ones the kingdom allows. Skills are filtered to those the activity lists whose rank meets the minimum.
  - The roll is judged at once when the DC is known (no GM DM needed just to set it). The public card shows the outcome and the outcome text, never the DC.
  - The GM DM shows the outcome and the **Apply** buttons. With nothing to apply, there is no DM, matching the rule shipped in 0.3.3.
- GM only:
  - `/kingdom collect`: rolls the resource dice (count × die) and queues RP + worksite commodities.
  - `/kingdom upkeep`: pay consumption (food) and the Unrest adjustment.
  - `/kingdom event`: flat event check against `eventDC`; the result is posted.
  - `/kingdom endturn`: queues Kingmaker Tools' end-of-turn rollover.
- Hero Point rerolls don't apply to kingdom rolls; the Fame reroll does (see decision 8).

### Apply (bot → module)

A new action type `kingdom` with `ops`: a list of `{path, delta}`, `{path, set}`, `{op: 'addModifier', modifier}` or `{op: 'endTurn'}`.

The module:
1. reads a fresh `deepClone` of the flag;
2. applies the ops on whitelisted paths only: `unrest`, `fame.now`, `resourcePoints.now|next`, `resourceDice.now|next`, `commodities.now.*|next.*`, `ruin.*.value`, `consumption.now`;
3. clamps at 0, and clamps commodities to storage;
4. handles ruin overflow as Kingmaker Tools does: value above threshold and penalty below 4 → value 0, penalty +1, chat note;
5. writes with `setFlag`;
6. reports `applied` or `failed` back, which shows in the GM DM as ⏳/✅/⚠️ like damage.

`endTurn` mirrors Kingmaker Tools' end-turn: `now ← next`, `next ← 0` for RP, resource dice and consumption; fame `now ← next`; commodities `now + next` clamped; modifiers' `turns` tick down. If Kingmaker Tools exposes its end-turn later, we switch to calling it.

### Files

- Module: new `scripts/adapters/pf2e-kingdom.js` (read the flag, compute the snapshot, resolve DCs, parse effects); importer gains `kingdomAction`; the sync hook watches the party actor.
- Bot: new `bot/src/kingdom.js` (rolling, effects to ops, the status card); commands, handlers and embeds gain the `/kingdom` paths.
- Tests: fixtures get a `kingdom` block on the Kingmaker test world; module tests cover the modifier math, DC resolution, effect parsing and the apply/clamp/ruin-overflow logic.
- Docs: a wiki page "Kingdom Turn" and a README line.

## Decisions from the builder check (author's calls)

1. **Effects outside the whitelist.**
   - The whitelist also gets `creativeSolutions`, `supernaturalSolutions` and `turnsWithoutEvent` (plain integers).
   - `@…RolledResourceDice` rolls that many resource dice (the kingdom's die) and adds the total to `resourcePoints.now`, or `.next` when the token has `NextTurn`.
   - The turn steps queue plain path ops (`{path, delta}` / `{path, set}`) and `{op: 'endTurn'}`; there is no `{op: 'collect'}`.
   - Ongoing-event tokens and XP are shown as **"apply in Foundry"** notes in the GM DM, with no button. We never write into arrays except `modifiers`.
2. **`@gainMultiple…` tokens** (scaled by an amount the player chooses): v1 shows them as "apply in Foundry" notes.
3. **Upkeep.**
   - `/kingdom upkeep` posts the turn's Unrest increase and pays consumption, each with Apply buttons in the GM DM.
   - The Unrest increase is computed in the module from what Kingmaker Tools' `calculateUnrest` uses: at war, ruler vacancy, and overcrowding and secondary territory where the data allows. Any part that can't be computed is named in the card.
   - Consumption pays food from `commodities.now.food`. On a shortfall, the GM DM offers **Gain 1d4 Unrest** (the Kingmaker rule). Buying the food with RP stays a manual choice.
4. **Event phase.**
   - `/kingdom event` rolls a flat d20 against `eventDC` and posts pass/fail.
   - No event: queue `turnsWithoutEvent +1`. Event: reset it to 0, and the GM DM shows a random event from Kingmaker Tools' `events.json` (title and text) for the GM to run.
5. **Modifier conditions.**
   - The `applyIf` evaluator supports `eq`, `and`, `or` and `not` over `@skill`, `@ability`, `@phase` and `@activity`. With `@activity`, an outcome modifier such as Celebrate Holiday's "last turn" penalty applies on later rolls.
   - A modifier using any other key is skipped and listed in `/kingdom` as "not applied by Discord".
6. **V&K.** Its activities live in `kingdom.homebrewActivities`, which we already read. Its own `turnTracker` setting is ignored. Nothing else is needed.
7. **Turn limits.**
   - Not enforced; the table decides.
   - The bot records kingdom rolls since the last `endTurn`. When a `oncePerRound` activity is rolled again, the GM DM notes "already done this turn".
8. **Fame/Infamy reroll.**
   - Yes. A **Reroll (Fame)** button appears while `fame.now > 0`, like the Hero Point reroll, and queues `fame.now -1`. The new roll replaces the old.
   - Fortune activities can't be rerolled.
9. **Several party actors with the flag:** the first one found is used, matching V&K.

## Left to the builder

- The exact embed layouts and button labels, within the existing style.
- How to word the outcome text after the tokens are stripped.
- Autocomplete ordering (by phase: upkeep, commerce, leadership, region, civic).
