export const WINDOW_SIZE_PRESETS = Object.freeze({
  '16:10': Object.freeze({ width: 1600, height: 1000 }),
  '16:9': Object.freeze({ width: 1600, height: 900 }),
});

export const UI_SCALE_PRESETS = Object.freeze({
  '90%': 0.9,
  '100%': 1,
  '110%': 1.1,
});

export const DEFAULT_WINDOW_PREFERENCES = Object.freeze({
  windowMode: 'windowed',
  aspectRatio: '16:10',
  uiScale: '100%',
});

export function normalizeWindowPreferences(value = {}) {
  const windowMode = value.windowMode === 'fullscreen' ? 'fullscreen' : 'windowed';
  const aspectRatio = Object.hasOwn(WINDOW_SIZE_PRESETS, value.aspectRatio)
    ? value.aspectRatio : DEFAULT_WINDOW_PREFERENCES.aspectRatio;
  const uiScale = Object.hasOwn(UI_SCALE_PRESETS, value.uiScale)
    ? value.uiScale : DEFAULT_WINDOW_PREFERENCES.uiScale;
  return { windowMode, aspectRatio, uiScale };
}

export function getWindowSize(value = {}) {
  const preferences = normalizeWindowPreferences(value);
  return { ...WINDOW_SIZE_PRESETS[preferences.aspectRatio] };
}

export function getZoomFactor(value = {}) {
  const preferences = normalizeWindowPreferences(value);
  return UI_SCALE_PRESETS[preferences.uiScale];
}
