import { Client, Events, GatewayIntentBits } from 'discord.js';
import { loadConfig, loadDotEnv } from './config.js';
import { createStore } from './store.js';
import { buildServer } from './http.js';
import { createHandlers } from './handlers.js';

loadDotEnv();
const config = loadConfig();
const store = await createStore(config.dataDir);

const app = buildServer({ store, token: config.foundryToken, origin: config.foundryOrigin, logger: { level: 'warn' } });
await app.listen({ port: config.port, host: '0.0.0.0' });
console.log(`[discord-roller] HTTP API listening on :${config.port}`);

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const handlers = createHandlers({ store, gmIds: config.gmIds, allowedChannels: config.allowedChannels, client });

client.on(Events.InteractionCreate, (i) => {
  if (i.isChatInputCommand()) return handlers.onCommand(i);
  if (i.isAutocomplete()) return handlers.onAutocomplete(i);
  if (i.isButton()) return handlers.onButton(i);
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
