import { createClip } from './audio.js';

/**
 * Turn a Discord voice connection into per-speaker clips → transcriber → `onLine`.
 * The voice packages are injected (`EndBehaviorType`, `makeDecoder`) so this module imports neither.
 * `makeDecoder()` returns `{ decode(packet) → 48 kHz stereo s16 Buffer, delete() }`.
 * Stats: `clips` sent to the transcriber, `short` clips below the minimum length,
 * `dropped` clips discarded (unsubscribe, stop, or a failed transcription).
 */
export function createVoiceReceiver({
  connection,
  EndBehaviorType,
  makeDecoder,
  transcriber,
  onLine,
  isOptedOut,
  nameOf,
  now = Date.now,
  silenceMs = 500,
  maxClipSeconds = 8,
}) {
  const active = new Map(); // userId → { stream, discard }
  const counts = { clips: 0, dropped: 0, short: 0 };
  let stopped = false;
  const warn = (err) => console.warn('[squire] assistant voice:', err?.message ?? 'error');

  async function deliver(userId, clip) {
    try {
      const { pcm16k, startedAt } = clip.finish();
      if (!pcm16k) {
        counts.short++;
        return;
      }
      counts.clips++;
      const text = await transcriber.transcribe(pcm16k);
      if (!text?.trim()) return;
      // The user may have opted out, or listening stopped, while the transcription was in flight.
      if (stopped || isOptedOut(userId)) {
        counts.dropped++;
        return;
      }
      await onLine({ userId, name: await nameOf(userId), text, at: startedAt });
    } catch (err) {
      counts.dropped++;
      warn(err);
    }
  }

  function receive(userId) {
    const stream = connection.receiver.subscribe(userId, {
      end: { behavior: EndBehaviorType.AfterSilence, duration: silenceMs },
    });
    const decoder = makeDecoder();
    const newClip = () => createClip({ decode: (packet) => decoder.decode(packet), startedAt: now(), maxSeconds: maxClipSeconds });
    let clip = newClip();
    let finished = false;
    // Clips of one speaker are transcribed one after another so their lines keep their order.
    let chain = Promise.resolve();
    const send = (done) => {
      chain = chain.then(() => deliver(userId, done));
    };
    const entry = { stream, discard: false };
    active.set(userId, entry);

    const cleanup = () => {
      if (finished) return false;
      finished = true;
      active.delete(userId);
      stream.removeListener('data', onData);
      stream.removeListener('end', onEnd);
      stream.removeListener('close', onEnd);
      try {
        decoder.delete();
      } catch (err) {
        warn(err);
      }
      return true;
    };
    const onData = (packet) => {
      try {
        // A long speech is cut into rolling clips so its words reach the transcript while they are still talking.
        if (!clip.push(packet)) {
          const full = clip;
          clip = newClip();
          send(full);
        }
      } catch (err) {
        warn(err);
      }
    };
    function onEnd() {
      if (!cleanup()) return;
      if (entry.discard) {
        counts.dropped++;
        return;
      }
      send(clip);
    }

    stream.on('data', onData);
    stream.on('end', onEnd);
    stream.on('close', onEnd);
    stream.on('error', (err) => {
      warn(err);
      stream.destroy();
    });
  }

  const onSpeaking = (userId) => {
    try {
      if (active.has(userId) || isOptedOut(userId)) return;
      receive(userId);
    } catch (err) {
      warn(err);
    }
  };
  connection.receiver.speaking.on('start', onSpeaking);

  function unsubscribe(userId) {
    const entry = active.get(userId);
    if (!entry) return;
    entry.discard = true;
    entry.stream.destroy(); // 'close' follows and runs the cleanup
  }

  return {
    unsubscribe,
    stop() {
      stopped = true;
      connection.receiver.speaking.removeListener('start', onSpeaking);
      for (const userId of [...active.keys()]) unsubscribe(userId);
    },
    stats: () => ({ ...counts }),
  };
}
