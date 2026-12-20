// Spazi → Casa: le stanze di casa. Attivarne una aggiunge agli impegni di oggi
// "Pulire e riordinare: <stanza>"; quando lo segni fatto la stanza torna a posto.
import { tr } from '../lib/i18n.js';
import { useState } from 'react';
import { Icon } from '../lib/icons.jsx';
import { useApp } from '../lib/ctx.js';
import { sfx } from '../lib/sound.js';
import { SubHeader } from './Extras.jsx';
import { SectionTitle } from '../components/ui.jsx';
import { isDone, diffDays, uid } from '../lib/model.js';

// Stanze suggerite, con un'icona riconoscibile per ciascuna.
export const ROOM_PRESETS = [
  { name: tr('Cucina'), icon: 'CookingPot' },
  { name: tr('Soggiorno'), icon: 'Sofa' },
  { name: tr('Camera da letto'), icon: 'BedDouble' },
  { name: tr('Bagno'), icon: 'Bath' },
  { name: tr('Secondo bagno'), icon: 'Toilet' },
  { name: tr('Cameretta'), icon: 'Baby' },
  { name: tr('Studio'), icon: 'Briefcase' },
  { name: tr('Sala da pranzo'), icon: 'UtensilsCrossed' },
  { name: tr('Ingresso'), icon: 'DoorOpen' },
  { name: tr('Lavanderia'), icon: 'WashingMachine' },
  { name: tr('Ripostiglio'), icon: 'Package' },
  { name: tr('Cabina armadio'), icon: 'Shirt' },
  { name: tr('Balcone'), icon: 'Flower2' },
  { name: tr('Giardino'), icon: 'Trees' },
  { name: tr('Garage'), icon: 'Car' },
  { name: tr('Cantina'), icon: 'Warehouse' },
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

const taskTitle = (room) => tr('Pulire e riordinare: {0}', room.name);

export function HouseView({ onBack }) {
  const { allItems: items, areas, settings, today, actions, groups, groupActions } = useApp();
  const mineRooms = (settings.rooms || []).map((r) => ({ ...r, gid: null }));
  // Stanze condivise: stanno nel documento del gruppo, i loro impegni sono del gruppo.
  const rooms = [...mineRooms, ...groups.flatMap((g) => (g.rooms || []).map((r) => ({ ...r, gid: g.id, gname: g.name })))];
  const roomsOf = (gid) => rooms.filter((r) => (r.gid || null) === (gid || null)).map(({ gid: _g, gname: _n, ...r }) => r);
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

  const saveRooms = (list, gid = null) => (gid ? groupActions.save(gid, { rooms: list }) : actions.saveSettings({ rooms: list }));
  // Aggiorna una stanza nel posto dove sta (mia o del gruppo).
  const updateRoom = (r, patch) => saveRooms(roomsOf(r.gid).map((x) => (x.id === r.id ? { ...x, ...patch } : x)), r.gid);
  // Sposta una stanza tra "mia" e un gruppo.
  function moveRoom(r, gid) {
    const { gid: from, gname: _n, ...plain } = r;
    if ((from || null) === (gid || null)) return;
    sfx.tap();
    saveRooms([...roomsOf(gid), plain], gid);
    saveRooms(roomsOf(from).filter((x) => x.id !== r.id), from);
  }

  function addRoom(n = name, ic = icon) {
    const clean = n.trim();
    if (!clean) return;
    if (rooms.some((r) => r.name.toLowerCase() === clean.toLowerCase())) {
      actions.toast(tr('{0} c’è già.', clean));
      return;
    }
    sfx.done();
    saveRooms([...roomsOf(null), { id: uid(), name: clean, icon: ic || guessIcon(clean) }]);
    setName('');
    setIcon('');
  }

  function activate(r) {
    sfx.ring();
    const it = {
      type: 'impegno',
      title: taskTitle(r),
      room: r.id,
      group: r.gid || null,
      area: r.gid ? null : casaArea?.id || null,
      priority: 'normale',
      when: { kind: 'date', date: today, time: null },
    };
    actions.save({ ...newRoomTask(it) });
    actions.toast(tr('{0}: aggiunta agli impegni di oggi.', r.name));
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
    const before = roomsOf(r.gid);
    saveRooms(before.filter((x) => x.id !== r.id), r.gid);
    actions.toast(tr('Stanza “{0}” tolta.', r.name), { undo: () => saveRooms(before, r.gid) });
  }

  const missing = ROOM_PRESETS.filter((p) => !rooms.some((r) => r.name.toLowerCase() === p.name.toLowerCase()));
  const active = rooms.filter((r) => openTask(r)).length;

  return (
    <div className="view spaces house">
      <SubHeader title={tr('Casa')} onBack={onBack} onAdd={editing ? null : () => setEditing(true)} addLabel={tr('Stanze')} />
      <p className="sheet-intro">
        {tr('Tocca una stanza per metterla negli impegni di oggi: “pulire e riordinare”. Quando la segni fatta, la stanza torna in ordine.')}
        {active ? tr(' Oggi: {0} {1}.', active, active === 1 ? tr('stanza') : tr('stanze')) : ''}
      </p>

      {rooms.length > 0 && (
        <div className="rooms">
          {rooms.map((r) => {
            const t = openTask(r);
            const last = lastDone(r);
            const days = last ? diffDays(today, last.toISOString().slice(0, 10)) : null;
            const late = t && t.when?.kind === 'date' && t.when.date < today;
            return (
              <div key={`${r.gid || 'me'}-${r.id}`} className={`room ${t ? 'on' : ''}`}>
                <button
                  className="room-main"
                  aria-pressed={!!t}
                  aria-label={t ? tr('Segna fatta: {0}', r.name) : tr('Metti in oggi: {0}', r.name)}
                  onClick={() => (t ? actions.toggleDone(t) : activate(r))}
                >
                  <span className="room-icon">
                    <Icon name={r.icon || 'House'} size={30} strokeWidth={1.5} />
                  </span>
                  <strong>{r.name}</strong>
                  {r.gid && (
                    <span className="room-group">
                      <Icon name="Users" size={11} /> {r.gname}
                    </span>
                  )}
                  <span className="room-sub">
                    {t
                      ? late
                        ? tr('Rimasta indietro · tocca quando è fatta')
                        : tr('Oggi · tocca quando è fatta')
                      : days == null
                        ? tr('Mai fatta con Opifex')
                        : days === 0
                          ? tr('Sistemata oggi')
                          : days === 1
                            ? tr('Sistemata ieri')
                            : tr('Sistemata {0} giorni fa', days)}
                  </span>
                </button>
                {t && (
                  <button
                    className="room-x"
                    aria-label={tr('Togli da oggi: {0}', r.name)}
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
          <SectionTitle right={rooms.length ? <button className="btn ghost small" onClick={() => setEditing(false)}>{tr('Fatto')}</button> : null}>{tr('Le tue stanze')}</SectionTitle>

          {groups.length > 0 && <p className="field-hint">{tr('Il lucchetto vuol dire “solo tua”: toccalo per condividere la stanza con ')}{groups[0].name}. Le stanze condivise le vedete tutti, e chi la sistema la segna per tutti.</p>}
          {rooms.map((r) => (
            <div key={`${r.gid || 'me'}-${r.id}`} className="room-edit-row">
              <button className="icon-btn boxed" aria-label={tr('Cambia icona: {0}', r.name)} onClick={() => setPicking(picking === r.id ? null : r.id)}>
                <Icon name={r.icon || 'House'} size={20} />
              </button>
              <input
                className="input"
                defaultValue={r.name}
                aria-label={tr('Nome della stanza')}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v && v !== r.name) updateRoom(r, { name: v });
                }}
              />
              {groups.length > 0 && (
                <button
                  className={`icon-btn ${r.gid ? 'sel' : ''}`}
                  aria-label={r.gid ? tr('Non condividere più: {0}', r.name) : tr('Condividi con {0}: {1}', groups[0].name, r.name)}
                  title={r.gid ? tr('Condivisa con {0}', r.gname) : tr('Solo tua')}
                  onClick={() => moveRoom(r, r.gid ? null : groups[0].id)}
                >
                  <Icon name={r.gid ? 'Users' : 'Lock'} size={18} />
                </button>
              )}
              <button className="icon-btn" aria-label={tr('Togli: {0}', r.name)} onClick={() => remove(r)}>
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
                        updateRoom(r, { icon: ic });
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
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('Nuova stanza (es. Cucina)')} aria-label={tr('Nuova stanza')} />
            <button className="btn primary" type="submit" disabled={!name.trim()}>
              {tr('Aggiungi')}
            </button>
          </form>

          {missing.length > 0 && (
            <>
              <p className="field-hint">{tr('Oppure tocca per aggiungere:')}</p>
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
