import { MODULE_ID, registerSettings, isPrimaryGM, migrateLegacySettings } from './settings.js';
import { MappingApp } from './mapping-app.js';
import { initAutoSync, syncNow } from './sync.js';
import { initImporter, importRolls, initOutcomeForGMs } from './importer.js';
import { buildSnapshot } from './snapshot.js';
import { SUPPORTED_SYSTEMS } from './adapters/index.js';

Hooks.once('init', () => {
  registerSettings(MappingApp);
  initOutcomeForGMs();
  game.modules.get(MODULE_ID).api = { buildSnapshot, syncNow, importRolls, openSetup: () => new MappingApp().render(true) };
});

Hooks.once('ready', async () => {
  if (!SUPPORTED_SYSTEMS.includes(game.system.id)) {
    if (isPrimaryGM()) ui.notifications.warn(game.i18n.format('DISCORD_ROLLER.Errors.Unsupported', { system: game.system.title ?? game.system.id }));
    return;
  }
  await migrateLegacySettings();
  initAutoSync();
  initImporter();
});
