import { useEffect, useState } from 'react';
import { diffDays, fmtShort, today } from '../core/dates';
import { slipDays } from '../core/health';
import {
  blankInfo, CLOSURE_HINT, CLOSURE_TYPE, infoId, isGeneral, LEVEL, newId, PROJECT_INFO_ID, RISK_STATUS, RISK_TYPE, riskScore, scoreLevel,
  type Closure, type ClosureType, type Decision, type Level, type Milestone, type ProjectInfo, type Risk, type RiskStatus, type RiskType,
} from '../core/model';
import { backend } from '../platform/backend';
import { remove, upsert, useProject } from '../store/project';
import { personLabel, usePeople, useSubdivisions } from '../store/selectors';
import { closeRecordEditor, useView } from '../store/view';

/** Diálogo de hito, riesgo o decisión, según lo que se esté editando. */
export function RecordDialog() {
  const editing = useView((s) => s.editingRecord);
  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRecordEditor(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing]);
  if (!editing) return null;
  const key = `${editing.kind}:${editing.id ?? 'new'}`;
  return editing.kind === 'milestone' ? <MilestoneForm key={key} id={editing.id} draft={editing.draft} />
    : editing.kind === 'risk' ? <RiskForm key={key} id={editing.id} draft={editing.draft} />
      : editing.kind === 'closure' ? <ClosureForm key={key} id={editing.id} draft={editing.draft} />
        : <DecisionForm key={key} id={editing.id} draft={editing.draft} />;
}

function Shell({ title, isNew, canSave, onSave, onDelete, children }: {
  title: string; isNew: boolean; canSave: boolean; onSave: () => void; onDelete: () => void; children: React.ReactNode;
}) {
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) closeRecordEditor(); }}>
      <form className="dialog task-dialog" onSubmit={(e) => { e.preventDefault(); if (canSave) { onSave(); closeRecordEditor(); } }}>
        <h3>{title}</h3>
        {children}
        <div className="dialog-buttons">
          {!isNew && <button type="button" className="danger-text" onClick={onDelete}>Borrar</button>}
          <span style={{ flex: 1 }} />
          <button type="button" onClick={closeRecordEditor}>Cancelar</button>
          <button type="submit" className="primary" disabled={!canSave}>{isNew ? 'Crear' : 'Guardar'}</button>
        </div>
      </form>
    </div>
  );
}

