# PF2e Discord Roller: Bot

This bot lets players roll PF2e checks in Discord using their character's stats, even when Foundry is closed. The Foundry module sends it a snapshot of each linked PC whenever the GM has Foundry open.

The bot has to run on something that stays on, such as a small VPS, Fly.io, Railway, a Raspberry Pi or a home server. Running it on the same PC as Foundry only works while that PC is on.

## 1. Create the Discord application

1. Go to <https://discord.com/developers/applications> and click **New Application**.
2. On the **Bot** page, click **Reset Token** and copy the token. This is `DISCORD_TOKEN`.
3. On the **General Information** page, copy the **Application ID**. This is `DISCORD_CLIENT_ID`.
4. Invite the bot to your server. Open this URL with your application ID filled in:
   `https://discord.com/oauth2/authorize?client_id=YOUR_APP_ID&scope=bot+applications.commands&permissions=274877975552`
   That number grants View Channel, Send Messages, Send Messages in Threads and Read Message History. **Reveal outcome** needs all four, because it posts a reply in the thread.
5. In Discord, turn on **User Settings → Advanced → Developer Mode**. Then right-click to copy IDs:
   - Right-click your server and choose **Copy Server ID**. This is `DISCORD_GUILD_ID`.
   - Right-click your own name and choose **Copy User ID**. This goes in `GM_DISCORD_IDS`.

## 2. Configure

> **Run the bot from a copy outside Foundry's Data folder.** Foundry serves every file in a module folder over HTTP, so a `.env` or `data/` folder left there would be downloadable by anyone who can reach your Foundry. The bot refuses to start inside a module folder.

**Windows (PowerShell):**

```powershell
robocopy "$env:LOCALAPPDATA\FoundryVTT\Data\modules\pf2e-discord-roller\bot" "$env:USERPROFILE\discord-roller-bot" /E /XD node_modules data
cd "$env:USERPROFILE\discord-roller-bot"
Copy-Item .env.example .env   # then fill it in: notepad .env
npm install
npm run register              # registers the slash commands in your server
npm start
```

**macOS / Linux:**

```bash
cp -r bot ~/discord-roller-bot && cd ~/discord-roller-bot
cp .env.example .env    # then fill it in
npm install
npm run register
npm start
```

`FOUNDRY_TOKEN` can be any long random string. Paste the same value into the module's **Bot token** setting in Foundry.

`FOUNDRY_ORIGIN` is the exact address you open Foundry at, for example `http://localhost:30000`. If people open Foundry at more than one address, list them all, separated by commas.

## 3. Point Foundry at the bot

In Foundry, open **Configure Settings → PF2e Discord Roller**. Set **Bot URL** (e.g. `https://my-bot.example.com` or `http://localhost:8787`) and **Bot token**. Then open **Link Discord users** and enter each player's Discord user ID. Players can run `/link` to see their ID.

If Foundry is served over **https**, the bot URL has to be **https** too, because browsers block mixed content. The one exception is a bot on `http://localhost`, which browsers allow.

If you open Foundry at a public address (e.g. `https://you.duckdns.org:30000`) and the bot runs on `localhost`, Chrome may ask once to allow **local network access**. Allow it, or the first sync fails with "Can't reach the bot".

## Hosting notes

- The bot keeps everything in `DATA_DIR/store.json`. On Fly, Railway and similar hosts, mount a persistent volume there.
- It needs Node 20.12 or newer. There are no native dependencies.
- It runs in one process: the HTTP API (on `PORT`, default 8787) plus the Discord connection.
- `GET /api/health` returns `{ ok, snapshotAgeDays }`, which works as a health check.

## Commands

| Command | Who | What it does |
|---|---|---|
| `/check stat [modifier] [secret]` | players | Skill, save, Perception or Lore check |
| `/strike weapon [map] [modifier]` | players | Strike, with **Damage** and **Critical** buttons |
| `/spell attack\|dc [entry]` | players | Spell attack roll, or shows the spell DC |
| `/r formula [secret]` | anyone | Free dice, e.g. `4d6kh3`, `2d6+3` |
| `/request player stat [dc] [secret]` | GMs | Asks a player to roll, with a hidden DC |
| `/link` | anyone | Shows your Discord ID and linked PC |

GMs can add `pc:` to `/check`, `/strike` and `/spell` to roll as any synced PC, and can press the **Damage** and **Critical** buttons on anyone's Strike.

Players never see a DC or a degree of success. Every PC roll is sent to each GM by DM:
- If the roll came from `/request` with a DC, the DM shows the DC and the outcome.
- Otherwise, **Set DC** in the DM works out the outcome.
- **Reveal outcome** posts "Outcome: Success" (or whichever degree it was) in the thread. The DC itself is never revealed.

## Tests

```bash
npm test
```
