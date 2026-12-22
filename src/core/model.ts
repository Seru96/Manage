/**
 * Modelo de datos. Cada entidad se guarda como una fila JSON en el `.manage`
 * (`kind` + `id`), así que añadir un campo no necesita migraciones.
 */
export type Criticality = 'baja' | 'media' | 'alta' | 'critica';
export type TaskStatus = 'pendiente' | 'en_curso' | 'bloqueada' | 'hecha';
/** Fecha de calendario sin hora: «2026-11-03». */
export type DateStr = string;

/** Subdivisión del proyecto (un sitio, una planta, una fase…). */
export interface Subdivision {
  id: string; name: string; color: string; order: number;
  /** La subdivisión «General» abarca a todas las demás: filtrar por ella enseña todo y sus
   * tareas no chocan con las de los sitios. */
  general?: boolean;
  /** Fila en la planificación importada (Id de Project): ordena las fases como allí. */
  planOrder?: number;
}

/** ¿Es la subdivisión general? (Los proyectos de la 0.1.0 la tienen sin marcar, pero se llama «General».) */
export const isGeneral = (s: Subdivision | undefined | null) => !!s && (s.general ?? s.name.trim().toLowerCase() === 'general');

/**
 * Persona del equipo (propia o de una subcontrata). Es a la vez la fila de la tabla Equipo
 * (`values`, una por columna, y los sitios con acceso) y a quien se asignan tareas.
 */
export interface Person {
  id: string;
  /** Nombre corto con el que sale en tareas y calendario. Por defecto, primer nombre y primer apellido. */
  name: string;
  color: string;
  /** Valor de cada columna de la tabla Equipo, por id de columna. */
  values?: Record<string, string>;
  /** Subdivisiones (sitios) a las que tiene acceso. */
  siteIds?: string[];
  /** Empresa subcontratada (vacío: personal propio). */
  companyId?: string | null;
}

/** Empresa subcontratada. */
export interface Company { id: string; name: string; color: string }

/**
 * Marcar o quitar un sitio de acceso. La general abarca a todos: marcarla marca todos los
 * sitios y quitarla los quita. Quitar otro sitio quita también la general; marcar el último
 * que faltaba la marca.
 */
export function toggleSiteIds(cur: string[], site: string, on: boolean, subs: Subdivision[]): string[] {
  const general = subs.filter((s) => isGeneral(s)).map((s) => s.id);
  if (general.includes(site)) return on ? subs.map((s) => s.id) : [];
  if (!on) return cur.filter((s) => s !== site && !general.includes(s));
  const next = [...new Set([...cur, site])];
  return subs.every((s) => isGeneral(s) || next.includes(s.id)) ? [...new Set([...next, ...general])] : next;
}

/** Nombre corto a partir de las columnas: primer nombre y primer apellido. */
export function autoName(values: Record<string, string> | undefined): string {
  const first = (s: string | undefined) => (s ?? '').trim().split(/\s+/)[0] ?? '';
  return [first(values?.nombre), first(values?.apellidos)].filter(Boolean).join(' ');
}

export interface Task {
  id: string;
  subdivisionId: string | null;
  name: string;
  description: string;
  criticality: Criticality;
  status: TaskStatus;
  /** Personas asignadas. */
  assigneeIds?: string[];
  /** La primera asignada (lo que leen las versiones 0.1 y 0.2). */
  assigneeId: string | null;
  /** Inicio (si falta, la tarea dura solo el día límite). */
  start: DateStr | null;
  /** Fecha límite. */
  due: DateStr | null;
  createdAt: number;
  /** Orden en la planificación importada (Id de Project), grupo dentro de la fase y predecesoras. */
  planOrder?: number;
  outline?: OutlineGroup[];
  deps?: Dependency[];
  /** Porcentaje completado (0-100). */
  progress?: number;
  /** Duración en días laborables según la planificación, mientras sigan las fechas importadas. */
  planDays?: { days: number; start: DateStr | null; due: DateStr | null } | null;
  /** Línea base (fechas comprometidas) de la planificación. */
  baseline?: { start: DateStr; due: DateStr } | null;
}

/** Tipo de dependencia con las siglas de Project: fin-comienzo (FS, la normal), comienzo-comienzo,
 * fin-fin y comienzo-fin. */
export type DependencyType = 'FS' | 'SS' | 'FF' | 'SF';
/** Predecesora de una tarea o un hito: id de la tarea, el hito, la subdivisión o el grupo del que depende. */
export interface Dependency { id: string; type: DependencyType; /** Días laborables de posposición (negativos: adelanto). */ lag: number }
/** Tarea resumen intermedia de una planificación importada (dentro de una fase). */
export interface OutlineGroup { id: string; name: string; planOrder: number }

