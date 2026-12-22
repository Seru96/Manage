/**
 * Lectura de planificaciones de Microsoft Project guardadas como XML («Guardar como → XML»,
 * formato MSPDI). También lo exportan ProjectLibre, GanttProject y otras herramientas.
 * No hace falta el DOM: el XML se lee con un analizador mínimo, así funciona también en las pruebas.
 */
import type { DateStr, DependencyType } from './model';

// ---------- XML mínimo ----------

export interface XmlNode { name: string; children: XmlNode[]; text: string }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
  if (e[0] === '#') {
    const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : m;
  }
  return ENTITIES[e.toLowerCase()] ?? m;
});

/** Árbol de elementos (sin atributos, que MSPDI no usa) con el texto de cada uno. */
export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: '#root', children: [], text: '' };
  const stack: XmlNode[] = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/\s*([^\s>]+)\s*>|<\s*([^\s/>]+)[^>]*?(\/?)>|([^<]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const top = stack.at(-1)!;
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2]) {
      const name = local(m[2]);
      // Cierra hasta el elemento con ese nombre (tolera XML un poco roto).
      const i = stack.findLastIndex((n) => n.name === name);
      if (i > 0) stack.length = i;
    } else if (m[3]) {
      const node: XmlNode = { name: local(m[3]), children: [], text: '' };
      top.children.push(node);
      if (!m[4]) stack.push(node);
    } else if (m[5]) top.text += decode(m[5]);
  }
  return root;
}
const local = (name: string) => name.slice(name.indexOf(':') + 1);

const child = (n: XmlNode | undefined, name: string) => n?.children.find((c) => c.name === name);
const kids = (n: XmlNode | undefined, name: string) => n?.children.filter((c) => c.name === name) ?? [];
const txt = (n: XmlNode | undefined, name: string) => child(n, name)?.text.trim() ?? '';
const num = (n: XmlNode | undefined, name: string): number | null => {
  const t = txt(n, name);
  if (!t) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
};

// ---------- MSPDI ----------

export interface PlanDependency { uid: number; type: DependencyType; /** Días laborables. */ lag: number }

export interface PlanTask {
  uid: number;
  /** Número de fila en Project (columna Id). */
  id: number;
  guid: string;
  name: string;
  /** 0 es la tarea resumen del proyecto; 1 las de primer nivel. */
  level: number;
  wbs: string;
  summary: boolean;
  milestone: boolean;
  start: DateStr | null;
  finish: DateStr | null;
  /** Duración en días laborables (puede tener decimales: 0,5 d). */
  days: number;
  percent: number;
  critical: boolean;
  notes: string;
  deps: PlanDependency[];
  baseline: { start: DateStr; finish: DateStr } | null;
  /** Nombres de los recursos asignados. */
  resources: string[];
}

export interface ParsedPlan {
  title: string;
  guid: string;
  start: DateStr | null;
  finish: DateStr | null;
  /** Fecha de estado de Project, si la tiene. */
  statusDate: DateStr | null;
  tasks: PlanTask[];
}

const TYPES: Record<number, DependencyType> = { 0: 'FF', 1: 'FS', 2: 'SF', 3: 'SS' };
/** Formatos de duración «transcurrida» de Project (cuentan días naturales de 24 h). */
const ELAPSED = new Set([4, 6, 8, 10, 12, 20, 36, 38, 40, 42, 44, 52]);

const date = (s: string): DateStr | null => (/^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null);

/** «PT80H30M0S» (o «P2DT4H…») → horas. */
export function durationHours(s: string): number {
  const m = /^-?P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(s.trim());
  if (!m) return 0;
  const h = Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0) + Number(m[3] ?? 0) / 60 + Number(m[4] ?? 0) / 3600;
  return s.trim().startsWith('-') ? -h : h;
}

/** ¿Parece un XML de Project? */
export const isMspdi = (xml: string) => /<Project[\s>][\s\S]*?schemas\.microsoft\.com\/project/.test(xml.slice(0, 4000));

