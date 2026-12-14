const fullScreenEvent = (desired) => (desired ? 'enter-full-screen' : 'leave-full-screen');

export function setElectronFullScreen(win, desired, { timeoutMs = 2500 } = {}) {
  if (!win || win.isDestroyed?.()) return Promise.reject(new Error('应用窗口不可用'));
  const target = desired === true;
  if (Boolean(win.isFullScreen?.()) === target) return Promise.resolve(target);
  return new Promise((resolve, reject) => {
    const eventName = fullScreenEvent(target);
    let timer;
    const cleanup = () => {
      clearTimeout(timer);
      win.removeListener?.(eventName, onTransition);
    };
    const finish = () => {
      cleanup();
      const actual = Boolean(win.isFullScreen?.());
      if (actual !== target) {
        reject(new Error(target ? '系统未进入全屏状态' : '系统未退出全屏状态'));
        return;
      }
      resolve(actual);
    };
    const onTransition = () => queueMicrotask(finish);
    win.once(eventName, onTransition);
    timer = setTimeout(finish, timeoutMs);
    try {
      win.setFullScreen(target);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

export async function applyBrowserDisplayMode(windowMode, documentRef = globalThis.document) {
  if (!documentRef?.documentElement) throw new Error('浏览器页面尚未准备完成');
  if (windowMode === 'fullscreen') {
    if (!documentRef.fullscreenElement) {
      if (typeof documentRef.documentElement.requestFullscreen !== 'function') {
        throw new Error('当前浏览器不支持真正全屏，请使用最新版 Chrome 或安装版');
      }
      await documentRef.documentElement.requestFullscreen();
    }
  } else if (documentRef.fullscreenElement) {
    if (typeof documentRef.exitFullscreen !== 'function') throw new Error('当前浏览器无法退出全屏');
    await documentRef.exitFullscreen();
  }
  return {
    environment: 'browser',
    isFullScreen: Boolean(documentRef.fullscreenElement),
  };
}

export async function applyDisplayModePreferences(preferences, {
  bridge = globalThis.window?.poseVerseDisplay,
  documentRef = globalThis.document,
} = {}) {
  if (typeof bridge?.apply === 'function') {
    const result = await bridge.apply(preferences);
    const isFullScreen = result?.isFullScreen === true;
    if ((preferences.windowMode === 'fullscreen') !== isFullScreen) {
      throw new Error(preferences.windowMode === 'fullscreen'
        ? '应用窗口未能进入全屏' : '应用窗口未能退出全屏');
    }
    return { ...result, environment: 'electron', isFullScreen };
  }
  return applyBrowserDisplayMode(preferences.windowMode, documentRef);
}
