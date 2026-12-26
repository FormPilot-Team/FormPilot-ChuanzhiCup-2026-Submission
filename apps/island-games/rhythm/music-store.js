// Local-only Blob persistence. Music is never uploaded.
const DATABASE = 'rhythm-editor-music',
  VERSION = 1;
function open() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined')
      return reject(Error('当前浏览器不支持本地音乐存储'));
    const request = indexedDB.open(DATABASE, VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('music'))
        request.result.createObjectStore('music', { keyPath: 'slot' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () =>
      reject(Error('音乐存储被其他页面占用，请关闭旧页面重试'));
  });
}
async function transaction(mode, action) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('music', mode),
        request = action(tx.objectStore('music'));
      let result;
      request.onsuccess = () => {
        result = request.result;
      };
      request.onerror = () => reject(request.error);
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || Error('存储操作已取消'));
    });
  } finally {
    db.close();
  }
}
export async function saveLocalMusic(record) {
  if (
    !(record.blob instanceof Blob) ||
    typeof record.slot !== 'string' ||
    !record.musicId ||
    !Array.isArray(record.notes) ||
    !Number.isFinite(record.duration)
  )
    throw Error('本地音乐记录无效');
  await transaction('readwrite', (store) =>
    store.put({ ...record, version: 1 }),
  );
}
export async function listLocalMusic() {
  const all = await transaction('readonly', (store) => store.getAll());
  return all.filter(
    (r) =>
      r.version === 1 &&
      r.blob instanceof Blob &&
      typeof r.musicId === 'string' &&
      Array.isArray(r.notes) &&
      Number.isFinite(r.duration),
  );
}
export async function deleteLocalMusic(slot) {
  await transaction('readwrite', (store) => store.delete(slot));
}
