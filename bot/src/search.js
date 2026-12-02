// /search: look up compendium entries (spells, feats, items, rules) the GM uploaded from Foundry.
// Entries are { id, name, pack, subtitle?, traits?, rarity?, meta?: [label, value][], text?, img?, source? }.

export const SEARCH_MENU = 'dr:srch:';
export const SHARE_BUTTON = 'dr:srshow:';
const LIMIT = 25;
const DESCRIPTION_MAX = 4096;
const RARITY_COLORS = { uncommon: 0x98513d, rare: 0x002664, unique: 0x54166e };
const cut = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));
const titleCase = (s) => String(s).replace(/(^|[\s-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());

/** Lowercase, no accents, punctuation as spaces, single-spaced. */
export function normalize(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** How well an entry matches (0 = not at all). Name matches beat traits, traits beat the text. */
function score(entry, q, words) {
  const name = normalize(entry.name);
  const nameWords = name.split(' ');
  if (name === q) return 100;
  if (name.startsWith(`${q} `)) return 90;
  if (name.startsWith(q)) return 80;
  if (words.every((w) => nameWords.includes(w))) return 70;
  if (words.every((w) => nameWords.some((n) => n.startsWith(w)))) return 60;
  if (name.includes(q)) return 50;
  if (words.every((w) => name.includes(w))) return 40;
  const withTraits = `${name} ${normalize((entry.traits ?? []).join(' '))} ${normalize(entry.subtitle)}`;
  if (words.every((w) => withTraits.includes(w))) return 20;
  const withText = `${withTraits} ${normalize(entry.text)}`;
  if (words.every((w) => withText.includes(w))) return 10;
  return 0;
}

/** The best matches for a query, best first (at most 25: one Discord menu). */
export function searchEntries(entries, query, limit = LIMIT) {
  const q = normalize(query);
  if (!q) return [];
  const words = q.split(' ');
  return (entries ?? [])
    .map((entry) => ({ entry, s: score(entry, q, words) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.entry.name.length - b.entry.name.length || a.entry.name.localeCompare(b.entry.name))
    .slice(0, limit)
    .map((x) => x.entry);
}

/** One entry as a Discord embed. */
export function entryEmbed(entry) {
  const traits = [entry.rarity && entry.rarity !== 'common' ? entry.rarity : null, ...(entry.traits ?? [])].filter(Boolean);
  const head = [
    entry.subtitle ? `**${entry.subtitle}**` : null,
    traits.length ? traits.map((t) => `\`${titleCase(t)}\``).join(' ') : null,
    ...(entry.meta ?? []).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => `**${k}** ${v}`),
  ].filter(Boolean);
  const top = head.join('\n');
  const room = DESCRIPTION_MAX - top.length - 2;
  const text = entry.text ? cut(entry.text, Math.max(room, 0)) : '';
  const description = [top, text].filter(Boolean).join('\n\n') || '*No description.*';
  const img = /^https?:\/\//.test(String(entry.img ?? '')) ? entry.img : null;
  return {
    title: cut(entry.name, 256),
    description,
    color: RARITY_COLORS[entry.rarity] ?? 0x5865f2,
    footer: { text: cut([entry.pack, entry.source].filter(Boolean).join(' · '), 2048) },
    ...(img ? { thumbnail: { url: img } } : {}),
  };
}

/** The private results message: a menu of matches and, once one is picked, its entry and a share button. */
export function resultsPayload(query, matches, picked = null) {
  const options = matches
    .filter((m) => String(m.id).length <= 100)
    .map((m) => ({
      label: cut(m.name, 100),
      value: m.id,
      description: cut([m.subtitle, m.pack].filter(Boolean).join(' · '), 100) || undefined,
      ...(picked && m.id === picked.id ? { default: true } : {}),
    }));
  // The query rides in the menu's id, so a pick can rebuild the same list.
  const components = [{ type: 1, components: [{ type: 3, custom_id: `${SEARCH_MENU}${String(query).trim().slice(0, 80)}`, placeholder: 'Pick one to read it', options }] }];
  const shareId = picked ? `${SHARE_BUTTON}${picked.id}` : null;
  if (shareId && shareId.length <= 100) components.push({ type: 1, components: [{ type: 2, style: 2, label: 'Show in channel', emoji: { name: '📢' }, custom_id: shareId }] });
  const count = matches.length >= LIMIT ? `${LIMIT}+ matches` : `${matches.length} ${matches.length === 1 ? 'match' : 'matches'}`;
  return {
    content: `🔎 ${count} for **${cut(query, 100)}**${matches.length >= LIMIT ? ' (type more to narrow it down)' : ''}`,
    embeds: picked ? [entryEmbed(picked)] : [],
    components,
  };
}

/** The /search pop-up. */
export function searchModal() {
  return {
    title: 'Search the compendiums',
    custom_id: 'dr:fsearch',
    components: [
      {
        type: 18,
        label: 'Search for',
        description: 'A spell, feat, item, action, condition…',
        component: { type: 4, custom_id: 'query', style: 1, required: true, max_length: 100, placeholder: 'fireball, grab, frightened' },
      },
    ],
  };
}
