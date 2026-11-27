# Discord Roller: System-Agnostic Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One bot + one Foundry module roll every roll type for PF2e, SF2e, D&D 5e, Draw Steel and Daggerheart, for several campaigns at once.

**Architecture:** Foundry adapters (one per system) turn characters into neutral `rollables` in a v2 snapshot keyed by world. The bot stores one snapshot per world, resolves the world from the Discord channel, and evaluates a fixed set of outcome rules. One `/roll` command replaces `/check`/`/strike`/`/spell`.

**Tech Stack:** unchanged — Node ≥20.12 ESM + `node:test`, discord.js 14, Fastify 5; Foundry v14 module (plain ESM).

**Spec:** `docs/superpowers/specs/2026-11-27-system-agnostic-design.md` (and the original `2026-11-27-discord-rolls-design.md` for everything it doesn't change).

## Global Constraints

- Snapshot `version: 2` only; v1 snapshots and rolls without `worldId` are discarded on bot start.
- Rule names (exact): `pf2e-degrees`, `flat`, `pass-fail`, `dnd5e-death-save`, `ds-tiers`, `duality`, `duality-reaction`, `damage`, `total`, `info`. Bot rejects any other with HTTP 400.
- Mode names (exact): `advantage`, `disadvantage`, `edge`, `bane`, `double-edge`, `double-bane`.
- Draw Steel thresholds: ≤11 → T1, 12–16 → T2, ≥17 → T3; natural 19–20 → T3 + critical; edge +2, bane −2, double edge/bane shift tier ±1 after rolling (clamped 1–3).
- Draw Steel test outcomes (GM difficulty): Easy T1 success w/ consequence, T2 success, T3 success w/ reward; Medium T1 failure, T2 success w/ consequence, T3 success; Hard T1 failure w/ consequence, T2 failure, T3 success; natural 19–20 → success w/ reward.
- Daggerheart: Hope die vs Fear die (d12s); tie = Critical Success (always succeeds); advantage +1d6, disadvantage −1d6; reaction rolls show no Hope/Fear.
- 5e: advantage = 2d20kh1, disadvantage = 2d20kl1; nat 20/1 highlighted only with `critOnNat` or on death saves; death save DC 10 public, nat 20 "Regain 1 HP", nat 1 "Two failures".
- Public vs GM-only per the spec's Visibility rule; DC/Difficulty never public; Reveal posts outcome only.
- Module id stays `pf2e-discord-roller`; title becomes "Discord Roller".
- Every existing anti-goal test (permissions, secret, DC leak) must still pass in its new form.

## Review Focus

1. A Discord user linked in two worlds rolling in each world's channel → each roll uses that world's PC and imports only into that world. (Task 5 test)
2. A rollable whose `modes` doesn't include the chosen mode (e.g. `edge` on a 5e skill) → ephemeral "That option doesn't apply to this roll", nothing stored. (Task 5 test)
3. Thread inside a linked channel, and a channel claimed by no world while 2+ worlds exist → thread uses parent's world; unlinked gets the channel-ID message. (Task 5 test)
4. Snapshot with an actor that has zero rollables (fresh/empty sheet) → autocomplete returns `[]`, `/roll` gives "no rolls synced for this character", no crash. (Task 5 test)
5. `/request` made in world A, world B's snapshot syncs before the player presses Roll → roll still uses world A's actor and imports into A. (Task 5 test)

---

### Task 1: Outcome rules engine

**Files:** Create `bot/src/rules.js`; Test `bot/test/rules.test.js`. Reuses `dice.js` (`rollFormula`, `evaluateExpression`) and `degree.js`.

**Interfaces — Produces:**
- `RULES: Set<string>`, `MODES: Set<string>`
- `rollRollable(rollable, { mode, variant = 0, modifier = 0, rng }) => RollPartial` — throws `Error('bad-mode')` if `mode` not in `rollable.modes`, `Error('info-rule')` for `info`.
  `RollPartial = { key, label, group, rule, kind: 'roll', formula, terms, total, baseMod, modifier, mode?, variantLabel?, natural?, d20s?, hope?, fear?, d10s?, tier?, critical?: boolean, publicResult?: string, dc?: number, needs: 'dc'|'difficulty'|null }`
- `damagePartial(rollable, { critical, rng }) => RollPartial` with `kind: 'damage'|'critical'`, `parts` (reuse `parseDamage` from rolls.js).
- `judge(roll, value) => { outcome: string, degree?: 0..3, success?: boolean }` — `value` is a DC number, or `'easy'|'medium'|'hard'` for DS tests.

- [ ] **Step 1: Failing tests** (inject `rng` sequences):
  - pf2e-degrees: d20 + mod; `judge(r, 20)` uses `degreeOf`; `needs: 'dc'`.
  - flat: `dc: 11`, roll 11 → `publicResult: 'Success (DC 11)'`, roll 10 → `'Failure (DC 11)'`, `needs: null`.
  - pass-fail: advantage → `d20s` length 2, keeps highest; disadvantage keeps lowest; no `publicResult` without `critOnNat`; with `critOnNat` nat 20 → `critical: true`, `publicResult: 'Critical hit!'`, nat 1 → `'Miss'`; `judge(r, 15)` → `success` true at total 15.
  - dnd5e-death-save: 10 → `'Success'`, 9 → `'Failure'`, nat 20 → `'Regain 1 HP'`, nat 1 → `'Two failures'`, `needs: null`.
  - ds-tiers: totals 11/12/16/17 → tiers 1/2/2/3; d10s summing 19 or 20 → tier 3 + `critical`; `edge` adds 2 to total; `double-edge` from T1 → T2, `double-bane` from T1 stays T1; `publicResult` `'Tier 2'` (+ `tiers[1]` text appended when present); `test: true` → `needs: 'difficulty'`; `judge(r,'hard')` at T2 → `'Failure'`, `judge(r,'easy')` at T1 → `'Success with a consequence'`, critical at any difficulty → `'Success with a reward'`.
  - duality: hope 9 fear 4 → `'with Hope'`; hope 3 fear 7 → `'with Fear'`; 6/6 → `critical`, `'Critical Success'`; advantage adds a d6 term, disadvantage subtracts; `judge(r, 15)` success at 15; crit always success.
  - duality-reaction: no `'Hope'`/`'Fear'` in `publicResult`; tie → `'Critical'`.
  - damage/total: formula roll via `evaluateExpression`, `needs: null`.
  - `variant: 1` uses `rollable.variants[0].mod` and sets `variantLabel`.
  - bad mode throws `bad-mode`; `info` throws `info-rule`.
- [ ] **Step 2:** `cd bot && npm test` → FAIL (module missing).
- [ ] **Step 3:** Implement `rules.js`.
- [ ] **Step 4:** PASS. **Step 5:** Commit `feat(bot): outcome rules engine`.

### Task 2: Multi-world store

**Files:** Modify `bot/src/store.js`; Test `bot/test/store.test.js` (update existing + add).

**Interfaces — Produces (replaces snapshot API):**
- `getSnapshot(worldId)`, `listSnapshots() => Snapshot[]`, `setSnapshot(snapshot)` (keyed by `snapshot.worldId`; requires `version === 2`)
- `worldForChannel(channelId, parentId) => { worldId } | { error: 'not-linked-channel' | 'no-worlds' }` — match `channels` on channelId then parentId; if several worlds claim it, most recent `syncedAt` wins; if none and exactly one world exists → that world.
- `rollsForImport(worldId, afterId)`; `ack(worldId, upToId, imported?)` only touches that world's rolls.
- On open: drop legacy `snapshot` field and rolls/requests lacking `worldId`.
- [ ] **Step 1: Failing tests:** two worlds stored independently; channel/parent resolution; tie → newest; single-world fallback; `rollsForImport('A')` excludes world B rolls; ack in A leaves B unacked; legacy file (with `snapshot` + worldless rolls) loads clean.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit.

### Task 3: HTTP API v2

**Files:** Modify `bot/src/http.js`; Test `bot/test/http.test.js`.

- `POST /api/snapshot` → 400 unless `version === 2`, `worldId` string, `actors[]`, every `rollables[].rule` in `RULES`.
- `GET /api/rolls?world=<id>&after=<n>` → 400 without `world`. `POST /api/rolls/ack { world, upToId, rolls? }`.
- `GET /api/health` → `{ ok, worlds: [{ worldId, worldTitle, system, snapshotAgeDays }] }`.
- [ ] **Step 1: Failing tests** for each of the above (+ auth tests kept). **Step 2–4.** **Step 5:** Commit.

### Task 4: Generic embeds and buttons

**Files:** Modify `bot/src/embeds.js`; Test `bot/test/embeds.test.js` (rewrite for rollables).

**Interfaces — Produces:** `publicRollEmbed(roll, actor, ageDays, { userName, campaign })`, `gmDmEmbed(roll, actor, messageUrl, { campaign })`, `gmButtons(roll) => ActionRow[]`, `revealText(roll)`, `expression(roll)`.
- Public: header (portrait + name), title `icon + label`, `## total`, `-# expression`, plus `publicResult` line (e.g. `🏅 **Tier 2** — 6 damage; push 1`, `🌕 **with Hope**`, `💥 **Critical hit!**`). Icons by group/rule: 🎲 checks, 🗡️ Attack, ✨ Spell/Ability, 💥 damage, 🌗 duality. Never DC/degree/judged outcome.
- GM DM: same plus fields: for `needs:'dc'` → DC + Outcome (as today); for `needs:'difficulty'` → Difficulty + Outcome; footer names `campaign`.
- `gmButtons`: `Set DC` (needs dc, not judged), `Set difficulty` → 3 buttons `dr:diff:<id>:easy|medium|hard` (needs difficulty, not judged), `Reveal outcome` (judged, not secret, not revealed).
- [ ] **Step 1: Failing tests** per rule's public line; DC never in public embed; DS test DM has difficulty buttons, ability power roll DM has none; campaign in footer. **Step 2–4.** **Step 5:** Commit.

### Task 5: `/roll` command, world resolution, handlers

**Files:** Modify `bot/src/commands.js`, `bot/src/handlers.js`, `bot/src/actors.js`; Test `bot/test/handlers.test.js` (rewrite to rollables fixture), `bot/test/actors.test.js`; new fixture `bot/test/fixtures/worlds.json` (two worlds: a pf2e world and a draw-steel world, same Discord user linked in both; one actor with zero rollables).

**Interfaces:**
- Consumes: Tasks 1–4.
- `commands`: `/roll what* mode variant modifier secret pc`, `/r`, `/request player* what* dc secret`, `/link`. (`what`, `mode`, `variant`, `pc` autocomplete.)
- `actors.js`: `resolveActor(snapshot, discordId, { gmIds, pcActorId })` (unchanged contract), `findRollable(actor, key)`, `listRollables(actor) => {key, name: 'Group: Label'}[]`.
- `handlers.js`: every command first resolves the world via `store.worldForChannel(i.channelId, i.channel?.parentId)`; rolls/requests stored with `worldId`; `info` rule replies with the value and stores nothing; mode not allowed → ephemeral `That option doesn't apply to this roll.`; Set difficulty buttons `dr:diff:<id>:<level>` (GM only) judge + refresh DMs (deferred); Damage/Critical buttons from the rollable's `damage` (roll keeps `key` to find it). `/link` shows user ID, channel ID, and PC in this channel's world.
- [ ] **Step 1: Failing tests:** Review Focus 1–5; `/roll` public for each rule family; secret still ephemeral; GM `pc`; `info` reply; difficulty flow; Set DC flow still works for pf2e/pass-fail/duality; old anti-goal tests (not-linked, not-gm, DM failure, reveal once) ported.
- [ ] **Step 2–4.** **Step 5:** Commit.

### Task 6: Module framework — snapshot v2, channels, unsupported systems, importer per world, chat card per rule

**Files:** Create `scripts/adapters/index.js`; Modify `scripts/snapshot.js`, `scripts/settings.js`, `scripts/mapping-app.js`, `templates/mapping.hbs`, `lang/en.json`, `scripts/importer.js`, `scripts/lib/chat.js`, `styles/module.css`, `module.json` (title "Discord Roller"; drop `relationships.systems`); Test `scripts/lib/chat.test.js`.

**Interfaces — Produces:**
- `adapters/index.js`: `getAdapter(systemId) => { rollables(actor): Promise<Rollable[]> } | null`; registry keys `pf2e`, `sf2e`, `dnd5e`, `draw-steel`, `daggerheart`.
- `buildSnapshot()` → v2 envelope per spec with `channels` from new world setting `channels` (string, comma-separated IDs, edited in the setup window).
- Unsupported system: `ready` shows one warning and does not sync/import.
- Importer: `GET /api/rolls?world=${game.world.id}`, ack with `world`.
- `chat.js`: `rollChatData` renders per rule — d20 chips (two chips + "kept" for adv/dis), 2d10 chips, Hope (gold) / Fear (purple) d12 chips, tier badge with effect text, `publicResult` line; GM-only outcome via existing `outcomeHtml` + render hook (DC or difficulty).
- [ ] **Step 1: Failing tests** in `chat.test.js`: duality card shows Hope and Fear chips and "with Hope"; DS card shows tier badge + effect text and no difficulty outcome when `showOutcome:false`; adv card shows both d20s with the dropped one discarded; death save shows "Regain 1 HP".
- [ ] **Step 2–4.** **Step 5:** Commit.

### Task 7: PF2e / SF2e adapter

**Files:** Create `scripts/adapters/pf2e.js` (moves today's snapshot reading here, now emitting rollables), `scripts/adapters/pf2e-build.js` (pure: `pf2eRollables(data) => Rollable[]` from a plain object), Test `scripts/adapters/pf2e-build.test.js`.
- Keys: `perception`, `save:<slug>`, `skill:<slug>` (incl. lores), `strike:<slug>` (variants MAP 2/3, damage/critical), `spell:<entry>` attack, `spelldc:<entry>` (`info`), `classdc` (`info`), `initiative`, `flat:5`, `flat:11` (`flat`), `spelldmg:<id>` for damage spells (`damage`).
- [ ] **Step 1: Failing tests** from a fixture shaped like the plain object `pf2e.js` extracts. **Step 2–4.**
- [ ] **Step 5: Live:** kingmaker — Flint Glade values match the sheet (as before); starfinder — one PC's skills/strikes match its sheet. Commit.

### Task 8: D&D 5e adapter

**Files:** `scripts/adapters/dnd5e.js`, `scripts/adapters/dnd5e-build.js`, Test `scripts/adapters/dnd5e-build.test.js` (fixture captured from the dandd world).
- Keys: `check:<abl>`, `save:<abl>`, `skill:<id>`, `tool:<id>`, `initiative`, `death`, `attack:<itemId>` (`critOnNat`, damage + critical = doubled dice), `spelldmg:<itemId>` for save spells, `hd:<class>` hit die, `spelldc` (`info`). Modes advantage/disadvantage on all d20 rules.
- [ ] Steps as Task 7; **Live:** dandd — a PC's skill, save, attack bonus and damage match the sheet.

### Task 9: Draw Steel adapter

**Files:** `scripts/adapters/draw-steel.js`, `scripts/adapters/draw-steel-build.js`, Test.
- Keys: `test:<char>`, `test:<char>:<skill>` (skill bonus added), `ability:<itemId>` (power roll characteristic as `mod`, `tiers` texts), `free-strike`. Modes edge/bane/double-edge/double-bane. Tests `test: true`; abilities not.
- [ ] Steps as Task 7; **Live:** draw-steel world — a hero's characteristics and one ability's tier texts match the sheet.

### Task 10: Daggerheart adapter

**Files:** `scripts/adapters/daggerheart.js`, `scripts/adapters/daggerheart-build.js`, Test.
- Keys: `trait:<trait>` (`duality`), `reaction:<trait>` (`duality-reaction`), `attack:<itemId>` (`duality`, damage, critical = max dice + roll), `spellcast`, Experiences (decide after reading the data; record ruling). Modes advantage/disadvantage.
- [ ] Steps as Task 7; **Live:** test-daggerheart — traits and a weapon attack match the sheet.

### Task 11: Deploy and end-to-end

- [ ] Root + bot READMEs updated (`/roll`, campaigns ↔ channels, systems list).
- [ ] Copy bot to `C:\Users\User\discord-roller-bot`, `npm run register` (new command set), restart hidden task; log shows login.
- [ ] GM links a channel per campaign in each world's setup window; `/roll` in Discord for at least one system end-to-end.
- [ ] Commit.
