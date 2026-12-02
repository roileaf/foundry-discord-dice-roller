import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import { completeImage } from '../src/image-check.js';

test('whole JPEG, PNG and WebP images pass; truncated or foreign data does not', async () => {
  const c = createCanvas(4, 4);
  c.getContext('2d').fillRect(0, 0, 4, 4);
  for (const format of ['png', 'jpeg', 'webp']) {
    const buf = await c.encode(format);
    assert.equal(completeImage(buf), true, format);
    assert.equal(completeImage(buf.subarray(0, Math.floor(buf.length / 2))), false, `half a ${format}`);
  }
  assert.equal(completeImage(Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')), false, 'a PNG header alone');
  assert.equal(completeImage(Buffer.from('not an image')), false);
  assert.equal(completeImage(null), false);
});
