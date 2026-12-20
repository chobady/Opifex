import { tr } from '../lib/i18n.js';
import { useState } from 'react';
import { Icon } from '../lib/icons.jsx';
import { useApp } from '../lib/ctx.js';
import { sfx } from '../lib/sound.js';
import { ItemRow } from '../components/ItemRow.jsx';
import { AreaRing } from '../components/Rings.jsx';
import { Empty, SectionTitle } from '../components/ui.jsx';
import { SubHeader, Someday, Achievements, Stats, ArchiveView, MonthView, DeadlinesView } from './Extras.jsx';
import { TYPES, isDone, sortItems, areaStats, newItem } from '../lib/model.js';
import { PeopleList } from '../components/People.jsx';
import { HouseView } from './House.jsx';
import { GroupView } from './Group.jsx';

const TILES = [
  { id: 'nota', text: tr('Pensieri ancora da ordinare') },
  { id: 'impegno', text: tr('Tutte le cose da fare') },
  { id: 'obiettivo', text: tr('Mete a cui stai lavorando') },
  { id: 'abitudine', text: tr('Cose da ripetere con costanza') },
  { id: 'problema', text: tr('Cose che non vanno, da risolvere') },
  { id: 'oggetto', text: tr('Cose che ti servono') },
];

const MORE = [
  { id: 'forse', icon: 'Hourglass', label: tr('Un giorno, forse'), text: tr('Idee e desideri senza fretta') },
  { id: 'traguardi', icon: 'Medal', label: tr('Traguardi'), text: tr('Le medaglie che hai sbloccato') },
  { id: 'statistiche', icon: 'ChartNoAxesColumn', label: tr('Statistiche'), text: tr('Cosa stai davvero facendo') },
  { id: 'mese', icon: 'CalendarRange', label: tr('Il tuo mese'), text: tr('Riepilogo di fine mese') },
  { id: 'archivio', icon: 'Archive', label: tr('Archivio'), text: tr('Tutto ciò che hai fatto, da cercare') },
  { id: 'scadenze', icon: 'CalendarClock', label: tr('Scadenze'), text: tr('Bollo, caldaia, bollette…') },
  { id: 'persone', icon: 'Users', label: tr('Persone'), text: tr('Chi aspetti, con chi hai cose in sospeso') },
  { id: 'revisione', icon: 'ClipboardCheck', label: tr('Revisione'), text: tr('La settimana in cinque minuti') },
];

const EMPTY_TEXT = {
  nota: tr('Quando un pensiero non è né un impegno né altro, finisce qui.'),
  impegno: tr('Nessun impegno aperto.'),
  obiettivo: tr('Scrivi il primo traguardo a cui vuoi arrivare.'),
  abitudine: tr('Aggiungi una cosa che vuoi fare con regolarità.'),
  problema: tr('Nessun problema aperto. Bene così.'),
  oggetto: tr('La lista delle cose che ti servono è vuota.'),
};

