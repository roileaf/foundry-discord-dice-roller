// Compendium entries for the bot's /search: plain data in, small JSON entries out (no Foundry globals).

/** Fields read from each compendium index (Foundry loads only these, not whole documents). */
export const INDEX_FIELDS = [
  'img',
  'system.description',
  'system.level',
  'system.traits',
  'system.time',
  'system.range',
  'system.area',
  'system.target',
  'system.duration',
  'system.defense',
  'system.publication',
  'system.actionType',
  'system.actions',
  'system.prerequisites',
  'system.price',
  'system.bulk',
  'system.usage',
  'system.school',
  'system.activation',
  'system.properties',
  'system.rarity',
  'system.source',
];

/** Item types that aren't worth looking up (spellcasting entries, NPC attacks, lore skills). */
const SKIP_TYPES = new Set(['spellcastingEntry', 'melee', 'lore']);
/** Not offered by default: effects, bestiaries and adventure content (spoilers). */
const NOT_DEFAULT = /effect|bestiary|adventure|campaign|kingmaker|iconic|macro/i;

const TEXT_MAX = 6000;
const ID_PATTERN = /^[A-Za-z0-9]{16}$/;
const ACTION_GLYPHS = { 1: '◆', 2: '◆◆', 3: '◆◆◆' };
const DND5E_SCHOOLS = { abj: 'Abjuration', con: 'Conjuration', div: 'Divination', enc: 'Enchantment', evo: 'Evocation', ill: 'Illusion', nec: 'Necromancy', trs: 'Transmutation' };
const SAVES = new Set(['fortitude', 'reflex', 'will']);
const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ndash: '–', mdash: '—', hellip: '…', times: '×', minus: '−' };

const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const words = (s) => String(s).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ');
const filled = (v) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length);

/** "key:value|flag|other" → { _: first bare value, key: value, flag: true }. */
function params(raw) {
  const out = {};
  String(raw)
    .split('|')
    .forEach((part, n) => {
      const at = part.indexOf(':');
      if (at > 0) out[part.slice(0, at).trim()] = part.slice(at + 1).trim();
      else if (n === 0) out._ = part.trim();
      else out[part.trim()] = true;
    });
  return out;
}

function checkText(raw) {
  const p = params(raw);
  const stat = p.type ?? p._ ?? '';
  const dc = p.dc && /^\d+$/.test(p.dc) ? `DC ${p.dc} ` : '';
  const basic = p.basic === true || p.basic === 'true' ? 'basic ' : '';
  return `${dc}${basic}${cap(words(stat))} ${SAVES.has(stat) ? 'save' : 'check'}`;
}

function damageText(raw) {
  const formula = params(raw)._ ?? '';
  return formula
    .split(/,(?![^[]*\])/)
    .map((part) => part.replace(/\(?([^()[\]]+?)\)?\[([^\]]+)\]/g, (_, dice, types) => `${dice.replace(/[{}]/g, '')} ${types.split(',').join(' ')}`).replace(/[{}]/g, ''))
    .join(' plus ');
}

function templateText(raw) {
  const p = params(raw);
  const type = p.type ?? p._;
  return p.distance ? `${p.distance}-foot ${type}` : type ?? '';
}

/** The last segment of a compendium UUID when it reads as a name ("…Item.Frightened"), else nothing. */
function uuidName(uuid) {
  const last = String(uuid).split('.').pop() ?? '';
  return ID_PATTERN.test(last) ? '' : words(last);
}

