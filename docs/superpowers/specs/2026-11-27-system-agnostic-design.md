# Discord Roller: System-Agnostic — Design

Date: 2026-11-27
Status: draft, awaiting approval
Builds on: `2026-11-27-discord-rolls-design.md` (snapshot approach B, GM DMs, Set DC, Reveal, `/request`, import to chat — all unchanged unless stated here).

## Intent

The roller works today for PF2e only. The GM runs several campaigns and wants the same
between-session Discord rolling for **PF2e, SF2e, D&D 5e, Draw Steel and Daggerheart**,
covering **every roll type** each system has, not just checks.

## Goals

- One bot and one Foundry module serve any of the five systems, **for several campaigns (worlds) at the same time** (GM's decision). Each campaign is linked to its own Discord channel(s).
- Every roll type per system (see "Per-system scope").
- Results speak each system's language: degrees, pass/fail, tiers, Hope/Fear, advantage, edges/banes, MAP.
- PF2e keeps working the same for players (except the command name, see Commands).

## Non-goals

- Systems beyond these five (but adding one should only need a new Foundry adapter, plus a new outcome rule if its dice are novel).
- Applying effects: spending resources (Hope, Heroic Resources, spell slots, ammo), applying damage, conditions.
- Automating Draw Steel tier effects beyond showing their text.

## Anti-goals

- Anything from the original design's anti-goals regressing (rolling as someone else's PC, secret rolls leaking, DC leaking).
- A result shown that's wrong for the system (e.g. PF2e-style "Critical Success" on a 5e skill check).

## Constraints

- Systems installed: pf2e 8.7.1, sf2e 1.7.1, dnd5e 6.1.2, draw-steel 1.2.3, daggerheart 2.13.2. Foundry v14.
- Test worlds exist for each: kingmaker (pf2e), starfinder (sf2e), dandd (dnd5e), draw-steel, test-daggerheart.
- Bot is already deployed on the GM's PC (Windows, hidden scheduled task). Module and bot update together; no backward compatibility with the v1 snapshot is needed.

## Approaches considered

| | How | Trade-off |
|---|---|---|
| **1. Data-driven** ✅ | Per-system adapters in the Foundry module turn a character into a neutral list of rollables (label, group, dice, modifier, roll options, outcome rule, damage). The bot knows only a handful of generic outcome rules. One `/roll` command. | One small tested bot; new system = new adapter. Commands are generic (`/roll`), flavour comes from the results. |
| 2. Per-system commands | Bot registers different commands per system (`/test`, `/duality`, `/attack`…). | Feels most native, but ~5× bot code/tests and commands change when the world's system changes. |
| 3. Roll inside Foundry | Headless Foundry client rolls with the real system code. | Rejected in the original design: Foundry must run 24/7. |

**Picked 1** (GM accepted the recommendation).

## Several campaigns at once (GM's decision)

- The bot stores **one snapshot per world** (`snapshots[worldId]`). Each world's snapshot carries `channels: [channelId…]`, set in that world's Foundry setup window ("Discord channels for this campaign").
- A command resolves its world from the channel it was used in (or the parent channel, for a thread). If no world claims the channel: if the bot has exactly one world, use it; otherwise reply ephemeral "This channel isn't linked to a campaign — the GM can add it in Foundry's Discord Roller setup (channel ID: …)". Two worlds claiming the same channel: the most recently synced wins, and the module warns the GM on save.
- Character links are per world: a player can have one PC in each campaign.
- **Rolls and requests are tagged with `worldId`.** `GET /api/rolls?world=<id>&after=…` and ack are per world, so a roll only ever imports into its own world. Roll ids stay globally unique.
- GM DMs name the campaign. `/link` shows the caller's ID, the current channel's ID, and their PC in this channel's campaign.
- `GET /api/health` returns per-world snapshot ages.
- The existing single PF2e snapshot is discarded on upgrade (it re-syncs the next time the GM opens Kingmaker); stored rolls without `worldId` are dropped (all have been imported).

## Visibility rule (builder's call, offered to GM as option A)

