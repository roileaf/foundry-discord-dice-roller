# Discord Roller

Lets your players roll in Discord **between sessions**, with Foundry closed and no GM online, using their real character modifiers. Works with **PF2e, SF2e, D&D 5e, Draw Steel and Daggerheart**, for several campaigns at once.

- When a GM has a world open, the module sends each linked character's rolls to a small Discord bot: checks, saves, skills, attacks with damage, spells, abilities, plus each system's extras (MAP, advantage, edges and banes, Hope and Fear).
- Players use **`/roll`**. Autocomplete lists everything their character can roll in that campaign. They can also use `/r` for free dice.
- Results the dice decide on their own (Draw Steel tier, Hope/Fear, natural 20s, 5e attack crits) are public.
- Anything that needs a DC stays private. Every roll is DM'd to the GM, who can:
  - set a DC before the roll (`/request`) or after it (**Set DC**),
  - set a Draw Steel difficulty (**Easy / Medium / Hard**),
  - **Reveal** the outcome in the thread.
- The next time a GM opens a world, every Discord roll from that campaign is posted into its chat. Secret rolls go to GMs only.

The trade-off: rolls use the stats from the last sync, so temporary conditions and buffs aren't included. Players can add a situational `modifier` themselves. Every Discord reply says how old the stats are.

**Combat extras (PF2e/SF2e, most of it D&D 5e too):** attacks judged against a target's AC with automatic damage requests, Apply damage/healing from the GM DM, spell saves for every creature in an area, skill actions (Trip, Grapple, Demoralize…) with conditions, critical specialization, Hero Point / Inspiration rerolls, initiative into the combat tracker, recovery and death saves, and rolling as creatures against PCs. See [bot/README.md](bot/README.md) for the full list.

## Install

In Foundry's **Add-on Modules → Install Module**, paste this manifest URL (0.3.0 prerelease):

```
https://github.com/roileaf/foundry-discord-dice-roller/releases/download/v0.3.0/module.json
```

The download also contains the `bot/` folder; copy it **outside** Foundry's Data folder before running it (see below).

## Setup

1. **Bot:** follow [bot/README.md](bot/README.md). Run it somewhere that stays on, and **not** inside Foundry's Data folder.
2. **Module:** enable *Discord Roller* in each world you want to roll from.
3. **Configure Settings → Discord Roller → Set up Discord** (GM only, once per world):
   - **Bot URL** and **Bot token**. The token is the bot's `FOUNDRY_TOKEN`. Both are stored only in your browser, so set them on the browser you GM from.
   - **Discord channels for this campaign:** the channel IDs where players roll for this world. Threads inside those channels count too. Run `/link` in a channel to see its ID. If only one world has no channels set, it handles every unlinked channel.
   - Each player's **Discord user ID**. Players can run `/link` to see theirs. The character defaults to the user's assigned character; pick another one to override it.
4. Click **Save**. That syncs immediately, and after that the module re-syncs automatically whenever a linked character changes while you're online.

Each Discord user can have one character per campaign.

**Test worlds:** use **Disconnect this world** in the setup window to remove a world from the bot and turn off its auto-sync.

## Settings

- **Sync character stats to Discord** (default on)
- **Import Discord rolls into chat** (default on)

## Development

```bash
npm test          # module helpers + bot tests
```
