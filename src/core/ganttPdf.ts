/**
 * Planificación en PDF, como el Gantt que se saca de Project pero con el estilo de Manage:
 * técnico y monocromo. A la izquierda los tiempos de cada fila (Id, nombre, duración, inicio,
 * fin, avance, desvío sobre la línea base y predecesoras) y a la derecha las barras sobre la
 * escala de meses. Las barras llevan la trama de su estado, las fases y grupos van en negro
 * con bandas grises, los hitos son rombos y el rojo queda para lo vencido o bloqueado.
 */
import { addDays, diffDays, parseDate } from './dates';
import type { DateStr } from './model';
import { fmtDays, type PlanRow } from './planRows';
import { fitText, PdfDoc, textWidth, type PdfPage } from './pdf/writer';

export type PaperSize = 'A3' | 'A4';
/** Tamaños apaisados, en puntos. */
const PAPER: Record<PaperSize, [number, number]> = { A3: [1190.55, 841.89], A4: [841.89, 595.28] };

export interface GanttPdfOptions {
  title: string;
  /** Debajo del título: subdivisión, filtros… */
  subtitle?: string;
  /** Pie: responsable o autor. */
  author?: string;
  paper: PaperSize;
  today: DateStr;
  /** Marcar en rojo lo vencido (por defecto sí). Lo bloqueado va en rojo siempre. */
  markLate?: boolean;
  /** Línea de hoy (por defecto sí). */
  showToday?: boolean;
}

const RED: [number, number, number] = [0.7, 0.15, 0.12];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const ddmmyy = (d: DateStr) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;
const ddmmyyyy = (d: DateStr) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

interface Column { key: string; label: string; w: number; align: 'left' | 'right' }

