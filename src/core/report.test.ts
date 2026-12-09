import { describe, expect, it } from 'vitest';
import { emptyEntities } from './model';
import { buildReport, reportText } from './report';

describe('informe de estado', () => {
  it('resume avance, hitos, problemas y riesgos', () => {
    const e = emptyEntities();
    e.person.a = { id: 'a', name: 'Ana', color: '' };
    const base = { subdivisionId: null, description: '', criticality: 'media' as const, assigneeId: null, start: null, createdAt: 0 };
    e.task.t1 = { ...base, id: 't1', name: 'Cablear', status: 'hecha', due: '2026-12-05', assigneeIds: ['a'] };
    e.task.t2 = { ...base, id: 't2', name: 'Pruebas', status: 'en_curso', due: '2026-12-01', criticality: 'critica' };
    e.task.t3 = { ...base, id: 't3', name: 'Etiquetado', status: 'pendiente', due: '2026-12-12' };
    e.milestone.m = { id: 'm', name: 'Entrega', description: '', date: '2026-12-18', baseline: '2026-12-15', subdivisionId: null, done: false, createdAt: 0 };
    e.risk.r = { id: 'r', type: 'riesgo', title: 'Retraso de cuadros', description: '', probability: 3, impact: 3, ownerId: 'a', status: 'abierto', response: 'Otro proveedor', due: null, subdivisionId: null, createdAt: 0 };
    e.projectInfo.project = { id: 'project', client: 'ACME', manager: 'Sergio', objective: '', start: '2026-11-01', end: '2026-12-31', health: null, healthNote: '', updatedAt: 0 };
    const r = buildReport('Obra', e, '2026-12-08');
    expect(r.progressPct).toBe(33);
    expect(r.suggestion.health).toBe('rojo');
    expect(r.completed.map((l) => l.text)).toEqual(['Cablear']);
    expect(r.next.map((l) => l.text)).toEqual(['Etiquetado', 'Hito: Entrega']);
    expect(r.milestones[0]!.meta).toContain('+3 días');
    expect(r.issues.map((l) => l.text)).toEqual(['Pruebas']);
    const text = reportText(r);
    expect(text).toContain('Estado: Comprometido (sugerido)');
    expect(text).toContain('Cliente: ACME');
    expect(text).toContain('Retraso de cuadros');
  });

  it('con una subdivisión filtrada no cuenta lo de la general', () => {
    const e = emptyEntities();
    e.subdivision.g = { id: 'g', name: 'General', color: '', order: 0, general: true };
    e.subdivision.a = { id: 'a', name: 'Sala A', color: '', order: 1 };
    const base = { description: '', criticality: 'media' as const, assigneeId: null, start: null, createdAt: 0, status: 'pendiente' as const };
    e.task.t1 = { ...base, id: 't1', name: 'Gestión', subdivisionId: 'g', due: '2026-12-10' };
    e.task.t2 = { ...base, id: 't2', name: 'Racks', subdivisionId: 'a', due: '2026-12-11' };
    e.task.t3 = { ...base, id: 't3', name: 'Suelta', subdivisionId: null, due: '2026-12-12' };
    e.closure.c = { id: 'c', type: 'festivo', title: 'Inmaculada', from: '2026-12-08', to: '2026-12-08', subdivisionId: null, createdAt: 0 };
    const a = buildReport('Obra', e, '2026-12-08', 'a');
    expect(a.total).toBe(1);
    expect(a.next.map((l) => l.text)).toEqual(['No laborable: Inmaculada', 'Racks']);
    expect(buildReport('Obra', e, '2026-12-08', 'g').total).toBe(3);
    // Ficha propia de la subdivisión: su responsable y su estado; el cliente, del proyecto.
    e.projectInfo.project = { id: 'project', client: 'ACME', manager: 'Sergio', objective: '', start: '2026-11-01', end: '2026-12-31', health: 'verde', healthNote: '', updatedAt: 0 };
    e.projectInfo['sub:a'] = { id: 'sub:a', client: '', manager: 'Luis', objective: 'Sala lista', start: null, end: null, health: 'rojo', healthNote: 'Falta material', updatedAt: 0 };
    const a2 = buildReport('Obra', e, '2026-12-08', 'a');
    expect([a2.info?.client, a2.info?.manager, a2.info?.end, a2.health]).toEqual(['ACME', 'Luis', '2026-12-31', 'rojo']);
    expect(buildReport('Obra', e, '2026-12-08', 'g').health).toBe('verde');
  });
});
