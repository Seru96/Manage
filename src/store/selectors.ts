import { useMemo } from 'react';
import { closureVisible } from '../core/closures';
import { findConflicts } from '../core/conflicts';
import { assignees, isGeneral, type Closure, type Company, type Person, type Subdivision, type Task } from '../core/model';
import { useProject } from './project';
import { useView, type Filters } from './view';

/** Subdivisiones en orden, la general siempre la primera. */
export function useSubdivisions(): Subdivision[] {
  const map = useProject((s) => s.entities.subdivision);
  return useMemo(() => Object.values(map).sort((a, b) =>
    Number(isGeneral(b)) - Number(isGeneral(a)) || a.order - b.order || a.name.localeCompare(b.name, 'es')), [map]);
}

/** Todo el equipo, el propio primero y luego por empresa. */
export function usePeople(): Person[] {
  const map = useProject((s) => s.entities.person);
  const companies = useProject((s) => s.entities.company);
  return useMemo(() => Object.values(map).sort((a, b) =>
    (companies[a.companyId ?? '']?.name ?? '').localeCompare(companies[b.companyId ?? '']?.name ?? '', 'es')
    || personLabel(a).localeCompare(personLabel(b), 'es')), [map, companies]);
}

export function useCompanies(): Company[] {
  const map = useProject((s) => s.entities.company);
  return useMemo(() => Object.values(map).sort((a, b) => a.name.localeCompare(b.name, 'es')), [map]);
}

/** Nombre a mostrar de una persona. */
export const personLabel = (p: Person | undefined) => p?.name.trim() || [p?.values?.nombre, p?.values?.apellidos].filter(Boolean).join(' ') || 'Sin nombre';

const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** Filtros que solo tienen sentido en tareas: con alguno puesto, los recordatorios sueltos no salen. */
export const taskOnlyFilter = (f: Filters) => !!(f.personId || f.companyId || f.status || f.criticality);

/** ¿Es la persona de la empresa del filtro? («own»: personal propio; null: cualquiera). */
export function inCompany(p: Person | undefined, filter: string | null): boolean {
  if (!filter) return true;
  if (!p) return false;
  return filter === 'own' ? !p.companyId : p.companyId === filter;
}

export function matches(t: Task, f: Filters, people: Record<string, Person>, subs: Record<string, Subdivision>): boolean {
  const who = assignees(t);
  if (f.personId && !who.includes(f.personId)) return false;
  if (f.companyId && !who.some((id) => inCompany(people[id], f.companyId))) return false;
  if (f.status && t.status !== f.status) return false;
  if (f.criticality && t.criticality !== f.criticality) return false;
  if (!inSubdivision(t.subdivisionId, f.subdivisionId, subs)) return false;
  if (f.hideDone && t.status === 'hecha') return false;
  const q = norm(f.q.trim());
  if (!q) return true;
  const hay = [t.name, t.description, ...who.map((id) => people[id]?.name ?? ''), subs[t.subdivisionId ?? '']?.name ?? ''];
  return hay.some((h) => norm(h).includes(q));
}

/**
 * ¿Pertenece algo de la subdivisión `own` a la elegida en el filtro? Elegir la general lo
 * enseña todo; elegir otra enseña solo lo suyo (sin lo de la general).
 */
export function inSubdivision(own: string | null, filter: string | null, subs: Record<string, Subdivision>): boolean {
  if (!filter || own === filter) return true;
  return isGeneral(subs[filter]);
}

export function useGeneralIds(): Set<string> {
  const subs = useProject((s) => s.entities.subdivision);
  return useMemo(() => new Set(Object.values(subs).filter(isGeneral).map((s) => s.id)), [subs]);
}

/** Tareas que pasan la búsqueda y los filtros (los mismos en todas las vistas). */
export function useFilteredTasks(): Task[] {
  const tasks = useProject((s) => s.entities.task);
  const people = useProject((s) => s.entities.person);
  const subs = useProject((s) => s.entities.subdivision);
  const filters = useView((s) => s.filters);
  return useMemo(() => Object.values(tasks).filter((t) => matches(t, filters, people, subs)), [tasks, people, subs, filters]);
}

/** Conflictos de todo el proyecto (no dependen de los filtros). */
export function useConflicts() {
  const tasks = useProject((s) => s.entities.task);
  const general = useGeneralIds();
  return useMemo(() => findConflicts(Object.values(tasks), general), [tasks, general]);
}

/** Días no laborables que tocan con el filtro de subdivisión (ninguno si están ocultos). */
export function useClosures(): Closure[] {
  const map = useProject((s) => s.entities.closure);
  const subs = useProject((s) => s.entities.subdivision);
  const filter = useView((s) => s.filters.subdivisionId);
  const show = useView((s) => s.showClosures);
  return useMemo(() => (show ? Object.values(map).filter((c) => closureVisible(c, filter, subs)) : []), [map, subs, filter, show]);
}
