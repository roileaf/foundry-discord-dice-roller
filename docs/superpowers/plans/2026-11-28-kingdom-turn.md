# Kingdom Turn in Discord Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run a PF2e Kingmaker Tools kingdom turn from Discord: activity rolls with the kingdom's modifiers, GM Apply buttons for numeric effects, and the upkeep/collect/event/end-turn steps.

**Architecture:** The Foundry module reads the `pf2e-kingmaker-tools.kingdom-sheet` flag on the party actor and adds a `kingdom` block to the world snapshot (pure math in `scripts/lib/kingdom.js`). The bot adds a `/kingdom` command group (`bot/src/kingdom.js` for pure logic, `bot/src/kingdom-handlers.js` for Discord wiring) and queues `kingdom` actions with whitelisted ops. The module applies them to a fresh copy of the flag (`scripts/lib/kingdom-apply.js`).

**Tech Stack:** Node 22 ESM, `node:test`, discord.js 14 raw API JSON, Foundry v14 module JS.

**Spec:** `docs/superpowers/specs/2026-11-28-kingdom-turn-design.md`

## Global Constraints

- Flag: `actor.getFlag('pf2e-kingmaker-tools', 'kingdom-sheet')` on the first actor `game.actors.find(a => a.type === 'party' && a.getFlag('pf2e-kingmaker-tools','kingdom-sheet'))`.
- Activities: `modules/pf2e-kingmaker-tools/dist/kingdom-activities.json`, plus `kingdom.homebrewActivities` (same id replaces), minus `kingdom.activityBlacklist` ids. Text via `game.i18n.localize('pf2e-kingmaker-tools.' + key)`, where titles are `activities.<id>.title`.
- Write whitelist (module side, exact): `unrest`, `fame.now`, `fame.next`, `resourcePoints.now`, `resourcePoints.next`, `resourceDice.now`, `resourceDice.next`, `consumption.now`, `commodities.now.{food,lumber,luxuries,ore,stone}`, `commodities.next.{…same}`, `ruin.{corruption,crime,decay,strife}.value`, `creativeSolutions`, `supernaturalSolutions`, `turnsWithoutEvent`. Arrays: only `modifiers` (push).
- Numbers never go below 0.
- Kingdom DCs are never shown to players (same rule as other rolls). Public cards show the outcome and outcome text only.
- Each new user-visible feature gets on/off settings, default on. Here: world setting `kingdomSync` ("Sync the Kingmaker kingdom to Discord").
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Tests: `npm test` at the repo root runs module lib tests and bot tests.

## Review Focus

1. **Commodity storage clamp must never destroy goods.** Storage synced or computed by size band can be lower than the real storage (Warehouses). Rule: a gain is clamped to `max(storage, current)`; a loss is never clamped by storage. Test in Task 2.
2. **Ruin overflow from a big jump** (value 9 → 13, threshold 10): mirror Kingmaker Tools exactly. Value becomes 0, penalty +1 (only if penalty < 4), one chat note. Test in Task 2.
3. **No kingdom synced** (Kingmaker Tools inactive, no party flag, or setting off): every `/kingdom` subcommand replies ephemerally "No kingdom synced for this campaign…". It never throws. Test in Task 5.
4. **Dice effects rolled at click time and shown with the result** ("gain 1d4 Unrest → 3"). A second click on the same effect is refused while queued or applied. Test in Task 5.
5. **Activities with `dc: 'none'`** (no check) are excluded from roll autocomplete. Numeric-string DCs ("15") become numbers. Test in Task 1.

---

### Task 1: Kingdom snapshot math (module lib)

**Files:**
- Create: `scripts/lib/kingdom.js`
- Test: `scripts/lib/kingdom.test.js`

