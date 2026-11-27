# PF2e Discord Roller Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Players roll PF2e checks/strikes in Discord between sessions from a stats snapshot their GM's Foundry pushes; the GM gets degrees by DM and rolls are imported into Foundry chat later.

**Architecture:** One folder `pf2e-discord-roller/` = a Foundry v14 module (root) + a standalone Node bot service in `bot/`. The module (GM client only) POSTs a snapshot to the bot's HTTP API and pulls queued rolls back into chat. The bot runs discord.js slash commands, rolls with its own dice engine, and stores everything in one JSON file.

**Tech Stack:** Node 20 (ESM, `node:test`), discord.js v14, Fastify 5 + @fastify/cors; Foundry v14 ApplicationV2, PF2e 8.7.1.

**Spec:** `docs/superpowers/specs/2026-11-27-discord-rolls-design.md`

## Global Constraints

- Foundry minimum/verified 14.361 / 14.370; system `pf2e` 8.7.1.
- Bot: Node ≥ 20, **no native-compiled dependencies**; plain JS ESM, no build step.
- All bot HTTP routes except `GET /api/health` require `Authorization: Bearer <FOUNDRY_TOKEN>`; CORS allows `FOUNDRY_ORIGIN`.
- `POST /api/snapshot` body limit 1 MB → 413 above.
- Bot env: `DISCORD_TOKEN, DISCORD_CLIENT_ID, DISCORD_GUILD_ID, FOUNDRY_TOKEN, FOUNDRY_ORIGIN, PORT, DATA_DIR, GM_DISCORD_IDS, ALLOWED_CHANNEL_IDS?`.
- Players never see a DC or degree in public replies. DC is never revealed; Reveal posts degree only.
- Secret rolls: never posted in channel; player gets ephemeral `🤫 Rolled secretly; the GM has the result.`
- One PC per Discord user, one Discord user per PC.
- Module code runs only on the primary active GM (`game.users.activeGM?.isSelf`).
- Module: every feature has its own setting, default on (`autoSync`, `importRolls`).
- Snapshot older than 14 days → footer is a ⚠️ warning line.
- Foundry module id: `pf2e-discord-roller`. Button/modal custom-ID prefix: `dr:`.

## Review Focus

1. Commands before any snapshot exists → ephemeral "GM needs to open Foundry once with the module enabled", no crash. (Task 7 test)
2. Mapped user whose PC is missing from the snapshot (deleted/unassigned) → ephemeral "ask your GM to link you" with their ID. (Task 4 test)
3. GM has DMs closed / DM send rejects → the player's roll still posts and is stored; error logged. (Task 7 test)
4. Import running twice (two GMs, reload mid-import, 60 s timer overlap) → no duplicate chat messages. (Task 11 test via `findExisting` helper)
5. Abusive `/r` formulas (`1000d1000`, `d0`, `2d6+`, letters) → ephemeral "Bad formula", caps: ≤100 dice total, faces 2–1000. (Task 1 test)

---

### Task 1: Bot scaffold + dice engine

**Files:**
- Create: `bot/package.json` (`"type":"module"`, scripts `test: node --test`, `start: node src/index.js`, `register: node src/register.js`), `bot/.gitignore` (`node_modules`, `.env`, `data/`), `.gitignore` at root
- Create: `bot/src/dice.js`
- Test: `bot/test/dice.test.js`

**Interfaces:**
- Produces:
  - `rollFormula(formula: string, rng?: () => number) => { formula, terms: Term[], total: number }` where `Term = { type:'dice', count, faces, results:number[], kept:boolean[], mod?:'kh'|'kl', modCount? } | { type:'number', value }`, each with `sign: 1|-1`. Throws `DiceError` on bad input.
  - `rollD20(modifier: number, rng?) => { natural: number, total: number, formula: string, terms }`
  - `class DiceError extends Error`
  - `rng` default `Math.random`; tests inject a sequence.

