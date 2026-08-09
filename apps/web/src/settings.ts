import type { PlayerSettings } from "./game/view";

const SETTINGS_KEY = "axiarch.settings.v1";

export const DEFAULT_SETTINGS: PlayerSettings = {
  uiScale: 1,
  highContrast: false,
  reducedMotion: globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
  edgeScroll: true,
  tutorial: true,
  screenShake: true,
  colorAssist: false,
};

function isSettings(value: unknown): value is Partial<PlayerSettings> {
  return typeof value === "object" && value !== null;
}

export function loadSettings(): PlayerSettings {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null");
    if (!isSettings(parsed)) return DEFAULT_SETTINGS;
    return {
      uiScale: typeof parsed.uiScale === "number" ? Math.min(2, Math.max(0.8, parsed.uiScale)) : 1,
      highContrast: parsed.highContrast === true,
      reducedMotion: parsed.reducedMotion ?? DEFAULT_SETTINGS.reducedMotion,
      edgeScroll: parsed.edgeScroll !== false,
      tutorial: parsed.tutorial !== false,
      screenShake: parsed.screenShake !== false,
      colorAssist: parsed.colorAssist === true,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: PlayerSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Privacy modes and embedded contexts may deny storage. Accessibility
    // preferences must still apply for the current session.
  }
}

export function applySettings(root: HTMLElement, settings: PlayerSettings): void {
  root.dataset.highContrast = String(settings.highContrast);
  root.dataset.reducedMotion = String(settings.reducedMotion);
  root.dataset.colorAssist = String(settings.colorAssist);
  document.documentElement.style.setProperty("--ui-scale", String(settings.uiScale));
}
