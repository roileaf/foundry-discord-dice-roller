import { REST, Routes } from 'discord.js';
import { loadConfig, loadDotEnv } from './config.js';
import { commandsFor } from './commands.js';

loadDotEnv();
const config = loadConfig(process.env, { registerOnly: true });
const rest = new REST().setToken(config.discordToken);
const result = await rest.put(Routes.applicationGuildCommands(config.clientId, config.guildId), { body: commandsFor(process.env) });
console.log(`[squire] Registered ${result.length} commands in guild ${config.guildId}`);
