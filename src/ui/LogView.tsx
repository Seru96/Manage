import { useMemo, useState } from 'react';
import { fmtShort, today } from '../core/dates';
import { LEVEL, RISK_STATUS, riskScore, scoreLevel, type Level, type Risk, type RiskStatus } from '../core/model';
import { patch, useProject } from '../store/project';
import { inSubdivision, personLabel } from '../store/selectors';
import { editRecord, useView } from '../store/view';
import { Icon } from './icons';

type Tab = 'riesgo' | 'incidencia' | 'decision';
const TABS: { id: Tab; label: string }[] = [
  { id: 'riesgo', label: 'Riesgos' },
  { id: 'incidencia', label: 'Incidencias' },
  { id: 'decision', label: 'Decisiones' },
];
const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/**
 * Registro del proyecto: riesgos (lo que puede pasar, con probabilidad × impacto y su matriz),
 * incidencias (lo que ya ha pasado) y decisiones (qué se acordó, quién y cuándo).
 */
export function LogView() {
  const risks = useProject((s) => s.entities.risk);
  const decisions = useProject((s) => s.entities.decision);
  const people = useProject((s) => s.entities.person);
  const subsMap = useProject((s) => s.entities.subdivision);
  const { subdivisionId, q } = useView((s) => s.filters);
  const [tab, setTab] = useState<Tab>('riesgo');
  const [showClosed, setShowClosed] = useState(false);
  const [cell, setCell] = useState<[Level, Level] | null>(null);
  const now = today();
  const qq = norm(q.trim());

  const all = useMemo(() => Object.values(risks).filter((r) => inSubdivision(r.subdivisionId, subdivisionId, subsMap)
    && (!qq || norm([r.title, r.description, r.response].join(' ')).includes(qq))), [risks, subdivisionId, subsMap, qq]);
  const ofType = (t: Tab) => all.filter((r) => r.type === t);
  const count = (t: Tab) => (t === 'decision' ? decisionList.length : ofType(t).filter((r) => r.status !== 'cerrado').length);

  const decisionList = useMemo(() => Object.values(decisions).filter((d) => inSubdivision(d.subdivisionId, subdivisionId, subsMap)
    && (!qq || norm([d.title, d.description, d.decidedBy].join(' ')).includes(qq)))
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.createdAt - a.createdAt), [decisions, subdivisionId, subsMap, qq]);

  const riskRows = tab === 'decision' ? [] : ofType(tab)
    .filter((r) => (showClosed || r.status !== 'cerrado') && (!cell || (r.probability === cell[0] && r.impact === cell[1])))
    .sort((a, b) => Number(a.status === 'cerrado') - Number(b.status === 'cerrado') || riskScore(b) - riskScore(a) || (a.due ?? '9').localeCompare(b.due ?? '9'));
  const closedCount = tab === 'decision' ? 0 : ofType(tab).filter((r) => r.status === 'cerrado').length;

  return (
    <div className="view log-view">
      <div className="view-head">
        <h1>Riesgos y decisiones</h1>
        <div className="view-tools">
          {tab !== 'decision' && closedCount > 0 && (
            <label className="tb-check"><input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Ver cerrados ({closedCount})</label>
          )}
          <button className="btn primary" onClick={() => editRecord(tab === 'decision' ? { kind: 'decision' } : { kind: 'risk', draft: { type: tab } })}>
            <Icon name="plus" size={14} /> {tab === 'riesgo' ? 'Nuevo riesgo' : tab === 'incidencia' ? 'Nueva incidencia' : 'Nueva decisión'}
          </button>
        </div>
      </div>

      <div className="tabs-row">
        {TABS.map((t) => (
          <button key={t.id} className={`chip${tab === t.id ? ' on' : ''}`} onClick={() => { setTab(t.id); setCell(null); }}>
            {t.label}{count(t.id) > 0 && <span className="muted">{count(t.id)}</span>}
          </button>
        ))}
      </div>

      {tab === 'riesgo' && <Matrix risks={ofType('riesgo').filter((r) => r.status !== 'cerrado')} cell={cell} onCell={setCell} />}

      <div className="log-table">
        {tab !== 'decision' ? (
          <>
            <div className="log-row head" aria-hidden>
              <span>Exp.</span><span>{tab === 'riesgo' ? 'Riesgo' : 'Incidencia'}</span><span>{tab === 'riesgo' ? 'Plan de respuesta' : 'Cómo se resuelve'}</span><span>Responsable</span><span>Revisar</span><span>Estado</span>
            </div>
            {riskRows.map((r) => <RiskRow key={r.id} r={r} owner={personLabel(people[r.ownerId ?? ''])} hasOwner={!!people[r.ownerId ?? '']} sub={subsMap[r.subdivisionId ?? '']?.name} now={now} />)}
            {!riskRows.length && (
              <p className="muted log-empty">
                {cell ? 'Nada en esa casilla. ' : ''}
                {tab === 'riesgo' ? 'Apunta lo que puede torcer el proyecto: suministros, accesos, permisos, personal…' : 'Apunta lo que ya ha pasado y hay que resolver.'}
              </p>
            )}
          </>
        ) : (
          <>
            <div className="log-row dec head" aria-hidden><span>Fecha</span><span>Decisión</span><span>Contexto</span><span>Quién</span></div>
            {decisionList.map((d) => (
              <button key={d.id} className="log-row dec" onClick={() => editRecord({ kind: 'decision', id: d.id })}>
                <span className="muted">{d.date ? fmtShort(d.date) : '—'}</span>
                <span className="log-title"><strong>{d.title}</strong>{subsMap[d.subdivisionId ?? ''] && <span className="muted small">{subsMap[d.subdivisionId!]!.name}</span>}</span>
                <span className="muted clip">{d.description}</span>
                <span className="clip">{d.decidedBy}</span>
              </button>
            ))}
            {!decisionList.length && <p className="muted log-empty">Apunta lo que se acuerda con el cliente o la dirección, para no volver a discutirlo.</p>}
          </>
        )}
      </div>
    </div>
  );
}

