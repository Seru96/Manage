import { useMemo, useState } from 'react';
import { diffDays, fmtShort, today } from '../core/dates';
import { elapsedPct, isOverdue, progress, slipDays, suggestHealth, workload } from '../core/health';
import { fmtEur, orderTotals, sumTotals } from '../core/money';
import {
  assignees, blankInfo, HEALTH, infoFor, infoId, isGeneral, PROJECT_INFO_ID, RISK_TYPE, riskScore, scoreLevel,
  type Health, type ProjectInfo,
} from '../core/model';
import { upsert, useProject } from '../store/project';
import { inSubdivision, personLabel, useSubdivisions } from '../store/selectors';
import { editRecord, editTask, openReport, setFilters, setView, useView } from '../store/view';
import { Icon } from './icons';
import { ProjectInfoDialog } from './RecordDialogs';

const HEALTHS: Health[] = ['verde', 'ambar', 'rojo'];

/**
 * Resumen del proyecto para su responsable: estado (verde, ámbar o rojo) con la sugerencia
 * que dan los datos, avance frente al plazo, lo que pide atención, hitos, carga del equipo,
 * riesgos y decisiones. Respeta el filtro de subdivisión.
 */
export function DashboardView() {
  const e = useProject((s) => s.entities);
  const name = useProject((s) => s.name);
  const subdivisionId = useView((s) => s.filters.subdivisionId);
  const subs = useSubdivisions();
  const [infoOpen, setInfoOpen] = useState(false);
  const now = today();
  const info = infoFor(e, subdivisionId);
  const ownId = infoId(subdivisionId, e.subdivision);
  const subName = ownId === PROJECT_INFO_ID ? null : e.subdivision[subdivisionId ?? '']?.name ?? null;
  const inSub = (id: string | null) => inSubdivision(id, subdivisionId, e.subdivision);

  const d = useMemo(() => {
    const tasks = Object.values(e.task).filter((t) => inSub(t.subdivisionId));
    const milestones = Object.values(e.milestone).filter((m) => inSub(m.subdivisionId)).sort((a, b) => a.date.localeCompare(b.date));
    const risks = Object.values(e.risk).filter((r) => inSub(r.subdivisionId));
    const orders = Object.values(e.order).filter((o) => inSub(o.subdivisionId));
    const money = sumTotals(orders.map((o) => orderTotals(o, Object.values(e.expense).filter((x) => x.orderId === o.id))));
    const open = tasks.filter((t) => t.status !== 'hecha');
    return {
      tasks, milestones, risks, money, hasOrders: orders.length > 0,
      progress: progress(tasks),
      overdue: open.filter((t) => isOverdue(t, now)).sort((a, b) => (a.due ?? '').localeCompare(b.due ?? '')),
      blocked: open.filter((t) => t.status === 'bloqueada' && !isOverdue(t, now)),
      openRisks: risks.filter((r) => r.status !== 'cerrado').sort((a, b) => riskScore(b) - riskScore(a)),
      decisions: Object.values(e.decision).filter((x) => inSub(x.subdivisionId)).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.createdAt - a.createdAt),
      load: workload(tasks, e.person, now),
      suggestion: suggestHealth({ tasks, milestones, risks, budget: money.amount, spent: money.spent, today: now }),
      bySub: subs.filter((s) => !isGeneral(s) && inSub(s.id)).map((s) => ({ s, p: progress(tasks.filter((t) => t.subdivisionId === s.id)) })).filter((x) => x.p.total),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e, subdivisionId, subs, now]);

  const elapsed = elapsedPct(info?.start ?? null, info?.end ?? null, now);
  const nextMilestone = d.milestones.find((m) => !m.done);
  const highRisks = d.openRisks.filter((r) => riskScore(r) >= 6).length;
  // Se guarda en la ficha propia (la del proyecto o la de la subdivisión filtrada), sin lo heredado.
  const saveInfo = (c: Partial<ProjectInfo>) => upsert('projectInfo', { ...blankInfo(ownId), ...e.projectInfo[ownId], ...c, updatedAt: Date.now() });
  const shownHealth = info?.health ?? null;
  const spentPct = d.money.amount ? Math.round((d.money.spent / d.money.amount) * 100) : 0;
  const maxLoad = Math.max(1, ...d.load.map((l) => l.open));
  const attention = d.overdue.length + d.blocked.length;
  const daysLeft = info?.end ? diffDays(now, info.end) : null;

  return (
    <div className="view dashboard-view">
      <div className="view-head">
        <h1>Resumen</h1>
        <span className="muted">{[info?.client, info?.manager && `Responsable: ${info.manager}`].filter(Boolean).join(' · ') || name}</span>
        <div className="view-tools">
          <button className="btn" onClick={() => setInfoOpen(true)}><Icon name="docs" size={14} /> {subName ? `Ficha de ${subName}` : 'Ficha del proyecto'}</button>
          <button className="btn primary" onClick={openReport} data-action="report"><Icon name="report" size={14} /> Informe de estado</button>
        </div>
      </div>

      <div className="dash">
        <section className="dash-health card">
          <div className="card-head dash-health-top">
            <h2>{subName ? `Estado · ${subName}` : "Estado"}</h2>
            <div className="health-pick" role="radiogroup" aria-label="Estado del proyecto">
              {HEALTHS.map((h) => (
                <button key={h} role="radio" aria-checked={shownHealth === h} className={`health-opt ${h}${shownHealth === h ? ' on' : ''}`}
                  title={HEALTH[h].hint} onClick={() => saveInfo({ health: shownHealth === h ? null : h })}>
                  <span className={`health-dot ${h}`} />{HEALTH[h].label}
                </button>
              ))}
            </div>
          </div>
          <input className="health-note" placeholder="Una frase sobre cómo va (sale en el informe)" defaultValue={info?.healthNote ?? ''} key={info?.healthNote ?? ''}
            onBlur={(ev) => { if (ev.target.value !== (info?.healthNote ?? '')) saveInfo({ healthNote: ev.target.value.trim() }); }} />
          <p className={`health-suggest ${d.suggestion.health}`}>
            <span className={`health-dot ${d.suggestion.health}`} />
            <span>Según los datos: <strong>{HEALTH[d.suggestion.health].label}</strong>. {d.suggestion.reasons.join(' · ')}{d.suggestion.reasons.at(-1)?.endsWith('.') ? '' : '.'}</span>
          </p>
        </section>

        <section className="dash-progress card">
          <div className="card-head"><h2>Avance</h2></div>
          <div className="big-num">{d.progress.pct}<small>%</small></div>
          <Meter label="Trabajo completado" pct={d.progress.pct} detail={`${d.progress.done} de ${d.progress.total} tareas`} />
          {elapsed !== null
            ? <Meter label="Plazo transcurrido" pct={elapsed} detail={daysLeft !== null ? (daysLeft >= 0 ? `quedan ${daysLeft} días` : `${-daysLeft} días pasado el fin`) : ''} muted />
            : <button className="link small" onClick={() => setInfoOpen(true)}>Pon inicio y fin del proyecto para compararlo con el plazo</button>}
        </section>

        <div className="dash-tiles">
          <Tile label="Vencidas" value={d.overdue.length} tone={d.overdue.length ? 'bad' : undefined} onClick={() => { setFilters({ hideDone: true }); setView('tasks'); }} />
          <Tile label="Bloqueadas" value={d.tasks.filter((t) => t.status === 'bloqueada').length} tone={d.blocked.length ? 'warn' : undefined}
            onClick={() => { setFilters({ status: 'bloqueada' }); setView('tasks'); }} />
          <Tile label="Riesgos abiertos" value={d.openRisks.filter((r) => r.type === 'riesgo').length} hint={highRisks ? `${highRisks} altos` : undefined} tone={highRisks ? 'warn' : undefined} onClick={() => setView('log')} />
          <Tile label="Incidencias" value={d.openRisks.filter((r) => r.type === 'incidencia').length} onClick={() => setView('log')} />
          <Tile label="Presupuesto gastado" value={d.hasOrders ? `${spentPct} %` : '—'} hint={d.hasOrders ? `${fmtEur(d.money.spent)} de ${fmtEur(d.money.amount)}` : 'Sin pedidos'}
            tone={d.money.spent > d.money.amount && d.hasOrders ? 'bad' : spentPct > 90 ? 'warn' : undefined} onClick={() => setView('expenses')} />
          <Tile label="Próximo hito" value={nextMilestone ? fmtShort(nextMilestone.date) : '—'} hint={nextMilestone?.name ?? 'Sin hitos'}
            tone={nextMilestone && nextMilestone.date < now ? 'bad' : undefined} onClick={() => setView('plan')} />
        </div>

        <Card title="Requiere atención" count={attention} empty="Nada vencido ni bloqueado.">
          {[...d.overdue, ...d.blocked].slice(0, 8).map((t) => (
            <button key={t.id} className="dash-row" onClick={() => editTask(t.id)}>
              <span className={`st-dot ${t.status}`} />
              <span className="grow">{t.name}</span>
              <span className="muted">{assignees(t).map((id) => personLabel(e.person[id])).join(', ')}</span>
              <span className={isOverdue(t, now) ? 'late' : 'muted'}>{isOverdue(t, now) ? `vencida ${fmtShort(t.due!)}` : 'bloqueada'}</span>
            </button>
          ))}
          {attention > 8 && <button className="link small dash-more" onClick={() => { setFilters({ hideDone: true }); setView('tasks'); }}>Ver las {attention}</button>}
        </Card>

        <Card title="Hitos" count={d.milestones.filter((m) => !m.done).length} empty="Sin hitos. Añádelos para fijar las fechas clave."
          action={() => editRecord({ kind: 'milestone' })}>
          {d.milestones.filter((m) => !m.done).slice(0, 6).map((m) => {
            const slip = slipDays(m);
            const late = m.date < now;
            return (
              <button key={m.id} className="dash-row" onClick={() => editRecord({ kind: 'milestone', id: m.id })}>
                <span className={`diamond${late ? ' late' : ''}`} />
                <span className="grow">{m.name}</span>
                {slip > 0 && <span className="tag warn" title={`Comprometido para el ${fmtShort(m.baseline!)}`}>+{slip} d</span>}
                <span className={late ? 'late' : 'muted'}>{fmtShort(m.date)}</span>
              </button>
            );
          })}
        </Card>

        <Card title="Carga del equipo" count={d.load.length} empty="Nadie tiene tareas abiertas.">
          {d.load.slice(0, 8).map((l) => {
            const p = e.person[l.personId]!;
            return (
              <button key={l.personId} className="dash-row load-row" onClick={() => { setFilters({ personId: l.personId }); setView('calendar'); }}
                title="Ver su calendario">
                <span className="swatch round" style={{ background: p.color }} />
                <span className="load-name">{personLabel(p)}</span>
                <span className="load-bar"><span style={{ width: `${(l.open / maxLoad) * 100}%` }} /></span>
                <span className="muted load-n">{l.open} abiertas · {l.week} esta semana</span>
                {l.overdue > 0 && <span className="late load-late">{l.overdue} {l.overdue === 1 ? 'vencida' : 'vencidas'}</span>}
              </button>
            );
          })}
        </Card>

        <Card title="Avance por subdivisión" count={d.bySub.length} empty="Las subdivisiones sin tareas no salen aquí.">
          {d.bySub.map(({ s, p }) => (
            <button key={s.id} className="dash-row load-row" onClick={() => setFilters({ subdivisionId: s.id })} title="Filtrar por esta subdivisión">
              <span className="swatch" style={{ background: s.color }} />
              <span className="load-name">{s.name}{(() => { const h = e.projectInfo[`sub:${s.id}`]?.health; return h ? <span className={`health-dot ${h}`} title={`Estado: ${HEALTH[h].label}`} style={{ marginLeft: 6 }} /> : null; })()}</span>
              <span className="load-bar done"><span style={{ width: `${p.pct}%` }} /></span>
              <span className="muted load-n">{p.pct} % · {p.done}/{p.total}</span>
            </button>
          ))}
        </Card>

        <Card title="Riesgos e incidencias" count={d.openRisks.length} empty="Sin riesgos abiertos." action={() => editRecord({ kind: 'risk' })}>
          {d.openRisks.slice(0, 6).map((r) => {
            const level = scoreLevel(riskScore(r));
            return (
              <button key={r.id} className="dash-row" onClick={() => editRecord({ kind: 'risk', id: r.id })}>
                <span className={`score ${level}`}>{riskScore(r)}</span>
                <span className="grow">{r.title}</span>
                <span className="muted">{RISK_TYPE[r.type]}{r.ownerId ? ` · ${personLabel(e.person[r.ownerId])}` : ''}</span>
              </button>
            );
          })}
        </Card>

        <Card title="Decisiones recientes" count={d.decisions.length} empty="Apunta aquí lo que se acuerda con cliente o dirección." action={() => editRecord({ kind: 'decision' })}>
          {d.decisions.slice(0, 6).map((x) => (
            <button key={x.id} className="dash-row" onClick={() => editRecord({ kind: 'decision', id: x.id })}>
              <span className="grow">{x.title}</span>
              <span className="muted">{[x.decidedBy, x.date && fmtShort(x.date)].filter(Boolean).join(' · ')}</span>
            </button>
          ))}
        </Card>
      </div>
      {infoOpen && <ProjectInfoDialog subdivisionId={subdivisionId} onClose={() => setInfoOpen(false)} />}
    </div>
  );
}

