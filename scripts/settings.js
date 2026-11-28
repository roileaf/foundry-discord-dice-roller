export const MODULE_ID = 'discord-roller';
export const LEGACY_ID = 'pf2e-discord-roller'; // id before the rename (settings are migrated from it)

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
  game.settings.register(MODULE_ID, 'legacyMigrated', { scope: 'world', config: false, type: Boolean, default: false });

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

  game.settings.register(MODULE_ID, 'kingdomSync', {
    name: 'DISCORD_ROLLER.Settings.KingdomSync.Name',
    hint: 'DISCORD_ROLLER.Settings.KingdomSync.Hint',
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

const parseStored = (raw) => {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
};

/**
 * One-time copy of settings saved under the pre-rename id (pf2e-discord-roller).
 * Client settings (bot URL/token) are copied in every browser that has them; world
 * settings are copied once by the primary GM.
 */
export async function migrateLegacySettings() {
  for (const key of ['botUrl', 'botToken']) {
    const raw = globalThis.localStorage?.getItem(`${LEGACY_ID}.${key}`);
    if (raw !== null && raw !== undefined && !getSetting(key)) await setSetting(key, parseStored(raw));
  }
  if (!isPrimaryGM() || getSetting('legacyMigrated')) return;
  const world = game.settings.storage.get('world');
  let copied = 0;
  for (const key of ['mappings', 'channels', 'lastImportedId', 'autoSync', 'importRolls']) {
    const doc = world?.getSetting?.(`${LEGACY_ID}.${key}`) ?? world?.find?.((s) => s.key === `${LEGACY_ID}.${key}`);
    if (!doc) continue;
    await setSetting(key, parseStored(doc.value));
    copied++;
  }
  await setSetting('legacyMigrated', true);
  if (copied) console.log(`${MODULE_ID} | copied ${copied} settings from ${LEGACY_ID}`);
}