export function parseMspdi(xml: string): ParsedPlan {
  const doc = parseXml(xml);
  const project = child(doc, 'Project');
  if (!project) throw new Error('El fichero no es una planificación de Project en XML (falta <Project>)');
  const minutesPerDay = num(project, 'MinutesPerDay') || 480;
  const hoursPerDay = minutesPerDay / 60;
  const round = (v: number) => Math.round(v * 100) / 100;

  const resources = new Map<number, string>();
  for (const r of kids(child(project, 'Resources'), 'Resource')) {
    const uid = num(r, 'UID'), name = txt(r, 'Name');
    // Type 1: trabajo (personas). Los de material y coste no son personas.
    if (uid !== null && uid > 0 && name && (num(r, 'Type') ?? 1) === 1) resources.set(uid, name);
  }
  const assigned = new Map<number, string[]>();
  for (const a of kids(child(project, 'Assignments'), 'Assignment')) {
    const task = num(a, 'TaskUID'), res = resources.get(num(a, 'ResourceUID') ?? -1);
    if (task === null || !res) continue;
    const list = assigned.get(task) ?? [];
    if (!list.includes(res)) list.push(res);
    assigned.set(task, list);
  }

  const tasks: PlanTask[] = [];
  for (const t of kids(child(project, 'Tasks'), 'Task')) {
    const uid = num(t, 'UID');
    if (uid === null || txt(t, 'IsNull') === '1' || txt(t, 'Active') === '0') continue;
    const level = num(t, 'OutlineLevel') ?? (uid === 0 ? 0 : 1);
    const deps: PlanDependency[] = kids(t, 'PredecessorLink').flatMap((l) => {
      const pred = num(l, 'PredecessorUID');
      if (pred === null || txt(l, 'CrossProject') === '1') return [];
      const fmt = num(l, 'LagFormat') ?? 7;
      // LinkLag va en décimas de minuto; en porcentaje (19, 20) no se puede convertir.
      const lagMin = fmt === 19 || fmt === 20 ? 0 : (num(l, 'LinkLag') ?? 0) / 10;
      const lag = ELAPSED.has(fmt) ? lagMin / 1440 : lagMin / minutesPerDay;
      return [{ uid: pred, type: TYPES[num(l, 'Type') ?? 1] ?? 'FS', lag: round(lag) }];
    });
    const base = kids(t, 'Baseline').find((b) => (num(b, 'Number') ?? 0) === 0);
    const bs = date(txt(base, 'Start')), bf = date(txt(base, 'Finish'));
    const fmt = num(t, 'DurationFormat') ?? 7;
    const hours = durationHours(txt(t, 'Duration'));
    tasks.push({
      uid,
      id: num(t, 'ID') ?? uid,
      guid: txt(t, 'GUID').toLowerCase(),
      name: txt(t, 'Name'),
      level,
      wbs: txt(t, 'OutlineNumber') || txt(t, 'WBS'),
      summary: txt(t, 'Summary') === '1',
      milestone: txt(t, 'Milestone') === '1',
      start: date(txt(t, 'Start')),
      finish: date(txt(t, 'Finish')),
      days: round(ELAPSED.has(fmt) ? hours / 24 : hours / hoursPerDay),
      percent: Math.max(0, Math.min(100, num(t, 'PercentComplete') ?? 0)),
      critical: txt(t, 'Critical') === '1',
      notes: txt(t, 'Notes'),
      deps,
      baseline: bs && bf ? { start: bs, finish: bf } : null,
      resources: assigned.get(uid) ?? [],
    });
  }
  tasks.sort((a, b) => a.id - b.id);
  const top = tasks.find((t) => t.level === 0);
  const starts = tasks.map((t) => t.start).filter((d): d is DateStr => !!d).sort();
  const finishes = tasks.map((t) => t.finish).filter((d): d is DateStr => !!d).sort();
  return {
    title: txt(project, 'Title') || top?.name || txt(project, 'Name').replace(/\.xml$/i, ''),
    guid: txt(project, 'GUID').toLowerCase(),
    start: top?.start ?? starts[0] ?? null,
    finish: top?.finish ?? finishes.at(-1) ?? null,
    statusDate: date(txt(project, 'StatusDate')),
    tasks: tasks.filter((t) => t.level > 0),
  };
}
