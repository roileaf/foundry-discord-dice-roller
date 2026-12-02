// The canvas library crashes the process on some truncated images, so every image is checked before it is decoded:
// a PNG must run from its header to its IEND chunk, a JPEG must end with its end marker, a WebP must be as long as
// its RIFF header says.

export function completeImage(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return false;
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') {
    if (buf.length < 57 || buf.toString('latin1', 12, 16) !== 'IHDR') return false;
    // Walk the chunks: length, type, data, CRC, up to IEND.
    for (let at = 8; at + 12 <= buf.length; ) {
      const len = buf.readUInt32BE(at);
      const type = buf.toString('latin1', at + 4, at + 8);
      const next = at + 12 + len;
      if (next > buf.length) return false;
      if (type === 'IEND') return true;
      at = next;
    }
    return false;
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    const tail = buf.subarray(Math.max(2, buf.length - 64));
    for (let i = tail.length - 2; i >= 0; i--) if (tail[i] === 0xff && tail[i + 1] === 0xd9) return true;
    return false;
  }
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    return buf.readUInt32LE(4) + 8 <= buf.length && buf.length >= 30;
  }
  return false;
}