/** Foundry HTML with system enrichers (@Check, @Damage, @UUID, inline rolls) as Discord markdown. */
export function cleanText(html) {
  let s = String(html ?? '');
  // GM-only text (PF2e "secret" blocks, data-visibility="gm") must not reach players.
  s = s.replace(/<section[^>]*class="[^"]*secret[^"]*"[^>]*>[\s\S]*?<\/section>/gi, '');
  s = s.replace(/<(\w+)[^>]*data-visibility="gm"[^>]*>[\s\S]*?<\/\1>/gi, '');
  // Inline rolls: [[/r 2d6 #flavor]]{label}
  s = s.replace(/\[\[\/(\w+)\s+((?:[^[\]]|\[[^\]]*\])*)\]\](?:\{([^}]*)\})?/g, (_, cmd, body, label) => {
    if (label) return label;
    return String(body).replace(/#.*$/, '').replace(/\{([^}]*)\}\[[^\]]*\]/g, '$1').replace(/[{}]/g, '').trim();
  });
  // @Type[...]{label}: brackets may nest one level ("@Damage[(6d6)[fire]]").
  s = s.replace(/@(\w+)\[((?:[^[\]]|\[[^\]]*\])*)\](?:\{([^}]*)\})?/g, (_, type, body, label) => {
    if (label) return label;
    switch (type) {
      case 'UUID':
      case 'Compendium':
        return uuidName(body);
      case 'Check':
        return checkText(body);
      case 'Damage':
        return damageText(body);
      case 'Template':
        return templateText(body);
      default:
        return '';
    }
  });
  s = s
    .replace(/\r/g, '')
    .replace(/\n/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<hr\s*\/?>/gi, '\n\n—\n\n')
    .replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, (_, t) => `\n\n**${t.trim()}**\n\n`)
    .replace(/<(strong|b)(\s[^>]*)?>([\s\S]*?)<\/\1>/gi, (_, _t, _a, t) => (t.trim() ? `**${t.trim()}**` : ''))
    .replace(/<(em|i)(\s[^>]*)?>([\s\S]*?)<\/\1>/gi, (_, _t, _a, t) => (t.trim() ? `*${t.trim()}*` : ''))
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<\/(p|div|ul|ol|table|blockquote|section)>/gi, '\n\n')
    .replace(/<\/tr>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e) => {
      if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t ]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return s;
}

function pf2ePrice(price) {
  const v = price?.value;
  if (!v || typeof v !== 'object') return null;
  const parts = ['pp', 'gp', 'sp', 'cp'].filter((c) => Number(v[c])).map((c) => `${v[c]} ${c}`);
  return parts.length ? parts.join(', ') : null;
}

function pf2eBulk(bulk) {
  const v = bulk?.value;
  if (!filled(v)) return null;
  if (Number(v) === 0) return null;
  return Number(v) < 1 ? 'L' : String(v);
}

function pf2eActions(sys) {
  const type = sys.actionType?.value;
  if (type === 'reaction') return '⟲';
  if (type === 'free') return '◇';
  if (type === 'action') return ACTION_GLYPHS[sys.actions?.value] ?? '◆';
  return '';
}

function pf2eDetails(doc) {
  const sys = doc.system ?? {};
  const level = sys.level?.value;
  const traits = sys.traits?.value ?? [];
  const meta = [];
  let subtitle;
  if (doc.type === 'spell') {
    const kind = traits.includes('cantrip') ? 'Cantrip' : traits.includes('focus') ? 'Focus' : sys.ritual || traits.includes('ritual') ? 'Ritual' : 'Spell';
    subtitle = `${kind} ${level ?? ''}`.trim();
    if (filled(sys.traits?.traditions)) meta.push(['Traditions', sys.traits.traditions.join(', ')]);
    const time = String(sys.time?.value ?? '');
    meta.push(['Cast', ACTION_GLYPHS[time] ?? (time === 'reaction' ? '⟲' : time === 'free' ? '◇' : time)]);
    meta.push(['Range', sys.range?.value]);
    if (sys.area?.value) meta.push(['Area', `${sys.area.value}-foot ${sys.area.type ?? 'area'}`]);
    meta.push(['Targets', sys.target?.value]);
    if (sys.defense?.save?.statistic) meta.push(['Defense', `${sys.defense.save.basic ? 'basic ' : ''}${cap(sys.defense.save.statistic)}`]);
    meta.push(['Duration', `${sys.duration?.sustained ? 'sustained' : ''}${sys.duration?.sustained && sys.duration?.value ? ' up to ' : ''}${sys.duration?.value ?? ''}`]);
  } else {
    const kind = { feat: 'Feat', action: 'Action', condition: 'Condition', effect: 'Effect' }[doc.type];
    const glyph = pf2eActions(sys);
    if (kind) subtitle = [kind === 'Feat' || kind === 'Effect' ? `${kind} ${level ?? ''}`.trim() : kind, glyph].filter(Boolean).join(' ');
    else if (filled(level)) subtitle = `Item ${level}`;
    else subtitle = cap(words(doc.type ?? ''));
    const prereqs = (sys.prerequisites?.value ?? []).map((p) => p?.value).filter(Boolean);
    if (prereqs.length) meta.push(['Prerequisites', prereqs.join('; ')]);
    meta.push(['Price', pf2ePrice(sys.price)]);
    meta.push(['Bulk', pf2eBulk(sys.bulk)]);
    if (sys.usage?.value) meta.push(['Usage', words(sys.usage.value)]);
  }
  return { subtitle, rarity: sys.traits?.rarity, traits, meta, source: sys.publication?.title };
}

