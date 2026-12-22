/**
 * Filas de la planificación como en Project: fases (subdivisiones) y grupos con sus fechas,
 * y debajo sus tareas e hitos, numerados de arriba abajo, con duración, avance, desvío sobre
 * la línea base y predecesoras. Lo usa la exportación a PDF.
 *
 * Orden: lo importado de Project sale en el orden de Project (`planOrder`); lo creado en
 * Manage va detrás, por fecha. Lo de la subdivisión General no lleva fila de fase: es del
 * proyecto entero, como las tareas de primer nivel de Project.
 */
import { addDays, diffDays, parseDate } from './dates';
import { isGeneral, type DateStr, type Dependency, type Milestone, type OutlineGroup, type Subdivision, type Task, type TaskStatus } from './model';

export interface PlanRow {
  kind: 'phase' | 'group' | 'task' | 'milestone';
  /** Número de fila (columna Id). */
  n: number;
  /** Sangría: 0 primer nivel. */
  level: number;
  name: string;
  start: DateStr | null;
  end: DateStr | null;
  /** Días laborables (null sin fechas). */
  days: number | null;
  /** Avance 0-100 (null si no se sabe). */
  progress: number | null;
  /** Desvío del fin sobre la línea base, en días laborables (null sin línea base). */
  slip: number | null;
  /** Predecesoras con los números de fila: «7;8-3d», «9SS+3d». */
  deps: string;
  status?: TaskStatus;
  done?: boolean;
  late?: boolean;
  critical?: boolean;
  /** Hitos: fecha comprometida. */
  baseline?: DateStr | null;
  /** Ids a los que apunta esta fila (para las predecesoras). */
  ids: string[];
}

/** Días laborables (lunes a viernes) de `a` a `b`, ambos incluidos. */
export function workDays(a: DateStr, b: DateStr): number {
  if (b < a) return -workDays(b, a);
  const total = diffDays(a, b) + 1;
  const weeks = Math.floor(total / 7);
  let n = weeks * 5;
  const first = parseDate(addDays(a, weeks * 7)).getDay();
  for (let i = 0; i < total - weeks * 7; i++) { const d = (first + i) % 7; if (d !== 0 && d !== 6) n++; }
  return n;
}

/** Días laborables de diferencia de `a` a `b` (0 si son el mismo día; negativo si b es antes). */
export const workDiff = (a: DateStr, b: DateStr) => (a === b ? 0 : b > a ? workDays(addDays(a, 1), b) : -workDays(b, addDays(a, -1)));

/** Duración de una tarea en días laborables: la de Project mientras no se cambien sus fechas. */
export function taskDays(t: Pick<Task, 'start' | 'due' | 'planDays'>): number | null {
  const s = t.start ?? t.due, e = t.due ?? t.start;
  if (!s || !e) return null;
  if (t.planDays && t.planDays.start === s && t.planDays.due === e) return t.planDays.days;
  return Math.max(1, workDays(s <= e ? s : e, s <= e ? e : s));
}

export const taskProgress = (t: Pick<Task, 'status' | 'progress'>): number =>
  (t.status === 'hecha' ? 100 : t.progress ?? (t.status === 'pendiente' ? 0 : t.status === 'en_curso' ? 50 : 0));

/** «0,5 d», «12 d». */
export const fmtDays = (d: number) => `${String(Math.round(d * 10) / 10).replace('.', ',')} d`;

/** «9SS+3d» */
export function fmtDep(n: number, d: Pick<Dependency, 'type' | 'lag'>): string {
  const lag = Math.round(d.lag * 10) / 10;
  return `${n}${d.type === 'FS' ? '' : d.type}${lag ? `${lag > 0 ? '+' : ''}${String(lag).replace('.', ',')}d` : ''}`;
}

type Item = { kind: 'task'; t: Task; at: string } | { kind: 'milestone'; m: Milestone; at: string };
const orderOf = (it: Item) => (it.kind === 'task' ? it.t.planOrder : it.m.planOrder);
const outlineOf = (it: Item): OutlineGroup[] => (it.kind === 'task' ? it.t.outline : it.m.outline) ?? [];
const byPlan = (a: { po?: number; at: string }, b: { po?: number; at: string }) =>
  (a.po !== undefined && b.po !== undefined ? a.po - b.po : a.po !== undefined ? -1 : b.po !== undefined ? 1 : a.at.localeCompare(b.at));

