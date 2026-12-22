/**
 * Planificación de Project → datos de Manage:
 *
 * - Las tareas resumen de primer nivel (las fases) son subdivisiones.
 * - Las tareas resumen más profundas son grupos dentro de la fase (`outline`).
 * - Las tareas normales son tareas; las de duración 0 o marcadas como hito, hitos.
 * - Lo que está en el primer nivel sin ser resumen va a la subdivisión General.
 * - Los recursos son personas del equipo (se buscan por nombre y se crean si faltan).
 *
 * Los ids salen del GUID de cada tarea de Project, así que volver a importar una versión
 * nueva del mismo plan actualiza lo importado en vez de duplicarlo. Como al importar un
 * Excel, nunca se borra nada.
 */
import { same, norm, type ImportResult } from './excel';
import type { ParsedPlan, PlanTask } from './msproject';
import {
  autoName, blankInfo, isGeneral, newId, PALETTE, PROJECT_INFO_ID, withAssignees,
  type Dependency, type Entities, type EntityTypes, type Kind, type Milestone, type OutlineGroup, type Person, type Subdivision, type Task, type TaskStatus,
} from './model';

/** Estado según el porcentaje completado. Una tarea bloqueada en Manage sigue bloqueada mientras no esté al 100 %. */
export function statusFromPercent(pct: number, current?: TaskStatus): TaskStatus {
  if (pct >= 100) return 'hecha';
  if (current === 'bloqueada') return current;
  return pct > 0 ? 'en_curso' : 'pendiente';
}

export function importPlan(plan: ParsedPlan, current: Entities, now = Date.now()): ImportResult {
  const r: ImportResult = { name: plan.title || null, upserts: [], created: {}, updated: {}, warnings: [] };
  const staged = { subdivision: { ...current.subdivision }, person: { ...current.person } };
  const put = <K extends Kind>(kind: K, item: EntityTypes[K]) => {
    const before = (current[kind] as Record<string, EntityTypes[K]>)[item.id];
    if (before && same(before, item)) return;
    const done = r.upserts.findIndex((u) => u.kind === kind && u.item.id === item.id);
    if (done >= 0) { r.upserts[done] = { kind, item }; return; }
    r.upserts.push({ kind, item });
    const bucket = before ? r.updated : r.created;
    bucket[kind] = (bucket[kind] ?? 0) + 1;
    if (kind === 'subdivision') staged.subdivision[item.id] = item as Subdivision;
    if (kind === 'person') staged.person[item.id] = item as Person;
  };
  const keyOf = (t: PlanTask) => (t.guid ? `msp-${t.guid}` : `msp-${plan.guid || 'plan'}-${t.uid}`);

  // Fases: subdivisión con el id del plan o, si no, con el mismo nombre (sin contar la general).
  const subFor = new Map<number, string>();
  let order = Math.max(-1, ...Object.values(current.subdivision).map((s) => s.order));
  const usedColors = Object.values(current.subdivision).length;
  let added = 0;
  for (const t of plan.tasks) {
    if (t.level !== 1 || !t.summary) continue;
    const key = keyOf(t);
    const existing = staged.subdivision[key]
      ?? Object.values(staged.subdivision).find((s) => !isGeneral(s) && norm(s.name) === norm(t.name));
    const sub: Subdivision = existing
      ? { ...existing, planOrder: t.id }
      : { id: key, name: t.name || 'Fase sin nombre', color: PALETTE[(usedColors + added++) % PALETTE.length]!, order: ++order, planOrder: t.id };
    put('subdivision', sub);
    subFor.set(t.uid, sub.id);
  }
  let general = Object.values(staged.subdivision).find((s) => isGeneral(s));
  const generalId = () => {
    if (!general) {
      general = { id: newId(), name: 'General', color: PALETTE[0]!, order: -1, general: true };
      put('subdivision', general);
    }
    return general.id;
  };

  // Personas por nombre (el corto o el de las columnas nombre + apellidos).
  const personFor = (name: string): string => {
    const n = norm(name);
    const found = Object.values(staged.person).find((p) => norm(p.name) === n || norm(`${p.values?.nombre ?? ''} ${p.values?.apellidos ?? ''}`) === n);
    if (found) return found.id;
    const [nombre = '', ...rest] = name.trim().split(/\s+/);
    const values = { nombre, apellidos: rest.join(' ') };
    const p: Person = { id: newId(), name: autoName(values) || name.trim(), color: PALETTE[Object.keys(staged.person).length % PALETTE.length]!, values, siteIds: [], companyId: null };
    put('person', p);
    return p.id;
  };

  // Recorrido en orden: la pila de resúmenes da la fase y los grupos de cada fila.
  const byUid = new Map(plan.tasks.map((t) => [t.uid, t]));
  const targetOf = (uid: number): string | null => {
    const t = byUid.get(uid);
    if (!t) return null;
    return subFor.get(uid) ?? keyOf(t);
  };
  const stack: PlanTask[] = [];
  let undated = 0;
  for (const t of plan.tasks) {
    while (stack.length && stack.at(-1)!.level >= t.level) stack.pop();
    if (t.summary) { stack.push(t); continue; }
    const phase = stack.find((s) => s.level === 1);
    const subdivisionId = phase ? subFor.get(phase.uid)! : generalId();
    const outline: OutlineGroup[] = stack.filter((s) => s.level > 1).map((s) => ({ id: keyOf(s), name: s.name, planOrder: s.id }));
    const deps: Dependency[] = t.deps.flatMap((d) => {
      const id = targetOf(d.uid);
      return id ? [{ id, type: d.type, lag: d.lag }] : [];
    });
    const id = keyOf(t);
    const start = t.start ?? t.finish, due = t.finish ?? t.start;
    if (!start || !due) { undated++; continue; }

    if (t.milestone || (t.days === 0 && start === due)) {
      const old = current.milestone[id];
      const m: Milestone = {
        id, name: t.name, description: old?.description || t.notes, date: start,
        baseline: t.baseline?.start ?? old?.baseline ?? start,
        subdivisionId, done: t.percent >= 100, createdAt: old?.createdAt ?? now,
        planOrder: t.id, outline, deps,
      };
      put('milestone', m);
      continue;
    }
    const old = current.task[id];
    const people = t.resources.map(personFor);
    const task: Task = {
      ...old,
      id, subdivisionId, name: t.name,
      description: old?.description || t.notes,
      criticality: old?.criticality ?? (t.critical ? 'alta' : 'media'),
      status: statusFromPercent(t.percent, old?.status),
      ...(people.length || !old ? withAssignees(people) : {}),
      start, due,
      createdAt: old?.createdAt ?? now,
      planOrder: t.id, outline, deps,
      progress: t.percent,
      planDays: { days: t.days, start, due },
      baseline: t.baseline ? { start: t.baseline.start, due: t.baseline.finish } : old?.baseline ?? null,
    } as Task;
    put('task', task);
  }
  if (undated) r.warnings.push(`${undated} ${undated === 1 ? 'tarea sin fechas no se ha importado' : 'tareas sin fechas no se han importado'}`);

  // Plazo del proyecto: solo si la ficha aún no lo tiene.
  const info = current.projectInfo[PROJECT_INFO_ID];
  if ((plan.start || plan.finish) && (!info?.start || !info?.end)) {
    put('projectInfo', { ...blankInfo(PROJECT_INFO_ID), ...info, start: info?.start ?? plan.start, end: info?.end ?? plan.finish, updatedAt: now });
  }
  return r;
}