/** Personas asignadas a una tarea (también las de proyectos de la 0.2, con una sola). */
export const assignees = (t: Pick<Task, 'assigneeIds' | 'assigneeId'>): string[] => t.assigneeIds ?? (t.assigneeId ? [t.assigneeId] : []);
/** Cambios para asignar estas personas (manteniendo `assigneeId` para versiones antiguas). */
export const withAssignees = (ids: string[]): Pick<Task, 'assigneeIds' | 'assigneeId'> => ({ assigneeIds: ids, assigneeId: ids[0] ?? null });

/** Recordatorio con aviso nativo: pruebas con cliente, hitos… */
export interface Reminder {
  id: string;
  title: string;
  /** ISO local «2026-11-03T09:30». */
  at: string;
  kind: 'prueba' | 'hito' | 'otro';
  subdivisionId: string | null;
  taskId: string | null;
  done: boolean;
}

/** Columna de la tabla Equipo. Las de serie (nombre, apellidos, DNI, matrícula) tienen
 * ids fijos para que dos personas que abren la vista a la vez no las dupliquen. */
export interface AccessColumn { id: string; label: string; order: number }

export const DEFAULT_ACCESS_COLUMNS: AccessColumn[] = [
  { id: 'nombre', label: 'Nombre', order: 0 },
  { id: 'apellidos', label: 'Apellidos', order: 1 },
  { id: 'dni', label: 'DNI', order: 2 },
  { id: 'matricula', label: 'Matrícula', order: 3 },
];

/** Tabla de accesos de la 0.2: al abrir el proyecto se pasa al equipo (`Person`). */
export interface AccessPerson {
  id: string;
  /** Valor de cada columna, por id de columna. */
  values: Record<string, string>;
  /** Subdivisiones (sitios) a las que tiene acceso. */
  siteIds: string[];
}

/** Día en que una persona de una subcontrata fue a la obra. Id fijo «fecha:persona»: marcarlo
 * dos personas a la vez no lo duplica. */
export interface Attendance { id: string; personId: string; date: DateStr; subdivisionId: string | null; note?: string }
export const attendanceId = (date: DateStr, personId: string) => `${date}:${personId}`;

/** Pedido: el dinero disponible para un capítulo de la obra. Se reparte en gastos. */
export interface Order {
  id: string;
  number: string;
  name: string;
  description: string;
  supplier: string;
  amount: number;
  date: DateStr | null;
  subdivisionId: string | null;
  /** Empresa subcontratada a la que se hizo el pedido (opcional). */
  companyId?: string | null;
  createdAt: number;
}

/**
 * Gasto de jornadas de una subcontrata: las que apuntó su gente en el calendario entre dos
 * fechas (de las personas elegidas y, si se indica, de un sitio), a un precio por jornada.
 * El importe del gasto es `rate × shifts`; `shifts` se guarda para que no cambie solo.
 */
export interface Labor {
  companyId: string;
  from: DateStr;
  to: DateStr;
  personIds: string[];
  subdivisionId: string | null;
  /** Precio de una jornada de una persona. */
  rate: number;
  shifts: number;
}

/** Gasto contra un pedido. */
export interface Expense {
  id: string;
  orderId: string;
  name: string;
  description: string;
  amount: number;
  date: DateStr | null;
  invoiced: boolean;
  invoiceNumber: string;
  /** Si es un gasto de jornadas de subcontrata, de dónde salen. */
  labor?: Labor | null;
  createdAt: number;
}

export type DocSection = 'plano' | 'factura' | 'certificacion';
export type DocStatus = 'pendiente' | 'realizado' | 'firmado';
export type LinkFormat = 'word' | 'excel' | 'pdf' | 'visio' | 'otro';
/** Enlace a un fichero (ruta relativa a la carpeta del proyecto, absoluta) o a una web. */
export interface DocLink { id: string; format: LinkFormat; target: string }

/**
 * Documento: plano o documento (con versiones A0, A1…), factura o parte de trabajo
 * (con su gasto) o certificación.
 */
export interface Doc {
  id: string;
  section: DocSection;
  /** Todas las versiones de un mismo documento comparten serie. */
  seriesId: string;
  name: string;
  description: string;
  subdivisionId: string | null;
  /** Solo planos y documentos. */
  version: string;
  status: DocStatus;
  date: DateStr | null;
  links: DocLink[];
  /** Facturas y partes: el gasto con el que se corresponden. */
  expenseId: string | null;
  createdAt: number;
}

/** Hito del proyecto: una fecha que importa (entrega, prueba con cliente, puesta en marcha…).
 * `baseline` es la fecha comprometida al crearlo: si `date` se mueve, se ve cuánto se ha desviado. */