function SubSelect({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const subs = useSubdivisions();
  return (
    <label className="field">Subdivisión
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">Todo el proyecto</option>
        {subs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    </label>
  );
}

const askDelete = async (what: string, kind: 'milestone' | 'risk' | 'decision' | 'closure', id: string) => {
  if (!(await backend.ask(`¿Borrar ${what}?`))) return;
  remove(kind, id);
  closeRecordEditor();
};

function MilestoneForm({ id, draft }: { id?: string; draft?: Partial<Milestone> }) {
  const existing = useProject((s) => (id ? s.entities.milestone[id] : undefined));
  const filterSub = useView((s) => s.filters.subdivisionId);
  const [m, setM] = useState<Milestone>(() => existing ? { ...existing } : {
    id: newId(), name: '', description: '', date: today(), baseline: null, subdivisionId: filterSub, done: false, createdAt: Date.now(), ...draft,
  });
  const set = (c: Partial<Milestone>) => setM({ ...m, ...c });
  const slip = slipDays(m);
  return (
    <Shell title={existing ? 'Editar hito' : 'Nuevo hito'} isNew={!existing} canSave={!!m.name.trim() && !!m.date}
      onSave={() => upsert('milestone', { ...m, name: m.name.trim(), baseline: m.baseline ?? m.date })}
      onDelete={() => void askDelete(`el hito «${m.name}»`, 'milestone', m.id)}>
      <label className="field">Nombre
        <input autoFocus value={m.name} onChange={(e) => set({ name: e.target.value })} placeholder="Entrega, prueba con cliente, puesta en marcha…" />
      </label>
      <label className="field">Descripción
        <textarea rows={3} value={m.description} onChange={(e) => set({ description: e.target.value })} placeholder="Criterio para darlo por cumplido" />
      </label>
      <div className="field-row">
        <label className="field">Fecha
          <input type="date" value={m.date} onChange={(e) => e.target.value && set({ date: e.target.value })} />
        </label>
        <SubSelect value={m.subdivisionId} onChange={(subdivisionId) => set({ subdivisionId })} />
      </div>
      {existing && m.baseline && (
        <p className="muted small">
          Fecha comprometida: {fmtShort(m.baseline)}{slip > 0 ? ` · va ${slip} ${slip === 1 ? 'día' : 'días'} tarde` : slip < 0 ? ` · va ${-slip} ${slip === -1 ? 'día' : 'días'} adelantado` : ''}.{' '}
          {slip !== 0 && <button type="button" className="link" onClick={() => set({ baseline: m.date })}>Comprometer la fecha nueva</button>}
        </p>
      )}
      <label className="check"><input type="checkbox" checked={m.done} onChange={(e) => set({ done: e.target.checked })} /> Cumplido</label>
    </Shell>
  );
}

function ClosureForm({ id, draft }: { id?: string; draft?: Partial<Closure> }) {
  const existing = useProject((s) => (id ? s.entities.closure[id] : undefined));
  const filterSub = useView((s) => s.filters.subdivisionId);
  const subsMap = useProject((s) => s.entities.subdivision);
  const [c, setC] = useState<Closure>(() => existing ? { ...existing } : {
    id: newId(), type: 'festivo', title: '', from: today(), to: today(),
    subdivisionId: filterSub && !isGeneral(subsMap[filterSub]) ? filterSub : null, createdAt: Date.now(), ...draft,
  });
  const set = (p: Partial<Closure>) => setC({ ...c, ...p });
  const days = diffDays(c.from, c.to) + 1;
  return (
    <Shell title={existing ? 'Editar día no laborable' : 'Nuevo día no laborable'} isNew={!existing} canSave={!!c.from && c.to >= c.from}
      onSave={() => upsert('closure', { ...c, title: c.title.trim() })}
      onDelete={() => void askDelete(`«${c.title || CLOSURE_TYPE[c.type]}»`, 'closure', c.id)}>
      <div className="segmented" role="radiogroup" aria-label="Tipo">
        {(Object.keys(CLOSURE_TYPE) as ClosureType[]).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={c.type === k} className={c.type === k ? 'on' : ''} onClick={() => set({ type: k })}>{CLOSURE_TYPE[k]}</button>
        ))}
      </div>
      <p className="muted small">{CLOSURE_HINT[c.type]}.</p>
      <label className="field">Motivo
        <input autoFocus value={c.title} onChange={(e) => set({ title: e.target.value })}
          placeholder={c.type === 'festivo' ? 'Navidad, fiesta local…' : c.type === 'cierre' ? 'Cierre de fábrica, inventario…' : 'Sin permiso de acceso, equipo en otra obra…'} />
      </label>
      <div className="field-row">
        <label className="field">Desde
          <input type="date" value={c.from} onChange={(e) => e.target.value && set({ from: e.target.value, to: c.to < e.target.value ? e.target.value : c.to })} />
        </label>
        <label className="field">Hasta
          <input type="date" value={c.to} min={c.from} onChange={(e) => e.target.value && set({ to: e.target.value })} />
        </label>
      </div>
      <SubSelect value={c.subdivisionId} onChange={(subdivisionId) => set({ subdivisionId })} />
      <p className="muted small">{days} {days === 1 ? 'día' : 'días'}. Se marcan en el calendario y en la planificación; «Todo el proyecto» sale con cualquier filtro.</p>
    </Shell>
  );
}