- **Public:** anything determined by the dice alone, or by a DC everyone knows — Draw Steel tier (and its effect text), Daggerheart "with Hope / with Fear / Critical", 5e attack crit (nat 20), 5e death save results, PF2e flat check result, advantage/edge used.
- **GM-only (DM + Set DC + Reveal, as today):** anything that needs a hidden DC/Difficulty — PF2e degree, 5e pass/fail, Daggerheart success/failure against Difficulty, **Draw Steel test outcome against its difficulty** (GM's decision, see `ds-tiers`).
- Natural 20/1 is only highlighted where the system gives it meaning (PF2e checks, 5e attacks and death saves) — not on 5e checks/saves.

## Snapshot v2 (module → bot)

```jsonc
{
  "version": 2,
  "system": "dnd5e", "systemVersion": "6.1.2",
  "worldId": "...", "worldTitle": "...", "syncedAt": "ISO",
  "channels": ["123…"],                        // Discord channel IDs linked to this campaign
  "mappings": [...],                           // unchanged
  "actors": [{
    "actorId": "...", "name": "...", "img": "abs URL|null", "ownerDiscordId": "...",
    "rollables": [{
      "key": "skill:athletics",                // unique per actor; used by autocomplete and /request
      "label": "Athletics",
      "group": "Skill",                        // Skill | Save | Ability Check | Attack | Spell | Ability | Trait | Reaction | Other
      "dice": "d20",                           // d20 | 2d10 | duality | (any formula, e.g. "1d6")
      "mod": 7,                                // flat modifier added to the dice
      "rule": "pass-fail",                     // outcome rule, see below
      "modes": ["advantage", "disadvantage"],  // roll options the player may pick (see Modes)
      "variants": [{"label": "MAP 2", "mod": 8}],   // optional: alternate modifiers (PF2e MAP)
      "critOnNat": true,                       // optional: nat 20 = critical (5e attacks)
      "dc": 10,                                // optional: public DC (5e death save, PF2e flat check)
      "test": true,                            // optional, ds-tiers: a test (GM sets easy/medium/hard) vs an ability power roll
      "damage": { "normal": "1d8+4 slashing", "critical": "2d8+4 slashing" },  // optional
      "tiers": ["4 damage", "6 damage; push 1", "8 damage; push 2"],           // optional, Draw Steel
      "note": "Range 5"                        // optional short text shown in the result
    }]
  }]
}
```

The bot treats `rollables` as opaque data except for `dice`, `mod`, `rule`, `modes`, `variants`,
`critOnNat`, `damage`, `tiers`.

## Outcome rules (bot)

| rule | dice | public result | needs DC (GM-only) |
|---|---|---|---|
| `pf2e-degrees` | d20 | natural 20/1 | degree: ±10 crit, nat 20/1 shift a step (today's logic) |
| `flat` | d20 | pass/fail against the public `dc` (PF2e flat checks: DC 5, 11, …) | none |
| `pass-fail` | d20 | only if `critOnNat`: nat 20 → "Critical hit!" (enables Critical damage), nat 1 → "Miss". Otherwise nothing | success = total ≥ DC |
| `dnd5e-death-save` | d20 | public, DC 10: ≥10 success, <10 failure; nat 20 → "Regain 1 HP"; nat 1 → "Two failures" | none |
| `ds-tiers` | 2d10 | tier: ≤11 → 1, 12–16 → 2, ≥17 → 3; natural 19–20 on the dice → tier 3 + "Critical"; double edge/bane shift the tier ±1 (clamped); shows `tiers[tier-1]` text if present | only when `test`: GM's **Set difficulty** (easy/medium/hard) turns the tier into an outcome — Easy: T1 success w/ consequence, T2 success, T3 success w/ reward; Medium: T1 failure, T2 success w/ consequence, T3 success; Hard: T1 failure w/ consequence, T2 failure, T3 success; natural 19–20: success w/ reward at any difficulty (builder verifies against the DS rules) |
| `duality` | 2d12 (Hope die + Fear die) | "with Hope" if Hope > Fear, "with Fear" if Fear > Hope, "Critical Success" if equal | success = total ≥ Difficulty (a crit always succeeds) |
| `duality-reaction` | 2d12 | total; "Critical" on matching dice. No Hope/Fear (reaction rolls don't generate them) | success = total ≥ Difficulty (crit always succeeds) |
| `damage` | any formula | total (damage-only rollables: save-only spells/abilities, 5e hit dice) | none |
| `total` | any | total only | none |
| `info` | none | shows `mod` as a value ("Spell DC 23"); not stored as a roll | none |

## Modes (roll options)

Offered as one `mode` option on `/roll`, autocompleted from the chosen rollable's `modes`:

- `advantage` / `disadvantage` — 5e: roll 2d20 keep highest/lowest. Daggerheart: +1d6 / −1d6.
- `edge` / `bane` (+2 / −2) and `double-edge` / `double-bane` (tier +1 / −1 after rolling, no flat bonus) — Draw Steel. Edge and bane cancel per the DS rules; a single choice per roll is enough.
- MAP is not a mode: PF2e uses `variants` (shown as `variant` choices 1/2/3 like today's `map`).

Plus the existing `modifier` (situational ±) and `secret` options on every roll.

## Commands

- `/roll what:<autocomplete> [mode] [variant] [modifier] [secret] [pc]` — replaces `/check`, `/strike`, `/spell`. Autocomplete lists the caller's (or `pc`'s, for GMs) rollables as "Group: Label" (e.g. "Skill: Athletics", "Attack: Longsword", "Ability: Mind Spike").
- Damage/Critical buttons appear when the rollable has `damage`; Critical appears when `damage.critical` exists (PF2e, 5e, Daggerheart all provide one; DH critical = max of the damage dice + a normal roll, built by the adapter).
- `/r`, `/request` (its `stat` becomes `what`, same autocomplete over the target's rollables), `/link` unchanged.
- Commands are the same for every system, so command registration never needs to change per world.

## Per-system scope (module adapters)

Exact data paths are the builder's to verify live in each test world (as was done for PF2e).

- **pf2e** — today's snapshot mapped to rollables: Perception, saves, skills + Lores (`pf2e-degrees`), Strikes with MAP variants and damage/critical, spell attack per entry, spell damage for damage spells (`damage`), spell DC and class DC (`info`), **initiative** (Perception), **flat checks** DC 5 and DC 11 (`flat`).
- **sf2e** — same adapter as pf2e (shared code), verified against the starfinder world.
- **dnd5e** — ability checks (6), saving throws (6), skills, tool checks, initiative (`pass-fail`, no nat highlight), death save (`dnd5e-death-save`), weapon and spell attacks (`pass-fail`, `critOnNat`, damage + critical), save-only spells' damage (`damage`), hit dice (`damage` formula, e.g. `1d10+2`), spell save DC (`info`). Modes: advantage/disadvantage on all d20 rolls.
- **draw-steel** — tests: each characteristic (Might, Agility, Reason, Intuition, Presence), and each characteristic+skill pair the hero has (skill adds its bonus to `mod`), all `ds-tiers` with `test: true`. Every ability with a power roll (`ds-tiers`, tier texts from the ability, characteristic as `mod`), free strikes. Modes: edge/bane/double edge/double bane. No damage dice (DS damage is in tier text).
- **daggerheart** — trait rolls (Agility, Strength, Finesse, Instinct, Presence, Knowledge) (`duality`), Experiences offered as rollables or as a bonus option (builder's call after looking at the data), weapon attacks and spellcast rolls (`duality`, damage + critical), reaction rolls per trait (`duality-reaction`). Modes: advantage/disadvantage (d6).

## Foundry chat import

The import card renders per rule: degree/pass-fail outcome GM-only (as today), tier with effect text,
Hope/Fear badge, advantage/edge tag, crit badge. Dice chips for 2d10 and 2d12 (Hope die and Fear die
styled differently).

## Error handling

Unchanged, plus: a snapshot from an unsupported system → module shows "Discord Roller doesn't support <system> yet" once and doesn't sync; bot rejects unknown `rule` values with a clear 400.

## Testing

- Bot: unit tests per outcome rule (boundaries: DS 11/12/16/17, nat 19/20; duality ties; 5e adv/dis; DH ±d6; pass-fail at DC; info rule), modes validation (mode not allowed for rollable → ephemeral error), autocomplete over rollables, `/request` with `what`.
- Module: pure helpers tested in node (rollable builders fed fixture actor data per system); live check in each test world comparing a few values against the sheet, like the PF2e Flint check.
- Deploy: copy bot, re-register commands (command set changes), restart hidden task.

## Decided by the GM

- System-agnostic, all five systems, all roll types.
- Approach 1 (data-driven).
- Several campaigns at once; each linked to its Discord channel(s).
- Draw Steel tests: tier public; GM sets easy/medium/hard privately and can Reveal the outcome.

## Builder's calls (stated, correctable)

- Visibility rule A (dice-only results public; DC-dependent results GM-only).
- `/check`, `/strike`, `/spell` replaced by `/roll`; no aliases.
- Snapshot v2 with no v1 compatibility.
- Daggerheart Experiences: as rollables or a bonus option, decided after looking at the data.
- Draw Steel ability power rolls: no Set DC/Reveal (tiers are public); tests get Set difficulty.
- Unlinked channel with several worlds → ephemeral "not linked" message showing the channel ID.
- Existing v1 snapshot and roll queue are discarded on upgrade.
- "Every roll type" includes save-only spells/abilities as damage-only rollables, and 5e hit dice.
- Module id stays `pf2e-discord-roller` (renaming would break the installed module and settings); title becomes "Discord Roller".

## Left to the builder

- Exact data paths per system; how to read DS tier texts and DH damage formulas.
- Whether SF2e needs any divergence from the PF2e adapter.
- Card visuals for tiers and Hope/Fear.