export interface Milestone {
  id: string;
  name: string;
  description: string;
  date: DateStr;
  baseline: DateStr | null;
  subdivisionId: string | null;
  done: boolean;
  createdAt: number;
  /** Fila en la planificación importada, grupo y predecesoras (como en `Task`). */
  planOrder?: number;
  outline?: OutlineGroup[];
  deps?: Dependency[];
}

export type RiskType = 'riesgo' | 'incidencia';
export type RiskStatus = 'abierto' | 'mitigando' | 'cerrado';
/** 1 baja · 2 media · 3 alta. */
export type Level = 1 | 2 | 3;

/** Riesgo (algo que puede pasar) o incidencia (algo que ya ha pasado) del registro del proyecto. */
export interface Risk {
  id: string;
  type: RiskType;
  title: string;
  description: string;
  probability: Level;
  impact: Level;
  /** Responsable de seguirlo. */
  ownerId: string | null;
  status: RiskStatus;
  /** Plan de respuesta o medida de mitigación. */
  response: string;
  /** Fecha en la que revisarlo o resolverlo. */
  due: DateStr | null;
  subdivisionId: string | null;
  createdAt: number;
}

/** Decisión tomada: qué, por qué, quién y cuándo. */
export interface Decision {
  id: string;
  title: string;
  /** Contexto y alternativas. */
  description: string;
  decidedBy: string;
  date: DateStr | null;
  subdivisionId: string | null;
  createdAt: number;
}

export type ClosureType = 'festivo' | 'cierre' | 'sin_acceso';
export const CLOSURE_TYPE: Record<ClosureType, string> = { festivo: 'Festivo', cierre: 'Cierre', sin_acceso: 'Sin acceso' };
export const CLOSURE_HINT: Record<ClosureType, string> = {
  festivo: 'Fiesta nacional, autonómica o local',
  cierre: 'La instalación o el cliente cierran',
  sin_acceso: 'El equipo no puede ir (permisos, otra obra, parada…)',
};
/** Días no laborables: festivo, cierre o días en que el equipo no puede ir. De `from` a `to`, ambos incluidos. */
export interface Closure {
  id: string;
  type: ClosureType;
  title: string;
  from: DateStr;
  to: DateStr;
  /** null: afecta a todo el proyecto. */
  subdivisionId: string | null;
  createdAt: number;
}

export type Health = 'verde' | 'ambar' | 'rojo';
/** Ficha del proyecto (una sola fila, id fijo `PROJECT_INFO_ID`). */
export interface ProjectInfo {
  id: string;
  client: string;
  manager: string;
  objective: string;
  start: DateStr | null;
  end: DateStr | null;
  /** Estado que da el responsable (null: sin valorar). */
  health: Health | null;
  healthNote: string;
  updatedAt: number;
}
export const PROJECT_INFO_ID = 'project';

export interface EntityTypes {
  subdivision: Subdivision;
  person: Person;
  company: Company;
  task: Task;
  reminder: Reminder;
  accessColumn: AccessColumn;
  accessPerson: AccessPerson;
  attendance: Attendance;
  order: Order;
  expense: Expense;
  doc: Doc;
  milestone: Milestone;
  risk: Risk;
  decision: Decision;
  closure: Closure;
  projectInfo: ProjectInfo;
}
export type Kind = keyof EntityTypes;
export const KINDS: Kind[] = ['subdivision', 'person', 'company', 'task', 'reminder', 'accessColumn', 'accessPerson', 'attendance', 'order', 'expense', 'doc', 'milestone', 'risk', 'decision', 'closure', 'projectInfo'];

export type Entities = { [K in Kind]: Record<string, EntityTypes[K]> };
export const emptyEntities = (): Entities => Object.fromEntries(KINDS.map((k) => [k, {}])) as Entities;

export const CRITICALITY: Record<Criticality, { label: string; rank: number }> = {
  baja: { label: 'Baja', rank: 0 },
  media: { label: 'Media', rank: 1 },
  alta: { label: 'Alta', rank: 2 },
  critica: { label: 'Crítica', rank: 3 },
};
export const STATUS: Record<TaskStatus, string> = {
  pendiente: 'Sin iniciar',
  en_curso: 'En curso',
  bloqueada: 'Bloqueada',
  hecha: 'Completada',
};

/** Colores de subdivisiones y personas: tonos apagados, legibles en claro y en oscuro. */
export const PALETTE = ['#5b6cd6', '#4f9a76', '#c9883a', '#8a6cc4', '#c45d6e', '#4c97b5', '#b3a046', '#8f7a63', '#6a72a8', '#c4705a'];
/** Paleta de la 0.4 (colores de Apple): al abrir un proyecto se pasan a su tono apagado. */
export const OLD_PALETTE = ['#0a84ff', '#30d158', '#ff9f0a', '#bf5af2', '#ff375f', '#64d2ff', '#ffd60a', '#ac8e68', '#5e5ce6', '#ff6961'];

