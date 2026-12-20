import { tr } from '../lib/i18n.js';
import { useMemo, useState } from 'react';
import { Icon } from '../lib/icons.jsx';
import { useApp } from '../lib/ctx.js';
import { sfx } from '../lib/sound.js';
import { Sheet, Chips, Field, Progress } from './ui.jsx';
import { PhotoStrip } from './Photos.jsx';
import { withWaiting } from './Waiting.jsx';
import { suggestSteps, estimateMinutes } from '../lib/ai.js';
import { cloudEnabled } from '../lib/firebase.js';
import { TYPES, TYPE_IDS, PRIORITIES, STATUSES, RECURS, ADVANCES, DURATIONS, durationLabel, HABIT_MODES, DEFAULT_HABIT, isDoable, uid, matches, todayStr, addDays, goalProgress, toNumber } from '../lib/model.js';

const WHEN = [
  { id: 'none', label: tr('Nessuna data') },
  { id: 'asap', label: tr('Prima possibile'), icon: 'Zap' },
  { id: 'date', label: tr('Data'), icon: 'CalendarDays' },
];

export function Editor({ item, isNew, banner, onSave, onAction, onDelete, onClose }) {
  const { areas, items, itemById, actions, today, groups, user } = useApp();
  const [d, setD] = useState(item);
  const [step, setStep] = useState('');
  const [linking, setLinking] = useState(false);
  const [q, setQ] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const [splitError, setSplitError] = useState('');
  const [estimate, setEstimate] = useState({ busy: false, text: '' });
  const set = (patch) => setD((cur) => ({ ...cur, ...patch }));
  const setWhen = (patch) => setD((cur) => ({ ...cur, when: { ...cur.when, ...patch } }));
  const doable = isDoable(d);
  const isHabit = d.type === 'abitudine';
  const isGoal = d.type === 'obiettivo';
  const habit = { ...DEFAULT_HABIT, ...(d.habit || {}) };
  const progress = isGoal ? goalProgress(d, itemById) : null;
  const linked = (d.links || []).map((id) => itemById[id]).filter(Boolean);
  const candidates = useMemo(
    () =>
      linking
        ? items.filter((it) => it.id !== d.id && it.type !== 'diario' && !(d.links || []).includes(it.id) && matches(it, q)).slice(0, 30)
        : [],
    [linking, items, d.id, d.links, q],
  );

  function save() {
    const title = d.title.trim();
    if (!title) {
      sfx.error();
      actions.toast(tr('Scrivi almeno un titolo.'));
      return;
    }
    if (needsWho()) return;
    const when = { ...d.when };
    if (when.kind !== 'date') {
      when.date = null;
      when.time = null;
    } else if (!when.date) {
      when.date = todayStr();
    }
    onSave(finalize(title, when));
  }

  function finalize(title, when) {
    let out = { ...d, title, when, recur: when.kind === 'date' ? d.recur : '' };
    if (out.status === 'waiting' && (out.waitingFor || '').trim()) out = withWaiting(out, out.waitingFor, items);
    if (d.type === 'abitudine') out = { ...out, when: { kind: 'none', date: null, time: null }, recur: '', habit };
    else out = { ...out, habit: d.habit };
    if (d.type === 'obiettivo' && d.measure) {
      const m = d.measure;
      out = { ...out, measure: { start: toNumber(m.start) ?? 0, current: toNumber(m.current) ?? toNumber(m.start) ?? 0, target: toNumber(m.target) ?? 0, unit: (m.unit || '').trim() } };
    } else out = { ...out, measure: null };
    return out;
  }

  function needsWho() {
    if (d.status === 'waiting' && isDoable(d) && d.type !== 'abitudine' && !(d.waitingFor || '').trim()) {
      sfx.error();
      actions.toast(tr('Scrivi in attesa di chi.'));
      document.getElementById('opifex-waiting')?.focus();
      return true;
    }
    return false;
  }

  function act(kind) {
    const title = d.title.trim();
    if (!title) {
      sfx.error();
      actions.toast(tr('Scrivi almeno un titolo.'));
      return;
    }
    if (needsWho()) return;
    const when = { ...d.when };
    if (when.kind !== 'date') {
      when.date = null;
      when.time = null;
    } else if (!when.date) when.date = todayStr();
    onAction(finalize(title, when), kind);
  }
  const setMeasure = (patch) => setD((cur) => ({ ...cur, measure: { start: '', current: '', target: '', unit: '', ...(cur.measure || {}), ...patch } }));

  // Su un elemento nuovo la data di oggi vale solo per gli impegni.
  function changeType(type) {
    if (!isNew) return set({ type });
    const w = d.when || {};
    const isDefault = w.kind === 'date' && w.date === todayStr() && !w.time;
    if (type !== 'impegno' && isDefault) return set({ type, when: { kind: 'none', date: null, time: null } });
    if (type === 'impegno' && (w.kind || 'none') === 'none') return set({ type, when: { kind: 'date', date: todayStr(), time: null } });
    set({ type });
  }

  async function splitSteps() {
    if (splitting) return;
    if (!(d.title || '').trim()) {
      setSplitError(tr('Scrivi prima il titolo: Gemini parte da lì.'));
      return;
    }
    setSplitting(true);
    setSplitError('');
    sfx.tap();
    try {
      const steps = await suggestSteps({ item: d, areas });
      const have = new Set((d.checklist || []).map((c) => c.t.trim().toLowerCase()));
      const fresh = steps.filter((t) => !have.has(t.trim().toLowerCase()));
      if (!fresh.length) setSplitError(tr('Gemini non ha trovato passi nuovi da aggiungere.'));
      else {
        setD((cur) => ({ ...cur, checklist: [...(cur.checklist || []), ...fresh.map((t) => ({ id: uid(), t, done: false }))] }));
        sfx.done();
      }
    } catch (err) {
      setSplitError(err.message || tr('Gemini non ha risposto. Riprova.'));
    } finally {
      setSplitting(false);
    }
  }

  async function guessDuration() {
    if (!(d.title || '').trim()) {
      setEstimate({ busy: false, text: tr('Scrivi prima il titolo.') });
      return;
    }
    setEstimate({ busy: true, text: '' });
    sfx.tap();
    try {
      const r = await estimateMinutes({ item: d, areas });
      if (!r.minutes) throw new Error(tr('Gemini non ha saputo stimarlo.'));
      setD((cur) => ({ ...cur, minutes: r.minutes }));
      setEstimate({ busy: false, text: tr('Stima di Gemini: {0}{1}', durationLabel(r.minutes), r.why ? `. ${r.why}` : '') });
    } catch (err) {
      setEstimate({ busy: false, text: err.message || tr('Gemini non ha risposto. Riprova.') });
    }
  }

  function addStep() {
    const t = step.trim();
    if (!t) return;
    set({ checklist: [...(d.checklist || []), { id: uid(), t, done: false }] });
    setStep('');
    sfx.tap();
  }

  const typeOptions = TYPE_IDS.map((id) => ({ id, label: TYPES[id].label, icon: TYPES[id].icon }));
  const prioOptions = PRIORITIES.map((p) => ({ id: p.id, label: p.label, className: `p-${p.id} prio-chip` }));
  const areaOptions = [{ id: '', label: tr('Nessuna') }, ...areas.map((a) => ({ id: a.id, label: a.name, icon: a.icon }))];

  return (
    <Sheet
      title={isNew ? tr('Nuovo: {0}', TYPES[d.type].label.toLowerCase()) : TYPES[d.type].label}
      kicker={banner ? null : isNew ? tr('Nuovo elemento') : tr('Modifica')}
      onClose={onClose}
      footer={
        <>
          {!isNew &&
            (confirmDelete ? (
              <button className="btn danger" onClick={() => onDelete(d)}>
                {tr('Conferma eliminazione')}
              </button>
            ) : (
              <button className="btn ghost" aria-label={tr('Elimina')} onClick={() => setConfirmDelete(true)}>
                <Icon name="Trash2" size={18} />
              </button>
            ))}
          <span className="grow" />
          <button className="btn ghost" onClick={onClose}>
            {tr('Annulla')}
          </button>
          <button className="btn primary" onClick={save}>
            {tr('Salva')}
          </button>
        </>
      }
    >
      {banner && (
        <div className="banner">
          <Icon name="Sparkles" size={18} />
          <span>{banner}</span>
        </div>
      )}

      {progress && (
        <div className="goal-progress">
          <Progress pct={progress.pct} />
          <span>{progress.label}</span>
        </div>
      )}

      <label className="field">
        <span className="field-label">{tr('Titolo')}</span>
        <input
          className="input title-input"
          value={d.title}
          onChange={(e) => set({ title: e.target.value })}
          placeholder={tr('Cosa c\'è da fare?')}
          autoFocus={isNew && !d.title}
        />
      </label>

      <Field label={tr('Tipo')}>
        <Chips options={typeOptions} value={d.type} onChange={changeType} label={tr('Tipo')} />
      </Field>

      <Field label={tr('Importanza')}>
        <Chips options={prioOptions} value={d.priority} onChange={(priority) => set({ priority })} label={tr('Importanza')} />
      </Field>

      <Field label={tr('Area')} hint={areas.length ? null : tr('Non hai ancora aree: le crei da Spazi › Aree.')}>
        <Chips options={areaOptions} value={d.area || ''} onChange={(area) => set({ area: area || null })} label={tr('Area')} />
      </Field>

      {(groups || []).length > 0 && ['impegno', 'problema', 'obiettivo'].includes(d.type) && (
        <Field label={tr('Condividi')} hint={d.group ? tr('Lo vedono tutti i membri del gruppo.') : null}>
          <Chips
            options={[{ id: '', label: tr('Solo io'), icon: 'Lock' }, ...groups.map((g) => ({ id: g.id, label: g.name, icon: 'Users' }))]}
            value={d.group || ''}
            onChange={(g) => set({ group: g || null, assignee: g ? d.assignee || null : null })}
            label={tr('Condividi')}
          />
          {d.group && (
            <>
              <span className="field-label sub">{tr('Chi lo fa')}</span>
              <Chips
                options={[
                  { id: '', label: tr('Chiunque') },
                  ...Object.entries(groups.find((g) => g.id === d.group)?.memberInfo || {}).map(([id, m]) => ({ id, label: id === user.uid ? tr('{0} (io)', m.name || tr('Io')) : m.name || m.email || tr('Membro') })),
                ]}
                value={d.assignee || ''}
                onChange={(a) => set({ assignee: a || null })}
                label={tr('Chi lo fa')}
              />
            </>
          )}
        </Field>
      )}

      <Field label={tr('Stato generale')} hint={d.someday ? tr('Non compare in Oggi né in Bacheca finché non lo riattivi.') : null}>
        <Chips
          options={[
            { id: 'on', label: tr('Attivo'), icon: 'Zap' },
            { id: 'someday', label: tr('Un giorno, forse'), icon: 'Hourglass' },
          ]}
          value={d.someday ? 'someday' : 'on'}
          onChange={(v) => set({ someday: v === 'someday' })}
          label={tr('Stato generale')}
        />
      </Field>

      {isHabit && (
        <Field label={tr('Quanto spesso')}>
          <Chips options={HABIT_MODES} value={habit.mode} onChange={(mode) => set({ habit: { ...habit, mode } })} label={tr('Frequenza')} />
          {habit.mode === 'times' && (
            <>
              <span className="field-label sub">{tr('Quante volte a settimana')}</span>
              <Chips
                options={[1, 2, 3, 4, 5, 6].map((n) => ({ id: String(n), label: String(n) }))}
                value={String(habit.perWeek)}
                onChange={(n) => set({ habit: { ...habit, perWeek: Number(n) } })}
                label={tr('Volte a settimana')}
              />
            </>
          )}
        </Field>
      )}

      {isGoal && (
        <Field label={tr('Come lo misuri?')} hint={d.measure ? null : tr('Con le tappe il progresso si calcola da solo: passi e impegni collegati fatti, sul totale.')}>
          <Chips
            options={[
              { id: 'steps', label: tr('Con le tappe'), icon: 'ListTodo' },
              { id: 'measure', label: tr('Con un numero'), icon: 'Gauge' },
            ]}
            value={d.measure ? 'measure' : 'steps'}
            onChange={(v) => set({ measure: v === 'measure' ? { start: '', current: '', target: '', unit: '', ...(d.measure || {}) } : null })}
            label={tr('Misura')}
          />
          {d.measure && (
            <div className="measure-grid">
              <label>
                <span className="field-label sub">{tr('Parti da')}</span>
                <input className="input" inputMode="decimal" value={d.measure.start ?? ''} onChange={(e) => setMeasure({ start: e.target.value })} placeholder={tr('es. 82')} />
              </label>
              <label>
                <span className="field-label sub">{tr('Adesso')}</span>
                <input className="input" inputMode="decimal" value={d.measure.current ?? ''} onChange={(e) => setMeasure({ current: e.target.value })} placeholder={tr('es. 80')} />
              </label>
              <label>
                <span className="field-label sub">{tr('Arrivo')}</span>
                <input className="input" inputMode="decimal" value={d.measure.target ?? ''} onChange={(e) => setMeasure({ target: e.target.value })} placeholder={tr('es. 75')} />
              </label>
              <label>
                <span className="field-label sub">{tr('Unità')}</span>
                <input className="input" value={d.measure.unit ?? ''} onChange={(e) => setMeasure({ unit: e.target.value })} placeholder={tr('kg, €, libri…')} />
              </label>
            </div>
          )}
        </Field>
      )}

      {!isHabit && (
      <Field label={tr('Quando')}>
        <Chips options={WHEN} value={d.when.kind} onChange={(kind) => setWhen({ kind, date: kind === 'date' ? d.when.date || today : d.when.date })} label={tr('Quando')} />
        {d.when.kind === 'date' && (
          <>
            <div className="when-grid">
              <label>
                <span className="sr-only">{tr('Giorno')}</span>
                <input className="input" type="date" value={d.when.date || ''} onChange={(e) => setWhen({ date: e.target.value })} />
              </label>
              <label>
                <span className="sr-only">{tr('Ora (facoltativa)')}</span>
                <input className="input" type="time" value={d.when.time || ''} onChange={(e) => setWhen({ time: e.target.value || null })} />
              </label>
            </div>
            <div className="quick-dates">
              <button type="button" className="link-btn" onClick={() => setWhen({ date: today })}>
                {tr('Oggi')}
              </button>
              <button type="button" className="link-btn" onClick={() => setWhen({ date: addDays(today, 1) })}>
                {tr('Domani')}
              </button>
              <button type="button" className="link-btn" onClick={() => setWhen({ date: addDays(today, 7) })}>
                {tr('Tra una settimana')}
              </button>
              {d.when.time && (
                <button type="button" className="link-btn" onClick={() => setWhen({ time: null })}>
                  {tr('Togli l’ora')}
                </button>
              )}
            </div>
            <span className="field-label sub">{tr('Si ripete')}</span>
            <Chips options={RECURS} value={d.recur || ''} onChange={(recur) => set({ recur })} label={tr('Ripetizione')} />
            <span className="field-label sub">{tr('Mostralo “In arrivo” prima')}</span>
            <Chips options={ADVANCES} value={String(d.advanceDays || 0)} onChange={(v) => set({ advanceDays: Number(v) })} label={tr('Anticipo')} />
          </>
        )}
      </Field>
      )}

      {(d.type === 'impegno' || isHabit) && (
        <Field label={isHabit ? tr('Quanto dura') : tr('Quanto ci vuole')} hint={d.slips >= 3 ? tr('Rimandato {0} volte: forse va spezzato in passi più piccoli.', d.slips) : null}>
          <Chips
            options={[{ id: '', label: tr('Non so') }, ...DURATIONS.map((m) => ({ id: String(m), label: durationLabel(m) }))]}
            value={DURATIONS.includes(d.minutes) ? String(d.minutes) : d.minutes ? 'x' : ''}
            onChange={(v) => set({ minutes: v ? Number(v) : null })}
            label={tr('Durata')}
          />
          {cloudEnabled && !isHabit && (
            <button type="button" className={`btn ghost split-btn ${estimate.busy ? 'busy' : ''}`} onClick={guessDuration} disabled={estimate.busy}>
              <Icon name={estimate.busy ? 'LoaderCircle' : 'Timer'} size={18} />
              {estimate.busy ? tr('Gemini sta stimando…') : tr('Stima la durata con Gemini')}
            </button>
          )}
          {estimate.text && <p className="field-hint">{estimate.text}</p>}
        </Field>
      )}

      {doable && !isHabit && (
        <Field label={tr('Stato')}>
          <Chips options={STATUSES} value={d.status} onChange={(status) => set({ status })} label={tr('Stato')} />
          {d.status === 'waiting' && (
            <>
            <span className="field-label sub">{tr('In attesa di chi? (obbligatorio)')}</span>
            <input
              id="opifex-waiting"
              className={`input ${(d.waitingFor || '').trim() ? '' : 'needs'}`}
              value={d.waitingFor || ''}
              onChange={(e) => set({ waitingFor: e.target.value })}
              placeholder={tr('es. Marco, il commercialista…')}
              aria-label={tr('In attesa di chi')}
              aria-required="true"
              list="opifex-people"
              autoFocus={!item.waitingFor}
            />
            <datalist id="opifex-people">
              {items.filter((it) => it.type === 'persona').map((p) => (
                <option key={p.id} value={p.title} />
              ))}
            </datalist>
            </>
          )}
        </Field>
      )}

      {d.type === 'oggetto' && (
        <div className="when-grid">
          <label className="field">
            <span className="field-label">{tr('Prezzo')}</span>
            <input className="input" value={d.price || ''} onChange={(e) => set({ price: e.target.value })} placeholder={tr('es. 25 €')} inputMode="decimal" />
          </label>
          <label className="field">
            <span className="field-label">{tr('Link o negozio')}</span>
            <input className="input" value={d.url || ''} onChange={(e) => set({ url: e.target.value })} placeholder={tr('dove comprarlo')} />
          </label>
        </div>
      )}

      {!isNew && d.type === 'problema' && (
        <button type="button" className="btn primary wide advise-btn" onClick={() => act('advise')}>
          <Icon name="Lightbulb" size={18} />
          {d.advice ? tr('Rivedi le soluzioni dell’assistente') : tr('Chiedi un’opinione all’assistente')}
        </button>
      )}

      {!isNew && (d.type === 'impegno' || (isHabit && (d.checklist || []).length > 0)) && d.status !== 'done' && (
        <button type="button" className="btn ghost wide" onClick={() => act('focus')}>
          <Icon name={isHabit ? 'Play' : 'Timer'} size={18} />
          {isHabit ? tr('Avvia la routine') : tr('Concentrati su questo')}
        </button>
      )}

      <Field label={tr('Foto')} hint={d.type === 'problema' ? tr('L’assistente guarda anche le foto quando gli chiedi un’opinione.') : null}>
        <PhotoStrip ids={d.photos || []} onChange={(photos) => set({ photos })} />
      </Field>

      <label className="field">
        <span className="field-label">{tr('Note')}</span>
        <textarea className="input" rows={3} value={d.notes || ''} onChange={(e) => set({ notes: e.target.value })} placeholder={tr('Dettagli, idee, cosa hai già provato…')} />
      </label>

      <Field label={isHabit ? tr('Passi della routine') : tr('Passi')} hint={isHabit && !(d.checklist || []).length ? tr('Aggiungi dei passi e diventa una routine da seguire in ordine.') : null}>
        {(d.checklist || []).map((c) => (
          <div key={c.id} className={`step ${c.done ? 'done' : ''}`}>
            <button
              type="button"
              className="step-check"
              aria-pressed={c.done}
              aria-label={c.done ? tr('Segna da fare: {0}', c.t) : tr('Segna fatto: {0}', c.t)}
              onClick={() => {
                sfx.tap();
                set({ checklist: d.checklist.map((x) => (x.id === c.id ? { ...x, done: !x.done } : x)) });
              }}
            >
              <Icon name={c.done ? 'SquareCheck' : 'Square'} size={20} />
            </button>
            <span className="step-text">{c.t}</span>
            <button type="button" className="icon-btn small" aria-label={tr('Togli: {0}', c.t)} onClick={() => set({ checklist: d.checklist.filter((x) => x.id !== c.id) })}>
              <Icon name="X" size={16} />
            </button>
          </div>
        ))}
        <div className="step-add">
          <input
            className="input"
            value={step}
            onChange={(e) => setStep(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addStep();
              }
            }}
            placeholder={tr('Aggiungi un passo')}
            aria-label={tr('Nuovo passo')}
          />
          <button type="button" className="btn ghost" onClick={addStep} aria-label={tr('Aggiungi passo')}>
            <Icon name="Plus" size={18} />
          </button>
        </div>
        {cloudEnabled && !isHabit && (
          <button type="button" className={`btn ghost split-btn ${splitting ? 'busy' : ''}`} onClick={splitSteps} disabled={splitting}>
            <Icon name={splitting ? 'LoaderCircle' : 'Sparkles'} size={18} />
            {splitting ? tr('Gemini sta spacchettando…') : (d.checklist || []).length ? tr('Altri passi con Gemini') : tr('Spacchetta in passi con Gemini')}
          </button>
        )}
        {splitError && <p className="field-hint split-error">{splitError}</p>}
      </Field>

      <Field label={tr('Collegati')} hint={isNew ? tr('Potrai collegare altri elementi dopo aver salvato.') : null}>
        {linked.map((it) => (
          <div key={it.id} className="linked">
            <Icon name={TYPES[it.type]?.icon} size={18} />
            <span className="linked-title">{it.title}</span>
            <span className="linked-type">{TYPES[it.type]?.label}</span>
            <button type="button" className="icon-btn small" aria-label={tr('Scollega: {0}', it.title)} onClick={() => set({ links: d.links.filter((x) => x !== it.id) })}>
              <Icon name="Unlink" size={16} />
            </button>
          </div>
        ))}
        {!isNew && (d.type === 'obiettivo' || d.type === 'problema') && (
          <button type="button" className="btn ghost wide" onClick={() => act('newLinked')}>
            <Icon name="Plus" size={18} />
            {d.type === 'obiettivo' ? tr('Aggiungi una tappa (impegno collegato)') : tr('Aggiungi un impegno collegato')}
          </button>
        )}
        {!isNew &&
          (linking ? (
            <div className="link-picker">
              <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Cerca un elemento da collegare')} aria-label={tr('Cerca elemento')} autoFocus />
              <div className="link-results">
                {candidates.map((it) => (
                  <button
                    type="button"
                    key={it.id}
                    className="linked pick"
                    onClick={() => {
                      sfx.tap();
                      set({ links: [...(d.links || []), it.id] });
                      setLinking(false);
                      setQ('');
                    }}
                  >
                    <Icon name={TYPES[it.type]?.icon} size={18} />
                    <span className="linked-title">{it.title}</span>
                    <span className="linked-type">{TYPES[it.type]?.label}</span>
                  </button>
                ))}
                {!candidates.length && <span className="field-hint">{tr('Nessun elemento trovato.')}</span>}
              </div>
            </div>
          ) : (
            <button type="button" className="btn ghost wide" onClick={() => setLinking(true)}>
              <Icon name="Link2" size={18} />
              {tr('Collega a un altro elemento')}
            </button>
          ))}
      </Field>
    </Sheet>
  );
}
