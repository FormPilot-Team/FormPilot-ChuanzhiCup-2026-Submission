// 每个词只与自己的字体颜色比较。判分和展示读取同一组词牌。
function createDeal(level, allowHit, lastDeal, rule = "match") {
  const palette = shuffled(names);
  const previousWords = new Set(lastDeal?.cards.map((card) => card.word));
  const freshWords = palette.filter((name) => !previousWords.has(name));
  const [first, second] = freshWords;
  const otherColors = palette.filter(
    (color) => color !== first && color !== second,
  );
  let cards;
  if (level === 0) {
    cards = [{ word: first, ink: allowHit ? first : otherColors[0] }];
  } else {
    cards = [
      { word: first, ink: allowHit ? first : otherColors[0] },
      { word: second, ink: otherColors[1] },
    ];
    if (level === 2 && Math.random() < CONFIG.crossColorChance) {
      // 第二个词可以借用第一个词的颜色。全错时也可能交叉交换颜色。
      cards[1].ink = first;
      if (!allowHit) {
        const variation = Math.random();
        if (variation < 0.45) cards[0].ink = second;
        // 同墨色也能是两张都错，不能靠“颜色重复”判断出手时机。
        else if (variation < 0.8) cards[1].ink = cards[0].ink;
      }
    }
    cards = shuffled(cards);
  }
  let slots = [0, 1];
  if (level === 2) {
    const pairs = [
      [0, 1],
      [0, 2],
      [0, 3],
      [1, 2],
      [1, 3],
      [2, 3],
    ];
    const prev =
      lastDeal?.level === 2 ? lastDeal.cards.map((card) => card.slot) : [];
    slots = shuffled(
      pairs.filter((pair) => pair.some((slot) => !prev.includes(slot))),
    )[0];
  }
  cards.forEach((card, index) => {
    card.slot = slots[index];
  });
  if (rule !== "match") {
    const focus = cards[0];
    focus.focus = true;
    focus.ink = otherColors[0];
    return { level, cards, target: focus[rule] };
  }
  const match = cards.find((card) => card.word === card.ink);
  return { level, cards, target: match?.ink ?? null };
}

function showDeal(deal) {
  if (deal.level === 0) {
    const card = deal.cards[0];
    label(card.word, card.ink, false);
    board.classList.toggle("focusSign", !!card.focus);
    return;
  }
  const scanning = deal.level === 2;
  $("#rope").className = scanning ? "multi scan" : "multi pair";
  board.classList.remove("hot", "focusSign");
  board.style.transform = "";
  board.removeAttribute("data-symbol");
  board.replaceChildren();
  for (let slot = 0; slot < (scanning ? 4 : 2); slot++) {
    const bay = document.createElement("div");
    bay.className = "bay";
    const card = deal.cards.find((entry) => entry.slot === slot);
    if (card) {
      const sign = document.createElement("span");
      sign.className = card.focus ? "word-sign focusSign" : "word-sign";
      sign.style.color = CONFIG.colors[card.ink];
      sign.textContent = card.word;
      sign.dataset.symbol = symbols[card.ink];
      bay.append(sign);
    }
    board.append(bay);
  }
}

// 所有牌共用同一帧进度。扫描轮在裁切框内垂直移动，牌位本身固定。
function positionSigns(visible, entering) {
  const hidden = Math.max(0, Math.min(1, 1 - visible));
  const mode = $("#rope").classList;
  if (mode.contains("scan")) {
    board.style.setProperty(
      "--card-motion",
      "translateY(" + -110 * hidden + "%)",
    );
  } else {
    const angle = (entering ? -88 : 88) * hidden;
    const transform = "rotateX(" + angle + "deg)";
    if (mode.contains("pair"))
      board.style.setProperty("--card-motion", transform);
    else board.style.transform = transform;
  }
}