export function buildPlanRows(tasks: Task[], milestones: Milestone[], subs: Record<string, Subdivision>, today: DateStr): PlanRow[] {
  const item = (it: Item) => ({ ...it, po: orderOf(it) });
  const items = [
    ...tasks.map((t) => item({ kind: 'task', t, at: t.start ?? t.due ?? '9' })),
    ...milestones.map((m) => item({ kind: 'milestone', m, at: m.date })),
  ];
  const subOf = (it: Item) => (it.kind === 'task' ? it.t.subdivisionId : it.m.subdivisionId);
  const phaseOf = (it: Item) => { const s = subs[subOf(it) ?? '']; return s && !isGeneral(s) ? s : null; };

  // Nodos de primer nivel: cada fase con lo suyo y cada elemento de General (o sin subdivisión).
  type Node = { po?: number; at: string; sub: Subdivision | null; items: typeof items };
  const nodes: Node[] = [];
  const phases = new Map<string, Node>();
  for (const it of items) {
    const s = phaseOf(it);
    if (!s) { nodes.push({ po: it.po, at: it.at, sub: null, items: [it] }); continue; }
    let node = phases.get(s.id);
    if (!node) { node = { po: s.planOrder, at: it.at, sub: s, items: [] }; phases.set(s.id, node); nodes.push(node); }
    node.items.push(it);
    if (it.at < node.at) node.at = it.at;
  }
  nodes.sort((a, b) => byPlan(a, b) || (a.sub?.order ?? 0) - (b.sub?.order ?? 0));

  const rows: PlanRow[] = [];
  const deps: { row: PlanRow; list: Dependency[] }[] = [];
  const leaf = (it: (typeof items)[number], level: number) => {
    if (it.kind === 'milestone') {
      const m = it.m;
      const row: PlanRow = {
        kind: 'milestone', n: 0, level, name: m.name, start: m.date, end: m.date, days: 0, progress: m.done ? 100 : 0,
        slip: m.baseline ? workDiff(m.baseline, m.date) : null, deps: '', done: m.done, late: !m.done && m.date < today, baseline: m.baseline, ids: [m.id],
      };
      rows.push(row);
      if (m.deps?.length) deps.push({ row, list: m.deps });
      return;
    }
    const t = it.t;
    const s = t.start ?? t.due, e = t.due ?? t.start;
    const [a, b] = s && e && s > e ? [e, s] : [s, e];
    const row: PlanRow = {
      kind: 'task', n: 0, level, name: t.name || 'Sin nombre', start: a, end: b, days: taskDays(t), progress: taskProgress(t),
      slip: t.baseline && b ? workDiff(t.baseline.due, b) : null, deps: '', status: t.status,
      late: !!b && b < today && t.status !== 'hecha', critical: t.criticality === 'critica', ids: [t.id],
    };
    rows.push(row);
    if (t.deps?.length) deps.push({ row, list: t.deps });
  };
  /** Fila resumen con las fechas y el avance (ponderado por duración) de lo que tiene dentro. */
  const summary = (kind: 'phase' | 'group', level: number, name: string, ids: string[], inside: typeof items) => {
    const starts = inside.map((it) => (it.kind === 'task' ? it.t.start ?? it.t.due : it.m.date)).filter((d): d is DateStr => !!d).sort();
    const ends = inside.map((it) => (it.kind === 'task' ? it.t.due ?? it.t.start : it.m.date)).filter((d): d is DateStr => !!d).sort();
    const start = starts[0] ?? null, end = ends.at(-1) ?? null;
    let w = 0, p = 0;
    for (const it of inside) if (it.kind === 'task') { const d = taskDays(it.t) ?? 0; w += d; p += d * taskProgress(it.t); }
    const row: PlanRow = {
      kind, n: 0, level, name, start, end, days: start && end ? workDays(start, end) : null,
      progress: w ? Math.round(p / w) : null, slip: null, deps: '', ids,
    };
    rows.push(row);
  };

  for (const node of nodes) {
    const base = node.sub ? 1 : 0;
    if (node.sub) summary('phase', 0, node.sub.name, [node.sub.id], node.items);
    const sorted = [...node.items].sort(byPlan);
    // Grupos: se abre una fila resumen cada vez que cambia la ruta de grupos.
    let path: OutlineGroup[] = [];
    for (const it of sorted) {
      const groups = outlineOf(it);
      let common = 0;
      while (common < path.length && common < groups.length && path[common]!.id === groups[common]!.id) common++;
      for (let i = common; i < groups.length; i++) {
        const g = groups[i]!;
        const inside = sorted.filter((x) => outlineOf(x).some((o) => o.id === g.id));
        summary('group', base + i, g.name, [g.id], inside);
      }
      path = groups;
      leaf(it, base + groups.length);
    }
  }

  rows.forEach((r, i) => { r.n = i + 1; });
  const numberOf = new Map<string, number>();
  for (const r of rows) for (const id of r.ids) if (!numberOf.has(id)) numberOf.set(id, r.n);
  for (const { row, list } of deps) {
    row.deps = list.flatMap((d) => { const n = numberOf.get(d.id); return n ? [fmtDep(n, d)] : []; }).join(';');
  }
  return rows;
}
