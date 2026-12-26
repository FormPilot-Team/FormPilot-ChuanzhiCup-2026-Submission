import { specialChart } from './special-chart.js';
// Heuristic waveform candidates, not a promise of musical transcription.
// Silence never produces notes; special events require observed audio features.
export function analyzeSpecialAudio(
  channels,
  sampleRate,
  {
    mode = 'custom',
    durationMs = 180000,
    allowHolds = false,
    inputMode = 'step',
  } = {},
) {
  if (!channels?.length || !Number.isFinite(sampleRate) || sampleRate <= 0)
    return [];
  const stepMs = mode === 'custom' ? 10 : 25,
    hop = Math.max(1, Math.round((sampleRate * stepMs) / 1000)),
    hopMs = (hop / sampleRate) * 1000,
    length = Math.min(
      ...channels.map((c) => c.length),
      Math.floor((durationMs / 1000) * sampleRate),
    ),
    energy = [];
  for (let offset = 0; offset < length; offset += hop) {
    let sum = 0,
      count = 0;
    for (let i = offset; i < Math.min(length, offset + hop); i += 4) {
      let power = 0;
      for (const channel of channels) {
        const v = channel[i] || 0;
        power += v * v;
      }
      sum += power / channels.length;
      count++;
    }
    energy.push(Math.sqrt(sum / Math.max(1, count)));
  }
  const peak = Math.max(0, ...energy);
  if (peak < 0.0001) return [];
  const positive = energy.map((v, i) =>
      Math.max(0, v - (energy[i - 1] || 0)),
    ),
    sorted = [...positive].sort((a, b) => a - b),
    threshold = Math.max(
      peak * 0.06,
      (sorted[Math.floor(sorted.length * 0.75)] || 0) * 1.7,
    ),
    events = [];
  let last = -Infinity,
    side = 0;
  for (let i = 1; i < energy.length - 1; i++) {
    const local = positive.slice(
        Math.max(0, i - Math.round(450 / hopMs)),
        Math.min(positive.length, i + Math.round(450 / hopMs) + 1),
      ),
      mean = local.reduce((a, b) => a + b, 0) / local.length,
      deviation = Math.sqrt(
        local.reduce((sum, v) => sum + (v - mean) ** 2, 0) / local.length,
      ),
      adaptive = Math.max(peak * 0.015, mean + deviation * 0.8);
    const threshold =
      mode === 'custom'
        ? adaptive
        : Math.max(
            peak * 0.06,
            (sorted[Math.floor(sorted.length * 0.75)] || 0) * 1.7,
          );
    const at = i * hopMs;
    if (at < 2000 || at > durationMs - 2500 || at - last < 450) continue;
    if (
      positive[i] < threshold ||
      positive[i] < positive[i - 1] ||
      positive[i] < positive[i + 1]
    )
      continue;
    let end = i + 1;
    while (
      end < energy.length &&
      end - i < 4000 / hopMs &&
      energy[end] > energy[i] * 0.55 &&
      positive[end] < Math.max(threshold, energy[i] * 0.15)
    )
      end++;
    if (mode === 'custom' && allowHolds) {
      // Ignore the initial attack ramp; require audible energy and a
      // stable pitched tail.
      const attackEnd = Math.min(energy.length, i + Math.ceil(80 / hopMs)),
        reference = Math.max(...energy.slice(i, attackEnd));
      let stop = attackEnd;
      while (
        stop < energy.length &&
        (stop - i) * hopMs <= 4000 &&
        energy[stop] > Math.max(peak * 0.015, reference * 0.18) &&
        positive[stop] < Math.max(reference * 0.35, threshold * 3)
      )
        stop++;
      const span = (stop - i) * hopMs;
      if (span >= 1000) {
        const probes = [];
        for (let ms = 200; ms < span - 80; ms += 300)
          probes.push(tonePeriod(channels[0], sampleRate, at + ms));
        const valid = probes.every((v) => v !== null),
          periods = probes.filter((v) => v !== null),
          median = [...periods].sort((a, b) => a - b)[
            Math.floor(periods.length / 2)
          ];
        if (
          valid &&
          periods.length >= 3 &&
          periods.every((v) => Math.abs(v - median) / median < 0.12)
        )
          end = Math.min(stop, i + Math.floor(4000 / hopMs));
        else end = i + 1;
      } else end = i + 1;
    }
    const duration = (end - i) * hopMs;
    const sustained = duration >= 1000 && duration <= 4000;
    // Require a markedly stronger isolated attack for jumping, plus recovery room.
    const recovery = energy.slice(
        i + Math.round(200 / hopMs),
        i + Math.round(1000 / hopMs),
      ),
      strong =
        energy[i] > peak * 0.72 &&
        positive[i] > threshold * 2 &&
        recovery.length >= 600 / hopMs &&
        recovery.reduce((a, b) => a + b, 0) / recovery.length <
          energy[i] * 0.55;
    let type = 'normal';
    if (
      (mode === 'balance' || (mode === 'custom' && allowHolds)) &&
      sustained
    )
      type = 'hold';
    else if (
      (mode === 'jump' || (mode === 'custom' && inputMode === 'hand')) &&
      strong
    )
      type = 'jump';
    events.push({
      type,
      side: side++ % 2 ? 'right' : 'left',
      at,
      ...(type === 'hold' ? { end: at + duration } : {}),
      strength: Math.min(1, energy[i] / peak),
    });
    last =
      at + (type === 'hold' && inputMode !== 'hand' ? duration + 1000 : 0);
  }
  return specialChart(events, {
    mode: inputMode === 'hand' ? 'hand' : mode,
  });
}

// Conservative periodicity evidence: reject steady noise and changing pitch.
function tonePeriod(pcm, sampleRate, atMs) {
  const stride = Math.max(1, Math.round(sampleRate / 4000)),
    rate = sampleRate / stride,
    start = Math.round((atMs * sampleRate) / 1000),
    size = Math.round(rate * 0.064),
    values = [];
  for (let i = 0; i < size; i++) values.push(pcm[start + i * stride] || 0);
  let best = 0,
    period = null;
  for (
    let lag = Math.max(3, Math.floor(rate / 1000));
    lag <= Math.ceil(rate / 80);
    lag++
  ) {
    let dot = 0,
      a = 0,
      b = 0;
    for (let i = lag; i < size; i++) {
      const x = values[i],
        y = values[i - lag];
      dot += x * y;
      a += x * x;
      b += y * y;
    }
    const corr = dot / Math.sqrt(Math.max(1e-15, a * b));
    if (corr > best) {
      best = corr;
      period = lag;
    }
  }
  return best >= 0.78 ? period : null;
}
