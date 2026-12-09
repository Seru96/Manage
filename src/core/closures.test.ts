import { describe, expect, it } from 'vitest';
import { closureDays, closureRuns, closureVisible } from './closures';
import type { Closure, Subdivision } from './model';

const c = (id: string, from: string, to: string, subdivisionId: string | null = null): Closure =>
  ({ id, type: 'festivo', title: id, from, to, subdivisionId, createdAt: 0 });

describe('días no laborables', () => {
  it('reparte por días y une tramos seguidos', () => {
    const days = closureDays([c('navidad', '2026-12-24', '2026-12-26'), c('reyes', '2027-01-06', '2027-01-06')], '2026-12-25', '2027-01-31');
    expect([...days.keys()].sort()).toEqual(['2026-12-25', '2026-12-26', '2027-01-06']);
    const runs = closureRuns(days);
    expect(runs.map((r) => [r.from, r.to])).toEqual([['2026-12-25', '2026-12-26'], ['2027-01-06', '2027-01-06']]);
  });
  it('filtra por subdivisión', () => {
    const subs = { g: { id: 'g', name: 'General' }, a: { id: 'a', name: 'Sala A' }, b: { id: 'b', name: 'Sala B' } } as unknown as Record<string, Subdivision>;
    expect(closureVisible(c('x', '2026-01-01', '2026-01-01'), 'a', subs)).toBe(true);
    expect(closureVisible(c('x', '2026-01-01', '2026-01-01', 'a'), 'a', subs)).toBe(true);
    expect(closureVisible(c('x', '2026-01-01', '2026-01-01', 'a'), 'b', subs)).toBe(false);
  });
});
