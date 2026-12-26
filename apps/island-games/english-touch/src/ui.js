const $ = (s) => document.querySelector(s);
const main = $("main"),
  field = $("#field"),
  modal = $("dialog");
const debug = new URLSearchParams(location.search).get("debug") === "1";
function element(tag, text = "", className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}
function button(text, run, primary = false) {
  const btn = element("button", text, primary ? "primary" : "");
  btn.onclick = run;
  return btn;
}
function show(title, body, actions) {
  quiet();
  previous = null;
  $("#cursor").hidden = true;
  modal.replaceChildren();
  const heading = element("h2", title);
  heading.id = "title";
  const note = element("div");
  note.id = "notice";
  note.role = "status";
  modal.append(heading, element("p", body), note);
  for (const [label, run, primary] of actions) {
    modal.append(
      button(
        label,
        () => {
          quiet();
          modal.close();
          last = performance.now();
          previous = null;
          run();
        },
        primary,
      ),
    );
  }
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
modal.oncancel = (e) => e.preventDefault();
function detail(w) {
  const box = element("div");
  box.id = "detail";
  box.append(
    element("b", w.word),
    "　/" + w.phonetic + "/　" + w.pos + " " + w.zh,
    button("重听", () => readCard(w)),
    element("div", w.example),
  );
  return box;
}
function wordList(words) {
  if (!words.length) return;
  const grid = element("div", "", "list");
  for (const w of words) {
    const b = button(w.word + "\n/" + w.phonetic + "/", () => {
      grid.querySelector(".selected")?.classList.remove("selected");
      b.classList.add("selected");
      $("#detail").replaceWith(detail(w));
      readCard(w);
    });
    grid.append(b);
  }
  grid.firstChild.classList.add("selected");
  $("#notice").before(grid, detail(words[0]));
}
// 图集按图案名索引，调整词书的教学顺序不会改变插画归属。
const pictureSlots =
  "cat dog cow chicken pig rabbit sheep mouse apple watermelon banana orange lemon pear grapes strawberry duck horse pineapple cherry bread egg milk cheese cake rice sandwich cookie carrot tomato book pencil bag clock umbrella shoe hat cup chair table".split(
    " ",
  );
function card(w, kind) {
  const node = element("div", "", "card");
  if (w.iconKey && kind !== "translate") {
    const i = pictureSlots.indexOf(w.iconKey);
    const art = element("i", "", "art");
    art.style.backgroundImage =
      "url(src/" + (i < 20 ? "nature" : "daily") + ".webp)";
    art.style.backgroundPosition =
      (i % 5) * 25 + "% " + (Math.floor((i % 20) / 5) * 100) / 3 + "%";
    node.append(art);
  } else {
    node.classList.add("plank");
    const text = kind === "translate" ? w.word : w.zh;
    node.textContent = text;
    if (text.length > 10) node.style.fontSize = "1.95cqw";
    if (kind === "translate")
      node.append(element("small", "/" + w.phonetic + "/"));
  }
  return node;
}
function dashboard() {
  const el = $("#overview");
  el.replaceChildren();
  progress(el);
  if (profile.history.length) {
    const recent = element(
      "div",
      "最近 · " + profile.history[0].split(" · ").slice(-3).join(" / "),
    );
    recent.id = "recent";
    el.append(recent);
  }
}
function archive() {
  show("学习档案", "连续答对两次即掌握 · 错词可从首页词书中选择复习", [
    [
      "清空本地数据",
      () => {
        if (confirm("清空本浏览器里的学习进度、错词和记录？")) {
          profile = blank();
          save();
          dashboard();
          units();
        }
        archive();
      },
    ],
    ["返回首页", () => {}, true],
  ]);
  const container = element("div");
  progress(container);
  const history = element("div", "", "history");
  for (const row of profile.history) history.append(element("p", row));
  if (!history.childElementCount)
    history.textContent = "完成练习后即可查看记录";
  $("#notice").before(container, history);
}
function units() {
  const sel = $("#unit"),
    id = $("#book").value;
  sel.replaceChildren();
  const size = id === "review" ? pending().length : lists[id].length;
  for (let n = 1; n <= Math.ceil(size / 20); n++)
    sel.add(new Option("Unit " + n, n));
  sel.add(new Option(id === "review" ? "全部错词" : "整本随机", "all"));
  if (id === "review") sel.value = "all";
}
function preview() {
  const book = $("#book").value,
    unit = $("#unit").value;
  let pool = book === "review" ? pending() : lists[book];
  let cursor = "";
  if (unit === "all") pool = shuffle(pool);
  else {
    pool = pool.slice((unit - 1) * 20, unit * 20);
    if (book !== "review") {
      cursor = book + ":" + unit;
      const start = (profile.next[cursor] || 0) % pool.length;
      pool = pool.slice(start).concat(pool.slice(0, start));
    }
  }
  if (!pool.length) {
    show("错词本为空", "答错或超时的词会自动收进这里。", [
      ["返回", () => {}, true],
    ]);
    return;
  }
  muted = $("#rate").value === "0";
  const list = pool.slice(0, Number($("#count").value));
  const label =
    (books[book] || "我的错词本") + " · " + $("#unit").selectedOptions[0].text;
  const launch = () => start(list, label, cursor, false);
  const actions = [
    ["返回首页", () => {}],
    ["跳过预习", launch],
    ["开始练习", launch, true],
  ];
  if (debug) actions.push(["鼠标排练", () => start(list, label, cursor, true)]);
  show(
    "战前预习",
    label + "　·　" + list.length + " 词　点词卡查看例句和发音",
    actions,
  );
  wordList(list);
}
async function init() {
  try {
    await Promise.all(
      Object.entries(books).map(async ([id, label]) => {
        const response = await fetch("src/wordbooks/" + id + ".json");
        if (!response.ok) throw Error(label);
        lists[id] = await response.json();
      }),
    );
    for (const [id, label] of Object.entries(books)) {
      $("#book").add(new Option(label + " · " + lists[id].length + " 词", id));
      for (const w of lists[id]) byId.set(w.id, w);
    }
    $("#book").add(new Option("我的错词本", "review"));
    $("#book").onchange = units;
    $("#archive").onclick = archive;
    $("#preview").onclick = preview;
    $("#preview").disabled = false;
    $("#preview").textContent = "翻开绘本";
    for (const i of [0, 9, 5])
      $("#samples").append(card(lists.picture[i], "read"));
    units();
    dashboard();
  } catch {
    $("#preview").textContent = "词书加载失败，请使用启动游戏.bat";
  }
}