function RiskRow({ r, owner, hasOwner, sub, now }: { r: Risk; owner: string; hasOwner: boolean; sub?: string; now: string }) {
  const score = riskScore(r);
  const late = r.due && r.due < now && r.status !== 'cerrado';
  return (
    <div className={`log-row${r.status === 'cerrado' ? ' closed' : ''}`} role="button" tabIndex={0} data-risk={r.id}
      onClick={() => editRecord({ kind: 'risk', id: r.id })} onKeyDown={(e) => { if (e.key === 'Enter') editRecord({ kind: 'risk', id: r.id }); }}>
      <span className={`score ${scoreLevel(score)}`} title={`Probabilidad ${LEVEL[r.probability].toLowerCase()} × impacto ${LEVEL[r.impact].toLowerCase()}`}>{score}</span>
      <span className="log-title"><strong>{r.title}</strong>{sub && <span className="muted small">{sub}</span>}</span>
      <span className="muted clip">{r.response || '—'}</span>
      <span className="clip">{hasOwner ? owner : <span className="muted">—</span>}</span>
      <span className={late ? 'late' : 'muted'}>{r.due ? fmtShort(r.due) : '—'}</span>
      <span onClick={(e) => e.stopPropagation()}>
        <select className="status" value={r.status} aria-label="Estado" onChange={(e) => patch('risk', r.id, { status: e.target.value as RiskStatus })}>
          {(Object.keys(RISK_STATUS) as RiskStatus[]).map((k) => <option key={k} value={k}>{RISK_STATUS[k]}</option>)}
        </select>
      </span>
    </div>
  );
}

/** Matriz 3 × 3 de probabilidad e impacto con los riesgos abiertos. Clic en una casilla filtra. */
function Matrix({ risks, cell, onCell }: { risks: Risk[]; cell: [Level, Level] | null; onCell: (c: [Level, Level] | null) => void }) {
  const levels: Level[] = [3, 2, 1];
  return (
    <div className="matrix-wrap">
      <div className="matrix" role="grid" aria-label="Matriz de probabilidad e impacto">
        <span className="matrix-axis y">Probabilidad</span>
        {levels.map((p) => (
          <div key={p} className="matrix-row" role="row">
            <span className="matrix-label">{LEVEL[p]}</span>
            {([1, 2, 3] as Level[]).map((i) => {
              const n = risks.filter((r) => r.probability === p && r.impact === i).length;
              const on = cell?.[0] === p && cell?.[1] === i;
              return (
                <button key={i} role="gridcell" className={`matrix-cell ${scoreLevel(p * i)}${on ? ' on' : ''}${n ? '' : ' empty'}`}
                  onClick={() => onCell(on ? null : [p, i])} title={`Probabilidad ${LEVEL[p].toLowerCase()}, impacto ${LEVEL[i].toLowerCase()}`}>
                  {n || ''}
                </button>
              );
            })}
          </div>
        ))}
        <div className="matrix-row foot"><span className="matrix-label" />{([1, 2, 3] as Level[]).map((i) => <span key={i} className="matrix-label x">{LEVEL[i]}</span>)}</div>
        <span className="matrix-axis x">Impacto</span>
      </div>
      <p className="muted small matrix-help">
        La exposición es probabilidad × impacto: <span className="score alta">6-9</span> alta, <span className="score media">3-4</span> media,{' '}
        <span className="score baja">1-2</span> baja. Los altos cuentan en el estado del proyecto.
      </p>
    </div>
  );
}
