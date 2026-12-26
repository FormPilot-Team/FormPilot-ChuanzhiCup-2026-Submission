const profileKey = "color_match_profile_v1";
function readProfile() {
  try {
    const saved = JSON.parse(localStorage.getItem(profileKey));
    if (Array.isArray(saved?.history) && Number.isFinite(saved.games))
      return saved;
  } catch {}
  return { games: 0, high: null, history: [] };
}
function record(st) {
  const profile = readProfile();
  profile.high = Math.max(profile.high ?? st.score, st.score);
  profile.games++;
  profile.history.unshift({
    date: new Date().toLocaleDateString(),
    mode: $("#mode").selectedOptions[0].text,
    pack: $("#pack").selectedOptions[0].text,
    score: st.score,
    accuracy: st.accuracy,
    mean: st.mean,
  });
  profile.history = profile.history.slice(0, 20);
  try {
    localStorage.setItem(profileKey, JSON.stringify(profile));
    return "";
  } catch {
    return "浏览器未能保存本局记录。";
  }
}
function historyDialog() {
  const p = readProfile();
  dialog(
    "训练记录",
    "累计 " +
      p.games +
      " 局　最高 " +
      (p.high ?? "—") +
      " 分\n最近 20 局 · 从新到旧",
    [
      [
        "清空本地记录",
        () => {
          if (confirm("清空本机全部色彩训练记录？")) {
            try {
              localStorage.removeItem(profileKey);
            } catch {
              alert("无法清空本地记录");
            }
          }
          historyDialog();
        },
      ],
      ["返回", () => {}],
    ],
  );
  const list = document.createElement("div");
  list.className = "history";
  for (const row of p.history) {
    const line = document.createElement("p"),
      bar = document.createElement("progress");
    bar.max = 100;
    bar.value = parseFloat(row.accuracy);
    line.textContent = [
      row.date,
      row.mode,
      row.pack,
      row.score + " 分",
      row.accuracy,
      row.mean,
    ].join(" · ");
    line.append(bar);
    list.append(line);
  }
  modal.querySelector("p").after(list);
}
