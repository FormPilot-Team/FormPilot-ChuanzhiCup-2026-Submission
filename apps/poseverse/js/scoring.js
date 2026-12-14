// 评分系统：收集分 / 稳定分 / 对称分 / 放松分 / 连击分 + 结算报告
export class ScoreBoard {
  constructor() {
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;

    this.counts = { cloud: 0, star: 0, chime: 0, bubble: 0 };
    this.leftHits = 0;
    this.rightHits = 0;
    this.darkHits = 0;

    this.starActions = { handsUp: 0, armsOpen: 0, reachLeft: 0, reachRight: 0 };

    this._stabSum = 0; this._stabN = 0;
    this._relaxSum = 0; this._relaxN = 0;
  }

  // 收集成功
  collect(type, basePoints, hand) {
    this.combo += 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    const comboBonus = 1 + Math.min(this.combo - 1, 10) * 0.06; // 连击加成
    const gained = Math.round(basePoints * comboBonus);
    this.score += gained;
    if (this.counts[type] != null) this.counts[type] += 1;
    if (hand === 'left') this.leftHits += 1;
    else if (hand === 'right') this.rightHits += 1;
    return { gained, combo: this.combo };
  }

  starCompleted(action, points) {
    if (this.starActions[action] != null) this.starActions[action] += 1;
    return this.collect('star', points, null);
  }

  // 被乌云击中
  hitByDark(penalty) {
    this.combo = 0;
    this.score = Math.max(0, this.score - penalty);
    this.darkHits += 1;
  }

  breakCombo() { this.combo = 0; }

  sampleStability(s) { this._stabSum += s; this._stabN += 1; }
  sampleRelax(r) { this._relaxSum += r; this._relaxN += 1; }

  get avgStability() { return this._stabN ? this._stabSum / this._stabN : 0; }
  get avgRelax() { return this._relaxN ? this._relaxSum / this._relaxN : 0; }

  get totalActions() {
    return this.counts.cloud + this.counts.star + this.counts.chime + this.counts.bubble;
  }

  // 左右协调度（0~1）
  get symmetry() {
    const total = this.leftHits + this.rightHits;
    if (total < 4) return 0.7; // 样本太少给中性偏好
    const minH = Math.min(this.leftHits, this.rightHits);
    const maxH = Math.max(this.leftHits, this.rightHits);
    return minH / maxH;
  }

  // 生成结算报告
  buildReport(durationSec) {
    const stability = Math.round(this.avgStability * 100);
    const relax = Math.round(this.avgRelax * 100);
    const sym = Math.round(this.symmetry * 100);

    // 活动完成度：综合动作数量与稳定/放松，做一个 0~100 估计
    const completion = Math.min(100, Math.round(
      this.totalActions * 4 + this.starActions.handsUp * 3 + (stability + relax) / 8
    ));

    const symLabel = sym >= 80 ? '良好' : sym >= 60 ? '一般' : '可加强';

    return {
      score: this.score,
      durationSec,
      totalActions: this.totalActions,
      counts: { ...this.counts },
      maxCombo: this.maxCombo,
      darkHits: this.darkHits,
      metrics: [
        { label: '活动完成度', value: completion + '%', pct: completion },
        { label: '左右平衡', value: symLabel + ` (${sym}%)`, pct: sym },
        { label: '动作稳定度', value: stability + '%', pct: stability },
        { label: '放松指数', value: relax + '%', pct: relax },
      ],
      advice: this._advice({ sym, stability, relax }),
    };
  }

  _advice({ sym, stability, relax }) {
    const tips = [];
    const sa = this.starActions;

    if (this.leftHits > this.rightHits * 1.4) {
      tips.push('你的<strong>右手/右侧</strong>动作较少，下次可以多向右侧伸展，活动右肩。');
    } else if (this.rightHits > this.leftHits * 1.4) {
      tips.push('你的<strong>左手/左侧</strong>动作较少，下次可以多向左侧伸展，活动左肩。');
    }

    if (sa.reachLeft + sa.reachRight === 0 && (sa.handsUp + sa.armsOpen) > 0) {
      tips.push('这次几乎没有完成<strong>侧伸</strong>，建议加入左右侧身舒展，放松腰侧。');
    }

    if (stability < 60) {
      tips.push('动作稍快、身体晃动较多，试着<strong>放慢节奏、保持稳定</strong>，呼吸更均匀。');
    }
    if (relax < 55) {
      tips.push('整体偏紧张，下次可多停留在<strong>风铃冥想</strong>阶段，慢慢呼吸。');
    }
    if (this.darkHits > 4) {
      tips.push('被乌云碰到的次数偏多，注意<strong>提前躲避</strong>，给身体多一点反应空间。');
    }

    if (tips.length === 0) {
      tips.push('表现很棒！动作均衡、节奏平稳，保持这份放松，明天也来活动一下吧～');
    }
    return tips.slice(0, 3);
  }
}