export const newId = () => crypto.randomUUID();

export const REMINDER_KIND: Record<Reminder['kind'], string> = { prueba: 'Prueba con cliente', hito: 'Hito', otro: 'Otro' };

export const DOC_SECTION: Record<DocSection, string> = { plano: 'Planos y docs', factura: 'Facturas y partes', certificacion: 'Certificaciones' };
export const DOC_STATUS: Record<DocStatus, string> = { pendiente: 'Sin iniciar', realizado: 'Realizado', firmado: 'Firmado' };
export const LINK_FORMAT: Record<LinkFormat, string> = { word: 'Word', excel: 'Excel', pdf: 'PDF', visio: 'Visio', otro: 'Otro' };

/** Formato según la extensión del fichero. */
export function formatOf(target: string): LinkFormat {
  const ext = /\.([a-z0-9]+)(?:[?#].*)?$/i.exec(target)?.[1]?.toLowerCase() ?? '';
  if (['doc', 'docx', 'docm', 'dot', 'dotx', 'rtf', 'odt'].includes(ext)) return 'word';
  if (['xls', 'xlsx', 'xlsm', 'xlsb', 'csv', 'ods'].includes(ext)) return 'excel';
  if (ext === 'pdf') return 'pdf';
  if (['vsd', 'vsdx', 'vsdm', 'vdx'].includes(ext)) return 'visio';
  return 'otro';
}

/** Versión siguiente: A0 → A1, A9 → A10, B → B1. */
export function nextVersion(v: string): string {
  const m = /^(.*?)(\d+)$/.exec(v.trim());
  if (!m) return `${v.trim() || 'A'}${v.trim() ? '1' : '0'}`;
  return `${m[1]}${Number(m[2]) + 1}`;
}

/** Orden de versiones: por letra y luego por número (A2 < A10 < B0). */
export const compareVersions = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });

export const RISK_TYPE: Record<RiskType, string> = { riesgo: 'Riesgo', incidencia: 'Incidencia' };
export const RISK_STATUS: Record<RiskStatus, string> = { abierto: 'Abierto', mitigando: 'En seguimiento', cerrado: 'Cerrado' };
export const LEVEL: Record<Level, string> = { 1: 'Baja', 2: 'Media', 3: 'Alta' };
export const HEALTH: Record<Health, { label: string; hint: string }> = {
  verde: { label: 'En plazo', hint: 'Avanza según lo previsto.' },
  ambar: { label: 'En riesgo', hint: 'Hay retrasos o riesgos que vigilar.' },
  rojo: { label: 'Comprometido', hint: 'Hace falta actuar para cumplir plazo o presupuesto.' },
};

/** Exposición de un riesgo: probabilidad × impacto (1 a 9). */
export const riskScore = (r: Pick<Risk, 'probability' | 'impact'>) => r.probability * r.impact;
/** Nivel de la exposición: baja (1-2), media (3-4) o alta (6-9). */
export const scoreLevel = (score: number): 'baja' | 'media' | 'alta' => (score >= 6 ? 'alta' : score >= 3 ? 'media' : 'baja');

/** Id de la ficha de una subdivisión (la general y «sin filtro» usan la del proyecto). */
export const infoId = (subId: string | null, subs: Record<string, Subdivision>) =>
  (!subId || isGeneral(subs[subId]) ? PROJECT_INFO_ID : `sub:${subId}`);

export const blankInfo = (id: string): ProjectInfo =>
  ({ id, client: '', manager: '', objective: '', start: null, end: null, health: null, healthNote: '', updatedAt: 0 });

/**
 * Ficha con la que trabajar según el filtro: la del proyecto o la de la subdivisión. La de una
 * subdivisión hereda del proyecto el cliente, el responsable y las fechas que deje vacíos; el
 * objetivo y el estado son solo suyos.
 */
export function infoFor(e: Pick<Entities, 'projectInfo' | 'subdivision'>, subId: string | null): ProjectInfo | null {
  const id = infoId(subId, e.subdivision);
  const base = e.projectInfo[PROJECT_INFO_ID] ?? null;
  if (id === PROJECT_INFO_ID) return base;
  const own = e.projectInfo[id];
  if (!base && !own) return null;
  return {
    ...blankInfo(id), ...own,
    client: own?.client || base?.client || '', manager: own?.manager || base?.manager || '',
    start: own?.start ?? base?.start ?? null, end: own?.end ?? base?.end ?? null,
  };
}
