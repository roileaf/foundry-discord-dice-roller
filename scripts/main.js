import { MODULE_ID, registerSettings, isPrimaryGM, migrateLegacySettings } from './settings.js';
import { MappingApp } from './mapping-app.js';
import { SearchApp } from './search-app.js';
import { initSearchSync, uploadSearchIndex } from './search-sync.js';
import { initMapSync, syncMap } from './map-sync.js';
import { initAutoSync, syncNow } from './sync.js';
import { initImporter, importRolls, initOutcomeForGMs } from './importer.js';
import { buildSnapshot } from './snapshot.js';
import { SUPPORTED_SYSTEMS } from './adapters/index.js';

Hooks.once('init', () => {
  registerSettings(MappingApp, SearchApp);
  initOutcomeForGMs();
  game.modules.get(MODULE_ID).api = { buildSnapshot, syncNow, importRolls, uploadSearchIndex, syncMap, openSetup: () => new MappingApp().render(true) };
});

Hooks.once('ready', async () => {
  if (!SUPPORTED_SYSTEMS.includes(game.system.id)) {
    if (isPrimaryGM()) ui.notifications.warn(game.i18n.format('DISCORD_ROLLER.Errors.Unsupported', { system: game.system.title ?? game.system.id }));
    return;
  }
  await migrateLegacySettings();
  initAutoSync();
  initImporter();
  initSearchSync();
  initMapSync();
});
