const basic = [
  ["red", "红", "red", "#e52619", "●"],
  ["black", "黑", "blæk", "#121315", "×"],
  ["blue", "蓝", "bluː", "#0755da", "≋"],
  ["green", "绿", "ɡriːn", "#219848", "▲"],
  ["purple", "紫", "ˈpɜːpl", "#8734ac", "◆"],
  ["orange", "橙", "ˈɒrɪndʒ", "#ff8000", "＋"],
  ["brown", "棕", "braʊn", "#713818", "■"],
  ["white", "白", "waɪt", "#ffffff", "○"],
  ["yellow", "黄", "ˈjeləʊ", "#ffe000", "★"],
];
const advanced = [
  ["crimson", "猩红", "ˈkrɪmzən", "#bc003c", "●"],
  ["coral", "珊瑚橙", "ˈkɒrəl", "#ff7756", "▲"],
  ["amber", "琥珀黄", "ˈæmbə", "#ffc000", "■"],
  ["emerald", "祖母绿", "ˈemərəld", "#00a853", "◆"],
  ["teal", "青绿", "tiːl", "#007e84", "≋"],
  ["cobalt", "钴蓝", "ˈkəʊbɔːlt", "#1249c6", "＋"],
  ["indigo", "靛蓝", "ˈɪndɪɡəʊ", "#33236c", "×"],
  ["violet", "紫罗兰", "ˈvaɪələt", "#9949e2", "▼"],
  ["magenta", "洋红", "məˈdʒentə", "#ed00ac", "★"],
  ["ivory", "象牙白", "ˈaɪvəri", "#fffbea", "○"],
  ["chestnut", "栗棕", "ˈtʃesnʌt", "#884222", "□"],
  ["charcoal", "炭黑", "ˈtʃɑːkəʊl", "#303434", "◇"],
];
const packs = { basic, advanced };
const colorMap = Object.fromEntries(
  [...basic, ...advanced].map(([name, , , hex]) => [name, hex]),
);
const symbols = Object.fromEntries(
  [...basic, ...advanced].map(([name, , , , symbol]) => [name, symbol]),
);
function review(back) {
  dialog("本局色词回顾卡", "点选色词，听英文发音。", [["返回", back]]);
  const grid = document.createElement("div");
  grid.className = "words";
  modal.querySelector("p").after(grid);
  for (const [name, zh, ipa, hex, symbol] of packs[$("#pack").value]) {
    const b = document.createElement("button");
    b.textContent = name + " · " + zh + "\n/" + ipa + "/";
    b.style.setProperty("--swatch", hex);
    b.dataset.icon = symbol;
    b.onclick = () => {
      const speech = window.speechSynthesis;
      if (!speech || !sound) {
        modal.querySelector("p").textContent = "朗读不可用，请查看音标。";
        return;
      }
      speech.cancel();
      const word = new SpeechSynthesisUtterance(name);
      word.lang = "en-US";
      word.onerror = (e) => {
        if (!["interrupted", "canceled"].includes(e.error))
          modal.querySelector("p").textContent = "未找到英文语音，请查看音标。";
      };
      speech.speak(word);
    };
    grid.append(b);
  }
}