**Interfaces:**
- Produces:
  - `SKILLS` (16 keys: agriculture, arts, boating, defense, engineering, exploration, folklore, industry, intrigue, magic, politics, scholarship, statecraft, trade, warfare, wilderness)
  - `SKILL_ABILITY` (Kingmaker Tools mapping)
  - `controlDC(kingdom): number`
  - `sizeBand(size): {die:'d4'|…|'d12', storage:4|8|12|16|20, sizeMod:0..4}`
  - `evalApplyIf(applyIf, ctx): boolean|null` (null = unsupported key)
  - `stack(mods): number`
  - `skillModifiers(kingdom): {[skill]: {mod, rank, ability, breakdown:[{label,value,type}]}}`
  - `skippedModifiers(kingdom): string[]`
  - `resolveDc(activity, kingdom, ctrl): number|'custom'|'negotiation'|'negotiationOrControl'|null`
  - `parseEffects(text): {text, effects:[{resource, amount, sign, nextTurn, label}|{manual:true,label}]}`
  - `outcomeModifiers(mods): [{modifier, label}]`
  - `unrestIncrease(kingdom): {total, parts:[{label,value}], unknown:string[]}`
  - `buildKingdom(kingdom, activities, {localize, events}): KingdomSnapshot` (shape below)

KingdomSnapshot:
```js
{ name, level, controlDC, size, unrest, fame:{now,next,type}, resourcePoints:{now,next}, resourceDice:{now,next},
  resourceDie, resourceDiceCount, consumption, commodities:{food,lumber,luxuries,ore,stone}, storage,
  worksites:{food,lumber,luxuries,ore,stone}, ruin:{corruption:{value,threshold,penalty},…},
  leaders:{ruler:{vacant,invested,uuid},…}, skills, skipped:[…], groups:[{name,negotiationDC}],
  eventDC, unrestIncrease, creativeSolutions, supernaturalSolutions,
  activities:[{id,title,phase,fortune,oncePerRound,skills:{skill:minRank},dc,mods:{[skill]:number},outcomes:{criticalSuccess,success,failure,criticalFailure:{text,effects,modifiers}}}],
  events:[{id,title,text}] }
```

- [ ] **Step 1: Write failing tests** (`node:test`). Fixture `K`: level 5, size 30, culture 14, economy 12, loyalty 10, stability 16, skillRanks trade 1 / politics 0, unrest 6, ruin.crime {value 3, threshold 10, penalty 1}, leaders all filled except treasurer vacant (uuid null), counselor invested, settings.proficiencyMode 'none', modifiers `[{name:'Collect Taxes', type:'circumstance', value:1, applyIf:[{eq:['@ability','economy']}], enabled:true, turns:1}]`.
  - `controlDC(K) === 14 + 5 + 1 + 2 === 22`; with `leaders.ruler.vacant=true` → 24.
  - `sizeBand(30)` → `{die:'d8', storage:12, sizeMod:2}`; `sizeBand(9).die === 'd4'`; `sizeBand(100).die === 'd12'`.
  - `skillModifiers(K).trade.mod`: economy +1, trained 2+5=7, treasurer vacant −1 (vacancy), unrest 6 → −2 (status), crime penalty −1 (item), collect taxes +1 (circumstance). Total `= 1+7-1-2-1+1 = 5`. The breakdown lists each piece.
  - `skillModifiers(K).politics.mod`: loyalty 0, untrained 0 (mode none), unrest −2 → `-2`.
  - `evalApplyIf([{eq:['@ability','economy']}], {ability:'economy'}) === true`; `evalApplyIf([{eq:['@leader','ruler']}], {}) === null`.
  - `stack([{type:'status',value:2},{type:'status',value:1},{type:'status',value:-1},{type:'status',value:-3},{type:'untyped',value:1},{type:'untyped',value:1}])` → `2 - 3 + 2 = 1`.
  - `resolveDc({dc:'control', dcAdjustment:2}, K, 22) === 24`; `{dc:'15'}` → 15; `{dc:'custom'}` → `'custom'`; `{dc:'none'}` → null.
  - `parseEffects('You gain @gain1d4Unrest and @lose2ResourcePointsNextTurn. @gain1SquattersEvent')`:
    - effects `[{resource:'Unrest',amount:'1d4',sign:1,nextTurn:false,label:'gain 1d4 Unrest'}, {resource:'ResourcePoints',amount:2,sign:-1,nextTurn:true,label:'lose 2 RP next turn'}, {manual:true,label:'gain 1 Squatters Event'}]`
    - text has tokens replaced by labels, HTML stripped, and `@UUID[...]{Name}` → `Name`.
  - With an extra modifier `{type:'circumstance', value:2, applyIf:[{eq:['@activity','collect-taxes']}]}`: `buildKingdom(...).activities` gives `collect-taxes` `mods.trade === 1` (the existing +1 circumstance on economy stacks to the higher +2, so the extra is +1). The base `skills.trade.mod` stays 5.
  - `buildKingdom(K, [activityControl, activityNone, activityBlacklisted], …).activities` excludes the `dc:'none'` one and the blacklisted id. A homebrew activity with the same id replaces the built-in one.
