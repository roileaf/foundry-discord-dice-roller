import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NOTES_PAGES, NOTES_FLAG, appendEntry, notesText } from './assistant-notes.js';

test('constants', () => {
  assert.deepEqual(NOTES_PAGES, ['Sessions', 'Improvised', 'Notes']);
  assert.equal(NOTES_FLAG, 'assistantNotes');
});

test('appendEntry appends a dated entry', () => {
  assert.equal(appendEntry('<p>old</p>', { date: '2026-12-02', text: 'a\nb' }), '<p>old</p><h3>2026-12-02</h3><p>a<br>b</p>');
  assert.equal(appendEntry('', { date: 'd', text: 't' }), '<h3>d</h3><p>t</p>');
});

test('appendEntry escapes HTML', () => {
  const out = appendEntry('', { date: 'd', text: `<script>alert("x")</script> & 'y'` });
  assert.ok(out.includes('&lt;script&gt;'));
  assert.ok(!out.includes('<script>'));
  assert.ok(out.includes('&amp;') && out.includes('&quot;') && out.includes('&#39;'));
});

test('notesText keeps page headers and secret blocks', () => {
  const out = notesText([
    { name: 'Sessions', html: '<h3>Day 1</h3><p>Met the <b>king</b>.&nbsp;Fine &amp; well.</p>' },
    { name: 'Notes', html: '<p>Public</p><section class="secret"><p>Traitor is Bob</p></section>' },
  ]);
  assert.ok(out.startsWith('# Sessions\n'));
  assert.ok(out.includes('# Notes\n'));
  assert.ok(out.includes('Met the king. Fine & well.'));
  assert.ok(out.includes('Traitor is Bob'));
  assert.ok(!out.includes('<'));
});
