// Spazi → Casa: le stanze di casa. Attivarne una aggiunge agli impegni di oggi
// "Pulire e riordinare: <stanza>"; quando lo segni fatto la stanza torna a posto.
import { useState } from 'react';
import { Icon } from '../lib/icons.jsx';
import { useApp } from '../lib/ctx.js';
import { sfx } from '../lib/sound.js';
import { SubHeader } from './Extras.jsx';
import { SectionTitle } from '../components/ui.jsx';
import { isDone, diffDays, uid } from '../lib/model.js';

// Stanze suggerite, con un'icona riconoscibile per ciascuna.
export const ROOM_PRESETS = [
  { name: 'Cucina', icon: 'CookingPot' },
  { name: 'Soggiorno', icon: 'Sofa' },
  { name: 'Camera da letto', icon: 'BedDouble' },
  { name: 'Bagno', icon: 'Bath' },
  { name: 'Secondo bagno', icon: 'Toilet' },
  { name: 'Cameretta', icon: 'Baby' },
  { name: 'Studio', icon: 'Briefcase' },
  { name: 'Sala da pranzo', icon: 'UtensilsCrossed' },
  { name: 'Ingresso', icon: 'DoorOpen' },
  { name: 'Lavanderia', icon: 'WashingMachine' },
  { name: 'Ripostiglio', icon: 'Package' },
  { name: 'Cabina armadio', icon: 'Shirt' },
  { name: 'Balcone', icon: 'Flower2' },
  { name: 'Giardino', icon: 'Trees' },
  { name: 'Garage', icon: 'Car' },
  { name: 'Cantina', icon: 'Warehouse' },
];
const ROOM_ICONS = [...new Set([...ROOM_PRESETS.map((r) => r.icon), 'Bed', 'Armchair', 'Lamp', 'Tv', 'Refrigerator', 'Dumbbell', 'Gamepad2', 'Fence', 'House'])];

// Indovina l'icona dal nome ("cucinotto" → pentola, "bagno ospiti" → vasca…).
function guessIcon(name) {
  const n = name.toLowerCase();
  const rules = [
    [/cucin/, 'CookingPot'],
    [/soggiorn|salotto|living|salone/, 'Sofa'],
    [/camera|letto/, 'BedDouble'],
    [/bagno ospiti|secondo bagno|wc|toilette/, 'Toilet'],
    [/bagn|doccia/, 'Bath'],
    [/camerett|bimb|bambin/, 'Baby'],
    [/studio|ufficio/, 'Briefcase'],
    [/pranzo/, 'UtensilsCrossed'],
    [/ingress|corridoi/, 'DoorOpen'],
    [/lavanderia|bucato/, 'WashingMachine'],
    [/ripostigl|sgabuzz/, 'Package'],
    [/armadi|guardaroba/, 'Shirt'],
    [/balcon|terrazz/, 'Flower2'],
    [/giardin|cortile/, 'Trees'],
    [/garage|box/, 'Car'],
    [/cantina|soffitt|mansard/, 'Warehouse'],
    [/palestra/, 'Dumbbell'],
  ];
  return rules.find(([re]) => re.test(n))?.[1] || 'House';
}

const taskTitle = (room) => `Pulire e riordinare: ${room.name}`;

