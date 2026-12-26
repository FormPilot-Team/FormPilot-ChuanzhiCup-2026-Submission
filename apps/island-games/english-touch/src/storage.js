const storageKey = "english_touch_profile_v1";
const books = {
  picture: "启蒙图卡",
  primary: "小学核心",
  junior: "初中 / 中考",
  senior: "高中 / 高考",
  cet4: "大学英语四级",
};
const lists = {},
  byId = new Map();
let saveError = false;
function blank() {
  return { streak: {}, days: [], games: 0, history: [], next: {} };
}
function load() {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey));
    if (
      data?.streak &&
      data.next &&
      Array.isArray(data.days) &&
      Array.isArray(data.history) &&
      Number.isInteger(data.games)
    )
      return data;
  } catch {
    saveError = true;
  }
  return blank();
}
let profile = load();
function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(profile));
    saveError = false;
  } catch {
    saveError = true;
  }
}
function pending() {
  return [...byId.values()].filter(
    (w) => profile.streak[w.id] === -1 || profile.streak[w.id] === 0,
  );
}
// -1 表示错词，0 表示错词答对一次。未出错的词从 1 开始，2 表示连续正确两次。
function grade(w, right) {
  const previous = profile.streak[w.id];
  const next = !right
    ? -1
    : previous === 0
      ? 2
      : Math.min(2, (previous ?? 0) + 1);
  profile.streak[w.id] = next;
  save();
  return previous !== 2 && next === 2;
}
function progress(container) {
  for (const [id, label] of Object.entries(books)) {
    const entries = lists[id],
      known = entries.filter((w) => profile.streak[w.id] === 2).length;
    const row = element("div", "", "track"),
      bar = element("progress");
    bar.max = entries.length;
    bar.value = known;
    row.append(
      element("span", label),
      bar,
      element("span", known + "/" + entries.length),
    );
    container.append(row);
  }
  container.append(
    element(
      "div",
      "错词 " +
        pending().length +
        " 个　·　" +
        profile.games +
        " 局　·　" +
        profile.days.length +
        " 天",
      "summary",
    ),
  );
  if (saveError)
    container.append(element("p", "存储不可用，本次进度仅临时保留。"));
}
function recordSession(score, accuracy, mean) {
  const date = new Date().toLocaleDateString();
  if (!profile.days.includes(date)) profile.days.push(date);
  profile.games++;
  profile.history.unshift(
    [
      date,
      session.label,
      $("#mode").selectedOptions[0].text,
      score + " 分",
      accuracy,
      mean,
    ].join(" · "),
  );
  profile.history = profile.history.slice(0, 20);
  save();
}