export function Spaces() {
  const { items, allItems, areas, today, actions, spaceTab, groups } = useApp();
  const sub = spaceTab;
  const [showDone, setShowDone] = useState(false);
  const setSub = (s) => {
    sfx.nav();
    setShowDone(false);
    actions.go('spazi', s);
  };

  if (sub === 'famiglia') return <GroupView onBack={() => setSub(null)} />;
  if (sub === 'casa') return <HouseView onBack={() => setSub(null)} />;
  if (sub === 'forse') return <Someday onBack={() => setSub(null)} />;
  if (sub === 'traguardi') return <Achievements onBack={() => setSub(null)} />;
  if (sub === 'statistiche') return <Stats onBack={() => setSub(null)} />;
  if (sub === 'persone')
    return (
      <div className="view spaces">
        <SubHeader title={tr('Persone')} onBack={() => setSub(null)} onAdd={() => actions.edit(newItem({ type: 'persona' }))} />
        <PeopleList />
      </div>
    );
  if (sub === 'mese') return <MonthView onBack={() => setSub(null)} />;
  if (sub === 'archivio') return <ArchiveView onBack={() => setSub(null)} />;
  if (sub === 'scadenze') return <DeadlinesView onBack={() => setSub(null)} />;

  if (sub === 'aree') {
    const sorted = [...areas].sort((a, b) => (a.order || 0) - (b.order || 0));
    return (
      <div className="view spaces">
        <SubHeader title={tr('Aree')} kicker={tr('Spazi')} onBack={() => setSub(null)} onAdd={() => actions.newArea()} />
        <div className="list">
          {sorted.map((a) => {
            const st = areaStats(items, a.id, today);
            return (
              <div key={a.id} className="area-line">
                <AreaRing area={a} stats={st} label={false} onClick={() => actions.openArea(a)} />
                <button className="row-main" onClick={() => actions.openArea(a)}>
                  <span className="row-title">{a.name}</span>
                  <span className="row-meta">
                    <span className="meta-bit">{st.open}{tr(' aperti')}</span>
                    <span className="meta-bit">{st.done}{tr(' fatti in 7 giorni')}</span>
                  </span>
                </button>
                <button className="icon-btn" aria-label={tr('Modifica area {0}', a.name)} onClick={() => actions.editArea(a)}>
                  <Icon name="Pencil" size={18} />
                </button>
              </div>
            );
          })}
        </div>
        {!sorted.length && (
          <Empty
            icon="LayoutGrid"
            title={tr('Nessuna area')}
            text={tr('Le aree sono le parti della tua vita: casa, lavoro, salute… Creane una e scegli la sua icona.')}
            action={
              <button className="btn primary" onClick={() => actions.newArea()}>
                <Icon name="Plus" size={18} />
                {tr('Nuova area')}
              </button>
            }
          />
        )}
      </div>
    );
  }

  if (sub && TYPES[sub]) {
    const all = items.filter((it) => it.type === sub && !it.someday);
    const open = sortItems(all.filter((it) => !isDone(it)));
    const done = all.filter(isDone).sort((a, b) => ((a.doneAt || '') < (b.doneAt || '') ? 1 : -1));
    const closable = sub !== 'impegno' && sub !== 'abitudine';
    return (
      <div className="view spaces">
        <SubHeader title={TYPES[sub].plural} kicker={tr('Spazi')} onBack={() => setSub(null)} onAdd={() => actions.create({ type: sub })} />
        <div className="list">
          {open.map((it) => (
            <div key={it.id} className="with-action">
              <ItemRow item={it} star={sub === 'impegno'} />
              {sub === 'problema' && (
                <button className="btn ghost opinion-btn" aria-label={tr('Chiedi un’opinione: {0}', it.title)} onClick={() => actions.advise(it)}>
                  <Icon name="Lightbulb" size={18} />
                  <span>{tr('Opinione')}</span>
                </button>
              )}
              {closable && (
                <button className="icon-btn boxed" aria-label={`${sub === 'oggetto' ? tr('Segna comprato') : tr('Segna chiuso')}: ${it.title}`} onClick={() => actions.toggleDone(it)}>
                  <Icon name="Check" size={18} />
                </button>
              )}
            </div>
          ))}
        </div>
        {!open.length && (
          <Empty
            icon={TYPES[sub].icon}
            title={tr('Niente qui')}
            text={EMPTY_TEXT[sub]}
            action={
              <button className="btn primary" onClick={() => actions.create({ type: sub })}>
                <Icon name="Plus" size={18} />
                {tr('Aggiungi')}
              </button>
            }
          />
        )}
        {done.length > 0 && (
          <section>
            <button className="collapse" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)}>
              <Icon name={showDone ? 'ChevronDown' : 'ChevronRight'} size={16} />
              {sub === 'oggetto' ? tr('Comprati') : sub === 'problema' ? tr('Risolti') : tr('Chiusi')} ({done.length})
            </button>
            {showDone && (
              <div className="list">
                {done.slice(0, 80).map((it) => (
                  <div key={it.id} className="with-action">
                    <ItemRow item={it} />
                    {closable && (
                      <button className="icon-btn boxed" aria-label={tr('Riapri: {0}', it.title)} onClick={() => actions.toggleDone(it)}>
                        <Icon name="ArrowLeft" size={18} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="view spaces">
      <header className="topbar">
        <div className="brand">
          <span className="kicker">{tr('Spazi')}</span>
          <h1>{tr('Tutto il resto')}</h1>
        </div>
        <button className="icon-btn boxed" aria-label={tr('Impostazioni')} onClick={() => actions.openSettings()}>
          <Icon name="Settings" />
        </button>
      </header>

      <div className="tiles">
        {TILES.map((t) => {
          const n = items.filter((it) => it.type === t.id && !isDone(it) && !it.someday).length;
          return (
            <button key={t.id} className="tile" onClick={() => setSub(t.id)}>
              <span className="tile-icon">
                <Icon name={TYPES[t.id].icon} size={22} />
              </span>
              <span className="tile-count">{n}</span>
              <strong>{TYPES[t.id].plural}</strong>
              <span className="tile-text">{t.text}</span>
            </button>
          );
        })}
        <button className="tile tile-areas" onClick={() => setSub('aree')}>
          <span className="tile-icon">
            <Icon name="LayoutGrid" size={22} />
          </span>
          <span className="tile-count">{areas.length}</span>
          <strong>{tr('Aree')}</strong>
          <span className="tile-text">{tr('Le parti della tua vita, con le loro icone')}</span>
        </button>
        <button className="tile tile-house" onClick={() => setSub('casa')}>
          <span className="tile-icon">
            <Icon name="House" size={22} />
          </span>
          <span className="tile-count">{items.filter((it) => it.room && !isDone(it)).length}</span>
          <strong>{tr('Casa')}</strong>
          <span className="tile-text">{tr('Le stanze da pulire e riordinare')}</span>
        </button>
        <button className="tile tile-group" onClick={() => setSub('famiglia')}>
          <span className="tile-icon">
            <Icon name="Users" size={22} />
          </span>
          <span className="tile-count">{allItems.filter((it) => it.group && !it.room && !isDone(it)).length}</span>
          <strong>{groups.length === 1 ? groups[0].name : tr('Famiglia')}</strong>
          <span className="tile-text">{groups.length ? tr('Cose in comune, e a chi toccano') : tr('Condividi impegni con chi vive con te')}</span>
        </button>
      </div>

      <SectionTitle>{tr('Per capire e ricordare')}</SectionTitle>
      <div className="tiles tiles-more">
        {MORE.map((m) => (
          <button key={m.id} className="tile" onClick={() => (m.id === 'revisione' ? actions.open('review') : setSub(m.id))}>
            <span className="tile-icon">
              <Icon name={m.icon} size={22} />
            </span>
            <strong>{m.label}</strong>
            <span className="tile-text">{m.text}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