- [ ] **Step 1:** `git init` in `pf2e-discord-roller/`; create package files; `npm i discord.js fastify @fastify/cors` in `bot/`.
- [ ] **Step 2: Write failing tests** in `bot/test/dice.test.js`:
  - `rollFormula('2d6+3', seq(0, 0.99))` → results `[1,6]`, total `10`.
  - `rollFormula('4d6kh3', seq(0,0.2,0.5,0.99))` → kept `[false,true,true,true]`, total `2+4+6=12`.
  - `rollFormula('1d20-1')` with rng 0.5 → total `10`.
  - `rollFormula('d8')` → count 1.
  - Throws `DiceError` for `'1000d1000'`, `'2d0'`, `'2d6+'`, `'abc'`, `'101d6'`, `'60d6+60d6'` (total dice >100), `'1d1001'`.
  - `rollD20(5, () => 0.95)` → `{ natural: 20, total: 25 }`.
- [ ] **Step 3:** Run `npm test` in `bot/` → FAIL (module missing).
- [ ] **Step 4:** Implement `dice.js`: tokenize `[+-]? (NdM(kh|kl)K? | N)` with a regex over the whitespace-stripped formula; die value `1 + floor(rng()*faces)`.
- [ ] **Step 5:** `npm test` → PASS. Commit `feat(bot): dice engine`.

### Task 2: Degree of success

**Files:** Create `bot/src/degree.js`; Test `bot/test/degree.test.js`

**Interfaces:**
- Produces: `degreeOf(total: number, dc: number, natural?: number) => 0|1|2|3` (0 crit fail … 3 crit success) and `DEGREE_LABELS = ['Critical Failure','Failure','Success','Critical Success']`.

- [ ] **Step 1: Failing tests:** `degreeOf(30,20)=3`, `degreeOf(20,20)=2`, `degreeOf(19,20)=1`, `degreeOf(10,20)=0`; nat 20 bumps `degreeOf(15,20,20)=2`; nat 1 drops `degreeOf(25,20,1)=1`; clamps `degreeOf(35,20,20)=3`, `degreeOf(5,20,1)=0`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement (±10 thresholds, then nat shift, clamp). **Step 4:** PASS. **Step 5:** Commit.

### Task 3: Store

**Files:** Create `bot/src/store.js`; Test `bot/test/store.test.js`

**Interfaces:**
- Produces `async createStore(dataDir: string) => Store` with:
  - `getSnapshot() => Snapshot|null`, `setSnapshot(s)`
  - `addRoll(partial) => Roll` (assigns monotonic `id`, `at` ISO, `imported:false`, `revealed:false`, `gmDms:[]`)
  - `getRoll(id)`, `updateRoll(id, patch) => Roll` (if roll already `imported`, sets `updatedAfterImport:true`)
  - `rollsForImport(afterId) => Roll[]` (id > afterId, or `updatedAfterImport`), oldest first
  - `ack(upToId)` → `imported:true`, clears `updatedAfterImport` for ids ≤ upToId; prunes imported rolls older than 30 days
  - `addRequest(partial) => Request` (monotonic id), `getRequest(id)`, `updateRequest(id, patch)`
  - Every mutation persists to `${dataDir}/store.json` via write-temp + `rename`; writes serialized through a promise chain.
- Shapes exactly as spec "Storage".

- [ ] **Step 1: Failing tests** (tmp dir via `fs.mkdtemp`): ids increase across `addRoll`; reopen store from same dir returns same data; `rollsForImport(0)` after `ack(id1)` excludes roll 1; `updateRoll` after ack makes it reappear; 50 concurrent `addRoll` → file parses and has 50 rolls; no `.tmp` file left.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit.

### Task 4: Actor resolution & permissions

**Files:** Create `bot/src/actors.js`; Test `bot/test/actors.test.js`

**Interfaces:**
- Produces:
  - `resolveActor(snapshot, discordId, { gmIds: Set<string>, pcActorId?: string }) => { actor } | { error: 'no-snapshot'|'not-linked'|'not-gm'|'unknown-pc' }`
    — GM with `pcActorId` → that actor; non-GM passing `pcActorId` → `not-gm`; otherwise actor with `ownerDiscordId === discordId`.
  - `getStat(actor, key) => { key, label, mod } | null` — keys: `perception`, `fortitude|reflex|will`, any skill/lore slug.
  - `listStats(actor) => {key,label}[]` (for autocomplete; perception, saves, skills, lores).
  - `snapshotAgeDays(snapshot, now=Date.now()) => number`.

