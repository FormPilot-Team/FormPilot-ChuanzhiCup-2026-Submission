let waits = 0,
  heldBack = 0,
  best = 0,
  saved = "";
function resetStats() {
  waits = heldBack = best = 0;
  saved = "";
}
function stats(rows) {
  const good = rows.filter((r) => r.score === 10);
  return {
    score: rows.reduce((s, r) => s + r.score, 0),
    good: good.length,
    bad: rows.filter((r) => r.score < 0).length,
    timeout: rows.filter((r) => r.score === 0).length,
    accuracy:
      (rows.length ? Math.round((100 * good.length) / rows.length) : 0) + "%",
    mean: good.length
      ? Math.round(good.reduce((s, r) => s + r.ms, 0) / good.length) + " 毫秒"
      : "—",
  };
}
function analysis(st) {
  const counts = new Map();
  for (const r of results)
    if (r.score !== 10) counts.set(r.word, (counts.get(r.word) || 0) + 1);
  const difficult =
    [...counts]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([w, n]) => w + " × " + n)
      .join("、") || "无";
  const times =
    mode === "timed"
      ? "每分钟正确 " +
        ((st.good * 60) / Number($("#duration").value)).toFixed(1)
      : [0, 1, 2]
          .map(
            (i) =>
              "第 " +
              (i + 1) +
              " 轮 " +
              stats(results.filter((r) => r.round === i)).mean,
          )
          .join("　");
  return [
    "正确率 " +
      st.accuracy +
      "　平均正确反应 " +
      st.mean +
      "　最高连击 " +
      best,
    "抑制控制率 " +
      (waits
        ? Math.round((100 * heldBack) / waits) +
          "%（" +
          heldBack +
          "/" +
          waits +
          "）"
        : "—") +
      "　抢先 " +
      (waits - heldBack) +
      " 次",
    times,
    "易错色词 Top 3　" + difficult,
    saved,
  ]
    .filter(Boolean)
    .join("\n");
}
function summary(revisit = false) {
  const final = mode === "timed" || round === 2;
  const st = stats(final ? results : results.filter((r) => r.round === round));
  if (final && !revisit) saved = record(st);
  const details = final
    ? analysis(st)
    : "正确率 " +
      st.accuracy +
      "　平均正确反应 " +
      st.mean +
      "\n下一轮 · " +
      (mode === "beginner" ? "单牌慢速" : CONFIG.titles[round + 1]);
  dialog(
    final ? "海岛集市 · 最终成绩" : "第 " + (round + 1) + " 轮",
    details,
    [
      ["返回首页", home],
      ["色词回顾", () => review(() => summary(true))],
      [
        final ? "再玩一次" : "下一轮",
        () => {
          if (final) resetMatch();
          else round++;
          trial();
        },
      ],
    ],
    st,
  );
}
