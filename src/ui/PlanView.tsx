import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { addDays, diffDays, parseDate, today } from '../core/dates';
import { closureDays, closureLabel, closureRuns } from '../core/closures';
import { slipDays } from '../core/health';
import { assignees, CLOSURE_TYPE, infoFor, isGeneral, STATUS, type Closure, type DateStr, type Milestone, type Task } from '../core/model';
import { patch, useProject } from '../store/project';
import { inSubdivision, personLabel, useClosures, useFilteredTasks, useSubdivisions } from '../store/selectors';
import { editRecord, editTask, newTask, openMenu, toggleClosures, useView } from '../store/view';
import { exportPlanPdf, importProjectPlan } from '../app/plan';
import { Icon } from './icons';

type Zoom = 'day' | 'week' | 'month';
const DAY_W: Record<Zoom, number> = { day: 28, week: 8, month: 2.6 };
const ZOOMS: { id: Zoom; label: string }[] = [{ id: 'day', label: 'Días' }, { id: 'week', label: 'Semanas' }, { id: 'month', label: 'Meses' }];
/** Ancho de la tabla de la izquierda (EDT, tarea, inicio, fin, duración). */
const TABLE_W = 500;
const MONTH_INITIAL = ['E', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

/** Lunes de la semana de una fecha. */
const monday = (s: DateStr) => addDays(s, -((parseDate(s).getDay() + 6) % 7));
/** «30 nov 26» */
export const fmtTable = (s: DateStr) => parseDate(s).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: '2-digit' }).replace('.', '');
/** «30 nov 2026» */
const fmtLong = (s: DateStr) => parseDate(s).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }).replace('.', '');
/** Duración legible: días, semanas o meses. */
export function fmtDur(from: DateStr, to: DateStr): string {
  const d = diffDays(from, to) + 1;
  if (d <= 13) return `${d} d`;
  if (d <= 59) return `${Math.round(d / 7)} sem`;
  return `${Math.round(d / 30.44)} m`;
}

type Drag = { kind: 'task' | 'milestone'; id: string; mode: 'move' | 'start' | 'end'; x0: number; delta: number };
type Line = ({ kind: 'task'; t: Task } | { kind: 'milestone'; m: Milestone }) & { wbs: string; at: string; depth?: number; heading?: string; groupKey?: string };

/**
 * Planificación como un roadmap técnico: a la izquierda la tabla (EDT, tarea, inicio, fin,
 * duración) y a la derecha las barras con la trama de su estado, el resumen de cada subdivisión,
 * los hitos como rombos con su fecha y la línea de hoy. Arrastrar una barra o un hito lo mueve;
 * los bordes de una barra cambian inicio y fin.
 */
