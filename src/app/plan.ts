/** Importar una planificación de Project (XML) y exportar la planificación en PDF. */
import { today } from '../core/dates';
import { describeImport } from '../core/excel';
import { ganttPdf, type PaperSize } from '../core/ganttPdf';
import { infoFor } from '../core/model';
import { isMspdi, parseMspdi } from '../core/msproject';
import { importPlan } from '../core/planImport';
import { buildPlanRows } from '../core/planRows';
import { backend } from '../platform/backend';
import { useProject, upsert } from '../store/project';
import { inSubdivision, matches } from '../store/selectors';
import { useTheme } from '../store/theme';
import { activeFilters, setView, toast, useView } from '../store/view';
import { createProject } from './session';

const fail = (e: unknown) => toast(`Planificación: ${e instanceof Error ? e.message : String(e)}`);

async function readPlan() {
  const file = await backend.pickPlan();
  if (!file) return null;
  if (!isMspdi(file.text)) throw new Error(`«${file.name}» no es una planificación de Project en XML. En Project: Archivo → Guardar como → «Formato XML (*.xml)».`);
  return { file, plan: parseMspdi(file.text) };
}

/** Importa en el proyecto abierto: añade lo nuevo y actualiza lo que ya vino de ese plan. */
export async function importProjectPlan() {
  try {
    const read = await readPlan();
    if (!read) return;
    const r = importPlan(read.plan, useProject.getState().entities);
    if (!r.upserts.length) { toast(`«${read.file.name}» no trae cambios: la planificación ya está al día`); return; }
    const warn = r.warnings.length ? `\n\nAvisos:\n${r.warnings.join('\n')}` : '';
    const ok = await backend.ask(`Importar la planificación «${read.file.name}» en este proyecto?\n\n${describeImport(r)}.${warn}\n\n`
      + 'Las fases de Project pasan a ser subdivisiones. Si ya importaste este plan, se actualiza lo que vino de él; no se borra nada.');
    if (!ok) return;
    for (const u of r.upserts) upsert(u.kind, u.item);
    setView('plan');
    toast('Planificación importada');
  } catch (e) { fail(e); }
}

/** Crea un proyecto nuevo con una planificación de Project. */
export async function newProjectFromPlan() {
  try {
    const read = await readPlan();
    if (!read) return;
    if (!(await createProject({ suggestedName: read.file.name.replace(/\.xml$/i, ''), empty: true }))) return;
    const r = importPlan(read.plan, useProject.getState().entities);
    for (const u of r.upserts) upsert(u.kind, u.item);
    setView('plan');
    toast(`Proyecto creado desde Project: ${describeImport(r)}`);
  } catch (e) { fail(e); }
}

/** La planificación (con los filtros puestos) en PDF apaisado. */
export async function exportPlanPdf(paper: PaperSize = 'A3') {
  try {
    const { name, entities: e } = useProject.getState();
    const f = useView.getState().filters;
    const tasks = Object.values(e.task).filter((t) => matches(t, f, e.person, e.subdivision));
    const milestones = Object.values(e.milestone).filter((m) => inSubdivision(m.subdivisionId, f.subdivisionId, e.subdivision));
    const now = today();
    const rows = buildPlanRows(tasks, milestones, e.subdivision, now);
    if (!rows.length) { toast('No hay nada que exportar con estos filtros'); return; }
    const sub = f.subdivisionId ? e.subdivision[f.subdivisionId]?.name : null;
    const info = infoFor(e, f.subdivisionId);
    const n = activeFilters(f) - (f.subdivisionId ? 1 : 0) + (f.q.trim() ? 1 : 0);
    const subtitle = [
      `Estado a ${now.slice(8, 10)}/${now.slice(5, 7)}/${now.slice(0, 4)}`,
      sub ? `Subdivisión: ${sub}` : 'Todo el proyecto',
      info?.client && `Cliente: ${info.client}`,
      n > 0 && `${n} ${n === 1 ? 'filtro aplicado' : 'filtros aplicados'}`,
    ].filter(Boolean).join(' · ');
    const title = `${name || 'Proyecto'}${sub ? ` · ${sub}` : ''} · Planificación`;
    const bytes = ganttPdf(rows, { title, subtitle, author: info?.manager || undefined, paper, today: now, markLate: useTheme.getState().markLate, showToday: useTheme.getState().showToday });
    if (await backend.savePdf(`${name || 'Proyecto'} - Planificación ${now}`, bytes)) toast('Planificación exportada en PDF');
  } catch (e) { fail(e); }
}
