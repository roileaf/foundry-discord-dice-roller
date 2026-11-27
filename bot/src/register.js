import { REST, Routes } from 'discord.js';
import { loadConfig, loadDotEnv } from './config.js';
import { commands } from './commands.js';

loadDotEnv();
const config = loadConfig(process.env, { registerOnly: true });
const rest = new REST().setToken(config.discordToken);
const result = await rest.put(Routes.applicationGuildCommands(config.clientId, config.guildId), { body: commands });
console.log(`[discord-roller] Registered ${result.length} commands in guild ${config.guildId}`);