export function PlanView() {
  const tasks = useFilteredTasks();
  const milestonesMap = useProject((s) => s.entities.milestone);
  const subsMap = useProject((s) => s.entities.subdivision);
  const people = useProject((s) => s.entities.person);
  const infos = useProject((s) => s.entities.projectInfo);
  const subs = useSubdivisions();
  const filters = useView((s) => s.filters);
  const info = useMemo(() => infoFor({ projectInfo: infos, subdivision: subsMap }, filters.subdivisionId), [infos, subsMap, filters.subdivisionId]);
  const showClosures = useView((s) => s.showClosures);
  const closures = useClosures();
  const [zoom, setZoom] = useState<Zoom>('week');
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const [drag, setDrag] = useState<Drag | null>(null);
  const [showPlanMenu, setShowPlanMenu] = useState(false);
  const planMenu = (fn: () => Promise<void>) => () => { setShowPlanMenu(false); void fn(); };
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  const scroller = useRef<HTMLDivElement>(null);
  const now = today();
  const dayW = DAY_W[zoom];

  const milestones = useMemo(() => Object.values(milestonesMap).filter((m) => inSubdivision(m.subdivisionId, filters.subdivisionId, subsMap))
    .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, 'es')), [milestonesMap, filters.subdivisionId, subsMap]);
  /** Número de cada hito (M1, M2…) por orden de fecha en todo el proyecto. */
  const msNumber = useMemo(() => new Map(Object.values(milestonesMap).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt).map((m, i) => [m.id, i + 1])), [milestonesMap]);

  // Rango visible: todo lo que tiene fecha, el plazo del proyecto y hoy, con margen.
  const { from, days } = useMemo(() => {
    const dates: DateStr[] = [now];
    for (const t of tasks) { if (t.start) dates.push(t.start); if (t.due) dates.push(t.due); }
    for (const m of milestones) { dates.push(m.date); if (m.baseline) dates.push(m.baseline); }
    if (info?.start) dates.push(info.start);
    if (info?.end) dates.push(info.end);
    dates.sort();
    const first0 = addDays(dates[0]!, zoom === 'day' ? -7 : -14);
    const first = zoom === 'month' ? `${first0.slice(0, 8)}01` : monday(first0);
    const last = addDays(dates.at(-1)!, zoom === 'day' ? 21 : zoom === 'week' ? 45 : 90);
    return { from: first, days: Math.max(diffDays(first, last) + 1, zoom === 'day' ? 42 : zoom === 'week' ? 120 : 365) };
  }, [tasks, milestones, info, now, zoom]);

  const x = (d: DateStr) => diffDays(from, d) * dayW;
  const width = Math.ceil(days * dayW);

  // Al abrir y al cambiar de escala, hoy queda cerca del borde izquierdo.
  const scrollToToday = () => { if (scroller.current) scroller.current.scrollLeft = Math.max(0, x(now) - (zoom === 'day' ? 7 : zoom === 'week' ? 21 : 45) * dayW); };
  // Un plan ya terminado (por ejemplo, uno antiguo importado de Project) se abre por su principio.
  const lastDate = useMemo(() => [...tasks.map((t) => t.due ?? t.start ?? ''), ...milestones.map((m) => m.date)].sort().at(-1) ?? '', [tasks, milestones]);
  const scrollStart = () => {
    if (lastDate && lastDate < now && scroller.current) scroller.current.scrollLeft = 0;
    else scrollToToday();
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(scrollStart, [zoom]);

  // Grupos (una subdivisión = una fase de la EDT) con sus tareas y sus hitos, por fecha.
  const groups = useMemo(() => {
    const visible = subs.filter((s) => inSubdivision(s.id, filters.subdivisionId, subsMap));
    const general = visible.find(isGeneral);
    const list = visible.map((s) => ({ id: s.id as string | null, name: s.name, color: s.color, tasks: tasks.filter((t) => t.subdivisionId === s.id), ms: milestones.filter((m) => m.subdivisionId === s.id || (!m.subdivisionId && s.id === general?.id)) }));
    const orphanTasks = tasks.filter((t) => !t.subdivisionId || !subsMap[t.subdivisionId]);
    const orphanMs = milestones.filter((m) => (m.subdivisionId ? !subsMap[m.subdivisionId] : !general));
    if (orphanTasks.length || orphanMs.length) list.push({ id: null, name: general ? 'Sin subdivisión' : 'Proyecto', color: 'var(--muted)', tasks: orphanTasks, ms: orphanMs });
    return list.filter((g) => g.tasks.length || g.ms.length || !filters.q).map((g, gi) => {
      // Lo importado de Project, en el orden de Project; lo demás, por fecha.
      const items = [
        ...g.tasks.map((t) => ({ kind: 'task' as const, t, at: t.start ?? t.due ?? '9', po: t.planOrder })),
        ...g.ms.map((m) => ({ kind: 'milestone' as const, m, at: m.date, po: m.planOrder })),
      ].sort((a, b) => (a.po !== undefined && b.po !== undefined ? a.po - b.po : a.po !== undefined ? -1 : b.po !== undefined ? 1 : 0)
        || a.at.localeCompare(b.at) || (a.kind === b.kind ? 0 : a.kind === 'task' ? -1 : 1));
      let n = 0;
      const lines: Line[] = items.map((it) => (it.kind === 'task' ? { ...it, wbs: `${gi + 1}.${++n}` } : { ...it, wbs: `M${msNumber.get(it.m.id) ?? ''}` }));
      // Grupo de Project (tarea resumen dentro de la fase): una cabecera cada vez que cambia.
      let prev = '';
      for (const l of lines) {
        const path = (l.kind === 'task' ? l.t.outline : l.m.outline) ?? [];
        const key = path.map((o) => o.id).join('/');
        l.depth = path.length;
        l.groupKey = key;
        if (key !== prev && path.length) l.heading = path.map((o) => o.name).join(' › ');
        prev = key;
      }
      return { ...g, wbs: String(gi + 1), lines };
    });
  }, [subs, tasks, milestones, filters.subdivisionId, filters.q, subsMap, msNumber]);

  // Arrastre: se calcula el desplazamiento en días y se guarda al soltar.
  useEffect(() => {
    if (!drag) return;
    const onMove = (e: PointerEvent) => setDrag((d) => d && { ...d, delta: Math.round((e.clientX - d.x0) / dayW) });
    const onUp = () => {
      const d = dragRef.current;
      if (d?.delta) commit(d);
      setDrag(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
    return () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag?.id, drag?.mode, dayW]);

  const dragged = useRef(false);
  const startDrag = (e: React.PointerEvent, kind: Drag['kind'], id: string, mode: Drag['mode']) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    dragged.current = false;
    setDrag({ kind, id, mode, x0: e.clientX, delta: 0 });
  };
  useEffect(() => { if (drag?.delta) dragged.current = true; }, [drag?.delta]);

  /** Fechas de una tarea con el arrastre aplicado. */
  const span = (t: Task): [DateStr, DateStr] | null => {
    const s0 = t.start ?? t.due, e0 = t.due ?? t.start;
    if (!s0 || !e0) return null;
    let s = s0 <= e0 ? s0 : e0, en = s0 <= e0 ? e0 : s0;
    if (drag?.kind === 'task' && drag.id === t.id && drag.delta) {
      if (drag.mode !== 'end') s = addDays(s, drag.delta);
      if (drag.mode !== 'start') en = addDays(en, drag.delta);
      if (s > en) [s, en] = drag.mode === 'start' ? [en, en] : [s, s];
    }
    return [s, en];
  };
  const msDate = (m: Milestone) => (drag?.kind === 'milestone' && drag.id === m.id ? addDays(m.date, drag.delta) : m.date);

  function commit(d: Drag) {
    const ents = useProject.getState().entities;
    if (d.kind === 'milestone') {
      const m = ents.milestone[d.id];
      if (m) patch('milestone', d.id, { date: addDays(m.date, d.delta) });
      return;
    }
    const t = ents.task[d.id];
    if (!t || (!t.start && !t.due)) return;
    let s = t.start ?? t.due!, en = t.due ?? t.start!;
    if (d.mode !== 'end') s = addDays(s, d.delta);
    if (d.mode !== 'start') en = addDays(en, d.delta);
    if (s > en) [s, en] = d.mode === 'start' ? [en, en] : [s, s];
    patch('task', d.id, { start: s === en && !t.start ? null : s, due: en });
  }

  // Cabecera de tres filas: año; trimestre o mes; mes, semana o día.
  const header = useMemo(() => {
    type Cell = { label: string; left: number; w: number; strong?: boolean; today?: boolean };
    const rows: Cell[][] = [[], [], []];
    const lines: { left: number; strong: boolean }[] = [];
    const push = (row: Cell[], label: string, i: number, extra: Partial<Cell> = {}) => {
      const prev = row.at(-1);
      if (prev) prev.w = i * dayW - prev.left;
      row.push({ label, left: i * dayW, w: 0, ...extra });
    };
    for (let i = 0; i < days; i++) {
      const d = addDays(from, i);
      const dt = parseDate(d);
      const first = i === 0;
      const newYear = dt.getMonth() === 0 && dt.getDate() === 1;
      const newMonth = dt.getDate() === 1;
      if (first || newYear) push(rows[0]!, String(dt.getFullYear()), i, { strong: true });
      if (zoom === 'month') {
        if (first || (newMonth && dt.getMonth() % 3 === 0)) push(rows[1]!, `T${Math.floor(dt.getMonth() / 3) + 1}`, i);
        if (first || newMonth) push(rows[2]!, MONTH_INITIAL[dt.getMonth()]!, i);
      } else {
        if (first || newMonth) {
          const m = dt.toLocaleDateString('es-ES', { month: zoom === 'day' ? 'long' : 'short' }).replace('.', '');
          push(rows[1]!, m.charAt(0).toUpperCase() + m.slice(1), i);
        }
        if (zoom === 'day') push(rows[2]!, String(dt.getDate()), i, { today: d === now });
        else if (first || dt.getDay() === 1) push(rows[2]!, String(dt.getDate()), i, { today: monday(now) === d });
      }
      if (!first && (newYear || (newMonth && zoom !== 'day'))) lines.push({ left: i * dayW, strong: newYear });
    }
    for (const row of rows) { const last = row.at(-1); if (last) last.w = days * dayW - last.left; }
    return { rows, lines };
  }, [from, days, dayW, zoom, now]);

  const weekend = zoom === 'day'
    ? { backgroundImage: `repeating-linear-gradient(90deg, transparent 0 ${5 * dayW}px, var(--gantt-weekend) ${5 * dayW}px ${7 * dayW}px)` }
    : undefined;
  const todayLeft = x(now) + dayW / 2;
  // Días no laborables: bandas tramadas de arriba abajo; en la escala, una marca que se puede pulsar.
  const closedRuns = useMemo(() => closureRuns(closureDays(closures, from, addDays(from, days - 1))), [closures, from, days]);
  const runTip = (r: { from: DateStr; to: DateStr; items: Closure[] }) =>
    `${r.items.map((c) => `${CLOSURE_TYPE[c.type]}${c.title.trim() ? `: ${c.title.trim()}` : ''}`).join('\n')}\n${r.from === r.to ? fmtLong(r.from) : `${fmtLong(r.from)} – ${fmtLong(r.to)}`}`;
  const slipped = milestones.filter((m) => !m.done && slipDays(m) > 0).length;
  const indent = (l: Line) => (l.depth ? { paddingLeft: (l.kind === 'task' ? 18 : 0) + l.depth * 14 } : undefined);
  /** Cabecera de un grupo de Project (tarea resumen dentro de la fase) con su barra resumen. */
  const outlineRow = (lines: Line[], l: Line) => {
    const spans = lines.filter((o) => o.groupKey === l.groupKey)
      .map((o) => (o.kind === 'task' ? span(o.t) : [msDate(o.m), msDate(o.m)] as [DateStr, DateStr])).filter((s): s is [DateStr, DateStr] => !!s);
    const gs = spans.length ? spans.map((s) => s[0]).sort()[0]! : null;
    const ge = spans.length ? spans.map((s) => s[1]).sort().at(-1)! : null;
    return (
      <div className="gantt-row outline">
        <div className="gantt-table">
          <span className="c-wbs" />
          <span className="c-name" style={{ paddingLeft: 18 + Math.max(0, (l.depth ?? 1) - 1) * 14 }} title={l.heading}><strong>{l.heading}</strong></span>
          <span className="c-date">{gs ? fmtTable(gs) : ''}</span><span className="c-date">{ge ? fmtTable(ge) : ''}</span><span className="c-dur">{gs && ge ? fmtDur(gs, ge) : ''}</span>
        </div>
        <div className="gantt-track" style={{ width, ...weekend }}>
          {gs && ge && <div className="gantt-summary sub" style={{ left: x(gs), width: (diffDays(gs, ge) + 1) * dayW }} />}
        </div>
      </div>
    );
  };

  return (
    <div className={`view plan-view${drag ? ' dragging' : ''}`}>
      <div className="view-head">
        <h1>Planificación</h1>
        <span className="muted">{tasks.length} tareas · {milestones.length} hitos{slipped ? ` · ${slipped} ${slipped === 1 ? 'hito retrasado' : 'hitos retrasados'}` : ''}</span>
        <div className="view-tools">
          <div className="segmented" role="radiogroup" aria-label="Escala">
            {ZOOMS.map((z) => <button key={z.id} role="radio" aria-checked={zoom === z.id} className={zoom === z.id ? 'on' : ''} onClick={() => setZoom(z.id)}>{z.label}</button>)}
          </div>
          <button className="btn" onClick={scrollToToday}>Hoy</button>
          <label className="check small" title="Festivos, cierres y días sin acceso del equipo"><input type="checkbox" checked={showClosures} onChange={toggleClosures} /> No laborables</label>
          <button className="btn" onClick={() => editRecord({ kind: 'closure' })} title="Festivo, cierre o días en que el equipo no puede ir"><Icon name="calendar" size={14} /> No laborable</button>
          <button className="btn" onClick={() => editRecord({ kind: 'milestone' })}><Icon name="flag" size={14} /> Hito</button>
          <div className="tb-pop-anchor" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setShowPlanMenu(false); }}>
            <button className="btn" data-action="plan-file" onClick={() => setShowPlanMenu((v) => !v)} aria-expanded={showPlanMenu}
              title="Exportar la planificación en PDF o importar una de Microsoft Project"><Icon name="pdf" size={14} /> PDF / Project</button>
            {showPlanMenu && (
              <div className="context-menu tb-menu" role="menu">
                <button role="menuitem" data-action="plan-pdf-a3" onClick={planMenu(() => exportPlanPdf('A3'))}>Exportar PDF · A3 apaisado…</button>
                <button role="menuitem" data-action="plan-pdf-a4" onClick={planMenu(() => exportPlanPdf('A4'))}>Exportar PDF · A4 apaisado…</button>
                <span className="menu-label wrap">Con los filtros puestos. A la izquierda, duración, inicio, fin, avance, desvío y predecesoras.</span>
                <button role="menuitem" data-action="plan-import" onClick={planMenu(importProjectPlan)}>Importar de Microsoft Project (XML)…</button>
                <span className="menu-label wrap">En Project: Archivo → Guardar como → XML. Volver a importar el mismo plan lo actualiza; no se borra nada.</span>
              </div>
            )}
          </div>
          <button className="btn primary" onClick={() => newTask()}><Icon name="plus" size={14} /> Nueva tarea</button>
        </div>
      </div>

      <div className="gantt" ref={scroller}>
        <div className="gantt-inner" style={{ width: TABLE_W + width }}>
          <div className="gantt-head">
            <div className="gantt-table head">
              <span className="c-wbs">EDT</span><span className="c-name">Tarea / hito</span><span className="c-date">Inicio</span><span className="c-date">Fin</span><span className="c-dur">Dur.</span>
            </div>
            <div className="gantt-scale" style={{ width }}>
              {header.rows.map((row, ri) => (
                <div key={ri} className={`gantt-hrow r${ri}`}>
                  {row.map((c) => <span key={c.left} className={`${c.strong ? 'strong' : ''}${c.today ? ' today' : ''}`} style={{ left: c.left, width: c.w }}>{c.w >= 12 || ri === 2 ? c.label : ''}</span>)}
                </div>
              ))}
              {closedRuns.map((r) => (
                <span key={r.from} className="gantt-closed-mark" style={{ left: x(r.from), width: Math.max((diffDays(r.from, r.to) + 1) * dayW, 3) }}
                  title={`${runTip(r)}\nClic para editar`} role="button" onClick={() => editRecord({ kind: 'closure', id: r.items[0]!.id })}>
                  {(diffDays(r.from, r.to) + 1) * dayW >= 60 && <span>{r.items.map(closureLabel).join(' · ')}</span>}
                </span>
              ))}
            </div>
          </div>

          <div className="gantt-body">
            {closedRuns.map((r) => {
              const w = Math.max((diffDays(r.from, r.to) + 1) * dayW, 2);
              return <div key={r.from} className={`gantt-closed ${r.items[0]!.type}`} style={{ left: TABLE_W + x(r.from), width: w }} />;
            })}
            {header.lines.map((l) => <div key={l.left} className={`gantt-vline${l.strong ? ' strong' : ''}`} style={{ left: TABLE_W + l.left }} />)}
            <div className="gantt-today" style={{ left: TABLE_W + todayLeft }}><span>Hoy {fmtTable(now)}</span></div>
            {info?.end && <div className="gantt-end" style={{ left: TABLE_W + x(info.end) + dayW }} title={`Fin previsto del proyecto: ${fmtLong(info.end)}`} />}

            {groups.map((g) => {
              const key = g.id ?? 'none';
              const spans = g.lines.map((l) => (l.kind === 'task' ? span(l.t) : [msDate(l.m), msDate(l.m)] as [DateStr, DateStr])).filter((s): s is [DateStr, DateStr] => !!s);
              const gs = spans.length ? spans.map((s) => s[0]).sort()[0]! : null;
              const ge = spans.length ? spans.map((s) => s[1]).sort().at(-1)! : null;
              return (
                <div key={key} className="gantt-group">
                  <div className="gantt-row group">
                    <div className="gantt-table" role="button" onClick={() => setClosed((c) => ({ ...c, [key]: !c[key] }))}>
                      <span className="c-wbs">{g.wbs}</span>
                      <span className="c-name"><span className={`chev${closed[key] ? '' : ' open'}`}>›</span><span className="swatch" style={{ background: g.color }} /><strong>{g.name}</strong>
                        <span className="group-add" role="button" title="Nueva tarea en esta subdivisión" onClick={(e) => { e.stopPropagation(); newTask({ subdivisionId: g.id }); }}><Icon name="plus" size={13} /></span>
                      </span>
                      <span className="c-date">{gs ? fmtTable(gs) : ''}</span><span className="c-date">{ge ? fmtTable(ge) : ''}</span><span className="c-dur">{gs && ge ? fmtDur(gs, ge) : ''}</span>
                    </div>
                    <div className="gantt-track" style={{ width, ...weekend }}>
                      {gs && ge && <div className="gantt-summary" style={{ left: x(gs), width: (diffDays(gs, ge) + 1) * dayW }} />}
                    </div>
                  </div>
                  {!closed[key] && g.lines.map((l) => <Fragment key={l.kind === 'task' ? l.t.id : l.m.id}>{l.heading && outlineRow(g.lines, l)}{(() => {
                    if (l.kind === 'milestone') {
                      const m = l.m;
                      const date = msDate(m);
                      const slip = m.baseline ? diffDays(m.baseline, date) : 0;
                      const late = !m.done && date < now;
                      return (
                        <div key={m.id} className={`gantt-row ms${m.done ? ' done' : ''}${late ? ' late' : ''}`} data-milestone={m.id}>
                          <div className="gantt-table" role="button" onClick={() => editRecord({ kind: 'milestone', id: m.id })}>
                            <span className="c-wbs"><strong>{l.wbs}</strong></span>
                            <span className="c-name" style={indent(l)}><em>{m.name}</em>{late && <span className="late small">vencido</span>}</span>
                            <span className="c-date">{fmtTable(date)}</span><span className="c-date">{fmtTable(date)}</span><span className="c-dur">0 d</span>
                          </div>
                          <div className="gantt-track" style={{ width, ...weekend }}>
                            {m.baseline && slip !== 0 && <span className="gantt-baseline" style={{ left: x(m.baseline) + dayW / 2 }} title={`Fecha comprometida: ${fmtLong(m.baseline)}`} />}
                            <div className="gantt-ms" style={{ left: x(date) + dayW / 2 }}
                              title={`${m.name} · ${fmtLong(date)}${m.baseline && slip ? ` (comprometido: ${fmtLong(m.baseline)})` : ''}`}
                              onPointerDown={(e) => startDrag(e, 'milestone', m.id, 'move')}
                              onClick={() => { if (!dragged.current) editRecord({ kind: 'milestone', id: m.id }); }}>
                              <span className="gantt-ms-label"><strong>{l.wbs}</strong> {fmtLong(date)}{slip > 0 && !m.done ? <em> +{slip} d</em> : null}</span>
                              <span className="diamond" />
                            </div>
                          </div>
                        </div>
                      );
                    }
                    const t = l.t;
                    const sp = span(t);
                    const who = assignees(t).map((id) => personLabel(people[id]));
                    const late = t.due && t.due < now && t.status !== 'hecha';
                    const w = sp ? (diffDays(sp[0], sp[1]) + 1) * dayW : 0;
                    return (
                      <div key={t.id} className="gantt-row" data-task={t.id} onContextMenu={(e) => openMenu(e, 'task', t.id)}>
                        <div className="gantt-table task" role="button" onClick={() => editTask(t.id)} title={`${t.name} · ${STATUS[t.status]}`}>
                          <span className="c-wbs">{l.wbs}</span>
                          <span className="c-name" style={indent(l)}><span className={`name${t.criticality === 'critica' ? ' crit-name' : ''}`}>{t.name || 'Sin nombre'}</span>{late && <span className="late small">vencida</span>}</span>
                          <span className="c-date">{sp ? fmtTable(sp[0]) : '—'}</span><span className="c-date">{sp ? fmtTable(sp[1]) : '—'}</span><span className="c-dur">{sp ? fmtDur(sp[0], sp[1]) : ''}</span>
                        </div>
                        <div className="gantt-track" style={{ width, ...weekend }}>
                          {sp ? (
                            <div className={`gantt-bar fill ${t.status}${t.criticality === 'critica' ? ' critical' : ''}${late ? ' late' : ''}${drag?.id === t.id ? ' active' : ''}`}
                              style={{ left: x(sp[0]), width: w }}
                              title={`${t.name}\n${fmtLong(sp[0])} – ${fmtLong(sp[1])} · ${STATUS[t.status]}${who.length ? `\n${who.join(', ')}` : ''}`}
                              onPointerDown={(e) => startDrag(e, 'task', t.id, 'move')}
                              onClick={() => { if (!dragged.current) editTask(t.id); }}>
                              <span className="gantt-handle l" onPointerDown={(e) => startDrag(e, 'task', t.id, 'start')} />
                              {t.criticality === 'critica' && w > 70 && <span className="gantt-bar-tag">CRÍTICA</span>}
                              <span className="gantt-handle r" onPointerDown={(e) => startDrag(e, 'task', t.id, 'end')} />
                            </div>
                          ) : <span className="muted small gantt-nodate" style={{ left: x(now) + 12 }}>Sin fechas</span>}
                          {sp && who.length > 0 && <span className="gantt-who" style={{ left: x(sp[0]) + w + 6 }}>{who.join(', ')}</span>}
                        </div>
                      </div>
                    );
                  })()}</Fragment>)}
                </div>
              );
            })}
            {!groups.length && <p className="muted gantt-empty">Nada que planificar con estos filtros.</p>}
          </div>
        </div>
      </div>

      <div className="gantt-legend" aria-label="Leyenda">
        <span className="lg-title">Leyenda</span>
        {(Object.keys(STATUS) as Task['status'][]).map((k) => <span key={k}><span className={`lg-bar fill ${k}`} />{STATUS[k]}</span>)}
        <span><span className="lg-bar fill pendiente critical" />Crítica</span>
        <span><span className="lg-summary" />Subdivisión</span>
        <span><span className="diamond" />Hito</span>
        <span><span className="gantt-baseline inline" />Fecha comprometida</span>
        <span className="lg-today-item"><span className="lg-today" />Hoy</span>
        {showClosures && <span><span className="lg-closed" />No laborable</span>}
        <span className="lg-hint">Arrastra una barra o un hito para moverlo; los bordes cambian inicio y fin.</span>
      </div>
    </div>
  );
}
