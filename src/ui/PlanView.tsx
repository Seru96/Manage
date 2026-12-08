import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { addDays, diffDays, fmtShort, parseDate, today } from '../core/dates';
import { progress, slipDays } from '../core/health';
import { assignees, isGeneral, PROJECT_INFO_ID, STATUS, type DateStr, type Task } from '../core/model';
import { patch, useProject } from '../store/project';
import { inSubdivision, personLabel, useFilteredTasks, useSubdivisions } from '../store/selectors';
import { editRecord, editTask, newTask, openMenu, useView } from '../store/view';
import { Icon } from './icons';

type Zoom = 'week' | 'month';
const DAY_W: Record<Zoom, number> = { week: 30, month: 9 };
const LABEL_W = 260;

/** Lunes de la semana de una fecha. */
const monday = (s: DateStr) => addDays(s, -((parseDate(s).getDay() + 6) % 7));

type Drag = { kind: 'task' | 'milestone'; id: string; mode: 'move' | 'start' | 'end'; x0: number; delta: number };

/**
 * Planificación: diagrama de Gantt de las tareas por subdivisión, con los hitos arriba y la
 * línea de hoy. Arrastrar una barra la mueve; sus bordes cambian inicio y fin. Los hitos
 * también se arrastran, y su desvío sobre la fecha comprometida se ve al lado.
 */
