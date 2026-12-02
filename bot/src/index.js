import { Client, Events, GatewayIntentBits } from 'discord.js';
import { loadConfig, loadDotEnv, insideFoundryModule } from './config.js';
import { createStore } from './store.js';
import { createSearchStore } from './search-store.js';
import { createMapStore } from './map-store.js';
import { buildServer } from './http.js';
import { createHandlers } from './handlers.js';

if (insideFoundryModule(process.cwd()) && process.env.ALLOW_INSIDE_FOUNDRY !== '1') {
  console.error(
    '[discord-roller] Refusing to start: this folder is inside a Foundry module, and Foundry serves module files publicly ' +
      '(your .env token and data/ would be downloadable). Copy the bot/ folder somewhere outside Foundry\'s Data folder and run it there. ' +
      '(Set ALLOW_INSIDE_FOUNDRY=1 to override, e.g. for local testing with no secrets.)',
  );
  process.exit(1);
}

loadDotEnv();
const config = loadConfig();
const store = await createStore(config.dataDir);
const search = await createSearchStore(config.dataDir);
const maps = await createMapStore(config.dataDir);

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const handlers = createHandlers({ store, search, maps, gmIds: config.gmIds, allowedChannels: config.allowedChannels, client });

const app = buildServer({
  store,
  search,
  maps,
  token: config.foundryToken,
  origin: config.foundryOrigin,
  logger: { level: 'warn' },
  onActionsDone: (actions) => handlers.onActionsDone(actions),
});
await app.listen({ port: config.port, host: '0.0.0.0' });
console.log(`[discord-roller] HTTP API listening on :${config.port}`);

client.on(Events.InteractionCreate, (i) => {
  if (i.isChatInputCommand()) return handlers.onCommand(i);
  if (i.isAutocomplete()) return handlers.onAutocomplete(i);
  if (i.isButton()) return handlers.onButton(i);
  if (i.isStringSelectMenu()) return handlers.onSelect(i);
  if (i.isModalSubmit()) return handlers.onModal(i);
});
client.once(Events.ClientReady, (c) => console.log(`[discord-roller] Logged in to Discord as ${c.user.tag}`));
await client.login(config.discordToken);

const shutdown = async () => {
  await client.destroy();
  await app.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
