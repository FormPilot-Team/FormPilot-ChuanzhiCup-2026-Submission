const synth = window.speechSynthesis;
let muted = false,
  voiceEpoch = 0,
  startTimeout;
function quiet() {
  voiceEpoch++;
  clearTimeout(startTimeout);
  synth?.cancel();
}
function englishVoice() {
  return synth
    ?.getVoices()
    .filter((v) => /^en[-_]/i.test(v.lang))
    .sort(
      (a, b) =>
        Number(!/^en.(US|GB)$/i.test(a.lang)) -
        Number(!/^en.(US|GB)$/i.test(b.lang)),
    )[0];
}
function readAloud(text, failed = () => {}) {
  quiet();
  const voice = englishVoice();
  if (muted || !voice || !window.SpeechSynthesisUtterance) {
    failed();
    return;
  }
  const id = voiceEpoch;
  const fail = () => {
    if (id === voiceEpoch) {
      quiet();
      failed();
    }
  };
  try {
    const phrase = new SpeechSynthesisUtterance(text);
    phrase.voice = voice;
    phrase.lang = voice.lang;
    phrase.rate = Number($("#rate").value) || 0.8;
    phrase.onerror = fail;
    phrase.onstart = () => {
      if (id === voiceEpoch) clearTimeout(startTimeout);
    };
    phrase.onend = phrase.onstart;
    startTimeout = setTimeout(fail, 1400);
    synth.speak(phrase);
  } catch {
    fail();
  }
}
function readCard(w) {
  readAloud(w.word, () => {
    $("#notice").textContent = "静音或英文语音不可用，请看音标和图文。";
  });
}
function repeat() {
  if (!["demo", "active"].includes(phase) || modal.open) return;
  const q = session.current;
  if (session.kind === "translate") {
    quiet();
    return;
  }
  if (session.kind === "listen") {
    promptWord(q, "listen");
    $("#hint").textContent = hint;
  }
  readAloud(q.word, () => {
    if (session.kind !== "listen") return;
    promptWord(q, "read");
    $("#hint").textContent = "声音关闭或英文语音不可用，已切换图文提示";
  });
}
