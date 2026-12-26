// Store only the user's practice speed. Chart times stay in song milliseconds.
const key = 'rhythm-practice-tempo:v1';
export const MIN_BPM = 50;
export const MAX_BPM = 150;

export function tempoPreferences(storage) {
  let entries = new Map();
  try {
    entries = new Map(JSON.parse(storage().getItem(key) || '[]'));
  } catch {
    // Private browsing can deny storage. Keep the controls usable in memory.
  }
  function persist() {
    try {
      storage().setItem(key, JSON.stringify([...entries]));
      return true;
    } catch {
      return false;
    }
  }
  return {
    read(slot, song, original) {
      const item = entries.get(slot);
      return item?.song === song &&
        Number.isInteger(item.bpm) &&
        item.bpm >= MIN_BPM &&
        item.bpm <= MAX_BPM
        ? item.bpm
        : original;
    },
    set(slot, song, bpm, original) {
      if (bpm === original) entries.delete(slot);
      else entries.set(slot, { song, bpm });
      return persist();
    },
    reorderCustom(oldToNew) {
      const next = new Map();
      for (const [slot, item] of entries) {
        if (typeof slot !== 'string') continue;
        if (!slot.startsWith('custom:')) next.set(slot, item);
        else {
          const index = oldToNew.get(Number(slot.slice(7)));
          if (index !== undefined) next.set('custom:' + index, item);
        }
      }
      entries = next;
      persist();
    },
  };
}

export function setPracticeRate(audio, rate) {
  audio.preservesPitch = true;
  audio.defaultPlaybackRate = rate;
  audio.playbackRate = rate;
}
