let mode = "standard",
  rule = "match",
  budget = 0,
  ruleQueue = [],
  hintHold = 0;
const rules = { match: "◎ 同色出击", ink: "◐ 只碰字色", word: "A 只碰词义" };
const descriptions = {
  standard: "先看单牌，再看双牌，最后在四个位置寻找新牌。",
  beginner: "单牌慢速 · 每次 5.5 秒 · 最多两波干扰",
  switch: "每题先看上方规则。只碰字色或词义时，认准带 ◆ 的牌。",
  timed: "在倒计时结束前尽量多答对，注意保持连击。",
};
function describe() {
  const choice = $("#mode").value;
  $("#counts").hidden = choice === "timed";
  $("#durations").hidden = choice !== "timed";
  $("#description").textContent = descriptions[choice];
}
function resetMatch() {
  mode = $("#mode").value;
  names = packs[$("#pack").value].map((row) => row[0]);
  CONFIG.perRound = Number($("#count").value);
  budget = Number($("#duration").value) * 1000;
  results.length = 0;
  round = streak = 0;
  cue = nextCue = null;
  ruleQueue = [];
  hintHold = 0;
  resetStats();
  $("#rope").className = "";
  board.replaceChildren();
  board.removeAttribute("data-symbol");
  board.classList.remove("focusSign", "hot");
  board.style.transform = "";
  area.replaceChildren();
  targets = [];
  $("#task").hidden = true;
}
function selectRule() {
  if (mode !== "switch") return "match";
  if (!ruleQueue.length) {
    ruleQueue = shuffled(Object.keys(rules));
    if (ruleQueue[0] === rule) ruleQueue.reverse();
  }
  return ruleQueue.shift();
}
function level() {
  return mode === "beginner" ? 0 : round;
}
function limit() {
  return mode === "beginner" ? 5500 : CONFIG.limits[round];
}
function showRule() {
  $("#task").hidden = mode !== "switch";
  $("#task").textContent = rules[rule];
  tip.textContent =
    rule === "match"
      ? "字义和字色一致才碰商品"
      : rule === "ink"
        ? "看 ◆ 牌的字体颜色，忽略英文意思"
        : "读 ◆ 牌的英文意思，忽略字体颜色";
}
