export const MODULE_ID = 'pf2e-discord-roller';

export const getSetting = (key) => game.settings.get(MODULE_ID, key);
export const setSetting = (key, value) => game.settings.set(MODULE_ID, key, value);

/** True only on the one active GM that should talk to the bot. */
export function isPrimaryGM() {
  return !!game.user?.isGM && !!game.users.activeGM?.isSelf;
}

export function registerSettings(MappingApp) {
  // Bot connection: client scope so the token never lands in world data players can read.
  // Edited in the GM-only setup window, not the general settings list.
  game.settings.register(MODULE_ID, 'botUrl', { scope: 'client', config: false, type: String, default: '' });
  game.settings.register(MODULE_ID, 'botToken', { scope: 'client', config: false, type: String, default: '' });

  game.settings.register(MODULE_ID, 'mappings', { scope: 'world', config: false, type: Array, default: [] });
  // Discord channel IDs (comma-separated) that belong to this campaign.
  game.settings.register(MODULE_ID, 'channels', { scope: 'world', config: false, type: String, default: '' });
  game.settings.register(MODULE_ID, 'lastImportedId', { scope: 'world', config: false, type: Number, default: 0 });

  game.settings.register(MODULE_ID, 'autoSync', {
    name: 'DISCORD_ROLLER.Settings.AutoSync.Name',
    hint: 'DISCORD_ROLLER.Settings.AutoSync.Hint',
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });
  game.settings.register(MODULE_ID, 'importRolls', {
    name: 'DISCORD_ROLLER.Settings.ImportRolls.Name',
    hint: 'DISCORD_ROLLER.Settings.ImportRolls.Hint',
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });

  game.settings.registerMenu(MODULE_ID, 'setup', {
    name: 'DISCORD_ROLLER.Settings.Setup.Name',
    label: 'DISCORD_ROLLER.Settings.Setup.Label',
    hint: 'DISCORD_ROLLER.Settings.Setup.Hint',
    icon: 'fa-brands fa-discord',
    type: MappingApp,
    restricted: true,
  });
}
