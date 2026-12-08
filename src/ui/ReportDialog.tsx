import { useEffect, useMemo } from 'react';
import { diffDays, parseDate, today } from '../core/dates';
import { fmtEur } from '../core/money';
import { HEALTH, isGeneral, PROJECT_INFO_ID, type Entities } from '../core/model';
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
            <h1>Informe de estado — {r.name}{sub ? ` · ${sub}` : ''}</h1>
            <span className="report-meta">{fmtLong(r.date)}{r.info?.manager ? ` · ${r.info.manager}` : ''}</span>
          </header>
          <p className="report-sub">
            {[r.info?.client && `Cliente: ${r.info.client}`, r.info?.start && r.info?.end && `Plazo: ${fmtLong(r.info.start)} – ${fmtLong(r.info.end)}`, sub ? `Subdivisión: ${sub}` : 'Todo el proyecto'].filter(Boolean).join(' · ')}
          </p>
          <table className="report-kpis">
            <thead><tr><th>Estado</th><th>Avance</th><th>Plazo transcurrido</th><th>Presupuesto gastado</th><th>Problemas</th><th>Riesgos abiertos</th></tr></thead>
            <tbody><tr>
              <td><span className="report-health"><span className={`health-dot ${health}`} />{HEALTH[health].label}</span>{!r.health && <small>sugerido</small>}</td>
              <td><strong>{r.progressPct} %</strong><small>{r.done} de {r.total} tareas</small></td>
              <td><strong>{r.elapsed !== null ? `${r.elapsed} %` : '—'}</strong><small>{r.info?.end ? `fin ${fmtLong(r.info.end)}` : 'sin fechas'}</small></td>
              <td><strong>{r.budget ? `${r.budget.amount ? Math.round((r.budget.spent / r.budget.amount) * 100) : 0} %` : '—'}</strong><small>{r.budget ? `${fmtEur(r.budget.spent)} de ${fmtEur(r.budget.amount)}` : 'sin pedidos'}</small></td>
              <td><strong>{r.issues.length}</strong><small>vencidas, bloqueadas e incidencias</small></td>
              <td><strong>{r.risks.length}</strong><small>{r.risks.filter((l) => l.tone === 'bad').length} de exposición alta</small></td>
            </tr></tbody>
          </table>
          {(r.info?.healthNote || r.info?.objective) && <p className="report-note">{r.info?.healthNote || r.info?.objective}</p>}
          <MilestoneStrip entities={entities} subdivisionId={subdivisionId} today={r.date} />
          <div className="report-cols">
            <Section title="Hecho en la última semana" lines={r.completed} empty="Nada cerrado esta semana." />
            <Section title="Próximas dos semanas" lines={r.next} empty="Nada con fecha." />
            <Section title="Problemas y bloqueos" lines={r.issues} empty="Ninguno." />
            <Section title="Riesgos abiertos" lines={r.risks} empty="Ninguno." />
            <Section title="Hitos" lines={r.milestones} empty="Sin hitos." />
            <Section title="Decisiones recientes" lines={r.decisions} empty="Ninguna en las dos últimas semanas." />
          </div>
          <footer className="report-foot">
            <span><span className="mark bad" /> Vencido o alto</span><span><span className="mark warn" /> A vigilar</span><span><span className="mark ok" /> Cumplido</span>
            <span className="report-foot-right">Generado con Manage · {fmtLong(r.date)}</span>
          </footer>
        </article>
      </div>
    </div>
  );
}

const fmtLong = (d: string) => parseDate(d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }).replace('.', '');

/** Línea de tiempo de los hitos, del inicio al fin del proyecto, con la fecha de hoy. */
function MilestoneStrip({ entities, subdivisionId, today: now }: { entities: Entities; subdivisionId: string | null; today: string }) {
  const info = entities.projectInfo[PROJECT_INFO_ID];
  const ms = Object.values(entities.milestone)
    .filter((m) => !subdivisionId || !m.subdivisionId || m.subdivisionId === subdivisionId || isGeneral(entities.subdivision[subdivisionId]))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!ms.length) return null;
  const dates = [now, ...ms.map((m) => m.date), info?.start, info?.end].filter((d): d is string => !!d).sort();
  const from = dates[0]!, to = dates.at(-1)!;
  const total = Math.max(1, diffDays(from, to));
  const pos = (d: string) => `${(diffDays(from, d) / total) * 100}%`;
  return (
    <section className="report-strip">
      <h2>Hitos</h2>
      <div className="strip">
        <div className="strip-axis" />
        <div className="strip-today" style={{ left: pos(now) }}><span>Hoy</span></div>
        {ms.map((m, i) => (
          <div key={m.id} className={`strip-ms${m.done ? ' done' : ''}${!m.done && m.date < now ? ' late' : ''}${i % 2 ? ' low' : ''}`} style={{ left: pos(m.date) }}>
            <span className="diamond" />
            <span className="strip-label"><strong>M{i + 1}</strong> {m.name}<small>{fmtLong(m.date)}</small></span>
          </div>
        ))}
        <span className="strip-end l">{fmtLong(from)}</span><span className="strip-end r">{fmtLong(to)}</span>
      </div>
    </section>
  );
}

function Section({ title, lines, empty }: { title: string; lines: ReportLine[]; empty: string }) {
  return (
    <section className="report-section">
      <h2>{title}<span>{lines.length || ''}</span></h2>
      {lines.length ? (
        <table><tbody>{lines.map((l, i) => (
          <tr key={i}><td className="m">{l.tone && <span className={`mark ${l.tone}`} />}</td><td>{l.text}{l.meta && <small>{l.meta}</small>}</td></tr>
        ))}</tbody></table>
      ) : <p className="muted">{empty}</p>}
    </section>
  );
}
