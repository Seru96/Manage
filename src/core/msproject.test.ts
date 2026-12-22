import { describe, expect, it } from 'vitest';
import { ganttPdf } from './ganttPdf';
import { emptyEntities, type Entities } from './model';
import { durationHours, isMspdi, parseMspdi, parseXml } from './msproject';
import { importPlan } from './planImport';
import { buildPlanRows, workDays, workDiff } from './planRows';
import { textWidth, winAnsi } from './pdf/writer';

/** Plan inventado con la forma de un XML de Project: fase con grupo, hitos, recursos y predecesoras. */
const task = (uid: number, name: string, level: number, o: { summary?: boolean; milestone?: boolean; start: string; finish: string; hours: number; pct?: number; preds?: string; base?: [string, string] }) => `
  <Task><UID>${uid}</UID><GUID>0000-${uid}</GUID><ID>${uid}</ID><Name>${name}</Name><Active>1</Active><IsNull>0</IsNull>
    <OutlineNumber>x</OutlineNumber><OutlineLevel>${level}</OutlineLevel>
    <Start>${o.start}T08:00:00</Start><Finish>${o.finish}T17:00:00</Finish><Duration>PT${o.hours}H0M0S</Duration><DurationFormat>7</DurationFormat>
    <Milestone>${o.milestone ? 1 : 0}</Milestone><Summary>${o.summary ? 1 : 0}</Summary><Critical>0</Critical><PercentComplete>${o.pct ?? 0}</PercentComplete>
    ${o.preds ?? ''}
    ${o.base ? `<Baseline><Number>0</Number><Start>${o.base[0]}T08:00:00</Start><Finish>${o.base[1]}T17:00:00</Finish></Baseline>` : ''}
  </Task>`;
const pred = (uid: number, type = 1, lagDays = 0) => `<PredecessorLink><PredecessorUID>${uid}</PredecessorUID><Type>${type}</Type><CrossProject>0</CrossProject><LinkLag>${lagDays * 4800}</LinkLag><LagFormat>7</LagFormat></PredecessorLink>`;

const XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <Title>Obra de ejemplo &amp; pruebas</Title><GUID>ABCD</GUID><MinutesPerDay>480</MinutesPerDay><StatusDate>2026-03-10T17:00:00</StatusDate>
  <Tasks>
    ${task(0, 'Obra de ejemplo', 0, { summary: true, start: '2026-03-02', finish: '2026-04-03', hours: 200 })}
    ${task(1, 'Arranque', 1, { milestone: true, start: '2026-03-02', finish: '2026-03-02', hours: 0, pct: 100 })}
    ${task(2, 'Montaje', 1, { summary: true, start: '2026-03-03', finish: '2026-03-20', hours: 112 })}
    ${task(3, 'Planta baja', 2, { summary: true, start: '2026-03-03', finish: '2026-03-13', hours: 72 })}
    ${task(4, 'Bandejas', 3, { start: '2026-03-03', finish: '2026-03-03', hours: 4, pct: 100, preds: pred(1) })}
    ${task(5, 'Cableado', 3, { start: '2026-03-04', finish: '2026-03-13', hours: 64, pct: 40, preds: pred(4) + pred(1, 3, 2), base: ['2026-03-04', '2026-03-11'] })}
    ${task(6, 'Pruebas', 2, { start: '2026-03-16', finish: '2026-03-20', hours: 40, preds: pred(3, 1, -1) })}
    ${task(7, 'Entrega', 1, { milestone: true, start: '2026-03-23', finish: '2026-03-23', hours: 0, preds: pred(2), base: ['2026-03-20', '2026-03-20'] })}
  </Tasks>
  <Resources><Resource><UID>0</UID><ID>0</ID><Type>1</Type></Resource><Resource><UID>1</UID><Name>Laura Gómez Ruiz</Name><Type>1</Type></Resource></Resources>
  <Assignments><Assignment><TaskUID>5</TaskUID><ResourceUID>1</ResourceUID></Assignment><Assignment><TaskUID>6</TaskUID><ResourceUID>-65535</ResourceUID></Assignment></Assignments>