export function HouseView({ onBack }) {
  const { items, areas, settings, today, actions } = useApp();
  const rooms = settings.rooms || [];
  const [editing, setEditing] = useState(!rooms.length);
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('');
  const [picking, setPicking] = useState(null); // stanza di cui sto scegliendo l'icona

  const roomTasks = (r) => items.filter((it) => it.room === r.id);
  const openTask = (r) => roomTasks(r).find((it) => !isDone(it));
  const lastDone = (r) =>
    roomTasks(r)
      .filter((it) => isDone(it) && it.doneAt)
      .map((it) => new Date(it.doneAt))
      .sort((a, b) => b - a)[0];
  const casaArea = areas.find((a) => /^casa$/i.test(a.name || ''));

  const saveRooms = (list) => actions.saveSettings({ rooms: list });

  function addRoom(n = name, ic = icon) {
    const clean = n.trim();
    if (!clean) return;
    if (rooms.some((r) => r.name.toLowerCase() === clean.toLowerCase())) {
      actions.toast(`${clean} c’è già.`);
      return;
    }
    sfx.done();
    saveRooms([...rooms, { id: uid(), name: clean, icon: ic || guessIcon(clean) }]);
    setName('');
    setIcon('');
  }

  function activate(r) {
    sfx.ring();
    const it = {
      type: 'impegno',
      title: taskTitle(r),
      room: r.id,
      area: casaArea?.id || null,
      priority: 'normale',
      when: { kind: 'date', date: today, time: null },
    };
    actions.save({ ...newRoomTask(it) });
    actions.toast(`${r.name}: aggiunta agli impegni di oggi.`);
  }

  function newRoomTask(partial) {
    const now = Date.now();
    return {
      id: uid(),
      notes: '',
      status: 'todo',
      recur: '',
      checklist: [],
      links: [],
      waitingFor: '',
      someday: false,
      doneLog: [],
      createdAt: now,
      updatedAt: now,
      ...partial,
    };
  }

  function remove(r) {
    sfx.remove();
    saveRooms(rooms.filter((x) => x.id !== r.id));
    actions.toast(`Stanza “${r.name}” tolta.`, { undo: () => saveRooms([...(settings.rooms || []).filter((x) => x.id !== r.id), r]) });
  }

  const missing = ROOM_PRESETS.filter((p) => !rooms.some((r) => r.name.toLowerCase() === p.name.toLowerCase()));
  const active = rooms.filter((r) => openTask(r)).length;

  return (
    <div className="view spaces house">
      <SubHeader title="Casa" onBack={onBack} onAdd={editing ? null : () => setEditing(true)} addLabel="Stanze" />
      <p className="sheet-intro">
        Tocca una stanza per metterla negli impegni di oggi: “pulire e riordinare”. Quando la segni fatta, la stanza torna in ordine.
        {active ? ` Oggi: ${active} ${active === 1 ? 'stanza' : 'stanze'}.` : ''}
      </p>

      {rooms.length > 0 && (
        <div className="rooms">
          {rooms.map((r) => {
            const t = openTask(r);
            const last = lastDone(r);
            const days = last ? diffDays(today, last.toISOString().slice(0, 10)) : null;
            const late = t && t.when?.kind === 'date' && t.when.date < today;
            return (
              <div key={r.id} className={`room ${t ? 'on' : ''}`}>
                <button
                  className="room-main"
                  aria-pressed={!!t}
                  aria-label={t ? `Segna fatta: ${r.name}` : `Metti in oggi: ${r.name}`}
                  onClick={() => (t ? actions.toggleDone(t) : activate(r))}
                >
                  <span className="room-icon">
                    <Icon name={r.icon || 'House'} size={30} strokeWidth={1.5} />
                  </span>
                  <strong>{r.name}</strong>
                  <span className="room-sub">
                    {t
                      ? late
                        ? 'Rimasta indietro · tocca quando è fatta'
                        : 'Oggi · tocca quando è fatta'
                      : days == null
                        ? 'Mai fatta con Opifex'
                        : days === 0
                          ? 'Sistemata oggi'
                          : days === 1
                            ? 'Sistemata ieri'
                            : `Sistemata ${days} giorni fa`}
                  </span>
                </button>
                {t && (
                  <button
                    className="room-x"
                    aria-label={`Togli da oggi: ${r.name}`}
                    onClick={() => {
                      sfx.close();
                      actions.remove(t);
                    }}
                  >
                    <Icon name="X" size={16} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {editing && (
        <section className="rooms-edit">
          <SectionTitle right={rooms.length ? <button className="btn ghost small" onClick={() => setEditing(false)}>Fatto</button> : null}>Le tue stanze</SectionTitle>

          {rooms.map((r) => (
            <div key={r.id} className="room-edit-row">
              <button className="icon-btn boxed" aria-label={`Cambia icona: ${r.name}`} onClick={() => setPicking(picking === r.id ? null : r.id)}>
                <Icon name={r.icon || 'House'} size={20} />
              </button>
              <input
                className="input"
                defaultValue={r.name}
                aria-label="Nome della stanza"
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v && v !== r.name) saveRooms(rooms.map((x) => (x.id === r.id ? { ...x, name: v } : x)));
                }}
              />
              <button className="icon-btn" aria-label={`Togli: ${r.name}`} onClick={() => remove(r)}>
                <Icon name="Trash2" size={18} />
              </button>
              {picking === r.id && (
                <div className="room-icons">
                  {ROOM_ICONS.map((ic) => (
                    <button
                      key={ic}
                      className={`icon-btn boxed ${r.icon === ic ? 'sel' : ''}`}
                      aria-label={ic}
                      onClick={() => {
                        sfx.tap();
                        saveRooms(rooms.map((x) => (x.id === r.id ? { ...x, icon: ic } : x)));
                        setPicking(null);
                      }}
                    >
                      <Icon name={ic} size={20} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}

          <form
            className="room-add"
            onSubmit={(e) => {
              e.preventDefault();
              addRoom();
            }}
          >
            <span className="room-add-icon">
              <Icon name={icon || (name.trim() ? guessIcon(name) : 'Plus')} size={20} />
            </span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nuova stanza (es. Cucina)" aria-label="Nuova stanza" />
            <button className="btn primary" type="submit" disabled={!name.trim()}>
              Aggiungi
            </button>
          </form>

          {missing.length > 0 && (
            <>
              <p className="field-hint">Oppure tocca per aggiungere:</p>
              <div className="room-presets">
                {missing.map((p) => (
                  <button key={p.name} className="chip" onClick={() => addRoom(p.name, p.icon)}>
                    <Icon name={p.icon} size={16} /> {p.name}
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
