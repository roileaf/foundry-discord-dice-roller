// Assistant Notes journal helpers: plain data in, strings out (no Foundry globals).

export const NOTES_PAGES = ['Sessions', 'Improvised', 'Notes'];
export const NOTES_FLAG = 'assistantNotes';

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ESCAPES[c]);

const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Appends a dated entry to a journal page's HTML. */
export function appendEntry(html, { date, text }) {
  const body = escapeHtml(text).replace(/\r?\n/g, '<br>');
  return `${html ?? ''}<h3>${escapeHtml(date)}</h3><p>${body}</p>`;
}

/** Plain tag strip. Unlike cleanText it keeps secret blocks: the notes journal is GM-only. */
function stripTags(html) {
  return String(html ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|h[1-6]|li|div|section|tr)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(nbsp|amp|lt|gt|quot|apos);/g, (_, e) => ENTITIES[e])
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Pages → "# <page>\n<text>" blocks. */
export function notesText(pages) {
  return pages
    .map(({ name, html }) => `# ${name}\n${stripTags(html)}`)
    .join('\n\n');
}
