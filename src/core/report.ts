/**
 * Informe de estado: lo que un responsable manda cada semana a cliente o dirección. Se arma
 * a partir de los datos del proyecto; la vista lo enseña para imprimir (o guardar en PDF) y
 * `reportText` lo da en texto para pegarlo en un correo o en Teams.
 */
import { closureLabel, closureVisible } from './closures';
import { addDays, fmtShort } from './dates';
import { elapsedPct, isOverdue, progress, slipDays, suggestHealth, type HealthSuggestion } from './health';
import { fmtEur, orderTotals, sumTotals } from './money';
import {
  assignees, CLOSURE_TYPE, HEALTH, isGeneral, PROJECT_INFO_ID, RISK_TYPE, riskScore, scoreLevel, LEVEL,
  type DateStr, type Entities, type Health, type ProjectInfo,
} from './model';

export interface ReportLine { text: string; meta?: string; tone?: 'bad' | 'warn' | 'ok' }

export interface Report {
  name: string;
  date: DateStr;
  info: ProjectInfo | null;
  health: Health | null;
  suggestion: HealthSuggestion;
  progressPct: number;
  done: number;
  total: number;
  elapsed: number | null;
  budget: { amount: number; spent: number; invoiced: number } | null;
  /** Lo completado en los últimos 7 días. */
  completed: ReportLine[];
  /** Lo que toca en los próximos 14 días (tareas e hitos). */
  next: ReportLine[];
  milestones: ReportLine[];
  issues: ReportLine[];
  risks: ReportLine[];
  decisions: ReportLine[];
}

export function buildReport(name: string, e: Entities, today: DateStr, subdivisionId: string | null = null): Report {
  const inSub = (id: string | null) => !subdivisionId || id === subdivisionId || isGeneral(e.subdivision[subdivisionId]);
  const tasks = Object.values(e.task).filter((t) => inSub(t.subdivisionId));
  const milestones = Object.values(e.milestone).filter((m) => inSub(m.subdivisionId)).sort((a, b) => a.date.localeCompare(b.date));
  const risks = Object.values(e.risk).filter((r) => inSub(r.subdivisionId));
  const orders = Object.values(e.order).filter((o) => inSub(o.subdivisionId));
  const totals = sumTotals(orders.map((o) => orderTotals(o, Object.values(e.expense).filter((x) => x.orderId === o.id))));
  const info = e.projectInfo[PROJECT_INFO_ID] ?? null;
  const p = progress(tasks);
  const who = (ids: string[]) => ids.map((id) => e.person[id]?.name).filter(Boolean).join(', ');
  const sub = (id: string | null) => e.subdivision[id ?? '']?.name ?? '';
  const meta = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' · ');
  const weekAgo = addDays(today, -7), in14 = addDays(today, 14);

  const completed = tasks.filter((t) => t.status === 'hecha' && (t.due ?? '') >= weekAgo && (t.due ?? '') <= today)
    .map((t) => ({ text: t.name, meta: meta(sub(t.subdivisionId), who(assignees(t))) }));
  const next = [
    ...tasks.filter((t) => t.status !== 'hecha' && t.due && t.due >= today && t.due <= in14)
      .map((t) => ({ d: t.due!, line: { text: t.name, meta: meta(fmtShort(t.due!), sub(t.subdivisionId), who(assignees(t))) } as ReportLine })),
    ...milestones.filter((m) => !m.done && m.date >= today && m.date <= in14)
      .map((m) => ({ d: m.date, line: { text: `Hito: ${m.name}`, meta: meta(fmtShort(m.date), sub(m.subdivisionId)) } as ReportLine })),
    ...Object.values(e.closure).filter((c) => closureVisible(c, subdivisionId, e.subdivision) && c.to >= today && c.from <= in14)
      .map((c) => ({ d: c.from, line: { text: `No laborable: ${closureLabel(c)}`,
        meta: meta(c.from === c.to ? fmtShort(c.from) : `${fmtShort(c.from)} – ${fmtShort(c.to)}`, CLOSURE_TYPE[c.type].toLowerCase(), sub(c.subdivisionId)) } as ReportLine })),
  ].sort((a, b) => a.d.localeCompare(b.d)).map((x) => x.line);

  const milestoneLines = milestones.map((m): ReportLine => {
    const slip = slipDays(m);
    const late = !m.done && m.date < today;
    return {
      text: m.name,
      meta: meta(fmtShort(m.date), m.done ? 'cumplido' : late ? 'vencido' : slip > 0 ? `+${slip} días sobre lo comprometido` : slip < 0 ? `${slip} días (adelantado)` : 'en fecha'),
      tone: m.done ? 'ok' : late ? 'bad' : slip > 0 ? 'warn' : undefined,
    };
  });

  const issues = [
    ...tasks.filter((t) => isOverdue(t, today)).map((t): ReportLine => ({ text: t.name, meta: meta(`vencida el ${fmtShort(t.due!)}`, sub(t.subdivisionId), who(assignees(t))), tone: 'bad' })),
    ...tasks.filter((t) => t.status === 'bloqueada' && !isOverdue(t, today)).map((t): ReportLine => ({ text: t.name, meta: meta('bloqueada', sub(t.subdivisionId), who(assignees(t))), tone: 'warn' })),
    ...risks.filter((r) => r.type === 'incidencia' && r.status !== 'cerrado').map((r): ReportLine => ({ text: r.title, meta: meta('incidencia', e.person[r.ownerId ?? '']?.name, r.response), tone: 'warn' })),
  ];
  const riskLines = risks.filter((r) => r.type === 'riesgo' && r.status !== 'cerrado').sort((a, b) => riskScore(b) - riskScore(a))
    .map((r): ReportLine => {
      const level = scoreLevel(riskScore(r));
      return { text: r.title, meta: meta(`${RISK_TYPE[r.type]} ${level} (prob. ${LEVEL[r.probability].toLowerCase()}, impacto ${LEVEL[r.impact].toLowerCase()})`, e.person[r.ownerId ?? '']?.name, r.response), tone: level === 'alta' ? 'bad' : level === 'media' ? 'warn' : undefined };
    });
  const decisions = Object.values(e.decision).filter((d) => inSub(d.subdivisionId) && (d.date ?? '') >= addDays(today, -14))
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
    .map((d) => ({ text: d.title, meta: meta(d.date && fmtShort(d.date), d.decidedBy) }));

  return {
    name, date: today, info, health: info?.health ?? null,
    suggestion: suggestHealth({ tasks, milestones, risks, budget: totals.amount, spent: totals.spent, today }),
    progressPct: p.pct, done: p.done, total: p.total,
    elapsed: elapsedPct(info?.start ?? null, info?.end ?? null, today),
    budget: orders.length ? { amount: totals.amount, spent: totals.spent, invoiced: totals.invoiced } : null,
    completed, next, milestones: milestoneLines, issues, risks: riskLines, decisions,
  };
}