export function PlanView() {
  const tasks = useFilteredTasks();
  const milestonesMap = useProject((s) => s.entities.milestone);
  const subsMap = useProject((s) => s.entities.subdivision);
  const people = useProject((s) => s.entities.person);
  const info = useProject((s) => s.entities.projectInfo[PROJECT_INFO_ID]);
  const subs = useSubdivisions();
  const filters = useView((s) => s.filters);
  const [zoom, setZoom] = useState<Zoom>('week');
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  const scroller = useRef<HTMLDivElement>(null);
  const now = today();
  const dayW = DAY_W[zoom];

  const milestones = useMemo(() => Object.values(milestonesMap).filter((m) => inSubdivision(m.subdivisionId, filters.subdivisionId, subsMap))
    .sort((a, b) => a.date.localeCompare(b.date)), [milestonesMap, filters.subdivisionId, subsMap]);

  // Rango visible: todo lo que tiene fecha, el plazo del proyecto y hoy, con margen.
  const { from, days } = useMemo(() => {
    const dates: DateStr[] = [now];
    for (const t of tasks) { if (t.start) dates.push(t.start); if (t.due) dates.push(t.due); }
    for (const m of milestones) { dates.push(m.date); if (m.baseline) dates.push(m.baseline); }
    if (info?.start) dates.push(info.start);
    if (info?.end) dates.push(info.end);
    dates.sort();
    const first = monday(addDays(dates[0]!, -7));
    const last = addDays(dates.at(-1)!, zoom === 'week' ? 21 : 60);
    return { from: first, days: Math.max(diffDays(first, last) + 1, zoom === 'week' ? 42 : 120) };
  }, [tasks, milestones, info, now, zoom]);

  const x = (d: DateStr) => diffDays(from, d) * dayW;
  const width = days * dayW;

  // Al abrir y al cambiar de escala, hoy queda cerca del borde izquierdo.
  const scrollToToday = () => { if (scroller.current) scroller.current.scrollLeft = Math.max(0, x(now) - 7 * dayW * (zoom === 'week' ? 1 : 3)); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(scrollToToday, [zoom]);

  const groups = useMemo(() => {
    const visible = subs.filter((s) => inSubdivision(s.id, filters.subdivisionId, subsMap));
    const list = visible.map((s) => ({ id: s.id as string | null, name: s.name, color: s.color, general: isGeneral(s), tasks: tasks.filter((t) => t.subdivisionId === s.id) }));
    const orphan = tasks.filter((t) => !t.subdivisionId || !subsMap[t.subdivisionId]);
    if (orphan.length) list.push({ id: null, name: 'Sin subdivisión', color: 'var(--muted)', general: false, tasks: orphan });
    for (const g of list) g.tasks.sort((a, b) => (a.start ?? a.due ?? '9').localeCompare(b.start ?? b.due ?? '9') || a.name.localeCompare(b.name, 'es'));
    return list.filter((g) => g.tasks.length || !filters.q);
  }, [subs, tasks, filters.subdivisionId, filters.q, subsMap]);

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

  // Cabecera: meses arriba; días (o semanas) abajo.
  const header = useMemo(() => {
    const months: { label: string; left: number; w: number }[] = [];
    const ticks: { label: string; left: number; today?: boolean }[] = [];
    for (let i = 0; i < days; i++) {
      const d = addDays(from, i);
      const dt = parseDate(d);
      if (i === 0 || dt.getDate() === 1) {
        const label = dt.toLocaleDateString('es-ES', { month: zoom === 'week' ? 'long' : 'short', year: 'numeric' });
        months.push({ label: label.charAt(0).toUpperCase() + label.slice(1), left: i * dayW, w: 0 });
      }
      if (zoom === 'week' || dt.getDay() === 1) ticks.push({ label: String(dt.getDate()), left: i * dayW, today: d === now });
    }
    months.forEach((m, i) => { m.w = (months[i + 1]?.left ?? days * dayW) - m.left; });
    return { months, ticks };
  }, [from, days, dayW, zoom, now]);

  const bg = { backgroundImage: `repeating-linear-gradient(90deg, transparent 0 ${5 * dayW}px, var(--gantt-weekend) ${5 * dayW}px ${7 * dayW}px)`, width };
  const todayLeft = x(now) + dayW / 2;
  const slipped = milestones.filter((m) => !m.done && slipDays(m) > 0).length;

  return (
    <div className={`view plan-view${drag ? ' dragging' : ''}`}>
      <div className="view-head">
        <h1>Planificación</h1>
        <span className="muted">{tasks.length} tareas · {milestones.length} hitos</span>
        <div className="view-tools">
          <div className="segmented" role="radiogroup" aria-label="Escala">
            <button role="radio" aria-checked={zoom === 'week'} className={zoom === 'week' ? 'on' : ''} onClick={() => setZoom('week')}>Días</button>
            <button role="radio" aria-checked={zoom === 'month'} className={zoom === 'month' ? 'on' : ''} onClick={() => setZoom('month')}>Semanas</button>
          </div>
          <button className="btn" onClick={scrollToToday}>Hoy</button>
          <button className="btn" onClick={() => editRecord({ kind: 'milestone' })}><Icon name="flag" size={14} /> Hito</button>
          <button className="btn primary" onClick={() => newTask()}><Icon name="plus" size={14} /> Nueva tarea</button>
        </div>
      </div>

      <div className="gantt" ref={scroller}>
        <div className="gantt-inner" style={{ width: LABEL_W + width }}>
          <div className="gantt-head">
            <div className="gantt-label head" />
            <div className="gantt-scale" style={{ width }}>
              <div className="gantt-months">{header.months.map((m) => <span key={m.left} style={{ left: m.left, width: m.w }}>{m.label}</span>)}</div>
              <div className="gantt-ticks">{header.ticks.map((t) => <span key={t.left} className={t.today ? 'today' : ''} style={{ left: t.left, width: zoom === 'week' ? dayW : 7 * dayW }}>{t.label}</span>)}</div>
            </div>
          </div>

          <div className="gantt-body">
            <div className="gantt-today" style={{ left: LABEL_W + todayLeft }} />
            {info?.end && <div className="gantt-end" style={{ left: LABEL_W + x(info.end) + dayW }} title={`Fin previsto del proyecto: ${fmtShort(info.end)}`} />}

            <div className="gantt-row milestones">
              <div className="gantt-label"><Icon name="flag" size={14} /><strong>Hitos</strong></div>
              <div className="gantt-track" style={bg}>
                {milestones.map((m) => {
                  const date = drag?.kind === 'milestone' && drag.id === m.id ? addDays(m.date, drag.delta) : m.date;
                  const slip = m.baseline ? diffDays(m.baseline, date) : 0;
                  const late = !m.done && date < now;
                  return (
                    <div key={m.id} className={`gantt-ms${m.done ? ' done' : ''}${late ? ' late' : ''}`} style={{ left: x(date) + dayW / 2 }}
                      title={`${m.name} · ${fmtShort(date)}${m.baseline && slip ? ` (comprometido: ${fmtShort(m.baseline)})` : ''}`}
                      onPointerDown={(e) => startDrag(e, 'milestone', m.id, 'move')}
                      onClick={() => { if (!dragged.current) editRecord({ kind: 'milestone', id: m.id }); }}>
                      {m.baseline && slip !== 0 && <span className="gantt-baseline" style={{ left: -slip * dayW }} />}
                      <span className="diamond" />
                      <span className="gantt-ms-label">{m.name}{slip > 0 && !m.done ? <em> +{slip} d</em> : null}</span>
                    </div>
                  );
                })}
                {!milestones.length && <button className="link small gantt-hint" style={{ left: x(now) + 12 }} onClick={() => editRecord({ kind: 'milestone' })}>Añadir el primer hito</button>}
              </div>
            </div>

            {groups.map((g) => {
              const key = g.id ?? 'none';
              const dated = g.tasks.map(span).filter((s): s is [DateStr, DateStr] => !!s);
              const gs = dated.length ? dated.map((s) => s[0]).sort()[0]! : null;
              const ge = dated.length ? dated.map((s) => s[1]).sort().at(-1)! : null;
              const p = progress(g.tasks);
              return (
                <div key={key} className="gantt-group">
                  <div className="gantt-row group">
                    <button className="gantt-label" onClick={() => setClosed((c) => ({ ...c, [key]: !c[key] }))}>
                      <span className={`chev${closed[key] ? '' : ' open'}`}>›</span>
                      <span className="swatch" style={{ background: g.color }} />
                      <strong>{g.name}</strong>
                      <span className="muted">{p.total ? `${p.pct} %` : ''}</span>
                      <span className="group-add" role="button" title="Nueva tarea en esta subdivisión"
                        onClick={(e) => { e.stopPropagation(); newTask({ subdivisionId: g.id }); }}><Icon name="plus" size={13} /></span>
                    </button>
                    <div className="gantt-track" style={bg}>
                      {gs && ge && (
                        <div className="gantt-summary" style={{ left: x(gs), width: (diffDays(gs, ge) + 1) * dayW }}>
                          <span style={{ width: `${p.pct}%` }} />
                        </div>
                      )}
                    </div>
                  </div>
                  {!closed[key] && g.tasks.map((t) => {
                    const sp = span(t);
                    const who = assignees(t).map((id) => personLabel(people[id]));
                    const late = t.due && t.due < now && t.status !== 'hecha';
                    return (
                      <div key={t.id} className="gantt-row" data-task={t.id} onContextMenu={(e) => openMenu(e, 'task', t.id)}>
                        <button className="gantt-label task" onClick={() => editTask(t.id)} title={`${t.name} · ${STATUS[t.status]}`}>
                          <span className={`st-dot ${t.status}`} />
                          <span className="name">{t.name || 'Sin nombre'}</span>
                          {late && <span className="late small">vencida</span>}
                        </button>
                        <div className="gantt-track" style={bg}>
                          {sp ? (
                            <div className={`gantt-bar st-bg ${t.status}${t.criticality === 'critica' ? ' critical' : ''}${drag?.id === t.id ? ' active' : ''}`}
                              style={{ left: x(sp[0]), width: (diffDays(sp[0], sp[1]) + 1) * dayW }}
                              title={`${t.name}\n${fmtShort(sp[0])} – ${fmtShort(sp[1])}${who.length ? `\n${who.join(', ')}` : ''}`}
                              onPointerDown={(e) => startDrag(e, 'task', t.id, 'move')}
                              onClick={() => { if (!dragged.current) editTask(t.id); }}>
                              <span className="gantt-handle l" onPointerDown={(e) => startDrag(e, 'task', t.id, 'start')} />
                              <span className="gantt-bar-label">{who.length ? who.join(', ') : ''}</span>
                              <span className="gantt-handle r" onPointerDown={(e) => startDrag(e, 'task', t.id, 'end')} />
                            </div>
                          ) : <span className="muted small gantt-nodate" style={{ left: x(now) + 12 }}>Sin fechas</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}
            {!groups.length && <p className="muted gantt-empty">Nada que planificar con estos filtros.</p>}
          </div>
        </div>
      </div>
      <p className="cal-legend">
        <span><span className="diamond inline" /> Hito</span>
        <span><span className="gantt-baseline inline" /> Fecha comprometida</span>
        <span>Arrastra una barra para moverla; sus bordes cambian inicio y fin.</span>
        {slipped > 0 && <span className="late">{slipped} {slipped === 1 ? 'hito retrasado' : 'hitos retrasados'} sobre lo comprometido</span>}
      </p>
    </div>
  );
}