function RiskForm({ id, draft }: { id?: string; draft?: Partial<Risk> }) {
  const existing = useProject((s) => (id ? s.entities.risk[id] : undefined));
  const filterSub = useView((s) => s.filters.subdivisionId);
  const people = usePeople();
  const [r, setR] = useState<Risk>(() => existing ? { ...existing } : {
    id: newId(), type: 'riesgo', title: '', description: '', probability: 2, impact: 2, ownerId: null, status: 'abierto',
    response: '', due: null, subdivisionId: filterSub, createdAt: Date.now(), ...draft,
  });
  const set = (c: Partial<Risk>) => setR({ ...r, ...c });
  const level = scoreLevel(riskScore(r));
  const noun = r.type === 'riesgo' ? 'riesgo' : 'incidencia';
  return (
    <Shell title={existing ? `Editar ${noun}` : r.type === 'riesgo' ? 'Nuevo riesgo' : 'Nueva incidencia'} isNew={!existing} canSave={!!r.title.trim()}
      onSave={() => upsert('risk', { ...r, title: r.title.trim() })}
      onDelete={() => void askDelete(`«${r.title}»`, 'risk', r.id)}>
      <div className="segmented" role="radiogroup" aria-label="Tipo">
        {(Object.keys(RISK_TYPE) as RiskType[]).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={r.type === k} className={r.type === k ? 'on' : ''} onClick={() => set({ type: k })}>{RISK_TYPE[k]}</button>
        ))}
      </div>
      <label className="field">{r.type === 'riesgo' ? 'Qué puede pasar' : 'Qué ha pasado'}
        <input autoFocus value={r.title} onChange={(e) => set({ title: e.target.value })} placeholder={r.type === 'riesgo' ? 'Retraso en el suministro de cuadros' : 'El cliente no da acceso a la sala'} />
      </label>
      <label className="field">Detalle
        <textarea rows={2} value={r.description} onChange={(e) => set({ description: e.target.value })} />
      </label>
      <div className="field-row">
        <label className="field">Probabilidad
          <select value={r.probability} onChange={(e) => set({ probability: Number(e.target.value) as Level })}>
            {([1, 2, 3] as Level[]).map((l) => <option key={l} value={l}>{LEVEL[l]}</option>)}
          </select>
        </label>
        <label className="field">Impacto
          <select value={r.impact} onChange={(e) => set({ impact: Number(e.target.value) as Level })}>
            {([1, 2, 3] as Level[]).map((l) => <option key={l} value={l}>{LEVEL[l]}</option>)}
          </select>
        </label>
        <div className="field">Exposición<span className={`score ${level}`}>{level.charAt(0).toUpperCase() + level.slice(1)} · {riskScore(r)}</span></div>
      </div>
      <label className="field">{r.type === 'riesgo' ? 'Plan de respuesta' : 'Cómo se resuelve'}
        <textarea rows={2} value={r.response} onChange={(e) => set({ response: e.target.value })} />
      </label>
      <div className="field-row">
        <label className="field">Responsable
          <select value={r.ownerId ?? ''} onChange={(e) => set({ ownerId: e.target.value || null })}>
            <option value="">Sin asignar</option>
            {people.map((p) => <option key={p.id} value={p.id}>{personLabel(p)}</option>)}
          </select>
        </label>
        <label className="field">Estado
          <select value={r.status} onChange={(e) => set({ status: e.target.value as RiskStatus })}>
            {(Object.keys(RISK_STATUS) as RiskStatus[]).map((k) => <option key={k} value={k}>{RISK_STATUS[k]}</option>)}
          </select>
        </label>
      </div>
      <div className="field-row">
        <label className="field">Revisar el
          <input type="date" value={r.due ?? ''} onChange={(e) => set({ due: e.target.value || null })} />
        </label>
        <SubSelect value={r.subdivisionId} onChange={(subdivisionId) => set({ subdivisionId })} />
      </div>
    </Shell>
  );
}

function DecisionForm({ id, draft }: { id?: string; draft?: Partial<Decision> }) {
  const existing = useProject((s) => (id ? s.entities.decision[id] : undefined));
  const filterSub = useView((s) => s.filters.subdivisionId);
  const [d, setD] = useState<Decision>(() => existing ? { ...existing } : {
    id: newId(), title: '', description: '', decidedBy: '', date: today(), subdivisionId: filterSub, createdAt: Date.now(), ...draft,
  });
  const set = (c: Partial<Decision>) => setD({ ...d, ...c });
  return (
    <Shell title={existing ? 'Editar decisión' : 'Nueva decisión'} isNew={!existing} canSave={!!d.title.trim()}
      onSave={() => upsert('decision', { ...d, title: d.title.trim() })}
      onDelete={() => void askDelete(`la decisión «${d.title}»`, 'decision', d.id)}>
      <label className="field">Qué se ha decidido
        <input autoFocus value={d.title} onChange={(e) => set({ title: e.target.value })} placeholder="Se adelanta la prueba de la planta 2 al lunes" />
      </label>
      <label className="field">Contexto y motivo
        <textarea rows={4} value={d.description} onChange={(e) => set({ description: e.target.value })} placeholder="Alternativas que se valoraron y por qué se eligió esta" />
      </label>
      <div className="field-row">
        <label className="field">Quién lo decidió
          <input value={d.decidedBy} onChange={(e) => set({ decidedBy: e.target.value })} placeholder="Cliente, PM, comité…" />
        </label>
        <label className="field">Fecha
          <input type="date" value={d.date ?? ''} onChange={(e) => set({ date: e.target.value || null })} />
        </label>
      </div>
      <SubSelect value={d.subdivisionId} onChange={(subdivisionId) => set({ subdivisionId })} />
    </Shell>
  );
}

