import { create } from 'zustand';
import { isTauri } from '../platform/backend';

/**
 * Apariencia (Opciones › Apariencia):
 * - claro: toda la app en claro (por defecto);
 * - híbrido: barra y paneles oscuros, y en claro el contenido (tareas, calendario, tablas);
 * - oscuro: toda la app oscura.
 */
export type Theme = 'dark' | 'hybrid' | 'light';

export const THEMES: readonly { id: Theme; name: string; hint: string }[] = [
  { id: 'light', name: 'Claro', hint: 'Toda la app en claro. Es el modo por defecto.' },
  { id: 'hybrid', name: 'Híbrido', hint: 'Paneles oscuros y las tareas, el calendario y las tablas en blanco.' },
  { id: 'dark', name: 'Oscuro', hint: 'Toda la app oscura.' },
];

const KEY = 'manage.pref.theme';
const isTheme = (v: unknown): v is Theme => v === 'dark' || v === 'hybrid' || v === 'light';
function load(): Theme {
  try { const v = localStorage.getItem(KEY); return isTheme(v) ? v : 'light'; } catch { return 'light'; }
}

const LATE_KEY = 'manage.pref.markLate';
function loadMarkLate(): boolean {
  try { return localStorage.getItem(LATE_KEY) !== 'off'; } catch { return true; }
}

/** `markLate`: lo vencido sale en rojo (en la app y en el PDF de la planificación). Se puede quitar en Opciones. */
const TODAY_KEY = 'manage.pref.showToday';
function loadShowToday(): boolean {
  try { return localStorage.getItem(TODAY_KEY) !== 'off'; } catch { return true; }
}

/** `showToday`: la línea de hoy en la planificación, el informe y el PDF. Se puede quitar en Opciones. */
export const useTheme = create<{ theme: Theme; markLate: boolean; showToday: boolean; optionsOpen: boolean }>(() =>
  ({ theme: load(), markLate: loadMarkLate(), showToday: loadShowToday(), optionsOpen: false }));

export function setShowToday(on: boolean) {
  try { localStorage.setItem(TODAY_KEY, on ? 'on' : 'off'); } catch { /* sin almacenamiento */ }
  useTheme.setState({ showToday: on });
}

export function setMarkLate(on: boolean) {
  try { localStorage.setItem(LATE_KEY, on ? 'on' : 'off'); } catch { /* sin almacenamiento */ }
  useTheme.setState({ markLate: on });
}

export function setTheme(theme: Theme) {
  try { localStorage.setItem(KEY, theme); } catch { /* sin almacenamiento */ }
  useTheme.setState({ theme });
}

function apply(theme: Theme) {
  const root = document.documentElement;
  root.dataset.ui = theme === 'light' ? 'light' : 'dark';
  root.dataset.canvas = theme === 'dark' ? 'dark' : 'light';
  root.dataset.theme = theme;
  if (isTauri()) {
    void import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => getCurrentWindow().setTheme(theme === 'light' ? 'light' : 'dark'))
      .catch(() => { /* la ventana sigue con el tema del sistema */ });
  }
}

const applyLate = (on: boolean) => { document.documentElement.dataset.late = on ? 'on' : 'off'; };
const applyToday = (on: boolean) => { document.documentElement.dataset.today = on ? 'on' : 'off'; };

export function installTheme() {
  apply(useTheme.getState().theme);
  applyLate(useTheme.getState().markLate);
  applyToday(useTheme.getState().showToday);
  useTheme.subscribe((s, prev) => {
    if (s.showToday !== prev.showToday) applyToday(s.showToday);
    if (s.theme !== prev.theme) apply(s.theme);
    if (s.markLate !== prev.markLate) applyLate(s.markLate);
  });
}

export const openOptions = () => useTheme.setState({ optionsOpen: true });
export const closeOptions = () => useTheme.setState({ optionsOpen: false });
