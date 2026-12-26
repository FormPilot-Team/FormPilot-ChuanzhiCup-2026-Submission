// Estimate the speed reference. Notes stay anchored to detected audio onsets.
export function estimateTempo(samples, sampleRate) {
  const hop = Math.max(1, Math.round(sampleRate * 0.01)),
    env = [];
  for (let i = 0; i < samples.length; i += hop) {
    let energy = 0;
    for (let j = i; j < Math.min(i + hop, samples.length); j += 4)
      energy += samples[j] * samples[j];
    env.push(Math.sqrt(energy / hop));
  }
  const onset = env.map((v, i) => Math.max(0, v - (env[i - 1] || 0)));
  let best = 0,
    tempo = null;
  for (let bpm = 60; bpm <= 150; bpm++) {
    const lag = Math.round(6000 / bpm);
    let sum = 0,
      norm = 0;
    for (let i = lag; i < onset.length; i++) {
      sum += onset[i] * onset[i - lag];
      norm += onset[i] * onset[i];
    }
    const value = sum / (norm || 1);
    if (value > best) {
      best = value;
      tempo = bpm;
    }
  }
  return best > 0.15 ? tempo : null;
}