function dnd5eDetails(doc) {
  const sys = doc.system ?? {};
  const meta = [];
  let subtitle = cap(words(doc.type ?? ''));
  if (doc.type === 'spell') {
    const school = DND5E_SCHOOLS[sys.school] ?? cap(sys.school ?? '');
    subtitle = Number(sys.level) === 0 ? `${school} cantrip`.trim() : `Level ${sys.level} ${school}`.trim();
    const a = sys.activation;
    if (a?.type) meta.push(['Casting time', `${a.value ?? 1} ${words(a.type)}${Number(a.value) > 1 ? 's' : ''}`]);
    if (filled(sys.range?.value)) meta.push(['Range', `${sys.range.value} ${sys.range.units ?? ''}`.trim()]);
    else if (sys.range?.units) meta.push(['Range', cap(sys.range.units)]);
  } else if (doc.type === 'feat') {
    subtitle = 'Feature';
  }
  if (sys.price?.value) meta.push(['Price', `${sys.price.value} ${sys.price.denomination ?? 'gp'}`]);
  const book = sys.source?.book;
  const source = book ? `${book}${sys.source.page ? ` p. ${sys.source.page}` : ''}` : undefined;
  const traits = Array.isArray(sys.properties) ? sys.properties : [];
  return { subtitle, rarity: sys.rarity || undefined, traits, meta, source };
}

function genericDetails(doc) {
  return { subtitle: cap(words(doc.type ?? '')).replace(/\b\w/g, (c) => c.toUpperCase()), traits: [], meta: [] };
}

/** One compendium index row as a /search entry. */
export function entryFromIndex(doc, { systemId, packLabel, origin } = {}) {
  const details = systemId === 'pf2e' || systemId === 'sf2e' ? pf2eDetails(doc) : systemId === 'dnd5e' ? dnd5eDetails(doc) : genericDetails(doc);
  const rawDescription = typeof doc.system?.description === 'string' ? doc.system.description : doc.system?.description?.value;
  const text = cleanText(rawDescription).slice(0, TEXT_MAX);
  let img;
  if (doc.img) {
    try {
      const url = origin ? new URL(doc.img, origin).href : doc.img;
      if (/^https?:\/\//.test(url)) img = url;
    } catch {
      img = undefined;
    }
  }
  const entry = { id: doc.uuid, name: doc.name };
  if (doc.type) entry.type = doc.type;
  if (packLabel) entry.pack = packLabel;
  if (details.subtitle) entry.subtitle = details.subtitle;
  if (details.rarity) entry.rarity = details.rarity;
  if (filled(details.traits)) entry.traits = details.traits;
  const meta = details.meta.filter(([, v]) => filled(v)).map(([k, v]) => [k, String(v)]);
  if (meta.length) entry.meta = meta;
  if (text) entry.text = text;
  if (details.source) entry.source = details.source;
  if (img) entry.img = img;
  return entry;
}

/** Whether an index row is worth searching. */
export const searchable = (doc) => !!doc?.uuid && !!doc?.name && !SKIP_TYPES.has(doc.type);

/** Split entries into upload parts of at most `maxChars` of JSON each (always at least one part). */
export function chunkEntries(entries, maxChars = 900_000) {
  const parts = [[]];
  let size = 2;
  for (const e of entries) {
    const len = JSON.stringify(e).length + 1;
    if (parts.at(-1).length && size + len > maxChars) {
      parts.push([]);
      size = 2;
    }
    parts.at(-1).push(e);
    size += len;
  }
  return parts;
}

/** Packs searchable by default: the game system's Item packs, minus effects and spoiler-prone ones. */
export function defaultPackIds(packs) {
  return packs.filter((p) => p.documentName === 'Item' && p.packageType === 'system' && !NOT_DEFAULT.test(p.name ?? p.collection)).map((p) => p.collection);
}
