# PF2e Discord Roller

Lets your players roll PF2e checks in Discord **between sessions**, with Foundry closed and no GM online, using their real character modifiers.

- When a GM has Foundry open, the module sends each linked PC's modifiers to a small Discord bot: Perception, saves, skills, Lores, Strikes with MAP and damage, spell attack and spell DC.
- Players use `/check`, `/strike`, `/spell` and `/r` in Discord. Results are public. A secret roll goes only to the GM.
- Players never see a DC or a degree of success. Every PC roll is DM'd to the GM, who can set a DC before the roll (`/request`) or after it (**Set DC**), and can optionally **Reveal** the outcome in the thread.
- The next time a GM opens Foundry, every Discord roll is posted into chat as a record. Secret rolls are posted as GM-only blind whispers.

The trade-off: rolls use the stats from the last sync, so temporary conditions and buffs aren't included. Players can add a situational `modifier` themselves. Every Discord reply says how old the stats are.

## Setup

1. **Bot:** follow [bot/README.md](bot/README.md). Run it somewhere that stays on, and **not** inside Foundry's Data folder.
2. **Module:** enable *PF2e Discord Roller* in your PF2e world.
3. **Configure Settings → PF2e Discord Roller → Set up Discord** (GM only):
   - **Bot URL** and **Bot token** (the token is the bot's `FOUNDRY_TOKEN`). Both are stored only in your browser, so set them on the browser you GM from.
   - Each player's **Discord user ID**. Players can run `/link` in Discord to see theirs. The character defaults to the user's assigned character; pick another one to override it.
4. Click **Save**. That syncs immediately, and after that the module re-syncs automatically whenever a linked PC changes while you're online.

Each Discord user can be linked to one PC, and each PC to one Discord user.

## Settings

- **Sync character stats to Discord** (default on)
- **Import Discord rolls into chat** (default on)

## Development

```bash
npm test          # module helpers + bot tests
```