- [ ] **Step 2: Run `node --test scripts/lib/kingdom.test.js`**. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `scripts/lib/kingdom.js`** with the signatures above and the rules from the spec's Modifiers section:
  - ability mod `floor((score-10)/2)`;
  - proficiency by rank: 0 → `{none:0, half:floor(lvl/2), full:lvl}[proficiencyMode]`; 1–4 → `2*rank + lvl`;
  - invested leader: status `+1` (lvl<8), `+2` (<16), `+3`, on that leader's ability (ruler loyalty, counselor culture, emissary loyalty, general stability, magister culture, treasurer economy, viceroy economy, warden stability);
  - vacancy (counselor culture −1, emissary loyalty −1, treasurer economy −1, viceroy stability −1; general/magister −4 in `army` phase, warden −4 in `region` phase, which are left out of base skill mods and only apply when a phase ctx is given; vacant ruler adds −1 to each vacancy modifier);
  - unrest status −1/−2/−3/−4 at 1/5/10/15;
  - ruin item penalty (corruption → culture, crime → economy, decay → stability, strife → loyalty);
  - `kingdom.modifiers` filtered by `evalApplyIf` with ctx `{skill, ability}` go into the base skill mods.
  - Modifiers whose `applyIf` also uses `@activity` or `@phase` go into each activity's `mods[skill]`: the extra amount that activity gets with that skill. Compute it as `stack(base + matching) − stack(base)`, so stacking stays right. The bot adds `activity.mods[skill] ?? 0` to the roll.
  - Modifiers with any other key (`evalApplyIf` → null) are listed in `skipped`.
  - The result uses `kingdom.abilityScores`/`skillRanks` as stored. Mark `settings.automateStats === true` in `skipped` as "ability scores taken as stored".
  - `unrestIncrease`: `atWar` +1, ruler vacant +1. Overcrowding and secondary territory go in `unknown`.
  - `eventDC`: `max(1, settings.eventDc - turnsWithoutEvent * settings.eventDcStep)` (defaults 16 and 5 when unset).
- [ ] **Step 4: Run `node --test scripts/lib/kingdom.test.js`**. Expected: PASS.
- [ ] **Step 5: Commit** `git add scripts/lib/kingdom.js scripts/lib/kingdom.test.js && git commit -m "Kingdom snapshot math"`.

### Task 2: Applying kingdom ops (module lib)

**Files:**
- Create: `scripts/lib/kingdom-apply.js`
- Test: `scripts/lib/kingdom-apply.test.js`

**Interfaces:**
- Consumes: `sizeBand` from Task 1.
- Produces: `applyKingdomOps(kingdom, ops): {kingdom, notes:string[]}`. Pure: deep-clones the input. Ops:
  - `{path, delta}`, `{path, set}` (whitelisted paths only, else throw `Error('path not allowed: <path>')`)
  - `{op:'addModifier', modifier}`
  - `{op:'endTurn'}`

