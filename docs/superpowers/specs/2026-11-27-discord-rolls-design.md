# PF2e Discord Roller — Design

Date: 2026-11-27
Status: draft, awaiting approval

## Intent

Players in the GM's PF2e campaign want to make rolls **between sessions** in a
Discord thread (downtime, Recall Knowledge, Earn Income, "can I climb this?"
side-scenes) using their real character modifiers, without anyone having
Foundry open and without the GM being online.

Foundry runs locally on the GM's Windows PC and is normally **off** between
sessions. So the roll cannot execute inside Foundry at roll time.

## Goals

- Players run slash commands in Discord and get a roll using their PC's
  modifiers. The GM gets the degree of success privately and can set DCs
  without being in Foundry.
- Works with Foundry and the GM fully offline.
- A Foundry module maps Discord users to Foundry users/PCs (GM-configured).
- Rolls made in Discord appear in the Foundry chat log the next time the GM
  opens the world, so there is a record.

## Non-goals

- Live-session rolling through Foundry (approach A, below) — may be added later.
- Targeting, applying damage, conditions, initiative, spell slot / resource
  consumption, item use.
- Supporting systems other than PF2e. Supporting more than one world per bot.
- Players editing anything about their character from Discord.

## Anti-goals (would be a failure even if it "works")

- A player can roll as someone else's PC.
- A secret (GM) roll's result is visible to the player or the channel.
- Result shown with no hint that it's using stale stats (players must see how
  old the snapshot is).
- GM has to do manual work every session to keep it working.

## Constraints

- Foundry v14 (verified 14.370), PF2e system 8.7.1.
- Foundry server is on the GM's PC, usually off between sessions → the bot
  must be hosted somewhere always-on and must not depend on Foundry.
- Foundry is reached in the browser possibly via `http://` (localhost / LAN /
  port-forward). Bot endpoint must allow CORS from the Foundry origin.
  If Foundry is served over https, the bot must be https too (mixed content).
- Free/cheap hosting: small memory, single process, local disk persistence.
  No native-compiled dependencies (GM is on Windows; host may be anything).

## Approaches considered

| | How | Trade-off |
|---|---|---|
| **A. Headless Foundry user** | Always-on Puppeteer browser logged into Foundry as a "Discord" user; bot sends commands, it runs real PF2e rolls. | Exact rolls with conditions/roll options. But Foundry + headless browser must run 24/7 on the GM's PC or a host; 300–500 MB RAM; uses a user slot. |
| **B. Snapshot rolls** ✅ chosen | Module pushes each PC's modifiers to the bot whenever the GM is in Foundry; bot rolls from the snapshot standalone; rolls queued and imported into Foundry chat later. | Light, Foundry can be off. Uses last-synced stats; misses situational modifiers; simple rolls only. |
| C. Relay with GM client | Bot ↔ relay ↔ GM browser runs rolls. | Needs GM logged in — contradicts the "between sessions, no GM" need. Rejected. |

**Picked B** (GM's choice). Between-session rolls are mostly checks, and
keeping Foundry always-on is a heavy price. B's bot can later gain an
"if Foundry is live, route to it" path (approach A) without redesign.

## Architecture

```
┌──────────── GM's PC (only when Foundry open) ───────────┐
│ Foundry v14 + PF2e                                       │
│  module: pf2e-discord-roller (runs on GM client only)    │
│   • mapping UI (Discord ID ↔ Foundry user, PC override)  │
│   • snapshot builder → POST /api/snapshot               │
│   • roll importer   ← GET /api/rolls?since  → chat msgs  │
└─────────────────────────┬────────────────────────────────┘
                          │ HTTPS/HTTP + bearer token
┌─────────────────────────▼────────────────────────────────┐
│ Bot service (always-on host, Node 20, single process)    │
│  • HTTP API (Fastify) with CORS                          │
│  • Discord bot (discord.js v14), slash commands          │
│  • Dice engine (own small parser or rpg-dice-roller)     │
│  • Store: JSON file on disk (snapshot, mapping, roll log)│
└──────────────────────────────────────────────────────────┘
```

Repo layout (one folder, the module folder itself):

```
pf2e-discord-roller/
  module.json, scripts/, templates/, styles/, lang/   ← Foundry module
  bot/                                                 ← Node bot service (Foundry ignores it)
    package.json, src/, .env.example, README.md
  docs/
```

## Foundry module

**Runs only on an active GM client** (`game.user.isGM` and the first active GM
if several). Players' clients do nothing. The bot token is a **client-scope**
setting on the GM's browser so players can't read it from world settings.

### Settings

- `botUrl` (client, GM) — e.g. `https://my-bot.example.com`
- `botToken` (client, GM) — shared secret, matches bot's `FOUNDRY_TOKEN`
- `mappings` (world, hidden) — array of
  `{ discordId, discordName?, foundryUserId, actorId? }`
  `actorId` overrides the user's assigned character; otherwise
  `user.character` is used. **One mapping row per Discord user, exactly one
  PC per Discord user; a PC belongs to at most one Discord user** (UI rejects
  duplicates). Builder's call — keeps the permission check trivial.
- `autoSync` (world, default on) — push snapshot automatically.
- `importRolls` (world, default on) — import Discord rolls to chat.

Each feature has its own on/off setting, default on.

### Mapping UI

A settings menu (ApplicationV2) listing Foundry users (non-GM) with a text
field for Discord user ID, a dropdown for PC override (character actors owned
by that user), and a "Sync now" button showing last sync time / error.
Discord ID entry is manual (copy ID from Discord developer mode); README
explains how. `/link` in Discord shows the player their own ID to make this
easy.

### Snapshot

Built for every mapped PC (`actor.type === "character"`). Per PC:

```jsonc
{
  "actorId": "...", "name": "Valeros", "img": "<absolute URL or null>",
  "level": 5, "ownerDiscordId": "123...",
  "perception": { "label": "Perception", "mod": 11 },
  "saves":   { "fortitude": {...}, "reflex": {...}, "will": {...} },
  "skills":  { "athletics": { "label": "Athletics", "mod": 12, "rank": 2 }, ... },
             // includes lore skills, keyed by slug
  "classDC": 21,
  "spellcasting": [{ "name": "Arcane Prepared", "attack": 13, "dc": 23 }],
  "strikes": [{ "slug": "longsword", "label": "Longsword",
                "attack": [13, 8, 3],          // MAP variants as computed by PF2e
                "damage": "1d8+4 slashing",    // formula string
                "critDamage": "2d8+8 slashing" }]
}
```

Values are read from PF2e's prepared data (`actor.perception.mod`,
`actor.saves[x].mod`, `actor.skills[x].mod`, `actor.system.actions[]` strike
variants, `action.damage({ getFormula: true })` / `critical(...)`). Exact
property paths for PF2e 8.7.1 are the builder's to verify.

