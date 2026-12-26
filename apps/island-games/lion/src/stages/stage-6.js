/** 原第 6 关的阈值、节奏曲线与谱面，保持原数值。 */
import { runtime as $game } from '../runtime.js';
export function apply() {
  $game.SONG_LEN = 90;

  $game.SEGS = [
    {
      id: 'LEVEL',
      from: 0,
      to: $game.SONG_LEN,
      name: '南狮撼潮',
      drum: '原背景鼓乐',
      hint: '高速密集连招；提示短暂，严格蓄力与节拍时机，最低容错',
    },
  ];

  $game.PARAMS = {
    std: {
      SQUAT: { enter: 0.12, exit: 0.06, confirm: 0.12, hold: 0.0, exitHold: 0.1, cooldown: 0.32 },
      SWING: { enter: 0.38, exit: 0.2, confirm: 0.26, hold: 0.0, exitHold: 0.06, cooldown: 0.32 },
      RAISE: { enter: 0.18, exit: 0.03, confirm: 0.58, hold: 0.0, exitHold: 0.12, cooldown: 0.32 },
    },
    low: {
      SQUAT: { enter: 0.08, exit: 0.04, confirm: 0.35, hold: 0.0, exitHold: 0.1, cooldown: 0.35 },
      SWING: { enter: 0.3, exit: 0.16, confirm: 0.2, hold: 0.0, exitHold: 0.06, cooldown: 0.4 },
      RAISE: { enter: 0.05, exit: -0.05, confirm: 0.45, hold: 0.0, exitHold: 0.12, cooldown: 0.4 },
    },
    // 动作教学专用：仅在 G.flow==='TUTORIAL' 时由 paramSet() 返回，不影响正式表演判定
    teachStd: {
      SQUAT: { enter: 0.12, exit: 0.06, confirm: 0.12, hold: 0.0, exitHold: 0.1, cooldown: 0.32 },
      SWING: { enter: 0.38, exit: 0.2, confirm: 0.26, hold: 0.0, exitHold: 0.06, cooldown: 0.32 },
      RAISE: { enter: 0.18, exit: 0.03, confirm: 0.58, hold: 0.0, exitHold: 0.12, cooldown: 0.32 },
    },
    teachLow: {
      SQUAT: { enter: 0.08, exit: 0.04, confirm: 0.35, hold: 0.0, exitHold: 0.1, cooldown: 0.35 },
      SWING: { enter: 0.3, exit: 0.16, confirm: 0.2, hold: 0.0, exitHold: 0.05, cooldown: 0.4 },
      RAISE: { enter: 0.05, exit: -0.05, confirm: 0.45, hold: 0.0, exitHold: 0.12, cooldown: 0.4 },
    },
  };

  $game.difficultyAt = function difficultyAt(st) {
    const t = Math.max(0, st),
      k = $game.clamp(t / 90, 0, 1);
    const base = [112, 116, 120, 124, 128, 132][5];
    return {
      stage: 5,
      name: '南狮撼潮',
      bpm: base + Math.round(k * 8),
      pressure: 0.87 + k * 0.12,
      window: 0.68 - k * 0.06,
      spawn: 1.3,
    };
  };

  $game.buildEvents = function buildEvents() {
    const E = [],
      add = (o) => E.push(Object.assign({ route: null, done: false, res: null, d: null }, o));
    // Build against the changing music tempo so chart beats do not drift late in the round.
    const beatTimes = [];
    let bt = 0;
    while (bt < $game.SONG_LEN) {
      beatTimes.push(+bt.toFixed(3));
      bt += $game.musicBeatIntervalAt(bt);
    }
    const atOrAfter = (t) => {
      let i = 0;
      while (i < beatTimes.length - 1 && beatTimes[i] < t) i++;
      return i;
    };
    const cue = (idx, type, label, dir) => {
      const t = beatTimes[Math.min(idx, beatTimes.length - 1)];
      add({
        id: 'L06-' + type + '-' + idx,
        t,
        type,
        dir,
        pre: 0.65,
        post: 0.6,
        narrow: type === 'swing',
        label,
      });
    };
    let bi = atOrAfter(2.0),
      swingCount = 0,
      dir = 'R';
    cue(bi, 'squat', '伏身蓄力');
    bi += 2;
    cue(bi, 'rise', '起身·起势');
    bi += 2;
    let nextCrouch = 12,
      nextRaise = 13;
    const chartCutoff = 78;
    while (bi < beatTimes.length && beatTimes[bi] < chartCutoff) {
      if (swingCount >= nextRaise) {
        cue(bi, 'raise', '上举蓄力');
        bi += 2;
        cue(bi, 'release', '上举释放');
        bi += 2;
        nextRaise += 13;
        continue;
      }
      if (swingCount >= nextCrouch) {
        cue(bi, 'squat', '伏身蓄力');
        bi += 2;
        cue(bi, 'rise', '起身·起势');
        bi += 2;
        nextCrouch += 12;
        continue;
      }
      dir = dir === 'L' ? 'R' : 'L';
      cue(bi, 'swing', dir === 'L' ? '左挥' : '右挥', dir);
      swingCount++;
      bi += 2;
    }
    // Upper-body lift and release enter from level 3; align the finale to music beats.
    if (6 >= 3) {
      bi = atOrAfter(80);
      cue(bi, 'raise', '上举蓄力·终章');
      cue(bi + 10, 'release', '上举释放·终章');
    }
    return E.sort((a, b) => a.t - b.t);
  };
}
