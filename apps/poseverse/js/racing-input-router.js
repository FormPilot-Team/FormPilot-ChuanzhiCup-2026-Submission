const safeInteger = (value) => Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;

export class RacingInputRouter {
  constructor(sources, initialSource = 'pose') {
    this.sources = { ...sources };
    if (!this.sources[initialSource]) throw new Error(`未知赛车输入源：${initialSource}`);
    this.activeSource = initialSource;
    this.globalBoostEventId = 0;
    this.globalResetEventId = 0;
    this.lastSourceBoostIds = new Map();
    this.lastSourceResetIds = new Map();
    this._syncSourceEventId(initialSource);
    this.sources[initialSource].activate?.();
  }

  getSource() {
    return this.activeSource;
  }

  select(sourceName) {
    if (!this.sources[sourceName]) throw new Error(`未知赛车输入源：${sourceName}`);
    if (sourceName === this.activeSource) return this.getSnapshot();
    const previous = this.sources[this.activeSource];
    previous.deactivate?.();
    this.activeSource = sourceName;
    const next = this.sources[sourceName];
    next.activate?.();
    // 切换时把现有事件作为基线，避免重放非活动期间的旧 boost。
    this._syncSourceEventId(sourceName);
    return this.getSnapshot();
  }

  getSnapshot() {
    const source = this.sources[this.activeSource];
    const snapshot = source?.getSnapshot?.() || {};
    const sourceEventId = safeInteger(snapshot.boostEventId);
    const sourceResetEventId = safeInteger(snapshot.resetEventId);
    const previousEventId = this.lastSourceBoostIds.get(this.activeSource) ?? sourceEventId;
    if (sourceEventId > previousEventId) {
      this.globalBoostEventId += sourceEventId - previousEventId;
    }
    this.lastSourceBoostIds.set(this.activeSource, sourceEventId);
    const previousResetEventId = this.lastSourceResetIds.get(this.activeSource) ?? sourceResetEventId;
    if (sourceResetEventId > previousResetEventId) {
      this.globalResetEventId += sourceResetEventId - previousResetEventId;
    }
    this.lastSourceResetIds.set(this.activeSource, sourceResetEventId);
    return {
      ...snapshot,
      boostEventId: this.globalBoostEventId,
      resetEventId: this.globalResetEventId,
      routedInputSource: this.activeSource,
    };
  }

  async suspend() {
    await Promise.all(Object.values(this.sources).map((source) => source.suspend?.()));
  }

  async resume() {
    await Promise.all(Object.values(this.sources).map((source) => source.resume?.()));
    this.sources[this.activeSource]?.activate?.();
    this._syncSourceEventId(this.activeSource);
  }

  async stop() {
    await Promise.all(Object.values(this.sources).map((source) => source.stop?.()));
  }

  _syncSourceEventId(sourceName) {
    const snapshot = this.sources[sourceName]?.getSnapshot?.() || {};
    this.lastSourceBoostIds.set(sourceName, safeInteger(snapshot.boostEventId));
    this.lastSourceResetIds.set(sourceName, safeInteger(snapshot.resetEventId));
  }
}
