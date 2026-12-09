import { describe, expect, it } from 'vitest';
import { elapsedPct, progress, slipDays, suggestHealth, workload } from './health';
import type { Milestone, Person, Risk, Task } from './model';

const task = (p: Partial<Task>): Task => ({
  id: Math.random().toString(36), subdivisionId: null, name: 't', description: '', criticality: 'media', status: 'pendiente',
  assigneeId: null, start: null, due: null, createdAt: 0, ...p,
});
const ms = (p: Partial<Milestone>): Milestone => ({ id: 'm', name: 'h', description: '', date: '2026-12-20', baseline: '2026-12-20', subdivisionId: null, done: false, createdAt: 0, ...p });
const risk = (p: Partial<Risk>): Risk => ({
  id: 'r', type: 'riesgo', title: 'r', description: '', probability: 1, impact: 1, ownerId: null, status: 'abierto', response: '', due: null, subdivisionId: null, createdAt: 0, ...p,
});
const today = '2026-12-08';

describe('indicadores', () => {
  it('avance y plazo transcurrido', () => {
    expect(progress([task({ status: 'hecha' }), task({}), task({}), task({ status: 'hecha' })])).toEqual({ total: 4, done: 2, pct: 50 });
    expect(progress([]).pct).toBe(0);
    expect(elapsedPct('2026-12-01', '2026-12-11', today)).toBe(70);
    expect(elapsedPct('2027-01-01', '2027-02-01', today)).toBe(0);
    expect(elapsedPct(null, '2027-02-01', today)).toBeNull();
  });

  it('desvío de un hito', () => {
    expect(slipDays(ms({ baseline: '2026-12-10', date: '2026-12-15' }))).toBe(5);
    expect(slipDays(ms({ baseline: null }))).toBe(0);
  });

  it('carga por persona', () => {
    const people = { a: { id: 'a', name: 'Ana', color: '' } as Person, b: { id: 'b', name: 'Bea', color: '' } as Person };
    const l = workload([
      task({ assigneeIds: ['a'], due: '2026-12-01' }),
      task({ assigneeIds: ['a', 'b'], start: '2026-12-09', due: '2026-12-10' }),
      task({ assigneeIds: ['b'], status: 'hecha' }),
      task({ assigneeIds: ['b'], due: '2027-03-01', status: 'bloqueada' }),
    ], people, today);
    expect(l[0]).toEqual({ personId: 'a', open: 2, overdue: 1, week: 1, blocked: 0 });
    expect(l[1]).toEqual({ personId: 'b', open: 2, overdue: 0, week: 1, blocked: 1 });
  });

  it('estado sugerido', () => {
    const base = { milestones: [], risks: [], budget: 0, spent: 0, today };
    expect(suggestHealth({ ...base, tasks: [task({ due: '2026-12-20' })] }).health).toBe('verde');
    expect(suggestHealth({ ...base, tasks: [task({ due: '2026-12-01' })] }).health).toBe('ambar');
    expect(suggestHealth({ ...base, tasks: [task({ due: '2026-12-01', criticality: 'critica' })] }).health).toBe('rojo');
    expect(suggestHealth({ ...base, tasks: [], risks: [risk({ probability: 3, impact: 2 })] }).health).toBe('ambar');
    expect(suggestHealth({ ...base, tasks: [], risks: [risk({ probability: 3, impact: 3, status: 'cerrado' })] }).health).toBe('verde');
    expect(suggestHealth({ ...base, tasks: [], milestones: [ms({ date: '2026-12-01', baseline: '2026-12-01' })] }).health).toBe('rojo');
    expect(suggestHealth({ ...base, tasks: [], budget: 100, spent: 95 }).health).toBe('ambar');
    expect(suggestHealth({ ...base, tasks: [], budget: 100, spent: 120 }).health).toBe('rojo');
  });
});