- [ ] **Step 1: Write failing tests:**
  - `{path:'unrest', delta:2}` on unrest 1 → 3. Delta −5 → 0.
  - `{path:'items', delta:1}` throws `/not allowed/`.
  - Storage clamp: size 30 (storage 12), lumber 10, `+5` → 12. Lumber 15 (above storage), `+2` → 15. Lumber 15, `−3` → 12.
  - Ruin overflow: crime `{value:9, threshold:10, penalty:1}` `+4` → `{value:0, penalty:2}`; notes has 1 entry matching `/Crime/`. Penalty 4 stays 4 and value stays 13.
  - endTurn: `resourcePoints {now:3,next:5}` → `{now:5,next:0}`; same for resourceDice and consumption; fame `{now:1,next:2}` → now 2, next 0. Commodities: now + next clamped by the rule above, next → 0. Modifiers `turns:1` removed, `turns:2` → 1, `turns:0`/null kept.
  - addModifier pushes a copy and doesn't mutate the input array.
- [ ] **Step 2: Run** `node --test scripts/lib/kingdom-apply.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** per the tests. Clamp rule for `commodities.*` gains: `min(max(storage, old), old + delta)`. Storage is `sizeBand(kingdom.size).storage`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** "Apply kingdom ops with whitelist, clamps and ruin overflow".

### Task 3: Module wiring (sync, apply action, chat)

**Files:**
- Create: `scripts/adapters/pf2e-kingdom.js`
- Modify: `scripts/snapshot.js` (add `kingdom`), `scripts/sync.js` (re-sync on party flag change), `scripts/importer.js` (`kingdom` action), `scripts/settings.js` (`kingdomSync` world setting, default true), `scripts/lib/chat.js` (`kindLabel` for `kingdom*` kinds → 'Kingdom'), `lang/en.json` (setting name/hint)
- Test: `scripts/lib/chat.test.js` (kind label)

**Interfaces:**
- Consumes: `buildKingdom` (Task 1), `applyKingdomOps` (Task 2).
- Produces:
  - `kingdomSnapshot(): Promise<KingdomSnapshot|null>`. Null unless the system is pf2e, `game.modules.get('pf2e-kingmaker-tools')?.active`, `kingdomSync` is on, and a party actor has the flag.
  - Module action `kingdom` `{type:'kingdom', rollId, effectIndex, ops}`.

- [ ] **Step 1: Failing chat test:** `rollChatData({kind:'kingdom', label:'Collect Taxes (Trade)', …})` header contains `Kingdom`. Run `npm test`. Expected: FAIL on that test.
- [ ] **Step 2: Implement:**
  - `pf2e-kingdom.js`:
    - fetch the activities JSON once (cached);
    - fetch `modules/pf2e-kingmaker-tools/dist/events.json` and keep `{id, title, text}` with text localized, HTML stripped and capped at 500 chars;
    - call `buildKingdom` with `localize = (k) => game.i18n.localize('pf2e-kingmaker-tools.' + k)`.
  - `snapshot.js`: `kingdom: game.system.id === 'pf2e' ? await kingdomSnapshot() : null`, wrapped in try/catch with `console.error` (sync must not fail because of the kingdom).
  - `sync.js`: in the `updateActor` hook, also `scheduleSync()` when `actor.type === 'party' && changes.flags?.['pf2e-kingmaker-tools']`.
  - `importer.js` `kingdomAction(a)`: find the party actor (same rule), `deepClone` the flag, `applyKingdomOps`, `setFlag`, post each note as a GM-whispered chat message, then add to `ACTIONS`.
- [ ] **Step 3: Run `npm test`.** Expected: all PASS.
- [ ] **Step 4: Commit** "Sync kingdom and apply kingdom actions in Foundry".

### Task 4: Bot kingdom logic (pure)

**Files:**
- Create: `bot/src/kingdom.js`
- Modify: `bot/test/fixtures/worlds.json` (add `kingdom` to the Kingmaker world)
- Test: `bot/test/kingdom.test.js`

**Interfaces:**
- Consumes: KingdomSnapshot shape (Task 1); `rollFormula` (`dice.js`), `judge` (`rules.js`), `DEGREE_LABELS` (`degree.js`).
- Produces:
  - `RESOURCE_PATHS`: resource → `{now, next}` paths. Unrest → unrest; Decay/Corruption/Crime/Strife → `ruin.<x>.value`; ResourcePoints, ResourceDice, Fame, Infamy (→ fame), Food/Lumber/Luxuries/Ore/Stone → `commodities`; CreativeSolution(s) → creativeSolutions; SupernaturalSolution(s) → supernaturalSolutions. RolledResourceDice is special.
  - `activityChoices(kingdom, query): [{name,value}]`
  - `skillChoices(kingdom, activityId): [{name:'Trade (+5)', value:'trade'}]` (only skills meeting minRank)
  - `kingdomRoll(kingdom, activityId, skill, {modifier=0, groupIndex=null, rng}): partial`
    - `mod = skills[skill].mod + (activity.mods?.[skill] ?? 0) + modifier`.
    - `partial = {kind:'kingdom', rule:'pf2e-degrees', key:'kingdom:<id>:<skill>', label:'<Title> (<Skill>)', activityId, skill, mod, natural, total, terms, modifier, fortune, oncePerRound, outcomes, needs:'dc'|null, dc?, presetDc?, outcome?, degree?}`
    - DC resolved: number → judged with `presetDc:true`; `'negotiation'`/`'negotiationOrControl'` with `groupIndex` → group DC (or the max with controlDC); `'custom'` → `needs:'dc'`.
  - `effectsOf(roll): Effect[]`: `roll.effects` if present, else `roll.outcomes[DEGREE_KEYS[roll.degree]].effects` + modifier effects. `DEGREE_KEYS = ['criticalFailure','failure','success','criticalSuccess']`.
  - `effectOps(effect, kingdom, rng): {ops, label}`. Rolls dice amounts. RolledResourceDice → `{path:'resourcePoints.now'|'next', delta: sum of N × resourceDie}`, label `'gain 2 resource dice → 9 RP'`. Throws for manual effects.
  - `statusLines(kingdom): string[]`
  - `collectPartial(kingdom, rng)`: kind `kingdom-collect`. Rolls `resourceDiceCount` × `resourceDie`. Effects: one effect with ops `[{path:'resourcePoints.now',delta:sum}, …worksites as commodities.now deltas, {path:'resourceDice.now',set:0}]`.
  - `upkeepPartial(kingdom)`: kind `kingdom-upkeep`. Effects:
    - unrest increase (if > 0);
    - pay food `{path:'commodities.now.food', delta:-min(food, consumption)}`;
    - if short, `{resource:'Unrest', amount:'1d4', sign:1, label:'food shortfall: gain 1d4 Unrest'}`.
  - `eventPartial(kingdom, rng)`: kind `kingdom-event`. d20 vs eventDC. Event: `{path:'turnsWithoutEvent', set:0}` plus `event` (random from `kingdom.events`). No event: `{path:'turnsWithoutEvent', delta:1}`.
  - `endTurnPartial()`: kind `kingdom-endturn`, effects `[{label:'End the turn', ops:[{op:'endTurn'}]}]`.

- [ ] **Step 1: Add the fixture** `kingdom` block on the Kingmaker world:
  - level 5, controlDC 22, skills `trade {mod:5, rank:1}` and `politics {mod:-2, rank:0}`, fame `{now:1}`, resourceDie 'd8', resourceDiceCount 9, commodities food 2, consumption 3, unrestIncrease `{total:1}`, eventDC 16, groups `[{name:'Pitax', negotiationDC:25}]`;
  - activities:
    - `collect-taxes` (commerce, `dc:22`, skills `{trade:1}`, success effects `[{resource:'Unrest',amount:1,sign:-1,…}]`);
    - `request-foreign-aid` (`dc:'negotiation'`, skills `{statecraft:1}`);
    - `celebrate-holiday` (`dc:'custom'`, fortune true, skills `{folklore:0}`).
- [ ] **Step 2: Write failing tests** with `rng = () => 0.5` (d20 → 11, d8 → 5, d4 → 3):
  - `kingdomRoll(K, 'collect-taxes', 'trade', …)`: total 16, dc 22, degree 1 (Failure), presetDc true.
  - With modifier 6: total 22 → Success, and `effectsOf` returns the Unrest −1 effect.
  - Custom DC → `needs:'dc'`, no outcome.
  - Negotiation with groupIndex 0 → dc 25.
  - `skillChoices(K, 'collect-taxes')` → only trade, name `'Trade (+5)'`.
  - `effectOps({resource:'Unrest',amount:'1d4',sign:1}, K, rng)` → `{ops:[{path:'unrest',delta:3}], label:'gain 1d4 Unrest → 3'}`.
  - `collectPartial`: 9 × d8 at 5 = 45 RP.
  - `upkeepPartial`: food delta −2, shortfall effect present.
  - `eventPartial`: 11 < 16 → no event, `turnsWithoutEvent +1`.
- [ ] **Step 3: Run** `node --test bot/test/kingdom.test.js`. Expected: FAIL.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run.** Expected: PASS.
- [ ] **Step 6: Commit** "Bot kingdom rolls, effects and turn steps".

### Task 5: `/kingdom` command, buttons, DMs, Foundry acks

**Files:**
- Create: `bot/src/kingdom-handlers.js`
- Modify:
  - `bot/src/commands.js`: `kingdom` with subcommands (type 1)
    - `status`;
    - `roll` (activity STRING autocomplete required, skill STRING autocomplete required, group STRING autocomplete, modifier INTEGER −20..20, secret BOOLEAN);
    - `collect`, `upkeep`, `event`, `endturn`.
  - `bot/src/handlers.js`: build kingdom handlers inside `createHandlers` with its closures; route `kingdom` command, `dr:kapply`, `dr:kapplyall`, `dr:kfame` buttons, kingdom autocomplete, and `onActionsDone` for `type:'kingdom'`; `applyJudgement` needs no change since effects derive from degree.
  - `bot/src/embeds.js`:
    - kingdom cards: the public embed shows outcome text when `publicResult`/revealed, never the DC;
    - GM DM gets an "Effects" field with ⏳/✅/⚠️ per effect, using `roll.effectStates[i]`, and manual effects marked "apply in Foundry";
    - `gmButtons` adds `Apply: <label>` per pending non-manual effect (max 4) plus `Apply all`.
    - A `kingdom-event` roll's GM DM shows `roll.event` (title and text).
  - `bot/test/fakes.js`: `getSubcommand: () => values.__sub ?? null`.
- Test: `bot/test/kingdom-handlers.test.js`

**Interfaces:**
- Consumes: Task 4 exports. From `createHandlers`: `postRoll`, `refreshGmDms`, `sendGmDms`, `worldFor`, `snapshotOf`, `isGm`, `fail`, `UserError`, `store`, `rng`, `resolveActor`.
- Produces: `createKingdomHandlers(deps) → { command(i), buttons:{kapply(i,id,idx), kapplyall(i,id), kfame(i,id)}, autocomplete(i, focused): choices|null, onAction(a) }`.
  - Action queued per effect: `store.addAction({worldId, type:'kingdom', rollId, effectIndex, ops})`.
  - `effectStates[idx]` is set to `'queued'` with its rolled label on click, and to `'applied'`/`'failed'` from the ack.

Behaviour:
- **Who may use it:**
  - `status` and `roll`: linked players and GMs. `roll` records the player's character as the roller (or the GM).
  - `collect`, `upkeep`, `event`, `endturn`: GM only.
- **No kingdom synced:** ephemeral "No kingdom synced for this campaign. The GM needs Kingmaker Tools active and **Sync the Kingmaker kingdom** on, then open the world."
- **`roll` posting:** uses `postRoll(i, partial, {worldId, actorId, secret, components})`.
  - Components: Reroll (Fame) `dr:kfame:<id>` when `fame.now − pending fame spends > 0`, the roll isn't fortune and it isn't secret.
  - Pre-judged public rolls with no pending effects send no GM DM (existing rule).
  - With effects, the GM DM is sent even when pre-judged: the `skipDm` condition already depends on `gmButtons` being empty, so effect buttons keep the DM.
- **Repeats:** if a `oncePerRound` activity was already rolled since the last `kingdom-endturn` roll in this world, the GM DM notes "already done this turn". Use a store accessor over rolls by world; add `store.rollsFor(worldId)` if none exists.
- **`kfame`:** like the Hero Point reroll.
  - Only the roller or a GM.
  - Refuse when the roll is fortune, a reroll, or already rerolled.
  - Queue `{type:'kingdom', ops:[{path:'fame.now', delta:-1}]}`.
  - Reroll with the same activity, skill, modifier, group and DC; `rerollOf` set.
- **`kapply` / `kapplyall`:** GM only. Refuse effects that are manual, queued or applied.

- [ ] **Step 1: Write failing tests** (pattern of `handlers.test.js`, fixture from Task 4; `__sub` selects the subcommand):
  - `/kingdom status` in kchan → public reply contains `Control DC` and the RP/Unrest lines.
  - GM `/kingdom event` with `rng` forced to 0.99 (d20 20 ≥ 16) → GM DM shows the picked event's title and an Apply for `turnsWithoutEvent` set 0.
  - In the D&D world (echan) → ephemeral "No kingdom synced".
  - Player A: `roll collect-taxes trade modifier:6` → public card shows `Success` and outcome text without `22`. GM DM has `dr:kapply:1:0`.
  - GM presses `dr:kapply:1:0` → action `{type:'kingdom', rollId:1, effectIndex:0, ops:[{path:'unrest',delta:-1}]}` queued. A second press → ephemeral refusal.
  - `onActionsDone([{rollId:1, type:'kingdom', effectIndex:0, state:'applied'}])` → GM DM edited with ✅.
  - Player A: `roll collect-taxes trade` (Failure, no effects) → no GM DM.
  - Player A: `/kingdom collect` → `Only GMs`. GM `collect` → card total 45, GM DM has Apply.
  - Fame reroll: button present on the first roll; press → roll 2 `rerollOf:1`, a `fame.now −1` action queued; pressing on fortune `celebrate-holiday` → refusal.
  - Autocomplete: activity choices exclude none-DC activities; skill choices for collect-taxes = `[Trade (+5)]`.
- [ ] **Step 2: Run** `npm --prefix bot test`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: all PASS, including existing tests.
- [ ] **Step 5: Commit** "/kingdom command group with Apply buttons and Fame reroll".

### Task 6: Docs, register, deploy

**Files:**
- Modify: `README.md` (one Features bullet), `CHANGELOG.md` (`## 0.4.0` entry), wiki (`C:\tmp\dr-wiki`): new `Kingdom-Turn.md`, `_Sidebar.md` link, `Commands.md` `/kingdom` rows, `Pathfinder-2e.md` link.

- [ ] **Step 1:** Write the docs. Name the v1 gaps (structure/feat bonuses, manual effects).
- [ ] **Step 2:** Copy `bot/src` to `%USERPROFILE%\discord-roller-bot\src`, run `npm run register` there, and restart the bot process (`node.exe` with `src/index.js`).
- [ ] **Step 3:** Manual check in the live Kingmaker world (GM opens the world):
  - `/kingdom status` matches the Kingmaker Tools sheet's Control DC and RP;
  - roll one control-DC activity and compare its modifier to the sheet's check dialog;
  - apply one effect and see the sheet change.
- [ ] **Step 4:** Commit and push code, push the wiki. No release until the user asks.