function Meter({ label, pct, detail, muted }: { label: string; pct: number; detail: string; muted?: boolean }) {
  return (
    <div className="meter">
      <div className="meter-head"><span>{label}</span><span className="muted">{pct} %{detail ? ` · ${detail}` : ''}</span></div>
      <div className={`meter-bar${muted ? ' muted-bar' : ''}`}><span style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

function Tile({ label, value, hint, tone, onClick }: { label: string; value: number | string; hint?: string; tone?: 'bad' | 'warn'; onClick?: () => void }) {
  return (
    <button className={`tile${tone ? ` ${tone}` : ''}`} onClick={onClick}>
      <span className="muted">{label}</span>
      <strong>{value}</strong>
      {hint && <span className="muted tile-hint">{hint}</span>}
    </button>
  );
}

function Card({ title, count, empty, action, children }: { title: string; count: number; empty: string; action?: () => void; children: React.ReactNode }) {
  return (
    <section className="card dash-card">
      <div className="card-head">
        <h2>{title}</h2>
        {count > 0 && <span className="muted">{count}</span>}
        {action && <button className="icon-btn" onClick={action} title="Añadir" aria-label={`Añadir en ${title}`}>+</button>}
      </div>
      {count ? children : <p className="muted small card-empty">{empty}</p>}
    </section>
  );
}