export function ganttPdf(rows0: PlanRow[], o: GanttPdfOptions): Uint8Array {
  const markLate = o.markLate ?? true;
  const rows = markLate ? rows0 : rows0.map((r) => ({ ...r, late: false }));
  const [W, H] = PAPER[o.paper];
  const big = o.paper === 'A3';
  const M = big ? 28 : 22; // margen
  const fs = big ? 7 : 5.6; // cuerpo de las filas
  const rowH = big ? 10.5 : 8.2;
  const headTop = M + (o.subtitle ? 30 : 22); // arriba de la cabecera de la tabla
  const headH = big ? 22 : 18;
  const legendH = big ? 22 : 18;
  const bodyTop = headTop + headH;
  const perPage = Math.max(1, Math.floor((H - M - legendH - bodyTop) / rowH));
  const pages = Math.max(1, Math.ceil(rows.length / perPage));

  const hasSlip = rows.some((r) => r.slip !== null);
  const hasDeps = rows.some((r) => r.deps);
  const k = big ? 1 : 0.78;
  const cols: Column[] = [
    { key: 'n', label: 'Id', w: 22 * k, align: 'left' },
    { key: 'name', label: 'Nombre de tarea', w: (big ? 250 : 190) * (hasDeps ? 1 : 1.15), align: 'left' },
    { key: 'days', label: 'Duración', w: 38 * k, align: 'right' },
    { key: 'start', label: 'Inicio', w: 42 * k, align: 'right' },
    { key: 'end', label: 'Fin', w: 42 * k, align: 'right' },
    { key: 'progress', label: '%', w: 26 * k, align: 'right' },
    ...(hasSlip ? [{ key: 'slip', label: 'Desv.', w: 30 * k, align: 'right' as const }] : []),
    ...(hasDeps ? [{ key: 'deps', label: 'Predecesoras', w: (big ? 70 : 52), align: 'left' as const }] : []),
  ];
  const tableW = cols.reduce((s, c) => s + c.w, 0);
  const tlX = M + tableW + (big ? 10 : 7);
  const tlW = W - M - tlX;

  // Escala: del primer al último día, ajustada a meses enteros (o semanas si es corto).
  const dates = rows.flatMap((r) => [r.start, r.end, r.baseline]).filter((d): d is DateStr => !!d).sort();
  const first = dates[0] ?? o.today, last = dates.at(-1) ?? o.today;
  const spanDays = diffDays(first, last);
  const unit: 'week' | 'month' | 'quarter' = spanDays <= 75 ? 'week' : spanDays <= 3 * 366 ? 'month' : 'quarter';
  const from = unit === 'week' ? addDays(first, -((parseDate(first).getDay() + 6) % 7)) : `${first.slice(0, 8)}01`;
  const lastMonth = parseDate(`${last.slice(0, 8)}01`);
  lastMonth.setMonth(lastMonth.getMonth() + 1);
  const toExcl = unit === 'week' ? addDays(last, 7 - ((parseDate(last).getDay() + 6) % 7)) : `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, '0')}-01`;
  const total = Math.max(1, diffDays(from, toExcl));
  const dayW = tlW / total;
  const x = (d: DateStr) => tlX + diffDays(from, d) * dayW;

  // Marcas de la escala: fila de arriba (año, o mes con semanas) y fila de abajo.
  type Tick = { at: DateStr; label: string; strong: boolean };
  const top: Tick[] = [], bottom: Tick[] = [];
  for (let d = from; d < toExcl; d = addDays(d, 1)) {
    const dt = parseDate(d);
    const firstDay = d === from;
    const newMonth = dt.getDate() === 1;
    if (unit === 'week') {
      if (firstDay || newMonth) top.push({ at: d, label: `${MONTHS[dt.getMonth()]} ${dt.getFullYear()}`, strong: true });
      if (dt.getDay() === 1) bottom.push({ at: d, label: String(dt.getDate()), strong: false });
    } else {
      if (firstDay || (newMonth && dt.getMonth() === 0)) top.push({ at: d, label: String(dt.getFullYear()), strong: true });
      if (unit === 'month' && newMonth) bottom.push({ at: d, label: MONTHS[dt.getMonth()]!, strong: dt.getMonth() === 0 });
      if (unit === 'quarter' && newMonth && dt.getMonth() % 3 === 0) bottom.push({ at: d, label: `T${dt.getMonth() / 3 + 1}`, strong: dt.getMonth() === 0 });
    }
  }
  const colW = bottom.length > 1 ? x(bottom[1]!.at) - x(bottom[0]!.at) : tlW;
  const label = (t: Tick) => (unit === 'month' && colW < fs * 2.2 ? t.label[0]!.toUpperCase() : t.label);

  const doc = new PdfDoc({ title: o.title, author: o.author });
  for (let p = 0; p < pages; p++) {
    const page = doc.addPage(W, H);
    const slice = rows.slice(p * perPage, (p + 1) * perPage);
    header(page, p, pages);
    tableHead(page);
    const bodyBottom = bodyTop + slice.length * rowH;
    // Bandas de fases y grupos debajo de la rejilla; el resto encima.
    slice.forEach((r, i) => { if (r.kind === 'phase' || r.kind === 'group') page.fill(r.kind === 'phase' ? 0.86 : 0.93).rect(M, bodyTop + i * rowH, W - 2 * M, rowH); });
    grid(page, bodyBottom);
    slice.forEach((r, i) => row(page, r, bodyTop + i * rowH));
    // Hoy, por encima de todo.
    if (o.showToday !== false && o.today >= from && o.today < toExcl) {
      const tx = x(o.today) + dayW / 2;
      page.save().stroke(0).lineWidth(0.6).dash([2, 1.5]).line(tx, headTop + headH, tx, bodyBottom).restore();
      page.fill(0).polygon([[tx - 2.5, headTop + headH - 3.5], [tx + 2.5, headTop + headH - 3.5], [tx, headTop + headH]]);
      page.text(`Hoy ${ddmmyy(o.today)}`, tx + 3, headTop + headH / 2 - 2.5, { size: fs - 1, bold: true });
    }
    legend(page);
  }
  return doc.toBytes();

  function header(page: PdfPage, p: number, count: number) {
    page.text(o.title, M, M + 10, { size: big ? 13 : 11, bold: true });
    page.text(`Página ${p + 1} de ${count}`, W - M, M + 10, { size: fs, align: 'right' });
    if (o.subtitle) page.text(o.subtitle, M, M + 22, { size: fs + 1, color: 0.3 });
    page.stroke(0).lineWidth(1.2).line(M, headTop - 4, W - M, headTop - 4);
  }

  function tableHead(page: PdfPage) {
    const base = headTop + headH - (big ? 5 : 4);
    let cx = M;
    for (const c of cols) {
      page.text(c.label, c.align === 'right' ? cx + c.w - 4 : cx + (c.key === 'deps' ? 6 : 0), base, { size: fs, bold: true, align: c.align });
      cx += c.w;
    }
    // Escala de tiempo: dos filas.
    const mid = headTop + headH / 2;
    page.save().clip(tlX, headTop, tlW, headH);
    for (const t of top) page.text(t.label, x(t.at) + 2, mid - 2.5, { size: fs - 0.5, bold: true });
    for (const t of bottom) {
      const w = colW;
      page.text(label(t), unit === 'week' ? x(t.at) + 2 : x(t.at) + w / 2, base, { size: fs - 0.8, align: unit === 'week' ? 'left' : 'center', color: 0.25 });
    }
    page.restore();
    page.stroke(0).lineWidth(0.8).line(M, headTop + headH, W - M, headTop + headH);
    page.stroke(0.6).lineWidth(0.3).line(tlX, mid, W - M, mid);
  }

  function grid(page: PdfPage, bottomY: number) {
    // Líneas verticales de la escala (más marcadas en el cambio de año).
    for (const t of bottom) {
      page.stroke(t.strong ? 0.45 : 0.82).lineWidth(t.strong ? 0.5 : 0.3).line(x(t.at), headTop + headH / 2, x(t.at), bottomY);
    }
    for (const t of top) page.stroke(0.45).lineWidth(0.5).line(x(t.at), headTop, x(t.at), bottomY);
    page.stroke(0).lineWidth(0.5).line(tlX, headTop, tlX, bottomY);
    page.stroke(0).lineWidth(0.8).line(M, bottomY, W - M, bottomY);
  }

  function row(page: PdfPage, r: PlanRow, y: number) {
    const sum = r.kind === 'phase' || r.kind === 'group';
    if (!sum) page.stroke(0.9).lineWidth(0.25).line(M, y + rowH, W - M, y + rowH);
    const base = y + rowH / 2 + fs * 0.36;
    const bold = sum;
    const lateRed = r.late && !sum ? RED : 0;
    let cx = M;
    for (const c of cols) {
      let v = '';
      switch (c.key) {
        case 'n': v = String(r.n); break;
        case 'name': break;
        case 'days': v = r.days === null ? '' : fmtDays(r.days); break;
        case 'start': v = r.start ? ddmmyy(r.start) : ''; break;
        case 'end': v = r.end ? ddmmyy(r.end) : ''; break;
        case 'progress': v = r.progress === null ? '' : `${r.progress}`; break;
        case 'slip': v = r.slip === null || sum ? '' : r.slip > 0 ? `+${fmtDays(r.slip)}` : r.slip < 0 ? `−${fmtDays(-r.slip)}` : '0 d'; break;
        case 'deps': v = fitText(r.deps, c.w - 9, fs); break;
      }
      if (c.key === 'name') {
        const indent = r.level * (big ? 9 : 7);
        const name = fitText(r.name, c.w - indent - 6, fs, bold);
        page.text(name, cx + indent, base, { size: fs, bold, color: lateRed });
      } else if (v) {
        const color = (c.key === 'end' && lateRed) || (c.key === 'slip' && markLate && r.slip !== null && r.slip > 0 ? RED : 0);
        page.text(v, c.align === 'right' ? cx + c.w - 4 : cx + (c.key === 'deps' ? 6 : 0), base, { size: fs, bold: bold && c.key !== 'deps', align: c.align, color });
      }
      cx += c.w;
    }
    bar(page, r, y);
  }

  function bar(page: PdfPage, r: PlanRow, y: number) {
    if (!r.start || !r.end) return;
    const x0 = x(r.start), x1 = x(r.end) + dayW;
    const cy = y + rowH / 2;
    if (r.kind === 'phase' || r.kind === 'group') {
      // Barra resumen negra con picos en los extremos.
      const h = r.kind === 'phase' ? rowH * 0.32 : rowH * 0.24, t = h * 1.1;
      page.fill(r.kind === 'phase' ? 0 : 0.25).rect(x0, cy - h / 2, Math.max(x1 - x0, 1), h);
      page.polygon([[x0, cy + h / 2], [x0 + t, cy + h / 2], [x0, cy + h / 2 + t]]);
      page.polygon([[x1, cy + h / 2], [x1 - t, cy + h / 2], [x1, cy + h / 2 + t]]);
      return;
    }
    if (r.kind === 'milestone') {
      const s = rowH * 0.34;
      if (r.baseline && r.baseline !== r.start) {
        const bx = x(r.baseline) + dayW / 2;
        page.stroke(0.5).lineWidth(0.5).polygon([[bx, cy - s * 0.8], [bx + s * 0.8, cy], [bx, cy + s * 0.8], [bx - s * 0.8, cy]], 'S');
      }
      const mx = x0 + dayW / 2;
      page.fill(r.late ? RED : 0).polygon([[mx, cy - s], [mx + s, cy], [mx, cy + s], [mx - s, cy]]);
      const after = r.baseline && r.baseline > r.start ? x(r.baseline) + dayW / 2 + s * 0.8 : mx + s;
      page.text(ddmmyy(r.start), after + 2, cy + fs * 0.33, { size: fs - 1, color: 0.3 });
      return;
    }
    const h = rowH * 0.5, top = cy - h / 2, w = Math.max(x1 - x0, 1.2);
    const edge: [number, number, number] | number = r.late || r.status === 'bloqueada' ? RED : 0;
    switch (r.status) {
      case 'hecha': page.fill(0.74).rect(x0, top, w, h); break;
      case 'en_curso': {
        page.fill(1).rect(x0, top, w, h);
        page.save().clip(x0, top, w, h).stroke(0).lineWidth(0.4);
        for (let hx = x0 - h; hx < x0 + w; hx += 2.2) page.line(hx, top + h, hx + h, top);
        page.restore();
        // Avance: tramo relleno en gris hasta el porcentaje.
        if (r.progress) page.fill(0.74).rect(x0, top, (w * Math.min(100, r.progress)) / 100, h);
        break;
      }
      case 'bloqueada': {
        page.fill(1).rect(x0, top, w, h);
        page.save().clip(x0, top, w, h).fill(edge);
        for (let dy = top + 1; dy < top + h; dy += 1.8) for (let dx = x0 + 1; dx < x0 + w; dx += 1.8) page.rect(dx - 0.35, dy - 0.35, 0.7, 0.7);
        page.restore();
        break;
      }
      default: page.fill(1).rect(x0, top, w, h);
    }
    page.stroke(edge).lineWidth(r.critical ? 1.2 : 0.6).rect(x0, top, w, h, 'S');
  }

  function legend(page: PdfPage) {
    const y = H - M - legendH / 2 + 2;
    const s = fs;
    let lx = M;
    const item = (draw: (x: number) => number, text: string) => {
      const w = draw(lx);
      page.text(text, lx + w + 3, y + s * 0.35, { size: s });
      lx += w + 3 + textWidth(text, s) + 12;
    };
    page.text('Leyenda', lx, y + s * 0.35, { size: s, bold: true });
    lx += 36;
    const box = (fill: number) => (bx: number) => { page.fill(fill).rect(bx, y - s / 2, 16, s); page.stroke(0).lineWidth(0.6).rect(bx, y - s / 2, 16, s, 'S'); return 16; };
    item(box(1), 'Sin iniciar');
    item((bx) => {
      page.fill(1).rect(bx, y - s / 2, 16, s);
      page.save().clip(bx, y - s / 2, 16, s).stroke(0).lineWidth(0.4);
      for (let hx = bx - s; hx < bx + 16; hx += 2.2) page.line(hx, y + s / 2, hx + s, y - s / 2);
      page.restore().stroke(0).lineWidth(0.6).rect(bx, y - s / 2, 16, s, 'S');
      return 16;
    }, 'En curso (gris: avance)');
    item((bx) => {
      page.fill(1).rect(bx, y - s / 2, 16, s);
      page.save().clip(bx, y - s / 2, 16, s).fill(RED);
      for (let dy = y - s / 2 + 1; dy < y + s / 2; dy += 1.8) for (let dx = bx + 1; dx < bx + 16; dx += 1.8) page.rect(dx - 0.35, dy - 0.35, 0.7, 0.7);
      page.restore().stroke(RED).lineWidth(0.6).rect(bx, y - s / 2, 16, s, 'S');
      return 16;
    }, 'Bloqueada');
    item(box(0.74), 'Completada');
    item((bx) => { page.fill(0).rect(bx, y - 1.5, 16, 3); return 16; }, 'Fase / grupo');
    item((bx) => { const d = s * 0.45; page.fill(0).polygon([[bx + d, y - d], [bx + 2 * d, y], [bx + d, y + d], [bx, y]]); return 2 * d; }, 'Hito');
    item((bx) => { const d = s * 0.4; page.stroke(0.5).lineWidth(0.5).polygon([[bx + d, y - d], [bx + 2 * d, y], [bx + d, y + d], [bx, y]], 'S'); return 2 * d; }, 'Fecha comprometida');
    if (markLate) item((bx) => { page.fill(RED).rect(bx, y - s / 2, 3, s); return 3; }, 'Vencido');
    if (o.showToday !== false) item((bx) => { page.save().stroke(0).lineWidth(0.6).dash([2, 1.5]).line(bx + 1, y - s / 2, bx + 1, y + s / 2).restore(); return 2; }, 'Hoy');
    page.text(`Duración y desvío en días laborables · Generado con Manage el ${ddmmyyyy(o.today)}${o.author ? ` · ${o.author}` : ''}`, W - M, y + s * 0.35, { size: s - 0.5, align: 'right', color: 0.35 });
  }
}
