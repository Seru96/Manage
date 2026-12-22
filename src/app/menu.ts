import { backend } from '../platform/backend';
import { openOptions } from '../store/theme';
import { useProject } from '../store/project';
import { editRecord, newTask, openReport, setView, useView } from '../store/view';
import { exportExcel, importExcel } from './excel';
import { exportPlanPdf, importProjectPlan } from './plan';
import { closeProject, createProject, openProject, showStart, syncCommand } from './session';

const inProject = (fn: () => void) => () => { if (useProject.getState().path && useView.getState().screen === 'workspace') fn(); };

/** Acciones de la barra de menús nativa (ids definidos en `src-tauri/src/menu.rs`). */
const ACTIONS: Record<string, () => void> = {
  'app.options': openOptions,
  'file.new': () => void createProject(),
  'file.open': () => void openProject(),
  'file.sync': inProject(() => void syncCommand()),
  'file.exportXlsx': inProject(() => void exportExcel()),
  'file.importXlsx': inProject(() => void importExcel()),
  'file.importPlan': inProject(() => void importProjectPlan()),
  'file.exportPlanPdf': inProject(() => void exportPlanPdf('A3')),
  'file.close': inProject(() => void closeProject()),
  'edit.newTask': inProject(() => newTask()),
  'edit.find': inProject(() => document.querySelector<HTMLInputElement>('[data-global-search]')?.focus()),
  'view.dashboard': inProject(() => setView('dashboard')),
  'view.tasks': inProject(() => setView('tasks')),
  'view.plan': inProject(() => setView('plan')),
  'view.log': inProject(() => setView('log')),
  'file.report': inProject(openReport),
  'edit.newMilestone': inProject(() => editRecord({ kind: 'milestone' })),
  'edit.newRisk': inProject(() => editRecord({ kind: 'risk' })),
  'view.calendar': inProject(() => setView('calendar')),
  'view.reminders': inProject(() => setView('reminders')),
  'view.expenses': inProject(() => setView('expenses')),
  'view.docs': inProject(() => setView('docs')),
  'view.team': inProject(() => setView('team')),
  'window.start': showStart,
};

export function installMenu() {
  backend.onMenu((id) => ACTIONS[id]?.());
  // En el navegador no hay menú nativo: los mismos atajos con el teclado.
  if (backend.kind === 'browser') {
    const keys: Record<string, string> = {
      '1': 'view.dashboard', '2': 'view.tasks', '3': 'view.plan', '4': 'view.calendar', '5': 'view.reminders',
      '6': 'view.log', '7': 'view.expenses', '8': 'view.docs', '9': 'view.team', p: 'file.report', f: 'edit.find', s: 'file.sync', e: 'file.exportXlsx', ',': 'app.options' };
    window.addEventListener('keydown', (e) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const id = keys[e.key.toLowerCase()];
      if (id) { e.preventDefault(); ACTIONS[id]?.(); }
    });
  }
}
