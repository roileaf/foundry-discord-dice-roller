import { MODULE_ID, getSetting, setSetting } from './settings.js';
import { itemPacks, selectedPacks, uploadSearchIndex, searchState } from './search-sync.js';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** GM window: which compendiums /search can read, and an Upload now button. */
export class SearchApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-search`,
    tag: 'form',
    classes: ['discord-roller-setup'],
    window: { title: 'DISCORD_ROLLER.Search.Title', icon: 'fa-solid fa-magnifying-glass', resizable: true },
    position: { width: 520, height: 640 },
    form: { handler: SearchApp.#onSubmit, closeOnSubmit: false, submitOnChange: false },
    actions: { upload: SearchApp.#onUpload },
  };

  static PARTS = { form: { template: `modules/${MODULE_ID}/templates/search.hbs`, scrollable: ['.discord-roller-packs'] } };

  #hook = null;

  async _prepareContext() {
    const chosen = new Set(selectedPacks());
    const groups = new Map();
    for (const p of itemPacks()) {
      if (!groups.has(p.packageLabel)) groups.set(p.packageLabel, []);
      groups.get(p.packageLabel).push({ id: p.collection, label: p.label, checked: chosen.has(p.collection) });
    }
    const last = getSetting('searchLast') ?? {};
    const progress = searchState.progress;
    return {
      groups: [...groups].map(([label, packs]) => ({ label, packs: packs.sort((a, b) => a.label.localeCompare(b.label)) })),
      running: searchState.running,
      status: searchState.running
        ? game.i18n.format('DISCORD_ROLLER.Search.Progress', { done: progress?.done ?? 0, total: progress?.total ?? 0, label: progress?.label ?? '' })
        : last.at
          ? game.i18n.format('DISCORD_ROLLER.Search.LastUpload', { entries: last.entries, packs: last.packs, time: new Date(last.at).toLocaleString() })
          : game.i18n.localize('DISCORD_ROLLER.Search.Never'),
    };
  }

  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    this.#hook = Hooks.on(`${MODULE_ID}.searchProgress`, () => this.render());
  }

  _onClose(options) {
    if (this.#hook !== null) Hooks.off(`${MODULE_ID}.searchProgress`, this.#hook);
    super._onClose?.(options);
  }

  static async #onSubmit(event, form, formData) {
    const packs = Object.entries(formData.object)
      .filter(([k, v]) => k.startsWith('pack.') && v)
      .map(([k]) => k.slice(5));
    await setSetting('searchPacks', { chosen: true, packs });
    const res = await uploadSearchIndex();
    if (!res.ok) ui.notifications.error(`Discord Roller: ${res.error}`);
  }

  static async #onUpload() {
    const res = await uploadSearchIndex();
    if (!res.ok) ui.notifications.error(`Discord Roller: ${res.error}`);
  }
}
