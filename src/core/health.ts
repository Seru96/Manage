/**
 * Indicadores para el responsable del proyecto: avance, retrasos, carga por persona y un
 * estado sugerido (verde, ámbar o rojo) con sus motivos. Funciones puras: las usan el
 * Resumen y el informe de estado.
 */
import { addDays, diffDays } from './dates';
import { assignees, riskScore, type DateStr, type Health, type Milestone, type Person, type Risk, type Task } from './model';

export interface Progress { total: number; done: number; pct: number }

export function progress(tasks: Task[]): Progress {
  const done = tasks.filter((t) => t.status === 'hecha').length;
  return { total: tasks.length, done, pct: tasks.length ? Math.round((done / tasks.length) * 100) : 0 };
}

/** Parte del plazo del proyecto que ya ha pasado (0-100), o null si faltan fechas. */
export function elapsedPct(start: DateStr | null, end: DateStr | null, today: DateStr): number | null {
  if (!start || !end || end < start) return null;
  const total = diffDays(start, end);
  if (total <= 0) return today >= end ? 100 : 0;
  return Math.max(0, Math.min(100, Math.round((diffDays(start, today) / total) * 100)));
}

export const isOverdue = (t: Task, today: DateStr) => !!t.due && t.due < today && t.status !== 'hecha';

/** Días que se ha movido un hito respecto a la fecha comprometida (positivo: retraso). */
export const slipDays = (m: Milestone) => (m.baseline ? diffDays(m.baseline, m.date) : 0);

export interface Load {
  personId: string;
  open: number;
  overdue: number;
  /** Tareas abiertas con fechas en los próximos 7 días (incluido hoy). */
  week: number;
  blocked: number;
}

/** Carga de cada persona con tareas abiertas, de más a menos. */
export function workload(tasks: Task[], people: Record<string, Person>, today: DateStr): Load[] {
  const weekEnd = addDays(today, 6);
  const by = new Map<string, Load>();
  for (const t of tasks) {
    if (t.status === 'hecha') continue;
    for (const id of assignees(t)) {
      if (!people[id]) continue;
      const l = by.get(id) ?? { personId: id, open: 0, overdue: 0, week: 0, blocked: 0 };
      l.open++;
      if (isOverdue(t, today)) l.overdue++;
      if (t.status === 'bloqueada') l.blocked++;
      const from = t.start ?? t.due, to = t.due ?? t.start;
      if (from && to && from <= weekEnd && to >= today) l.week++;
      by.set(id, l);
    }
  }
  return [...by.values()].sort((a, b) => b.open - a.open || b.overdue - a.overdue);
}

export interface HealthInput {
  tasks: Task[];
  milestones: Milestone[];
  risks: Risk[];
  /** Presupuesto (suma de pedidos) y gastado; 0 si no se usa. */
  budget: number;
  spent: number;
  today: DateStr;
}

export interface HealthSuggestion { health: Health; reasons: string[] }

/**
 * Estado sugerido. Rojo: tareas críticas vencidas, un hito vencido sin cumplir, presupuesto
 * superado o más de un 20 % de lo abierto vencido. Ámbar: algo vencido o bloqueado, un riesgo
 * alto abierto, un hito retrasado respecto a su fecha comprometida o más del 90 % gastado.
 */
export function suggestHealth({ tasks, milestones, risks, budget, spent, today }: HealthInput): HealthSuggestion {
  const red: string[] = [], amber: string[] = [];
  const open = tasks.filter((t) => t.status !== 'hecha');
  const late = open.filter((t) => isOverdue(t, today));
  const lateCritical = late.filter((t) => t.criticality === 'critica' || t.criticality === 'alta');
  const blocked = open.filter((t) => t.status === 'bloqueada');
  const lateMilestones = milestones.filter((m) => !m.done && m.date < today);
  const slipped = milestones.filter((m) => !m.done && slipDays(m) > 0);
  const highRisks = risks.filter((r) => r.status !== 'cerrado' && riskScore(r) >= 6);
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;

  if (lateCritical.length) red.push(`${n(lateCritical.length, 'tarea crítica o alta vencida', 'tareas críticas o altas vencidas')}`);
  if (lateMilestones.length) red.push(`${n(lateMilestones.length, 'hito vencido sin cumplir', 'hitos vencidos sin cumplir')}`);
  if (budget > 0 && spent > budget) red.push('gasto por encima de lo pedido');
  if (open.length >= 5 && late.length / open.length > 0.2) red.push(`${Math.round((late.length / open.length) * 100)} % de lo abierto está vencido`);

  if (late.length && !lateCritical.length) amber.push(n(late.length, 'tarea vencida', 'tareas vencidas'));
  if (blocked.length) amber.push(n(blocked.length, 'tarea bloqueada', 'tareas bloqueadas'));
  if (highRisks.length) amber.push(n(highRisks.length, 'riesgo alto abierto', 'riesgos altos abiertos'));
  if (slipped.length) amber.push(n(slipped.length, 'hito retrasado sobre lo comprometido', 'hitos retrasados sobre lo comprometido'));
  if (budget > 0 && spent <= budget && spent / budget > 0.9) amber.push(`${Math.round((spent / budget) * 100)} % del presupuesto gastado`);

  if (red.length) return { health: 'rojo', reasons: [...red, ...amber] };
  if (amber.length) return { health: 'ambar', reasons: amber };
  return { health: 'verde', reasons: ['Sin retrasos, bloqueos ni riesgos altos.'] };
}