- [ ] **Step 1: Failing tests** with a fixture snapshot (`bot/test/fixtures/snapshot.json`, 2 PCs, shape per spec incl. one lore and one strike): owner resolves; stranger → `not-linked`; null snapshot → `no-snapshot`; GM + other PC id → that PC; player + pcActorId → `not-gm`; GM + bogus id → `unknown-pc`; mapped user whose actor is absent → `not-linked`; `getStat(a,'will').mod` correct; `getStat(a,'nope')` null.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit.

### Task 5: Roll builders

**Files:** Create `bot/src/rolls.js`; Test `bot/test/rolls.test.js`

**Interfaces:**
- Consumes: `rollD20`, `rollFormula` (Task 1), `degreeOf` (Task 2), `getStat` (Task 4).
- Produces (all return an unsaved roll partial matching store `Roll` fields `kind,label,actorId,formula,terms,total,natural?,dc?,degree?`):
  - `checkRoll(actor, statKey, { modifier=0, dc, rng })` — `kind:'check'`
  - `strikeRoll(actor, strikeSlug, { map=1, modifier=0, rng })` — uses `strike.attack[map-1]`, `kind:'strike'`
  - `damageRoll(actor, strikeSlug, { critical=false, rng })` — `kind:'damage'|'critical'`; strips trailing damage-type words before `rollFormula`, keeps them in `label`
  - `spellAttackRoll(actor, { entry, modifier, rng })` — `kind:'spell'`
  - `freeRoll(formula, { rng })` — `kind:'free'`, no actor
  - When `dc` given, sets `dc` and `degree = degreeOf(total, dc, natural)`.

- [ ] **Step 1: Failing tests:** `checkRoll(pc,'athletics',{modifier:2, rng:()=>0.5})` total = 11+mod+2; with `dc:20` has `degree`; `strikeRoll(..., {map:2})` uses second variant; `damageRoll` on `"1d8+4 slashing"` total 5–12 and label contains `slashing`; unknown stat/strike throws `Error('unknown-stat')`/`('unknown-strike')`.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit.

### Task 6: HTTP API

**Files:** Create `bot/src/http.js`; Test `bot/test/http.test.js`

**Interfaces:**
- Consumes: `Store` (Task 3).
- Produces: `buildServer({ store, token, origin }) => FastifyInstance` (not listening) with routes per spec: `POST /api/snapshot` → `{ok:true}`; `GET /api/rolls?after=N` → `{rolls}`; `POST /api/rolls/ack {upToId}` → `{ok:true}`; `GET /api/health` → `{ok:true, snapshotAgeDays}`. `bodyLimit: 1_048_576` on snapshot route.

- [ ] **Step 1: Failing tests** via `app.inject`: no/incorrect bearer → 401 on the three auth routes; health 200 without auth; snapshot round-trip stored; 1.1 MB body → 413; rolls/ack flow; OPTIONS preflight from `origin` returns `access-control-allow-origin`.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit.

### Task 7: Discord presentation + interaction handlers

**Files:**
- Create: `bot/src/embeds.js`, `bot/src/commands.js` (slash command JSON definitions), `bot/src/handlers.js`
- Test: `bot/test/embeds.test.js`, `bot/test/handlers.test.js`

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces:
  - `embeds.js`: `publicRollEmbed(roll, actor, ageDays) => APIEmbed` (never includes `dc`/`degree`; footer `Stats synced N days ago`, or `⚠️ Stats are N days old — ask your GM to open Foundry` when >14), `gmDmEmbed(roll, actor, messageUrl) => APIEmbed` (includes DC/degree when present), `revealText(roll) => 'Outcome: <label>'`.
  - `commands.js`: `export const commands` — `/check stat* modifier secret pc`, `/strike weapon* map(1-3) modifier pc`, `/spell mode*(attack|dc) entry`, `/r formula* secret`, `/request player* stat* dc secret`, `/link`. `stat`, `weapon`, `pc`, `entry` use autocomplete.
  - `handlers.js`: `createHandlers({ store, gmIds: Set, allowedChannels: Set|null, rng, client }) => { onCommand(i), onAutocomplete(i), onButton(i), onModal(i) }`. Custom IDs: `dr:dmg:<rollId>`, `dr:crit:<rollId>`, `dr:req:<requestId>`, `dr:setdc:<rollId>`, `dr:reveal:<rollId>`, modal `dr:dc:<rollId>` with text input `dc`.
  - Behaviour rules (from spec): every PC roll → store + public reply (or secret ephemeral) + `sendGmDms(roll)` which DMs each gm id with `gmDmEmbed` and buttons Set DC (omit if dc known) / Reveal (omit if secret); records `gmDms`. DM failures are caught and logged. Damage/Critical buttons only for the roller; Roll button on a request only for target; Set DC/Reveal only for gm ids. Set DC computes degree via `degreeOf` and edits all GM DMs. Reveal replies to the original channel message with `revealText`, sets `revealed`. Commands outside `allowedChannels` (checking `channel.parentId` for threads) → ephemeral refusal. Error messages: `no-snapshot` → "No character data yet — your GM needs to open Foundry once with the Discord Roller module enabled."; `not-linked` → "You're not linked to a character. Ask your GM to link Discord ID `<id>`."
