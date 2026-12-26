import { specialChart, exclusiveNotes } from './special-chart.js';
export const CHART_VERSION = 1;
const modes = [
  'daily',
  'minzheng',
  'balance',
  'jump',
  'custom',
  'handdance',
  'handmove',
];
export function validateChart(doc) {
  const errors = [];
  if (!doc || doc.version !== CHART_VERSION)
    return { ok: false, errors: ['不支持的谱面版本'], events: [] };
  if (!modes.includes(doc.mode)) errors.push('未知关卡模式');
  if (typeof doc.musicId !== 'string' || !doc.musicId.trim())
    errors.push('缺少音乐标识');
  if (!Number.isFinite(doc.duration) || doc.duration <= 2000)
    errors.push('音乐时长无效');
  if (!Array.isArray(doc.events))
    return { ok: false, errors: [...errors, '音块列表无效'], events: [] };
  if (doc.events.length === 0)
    errors.push('谱面至少需要一个音块，才能保存并游玩');
  const ids = new Set(),
    positions = new Set(),
    events = [];
  const hand =
    doc.inputMode === 'hand' ||
    ['handdance', 'handmove'].includes(doc.mode);
  const allowed = hand
    ? ['normal', 'hold', 'jump']
    : doc.mode === 'balance'
      ? ['normal', 'hold']
      : doc.mode === 'jump'
        ? ['normal', 'jump']
        : doc.mode === 'custom'
          ? ['normal', 'hold', 'jump']
          : ['normal'];
  doc.events.forEach((raw, index) => {
    const prefix = '音块 ' + (index + 1) + '：';
    if (!raw || typeof raw.id !== 'string' || !raw.id || ids.has(raw.id)) {
      errors.push(prefix + '标识缺失或重复');
      return;
    }
    ids.add(raw.id);
    if (!allowed.includes(raw.type)) {
      errors.push(prefix + '当前模式不支持此类型');
      return;
    }
    if (raw.type !== 'jump' && !['left', 'right'].includes(raw.side)) {
      errors.push(prefix + '请选择左脚或右脚');
      return;
    }
    if (
      !Number.isFinite(raw.at) ||
      raw.at < 0 ||
      raw.at >= doc.duration - 2000
    ) {
      errors.push(prefix + '时间必须在音乐范围内，并预留结尾2秒');
      return;
    }
    if (
      raw.type === 'hold' &&
      (!Number.isFinite(raw.end) ||
        raw.end - raw.at < 1000 ||
        raw.end - raw.at > 4000 ||
        raw.end >= doc.duration - 2000)
    ) {
      errors.push(prefix + '长条须持续1–4秒并位于音乐范围内');
      return;
    }
    const position = raw.type + ':' + (raw.side || 'both') + ':' + raw.at;
    if (positions.has(position)) {
      errors.push(prefix + '与已有音块重叠');
      return;
    }
    positions.add(position);
    events.push({
      id: raw.id,
      type: raw.type,
      at: raw.at,
      ...(raw.type !== 'jump' ? { side: raw.side } : {}),
      ...(raw.type === 'hold' ? { end: raw.end } : {}),
      editorToken: raw.id,
    });
  });
  if (hand)
    for (const jump of events.filter((n) => n.type === 'jump'))
      for (const other of events)
        if (other !== jump && other.at === jump.at)
          errors.push(
            '双侧音块与同一时刻的其他音块重复，请移开或删除其中一个',
          );
  const scheduled = specialChart(events, {
      mode: hand
        ? 'hand'
        : doc.mode === 'daily' || doc.mode === 'minzheng'
          ? 'custom'
          : doc.mode,
      relaxRecovery: doc.mode === 'custom' && !hand,
    }),
    kept = new Set(scheduled.map((n) => n.editorToken));
  const exclusive = new Set(exclusiveNotes(events));
  const conflict =
    doc.mode === 'custom' && !hand
      ? '与长条独占区或提前可见区冲突'
      : '与长条独占区、5秒恢复区或3秒跳跃间隔冲突（含提前可见区）';
  for (const n of events)
    if (!exclusive.has(n) && !kept.has(n.id))
      errors.push('音块 ' + n.id + '：与长条冲突，长条起止时间内，左右两侧均不能放置其他音块');
    else if (!kept.has(n.id)) errors.push('音块 ' + n.id + '：' + conflict);
  return {
    ok: !errors.length,
    errors,
    events: events
      .sort((a, b) => a.at - b.at)
      .map(({ editorToken, ...n }) => n),
  };
}
export function createChart({
  musicId,
  title = '',
  mode = 'custom',
  inputMode = 'step',
  duration,
  events = [],
}) {
  const doc = {
    version: CHART_VERSION,
    musicId,
    title,
    mode,
    inputMode,
    duration,
    events: events.map((n, i) => ({
      id: String(n.editorId ?? n.id ?? i),
      type: n.type || 'normal',
      at: n.at,
      ...(n.type === 'jump' ? {} : { side: n.side }),
      ...(n.type === 'hold' ? { end: n.end } : {}),
    })),
  };
  return doc;
}
export function gameEvents(doc) {
  const result = validateChart(doc);
  if (!result.ok) throw Error(result.errors.join('\n'));
  return result.events.map((n, id) => ({
    ...n,
    editorId: n.id,
    id,
    state: 'pending',
  }));
}
export function updateEvent(doc, id, change) {
  return {
    ...doc,
    events: doc.events.map((n) =>
      n.id === id ? { ...n, ...change, id } : n,
    ),
  };
}
export function saveChart(storage, key, doc) {
  const result = validateChart(doc);
  if (!result.ok) throw Error(result.errors.join('\n'));
  storage.setItem(
    'rhythm-chart:v1:' + key,
    JSON.stringify({ ...doc, events: result.events }),
  );
  return doc;
}
export function loadChart(storage, key) {
  const raw = storage.getItem('rhythm-chart:v1:' + key);
  if (raw === null) return null;
  let doc;
  try {
    doc = JSON.parse(raw);
  } catch {
    throw Error('保存的谱面损坏，未覆盖原数据');
  }
  const result = validateChart(doc);
  if (!result.ok) throw Error(result.errors.join('\n'));
  return { ...doc, events: result.events };
}

export function loadMusicChart(storage, mode, musicId) {
  const current = loadChart(storage, mode + ':' + musicId);
  if (current) {
    if (current.mode !== mode || current.musicId !== musicId)
      throw Error('谱面与当前音乐或玩法不匹配');
    return current;
  }
  const legacy = loadChart(storage, musicId);
  return legacy?.mode === mode && legacy.musicId === musicId
    ? legacy
    : null;
}