Envelope: `{ worldId, worldTitle, syncedAt (ISO), mappings, actors: [...] }`.

**When it pushes** (if `autoSync`): on GM `ready`, and debounced (~10 s)
after `updateActor` / `createItem` / `updateItem` / `deleteItem` on a mapped
PC, and after mapping changes. Manual "Sync now" always available.
A full snapshot is sent each time (it's small); the bot replaces its copy.

### Roll import

On GM `ready` (and every ~60 s while open, if `importRolls`):
`GET /api/rolls?after=<lastImportedId>` → for each roll, create a
`ChatMessage` speaking as the PC, flavor "🎲 Rolled in Discord · <date>",
showing formula, dice results, total, DC + degree of success. Secret rolls are
whispered to GMs (`whisper: ChatMessage.getWhisperRecipients("GM")`, blind).
Then `POST /api/rolls/ack { upToId }`. Store `lastImportedId` in a world
setting so a second GM doesn't double-import. Whether to build a real `Roll`
object (so dice tooltips render) or plain HTML is the builder's call; real
`Roll` reconstruction preferred if straightforward.

## Bot service

Node 20, discord.js v14, Fastify, no native deps. Config via env:
`DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID` (register guild
commands for instant updates), `FOUNDRY_TOKEN`, `FOUNDRY_ORIGIN` (CORS
allow), `PORT`, `DATA_DIR`, `GM_DISCORD_IDS` (comma list, receive secret
rolls), optional `ALLOWED_CHANNEL_IDS` (if set, commands only work in those
channels/their threads; else anywhere in the guild).

### HTTP API (bearer `FOUNDRY_TOKEN` on all routes)

- `POST /api/snapshot` — replace stored snapshot. 413 above 1 MB.
- `GET /api/rolls?after=<id>` — rolls not yet imported, oldest first.
- `POST /api/rolls/ack` `{ upToId }` — mark imported; bot may prune
  imported rolls older than 30 days.
- `GET /api/health` — no auth, `{ ok, snapshotAge }`.

### Slash commands

All public replies are embeds: PC name + portrait, roll breakdown
(`d20 [14] + 12 = 26`), footer "Stats synced 2 days ago". **Players never
enter or see a DC, and public replies never show degree of success** (GM's
decision). Degree goes to the GM by DM (see GM DM below). Nat 20/1 shift
degree per PF2e rules.

- `/check <stat> [modifier] [secret]`
  `stat` autocompletes from the caller's PC: perception, saves, skills, lores.
  `modifier` = extra circumstance/status bonus the player adds manually
  (e.g. `+2`), shown in breakdown.
- `/strike <weapon> [map 1|2|3] [modifier]` — attack roll from snapshot
  variant; reply has buttons **Damage** and **Critical** that roll the stored
  formulas (only the roller can press them).
- `/request <player> <stat> [dc] [secret]` — **GM only.** Posts in the
  current channel/thread "🎲 @player, roll Athletics" with a **Roll** button
  only that player can press. The DC is stored hidden on the bot and never
  shown publicly. Pressing it rolls exactly like `/check` (linked to the
  request) and the GM gets the DM with degree. This is how the GM sets a DC
  ahead of time.

**GM DM (every PC roll):** after each `/check`, `/strike` attack or
`/request` roll, each `GM_DISCORD_IDS` user gets a DM: PC, stat, breakdown,
total, link to the message in the thread.
- If a DC is known (from `/request`): DM shows DC and degree.
- If not: DM has a **Set DC** button → modal for a number → DM edits to show
  degree. (This is how the GM sets a DC after the fact.)
- Either way, the DM has a **Reveal outcome** button that posts
  "Outcome: Success" as a reply to the original roll in the thread.
  Revealing is optional and the GM's choice per roll. The DC itself is never
  revealed.
- DC and degree, once known, are stored on the roll and imported into Foundry.
  The degree shows in the Foundry chat card, which goes to GMs only when the
  roll is secret.

**GM rolling as a PC:** for users in `GM_DISCORD_IDS`, `/check` and
`/strike` get an extra optional `pc` option (autocomplete over all synced
PCs). They then roll as that PC. NPCs are not synced. (GM's decision.)
- `/spell attack|dc` — spell attack roll, or just shows spell DC.
- `/r <formula> [secret]` — free dice (`2d6+3`, `4d6kh3`, `1d20+5`), no PC
  needed.
- `/link` — shows caller's Discord ID and which PC (if any) they're mapped to.
(No `/pc` command: **one PC per Discord user**, see Mapping. Builder's call.)

**Permission rule:** a Discord user can only roll for the PC whose snapshot
lists their Discord ID (from the GM-set mapping), except that `GM_DISCORD_IDS`
users may roll for any synced PC. `/request` is GM-only. Unmapped users get an ephemeral
"Ask your GM to link you — your ID is …" message.

**Secret rolls:** a player-set flag only; no rolls are forced secret (GM's
decision). Player gets ephemeral "🤫 Rolled secretly; the GM has the
result." Result is DM'd to each `GM_DISCORD_IDS` user and imported to Foundry
as a blind GM whisper. Never posted in channel.

**No snapshot yet / unknown stat:** ephemeral error explaining GM needs to
open Foundry once with the module enabled.

### Storage

Single JSON file in `DATA_DIR`, written atomically (write temp + rename):
`{ snapshot, requests: [{ id, gmDiscordId, targetDiscordId, actorId, stat,
dc, secret, channelId, messageId, rolledRollId? }], rolls: [{ id (monotonic
int), at, discordId, actorId, kind, label, formula, dice, total, dc, degree,
secret, revealed, requestId?, channelId, messageId, gmDms: [{userId,
messageId}], imported }] }`.
Setting a DC after import is rare. If it happens, the roll is marked
`updatedAfterImport` and re-sent in the next import, and the module updates
the existing chat message (it stores the roll id in message flags).
Button custom IDs carry the roll/request id, so buttons keep working after a
bot restart.

## Error handling

- Bot unreachable from module: show a non-blocking notification to GM once
  per session, retry on next trigger; never block Foundry.
- Bad token: 401, module shows "Bot token rejected" in mapping UI.
- Snapshot stale >14 days: footer turns into a warning line ⚠️.
- Discord API errors: log, reply ephemeral "Something went wrong".

## Testing

- Bot: unit tests (Node test runner / vitest) for dice parser, degree of
  success, permission rule, API auth, storage atomicity.
- Module: snapshot builder tested in a live Foundry world (via browser
  automation or manual console check) against a real PF2e PC; roll import
  verified by inserting fake rolls via the API.
- End-to-end locally: bot on localhost, Foundry on localhost, a test Discord
  server.

## Decided by the GM

- Approach B (snapshot rolls). Between-session rolls in a Discord thread,
  without GM online.
- Module maps Discord users to PCs.
- Secret is a player flag only (no forced-secret list).
- Players don't see the degree of success. The GM gets every PC roll by DM,
  with degree when the DC is known, and can set the DC either ahead of time
  (`/request`) or afterwards (Set DC button).
- GMs can roll as any synced PC. No NPCs.

## Builder's calls (stated, correctable)

- Bot tech: Node 20 + discord.js + Fastify + JSON file storage.
- Module and bot live in one folder; bot under `bot/`.
- Only GM client syncs/imports; token stored client-side on GM's browser.
- Command set and names above; guild-scoped command registration.
- Secret rolls DM'd to GMs listed in env.
- Players can add a manual situational modifier to cover snapshot gaps.
- One PC per Discord user, and one Discord user per PC; no `/pc` command.
- How the GM sets a DC: `/request` with a Roll button (ahead of time) and a
  Set DC button in the DM (afterwards). An optional Reveal outcome button
  posts only the degree.
- GM DMs go to every user in `GM_DISCORD_IDS`.

## Left to the builder

- Exact PF2e 8.7.1 data paths for modifiers, strike variants, damage formulas.
- Dice library vs own parser.
- Real `Roll` reconstruction vs HTML for imported chat messages.
- Embed styling and exact copy.
- Hosting is **not** part of this build; README documents running the bot
  locally and on one generic host (e.g. a small VPS / Fly.io / Railway).