- [ ] **Step 1: Failing tests** with fake interaction objects (`{ user:{id}, options:{getString,getInteger,getBoolean}, reply, deferReply, editReply, channelId, channel }`) and fake `client.users.fetch(id) → { send }`:
  - player `/check athletics` → `reply` embed lacks DC; store has roll; each GM `send` called once.
  - `/check secret:true` → `reply` is ephemeral with exact 🤫 text; no public embed.
  - no snapshot → ephemeral no-snapshot copy.
  - GM `send` rejects → player reply still happens, roll stored.
  - `/request` by non-GM → ephemeral refusal; by GM → posts Roll button `dr:req:1`; non-target pressing it → ephemeral refusal; target pressing → roll with `dc` and GM DM shows degree.
  - `dr:dc:<id>` modal with `dc=20` → roll gets `degree`; `dr:reveal` posts `Outcome: Success` and never includes `20`.
  - `publicRollEmbed` with ageDays 15 → footer starts `⚠️`.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit.

### Task 8: Bot entrypoint, command registration, docs

**Files:** Create `bot/src/config.js` (`loadConfig(env) => Config`, throws listing missing vars), `bot/src/index.js`, `bot/src/register.js` (PUT guild commands via `REST`), `bot/.env.example`, `bot/README.md`; Test `bot/test/config.test.js`

- [ ] **Step 1: Failing test:** `loadConfig({})` throws naming `DISCORD_TOKEN`…; full env parses `GM_DISCORD_IDS="1, 2"` → `Set{'1','2'}`; `ALLOWED_CHANNEL_IDS` absent → `null`; `PORT` default 8787, `DATA_DIR` default `./data`.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** `index.js` wires store, `buildServer().listen({port, host:'0.0.0.0'})`, discord `Client` (intents: Guilds) dispatching to handlers. README: create Discord app, bot token, invite URL with `applications.commands bot` scopes, Developer Mode to copy IDs, `.env`, `npm run register`, `npm start`, generic VPS/Fly/Railway notes (persistent `DATA_DIR` volume, HTTPS if Foundry is HTTPS).
- [ ] **Step 6:** Manual smoke: `npm start` with a test guild; `/r 1d20` replies. Commit.

### Task 9: Module scaffold, settings, bot client

**Files:**
- Create: `module.json`, `scripts/main.js`, `scripts/settings.js`, `scripts/api.js`, `lang/en.json`, `package.json` at root (`"type":"module"`, `test: node --test scripts/lib`), `scripts/lib/` folder
- Test: `scripts/lib/mapping.test.js`

**Interfaces:**
- Produces:
  - `MODULE_ID = 'pf2e-discord-roller'` (exported from `scripts/settings.js`), `registerSettings()` — `botUrl`, `botToken` (client, config true, GM-only visibility via `config: () => game.user.isGM` is not supported → register normally but hide in `renderSettingsConfig` for non-GMs), `mappings` (world, config false, default `[]`), `autoSync`, `importRolls` (world, Boolean, default true), `lastImportedId` (world, Number, config false, default 0).
  - `isPrimaryGM() => boolean` (`game.users.activeGM?.isSelf`).
  - `api.js`: `botRequest(method, path, body?) => Promise<any>` using settings; throws `BotError` with `status`; `notifyOnce(msg)` shows a GM warning once per session.
  - `scripts/lib/mapping.js` (pure): `validateMappings(rows) => { ok:true } | { ok:false, error: 'duplicate-discord'|'duplicate-actor'|'bad-id' }` (Discord id = 17–20 digits).
