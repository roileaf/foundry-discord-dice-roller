const BYTES_PER_SECOND_48K_STEREO = 48000 * 4;

/** 48 kHz stereo s16 PCM → 16 kHz mono s16 PCM (average the channels, then every 3 frames). */
export function to16kMono(pcm) {
  const frames = Math.floor(pcm.length / 4);
  const out = Buffer.alloc(Math.floor(frames / 3) * 2);
  for (let o = 0, f = 0; o < out.length; o += 2, f += 3) {
    let sum = 0;
    for (let k = 0; k < 3; k++) sum += pcm.readInt16LE((f + k) * 4) + pcm.readInt16LE((f + k) * 4 + 2);
    out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(sum / 6))), o);
  }
  return out;
}

/** Wrap 16 kHz mono s16le PCM in a 44-byte RIFF/WAVE header. */
export function wav16k(pcm16k) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcm16k.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // fmt chunk size
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(16000, 24); // sample rate
  header.writeUInt32LE(32000, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcm16k.length, 40);
  return Buffer.concat([header, pcm16k]);
}

/**
 * Collect one speaker's clip packet by packet. `decode(packet)` returns 48 kHz stereo s16le PCM
 * and may throw; such packets are skipped and counted as bad. `push` returns false once the clip
 * has reached `maxSeconds` (the caller ends the clip). `finish` gives `pcm16k: null` when the
 * clip is shorter than `minSeconds`.
 */
export function createClip({ decode, startedAt, maxSeconds = 30, minSeconds = 0.4 }) {
  const chunks = [];
  const maxBytes = Math.round(maxSeconds * BYTES_PER_SECOND_48K_STEREO);
  let bytes = 0;
  let packets = 0;
  let bad = 0;
  return {
    push(packet) {
      packets++;
      try {
        const pcm = decode(packet);
        chunks.push(pcm);
        bytes += pcm.length;
      } catch {
        bad++;
      }
      return bytes < maxBytes;
    },
    finish() {
      const seconds = bytes / BYTES_PER_SECOND_48K_STEREO;
      const pcm16k = seconds < minSeconds ? null : to16kMono(Buffer.concat(chunks));
      return { pcm16k, seconds, packets, bad, startedAt };
    },
  };
}
