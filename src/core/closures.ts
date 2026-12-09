import { addDays } from './dates';
import type { Closure, DateStr, Subdivision } from './model';
import { CLOSURE_TYPE, isGeneral } from './model';

/**
 * ¿Se ve este día no laborable con el filtro de subdivisión? Los de todo el proyecto siempre;
 * los de una subdivisión, sin filtro, con la general o con esa misma.
 */
export function closureVisible(c: Closure, filter: string | null, subs: Record<string, Subdivision>): boolean {
  return !c.subdivisionId || !filter || c.subdivisionId === filter || isGeneral(subs[filter]);
}

/** Días no laborables por fecha (un día puede tener varios), entre `from` y `to`. */
export function closureDays(list: Closure[], from: DateStr, to: DateStr): Map<DateStr, Closure[]> {
  const out = new Map<DateStr, Closure[]>();
  for (const c of list) {
    const a = c.from <= c.to ? c.from : c.to, b = c.from <= c.to ? c.to : c.from;
    for (let d = a < from ? from : a; d <= b && d <= to; d = addDays(d, 1)) {
      const day = out.get(d);
      if (day) day.push(c); else out.set(d, [c]);
    }
  }
  return out;
}

/** Tramos seguidos de días no laborables (para pintar bandas en el Gantt). */
export function closureRuns(days: Map<DateStr, Closure[]>): { from: DateStr; to: DateStr; items: Closure[] }[] {
  const sorted = [...days.keys()].sort();
  const runs: { from: DateStr; to: DateStr; items: Closure[] }[] = [];
  for (const d of sorted) {
    const last = runs.at(-1);
    const items = days.get(d)!;
    if (last && addDays(last.to, 1) === d) {
      last.to = d;
      for (const c of items) if (!last.items.includes(c)) last.items.push(c);
    } else runs.push({ from: d, to: d, items: [...items] });
  }
  return runs;
}

export const closureLabel = (c: Closure) => c.title.trim() || CLOSURE_TYPE[c.type];