/**
 * Ficha del proyecto o de una subdivisión: cliente, responsable, objetivo y fechas. La de una
 * subdivisión deja ver (en gris) lo que hereda del proyecto si se deja vacío.
 */
export function ProjectInfoDialog({ onClose, subdivisionId = null }: { onClose: () => void; subdivisionId?: string | null }) {
  const infos = useProject((s) => s.entities.projectInfo);
  const subsMap = useProject((s) => s.entities.subdivision);
  const subs = useSubdivisions().filter((x) => !isGeneral(x));
  const load = (sub: string | null): ProjectInfo => { const id = infoId(sub, subsMap); return { ...blankInfo(id), ...infos[id] }; };
  const [sub, setSub] = useState<string | null>(() => (infoId(subdivisionId, subsMap) === PROJECT_INFO_ID ? null : subdivisionId));
  const [p, setP] = useState<ProjectInfo>(() => load(sub));
  const base = infos[PROJECT_INFO_ID];
  const set = (c: Partial<ProjectInfo>) => setP({ ...p, ...c });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const inherit = (v: string | null | undefined) => (sub && v ? `${v} (del proyecto)` : undefined);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="dialog task-dialog" onSubmit={(e) => {
        e.preventDefault();
        // La valoración se guarda tal y como esté ahora (puede haber cambiado en el Resumen).
        const cur = useProject.getState().entities.projectInfo[p.id];
        upsert('projectInfo', { ...p, health: cur?.health ?? p.health, healthNote: cur?.healthNote ?? p.healthNote, updatedAt: Date.now() });
        onClose();
      }}>
        <h3>{sub ? `Ficha de ${subsMap[sub]?.name ?? 'la subdivisión'}` : 'Ficha del proyecto'}</h3>
        {subs.length > 0 && (
          <label className="field">Ficha de
            <select value={sub ?? ''} onChange={(e) => { const v = e.target.value || null; setSub(v); setP(load(v)); }}>
              <option value="">Todo el proyecto</option>
              {subs.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
        )}
        <div className="field-row">
          <label className="field">Cliente
            <input autoFocus value={p.client} onChange={(e) => set({ client: e.target.value })} placeholder={inherit(base?.client)} />
          </label>
          <label className="field">Responsable
            <input value={p.manager} onChange={(e) => set({ manager: e.target.value })} placeholder={inherit(base?.manager) ?? (sub ? 'Jefe de obra, encargado…' : 'Project manager')} />
          </label>
        </div>
        <label className="field">Objetivo
          <textarea rows={3} value={p.objective} onChange={(e) => set({ objective: e.target.value })}
            placeholder={sub ? 'Qué hay que entregar en esta subdivisión' : 'Qué hay que entregar y cómo se sabe que está terminado'} />
        </label>
        <div className="field-row">
          <label className="field">Inicio
            <input type="date" value={p.start ?? ''} onChange={(e) => set({ start: e.target.value || null })} />
          </label>
          <label className="field">Fin previsto
            <input type="date" value={p.end ?? ''} min={p.start ?? undefined} onChange={(e) => set({ end: e.target.value || null })} />
          </label>
        </div>
        <p className="muted small">
          {sub
            ? `Lo que se deje vacío se toma de la ficha del proyecto${base?.start || base?.end ? ` (plazo ${[base?.start && fmtShort(base.start), base?.end && fmtShort(base.end)].filter(Boolean).join(' – ')})` : ''}. El estado de la subdivisión se pone en el Resumen con ella filtrada.`
            : 'Con las fechas, el Resumen compara el plazo transcurrido con el trabajo completado.'}
        </p>
        <div className="dialog-buttons">
          <span style={{ flex: 1 }} />
          <button type="button" onClick={onClose}>Cancelar</button>
          <button type="submit" className="primary">Guardar</button>
        </div>
      </form>
    </div>
  );
}