/** Informe en texto plano, para pegar en un correo o en Teams. */
export function reportText(r: Report): string {
  const out: string[] = [];
  const health = r.health ?? r.suggestion.health;
  out.push(`INFORME DE ESTADO · ${r.name}`, `Fecha: ${fmtShort(r.date)}`);
  if (r.info?.client) out.push(`Cliente: ${r.info.client}`);
  if (r.info?.manager) out.push(`Responsable: ${r.info.manager}`);
  out.push('', `Estado: ${HEALTH[health].label}${r.health ? '' : ' (sugerido)'}`);
  if (r.info?.healthNote) out.push(r.info.healthNote);
  out.push(`Avance: ${r.progressPct} % (${r.done} de ${r.total} tareas)${r.elapsed !== null ? ` · plazo transcurrido: ${r.elapsed} %` : ''}`);
  if (r.budget) out.push(`Presupuesto: ${fmtEur(r.budget.spent)} gastado de ${fmtEur(r.budget.amount)} (${r.budget.amount ? Math.round((r.budget.spent / r.budget.amount) * 100) : 0} %)`);
  const section = (title: string, lines: ReportLine[], empty: string) => {
    out.push('', title.toUpperCase());
    if (!lines.length) out.push(`  ${empty}`);
    for (const l of lines) out.push(`  • ${l.text}${l.meta ? ` (${l.meta})` : ''}`);
  };
  section('Hecho en la última semana', r.completed, 'Nada cerrado esta semana.');
  section('Próximas dos semanas', r.next, 'Nada con fecha.');
  section('Hitos', r.milestones, 'Sin hitos.');
  section('Problemas y bloqueos', r.issues, 'Ninguno.');
  section('Riesgos abiertos', r.risks, 'Ninguno.');
  section('Decisiones recientes', r.decisions, 'Ninguna en las dos últimas semanas.');
  return out.join('\n');
}
