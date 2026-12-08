import { useEffect, useMemo } from 'react';
import { fmtShort, today } from '../core/dates';
import { fmtEur } from '../core/money';
import { HEALTH } from '../core/model';
import { buildReport, reportText, type ReportLine } from '../core/report';
import { backend } from '../platform/backend';
import { useProject } from '../store/project';
import { closeReport, toast, useView } from '../store/view';
import { Icon } from './icons';

/**
 * Informe de estado del proyecto (o de la subdivisión filtrada), listo para imprimir o
 * guardar en PDF, o para copiarlo en texto y pegarlo en un correo o en Teams.
 */
export function ReportDialog() {
  const open = useView((s) => s.reportOpen);
  const entities = useProject((s) => s.entities);
  const name = useProject((s) => s.name);
  const subdivisionId = useView((s) => s.filters.subdivisionId);
  const r = useMemo(() => (open ? buildReport(name, entities, today(), subdivisionId) : null), [open, name, entities, subdivisionId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeReport(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  if (!r) return null;

  const sub = subdivisionId ? entities.subdivision[subdivisionId]?.name : null;
  const health = r.health ?? r.suggestion.health;
  const copy = async () => {
    try { await navigator.clipboard.writeText(reportText(r)); toast('Informe copiado: pégalo en un correo o en Teams'); } catch (e) { toast(`No se pudo copiar: ${e}`); }
  };

  return (
    <div className="modal-backdrop report-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) closeReport(); }}>
      <div className="report-dialog" role="dialog" aria-label="Informe de estado">
        <div className="report-bar">
          <strong>Informe de estado</strong>
          <span className="muted">{sub ? `Solo ${sub} (quita el filtro de subdivisión para todo el proyecto)` : 'Todo el proyecto'}</span>
          <span style={{ flex: 1 }} />
          <button className="btn" onClick={() => void copy()}><Icon name="copy" size={14} /> Copiar texto</button>
          <button className="btn" onClick={() => void backend.print()}><Icon name="report" size={14} /> Imprimir o PDF</button>
          <button className="btn primary" onClick={closeReport}>Cerrar</button>
        </div>
        <article className="report-sheet">
          <header className="report-head">
            <div>
              <p className="report-kicker">Informe de estado · {fmtShort(r.date)}</p>
              <h1>{r.name}{sub ? ` · ${sub}` : ''}</h1>
              <p className="muted">{[r.info?.client && `Cliente: ${r.info.client}`, r.info?.manager && `Responsable: ${r.info.manager}`].filter(Boolean).join(' · ')}</p>
            </div>
            <div className={`report-health ${health}`}>
              <span className={`health-dot ${health}`} />{HEALTH[health].label}{r.health ? '' : <small> (sugerido)</small>}
            </div>
          </header>
          {(r.info?.healthNote || r.info?.objective) && (
            <p className="report-note">{r.info?.healthNote || r.info?.objective}</p>
          )}
          <div className="report-kpis">
            <Kpi label="Avance" value={`${r.progressPct} %`} hint={`${r.done} de ${r.total} tareas`} />
            <Kpi label="Plazo transcurrido" value={r.elapsed !== null ? `${r.elapsed} %` : '—'} hint={r.info?.end ? `fin ${fmtShort(r.info.end)}` : 'sin fechas'} />
            <Kpi label="Presupuesto" value={r.budget ? `${r.budget.amount ? Math.round((r.budget.spent / r.budget.amount) * 100) : 0} %` : '—'}
              hint={r.budget ? `${fmtEur(r.budget.spent)} de ${fmtEur(r.budget.amount)}` : 'sin pedidos'} />
            <Kpi label="Problemas" value={String(r.issues.length)} hint={`${r.risks.length} riesgos abiertos`} />
          </div>
          <div className="report-cols">
            <Section title="Hecho en la última semana" lines={r.completed} empty="Nada cerrado esta semana." />
            <Section title="Próximas dos semanas" lines={r.next} empty="Nada con fecha." />
            <Section title="Hitos" lines={r.milestones} empty="Sin hitos." />
            <Section title="Problemas y bloqueos" lines={r.issues} empty="Ninguno." />
            <Section title="Riesgos abiertos" lines={r.risks} empty="Ninguno." />
            <Section title="Decisiones recientes" lines={r.decisions} empty="Ninguna en las dos últimas semanas." />
          </div>
        </article>
      </div>
    </div>
  );
}

function Kpi({ label, value, hint }: { label: string; value: string; hint: string }) {
  return <div className="report-kpi"><span>{label}</span><strong>{value}</strong><small>{hint}</small></div>;
}

function Section({ title, lines, empty }: { title: string; lines: ReportLine[]; empty: string }) {
  return (
    <section className="report-section">
      <h2>{title}</h2>
      {lines.length ? (
        <ul>{lines.map((l, i) => <li key={i} className={l.tone ?? ''}><span>{l.text}</span>{l.meta && <small>{l.meta}</small>}</li>)}</ul>
      ) : <p className="muted">{empty}</p>}
    </section>
  );
}