</Project>`;

function apply(e: Entities, r: ReturnType<typeof importPlan>) {
  for (const u of r.upserts) (e[u.kind] as Record<string, unknown>)[u.item.id] = u.item;
}

describe('XML de Project (MSPDI)', () => {
  it('lee el árbol, las entidades y las duraciones', () => {
    const doc = parseXml('<a><b>1 &lt; 2</b><c/><x:d>é&#233;</x:d><![CDATA[<raw>]]></a>');
    expect(doc.children[0]!.children.map((c) => c.name)).toEqual(['b', 'c', 'd']);
    expect(doc.children[0]!.children[0]!.text).toBe('1 < 2');
    expect(doc.children[0]!.children[2]!.text).toBe('éé');
    expect(durationHours('PT12H30M0S')).toBe(12.5);
    expect(durationHours('P1DT2H')).toBe(26);
    expect(isMspdi(XML)).toBe(true);
    expect(isMspdi('<Workbook/>')).toBe(false);
  });

  it('saca tareas, niveles, duraciones en días, predecesoras y línea base', () => {
    const p = parseMspdi(XML);
    expect(p.title).toBe('Obra de ejemplo & pruebas');
    expect(p.start).toBe('2026-03-02');
    expect(p.finish).toBe('2026-04-03');
    expect(p.tasks.map((t) => t.id)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const cab = p.tasks.find((t) => t.name === 'Cableado')!;
    expect(cab.days).toBe(8);
    expect(cab.deps).toEqual([{ uid: 4, type: 'FS', lag: 0 }, { uid: 1, type: 'SS', lag: 2 }]);
    expect(cab.baseline).toEqual({ start: '2026-03-04', finish: '2026-03-11' });
    expect(cab.resources).toEqual(['Laura Gómez Ruiz']);
    expect(p.tasks.find((t) => t.name === 'Bandejas')!.days).toBe(0.5);
  });

  it('importa fases como subdivisiones, grupos, hitos y personas; reimportar no duplica', () => {
    const e = emptyEntities();
    e.subdivision.g = { id: 'g', name: 'General', color: '', order: 0, general: true };
    const r = importPlan(parseMspdi(XML), e, 1);
    apply(e, r);
    expect(r.created).toMatchObject({ subdivision: 1, task: 3, milestone: 2, person: 1, projectInfo: 1 });
    const montaje = Object.values(e.subdivision).find((s) => s.name === 'Montaje')!;
    expect(montaje.planOrder).toBe(2);
    const cab = Object.values(e.task).find((t) => t.name === 'Cableado')!;
    expect(cab.subdivisionId).toBe(montaje.id);
    expect(cab.outline?.map((o) => o.name)).toEqual(['Planta baja']);
    expect(cab.status).toBe('en_curso');
    expect(cab.progress).toBe(40);
    expect(e.person[cab.assigneeIds![0]!]!.values).toEqual({ nombre: 'Laura', apellidos: 'Gómez Ruiz' });
    const arranque = Object.values(e.milestone).find((m) => m.name === 'Arranque')!;
    expect(arranque.subdivisionId).toBe('g');
    expect(arranque.done).toBe(true);
    // La entrega depende de la fase «Montaje» (la subdivisión).
    expect(Object.values(e.milestone).find((m) => m.name === 'Entrega')!.deps).toEqual([{ id: montaje.id, type: 'FS', lag: 0 }]);
    expect(e.projectInfo.project?.start).toBe('2026-03-02');

    // Cambios hechos en Manage se respetan al volver a importar el mismo plan.
    e.task[cab.id] = { ...cab, status: 'bloqueada', description: 'Falta material' };
    const again = importPlan(parseMspdi(XML), e, 2);
    expect(again.created).toEqual({});
    apply(e, again);
    expect(e.task[cab.id]!.status).toBe('bloqueada');
    expect(e.task[cab.id]!.description).toBe('Falta material');
    expect(importPlan(parseMspdi(XML), e, 3).upserts).toEqual([]);
  });
});

describe('filas de la planificación', () => {
  it('cuenta días laborables', () => {
    expect(workDays('2026-03-02', '2026-03-06')).toBe(5);
    expect(workDays('2026-03-06', '2026-03-09')).toBe(2);
    expect(workDays('2026-03-02', '2026-03-15')).toBe(10);
    expect(workDiff('2026-03-11', '2026-03-13')).toBe(2);
    expect(workDiff('2026-03-23', '2026-03-20')).toBe(-1);
    expect(workDiff('2026-03-20', '2026-03-20')).toBe(0);
  });

  it('numera como Project, con fases, grupos y predecesoras', () => {
    const e = emptyEntities();
    e.subdivision.g = { id: 'g', name: 'General', color: '', order: 0, general: true };
    apply(e, importPlan(parseMspdi(XML), e, 1));
    // Una tarea creada en Manage va detrás de lo importado.
    e.task.extra = { id: 'extra', subdivisionId: 'g', name: 'Revisión final', description: '', criticality: 'media', status: 'pendiente', assigneeId: null, start: '2026-03-30', due: '2026-04-01', createdAt: 0 };
    const rows = buildPlanRows(Object.values(e.task), Object.values(e.milestone), e.subdivision, '2026-03-10');
    expect(rows.map((r) => `${r.n} ${'·'.repeat(r.level)}${r.name}`)).toEqual([
      '1 Arranque', '2 Montaje', '3 ·Planta baja', '4 ··Bandejas', '5 ··Cableado', '6 ·Pruebas', '7 Entrega', '8 Revisión final',
    ]);
    const by = (n: number) => rows[n - 1]!;
    expect(by(5).deps).toBe('4;1SS+2d');
    expect(by(6).deps).toBe('3-1d');
    expect(by(7).deps).toBe('2');
    expect(by(4).days).toBe(0.5);
    expect(by(5).slip).toBe(2);
    expect(by(7).slip).toBe(1);
    expect(by(2).start).toBe('2026-03-03');
    expect(by(2).end).toBe('2026-03-20');
    expect(by(3).progress).toBe(44); // (0,5 × 100 + 8 × 40) / 8,5 = 43,5
    expect(by(8).days).toBe(3);
  });

  it('genera un PDF válido con una página por cada tanda de filas', () => {
    const e = emptyEntities();
    apply(e, importPlan(parseMspdi(XML), e, 1));
    for (let i = 0; i < 90; i++) e.task[`t${i}`] = { id: `t${i}`, subdivisionId: null, name: `Tarea ${i} — ñandú (prueba)`, description: '', criticality: 'media', status: i % 4 === 0 ? 'hecha' : i % 4 === 1 ? 'en_curso' : i % 4 === 2 ? 'bloqueada' : 'pendiente', assigneeId: null, start: '2026-03-02', due: '2026-03-10', createdAt: 0 };
    const rows = buildPlanRows(Object.values(e.task), Object.values(e.milestone), e.subdivision, '2026-03-10');
    const bytes = ganttPdf(rows, { title: 'Obra · Planificación', subtitle: 'Estado a 10/03/2026', paper: 'A3', today: '2026-03-10' });
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('/Count 2');
    expect(text).toContain('/MediaBox [0 0 1190.55 841.89]');
    expect(text).toContain('(Tarea 1 \\227 \\361and\\372 \\(prueba\\))');
    // Cada entrada de la tabla xref apunta a su objeto.
    const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
    const offsets = text.slice(xref).split('\n').slice(3).filter((l) => / n $/.test(l)).map((l) => Number(l.slice(0, 10)));
    offsets.forEach((o, i) => expect(text.slice(o, o + 12)).toMatch(new RegExp(`^${i + 1} 0 obj\\n`)));
    const a4 = new TextDecoder('latin1').decode(ganttPdf(rows, { title: 'x', paper: 'A4', today: '2026-03-10' }));
    expect(a4).toContain('/MediaBox [0 0 841.89 595.28]');
    // Sin marcar lo vencido solo queda el rojo de la leyenda de «Bloqueada» (una por página).
    const red = (s: string) => (s.match(/0\.7 0\.15 0\.12 rg/g) ?? []).length;
    const late = rows.map((r) => ({ ...r, status: 'pendiente' as const, late: true }));
    expect(red(new TextDecoder('latin1').decode(ganttPdf(late, { title: 'x', paper: 'A3', today: '2026-03-10' })))).toBeGreaterThan(10);
    expect(red(new TextDecoder('latin1').decode(ganttPdf(late, { title: 'x', paper: 'A3', today: '2026-03-10', markLate: false })))).toBe(2);
    // La línea de hoy se puede quitar.
    expect(text).toContain('(Hoy 10/03/26)');
    expect(new TextDecoder('latin1').decode(ganttPdf(rows, { title: 'x', paper: 'A3', today: '2026-03-10', showToday: false }))).not.toContain('(Hoy');
  });

  it('mide y codifica el texto en WinAnsi', () => {
    expect(winAnsi('Año €')).toEqual([65, 241, 111, 32, 128]);
    expect(winAnsi('→')).toEqual([63]);
    expect(textWidth('ii', 10)).toBeCloseTo(4.44);
  });
});