- [ ] **Step 1: Failing tests** for `validateMappings`: duplicate discordId, duplicate resolved actorId, non-numeric id rejected; valid rows ok.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Enable module in a test world; confirm settings appear for GM, hidden token fields for a player login. Commit.

### Task 10: Snapshot builder + auto-sync + mapping UI

**Files:** Create `scripts/snapshot.js`, `scripts/sync.js`, `scripts/mapping-app.js`, `templates/mapping.hbs`, `styles/module.css`

**Interfaces:**
- Consumes: Task 9.
- Produces:
  - `buildSnapshot() => Promise<Snapshot>` exactly per spec envelope; each mapped row → actor `row.actorId ? game.actors.get(row.actorId) : game.users.get(row.foundryUserId)?.character`, skipped if not `type==='character'`; `img` absolutized with `new URL(img, location.origin).href`.
  - `syncNow() => Promise<{ok:boolean, error?:string}>`; `initAutoSync()` — on ready + debounced 10 000 ms after `updateActor`/`createItem`/`updateItem`/`deleteItem` touching a mapped PC and after `mappings` change; only if `isPrimaryGM()` and `autoSync`.
  - `MappingApp extends HandlebarsApplicationMixin(ApplicationV2)` registered via `game.settings.registerMenu`; rows = non-GM users; fields Discord ID + PC override select (character actors that user owns); Save validates with `validateMappings`; "Sync now" shows last sync time or error (`Bot token rejected` on 401).
- [ ] **Step 1:** Implement `buildSnapshot`; in a live world console run `await game.modules.get('pf2e-discord-roller').api.buildSnapshot()` against a real PC. Verify against the sheet: perception, 3 saves, every skill and lore mod, strike MAP variants, damage + crit formula strings, spell attack/DC, class DC. Expected: values match the sheet exactly.
- [ ] **Step 2:** Implement `syncNow`/`initAutoSync`; with the bot running locally, change a skill proficiency → within ~10 s `GET /api/health` shows `snapshotAgeDays` ≈ 0 and stored snapshot reflects it.
- [ ] **Step 3:** Implement `MappingApp`; save duplicate Discord ID → error notification, nothing saved; valid save triggers sync.
- [ ] **Step 4:** Commit.

### Task 11: Roll importer

**Files:** Create `scripts/importer.js`, `scripts/lib/chat.js`; Test `scripts/lib/chat.test.js`

**Interfaces:**
- Consumes: `botRequest` (Task 9), store `Roll` shape (Task 3).
- Produces:
  - `scripts/lib/chat.js` (pure): `rollChatData(roll, actorName) => { flavor, content }` (flavor `🎲 Rolled in Discord · <date>`; content shows formula, dice, total, DC/degree when present); `findExisting(messages, rollId) => message|undefined` (by `flags['pf2e-discord-roller'].rollId`).
  - `importRolls() => Promise<number>` — guarded by an in-memory `running` flag; fetch `after=lastImportedId`; for each roll: if `findExisting` → `update`, else `ChatMessage.create` with speaker = actor, `flags[MODULE_ID].rollId`, secret → `whisper: ChatMessage.getWhisperRecipients('GM')`, `blind:true`; then ack + set `lastImportedId`. Builder's choice: real `Roll` via `Roll.fromTerms` if it renders cleanly, else HTML content.
  - `initImporter()` — on ready + every 60 000 ms, if `isPrimaryGM()` and `importRolls`.
- [ ] **Step 1: Failing tests:** `rollChatData` with dc/degree includes `Success`; without dc has no `DC`; `findExisting` finds by flag, ignores others.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Live: insert two rolls via bot (one secret), reload Foundry → two messages, secret one GM-only blind; reload again → still two (no duplicates); set DC on one via Discord → existing message updated. Commit.

### Task 12: End-to-end check

- [ ] **Step 1:** Bot local + Foundry local + test Discord guild. Map a test Discord account to a PC. Run: `/link`, `/check athletics`, `/check perception secret:true`, `/strike` + Damage + Critical buttons, `/spell attack`, `/r 4d6kh3`, `/request` → Roll, Set DC, Reveal, GM `/check pc:<other PC>`.
- [ ] **Step 2:** Expected: public replies never show DC/degree; GM DMs show degree after DC known; secret never public; open Foundry → all rolls imported once.
- [ ] **Step 3:** Root `README.md` (module install, mapping, linking `bot/README.md`). Commit.
