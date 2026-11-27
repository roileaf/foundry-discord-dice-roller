import { MODULE_ID, registerSettings } from './settings.js';
import { MappingApp } from './mapping-app.js';
import { initAutoSync, syncNow } from './sync.js';
import { initImporter, importRolls, initOutcomeForGMs } from './importer.js';
import { buildSnapshot } from './snapshot.js';

Hooks.once('init', () => {
  registerSettings(MappingApp);
  initOutcomeForGMs();
  game.modules.get(MODULE_ID).api = { buildSnapshot, syncNow, importRolls, openSetup: () => new MappingApp().render(true) };
});

Hooks.once('ready', () => {
  if (game.system.id !== 'pf2e') return;
  initAutoSync();
  initImporter();
});
