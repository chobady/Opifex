import { tr } from '../lib/i18n.js';
import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../lib/icons.jsx';
import { useApp } from '../lib/ctx.js';
import { sfx } from '../lib/sound.js';
import { ItemRow } from '../components/ItemRow.jsx';
import { Empty, SectionTitle, Progress } from '../components/ui.jsx';
import { BADGES } from '../lib/badges.js';
import {
  TYPES, longDate, shortDate, addDays, startOfWeek, fromStr, doneEvents, habitStreak, habitRate, goalProgress,
  isDone, isOverdue, parsePrice, money, diffDays, PRIORITIES, monthLabel,
} from '../lib/model.js';

export function SubHeader({ title, kicker = tr('Spazi'), onBack, onAdd, addLabel = tr('Nuovo') }) {
  return (
    <header className="topbar">
      <button className="icon-btn boxed" aria-label={tr('Indietro')} onClick={onBack}>
        <Icon name="ChevronLeft" />
      </button>
      <div className="brand grow">
        <span className="kicker">{kicker}</span>
        <h1>{title}</h1>
      </div>
      {onAdd && (
        <button className="btn primary" onClick={onAdd}>
          <Icon name="Plus" size={18} />
          {addLabel}
        </button>
      )}
    </header>
  );
}

/* ---------- un giorno, forse ---------- */
export function Someday({ onBack }) {
  const { items, actions } = useApp();
  const list = items.filter((it) => it.someday && it.type !== 'diario');
  const groups = Object.keys(TYPES)
    .map((t) => ({ type: t, list: list.filter((it) => it.type === t) }))
    .filter((g) => g.list.length);
  return (
    <div className="view spaces">
      <SubHeader title={tr('Un giorno, forse')} onBack={onBack} onAdd={() => actions.create({ someday: true })} />
      <p className="sheet-intro">{tr('Idee e desideri senza fretta. Non compaiono in Oggi né in Bacheca: quando sei pronto li riattivi.')}</p>
      {groups.map((g) => (
        <section key={g.type}>
          <SectionTitle right={<span className="section-note">{g.list.length}</span>}>{TYPES[g.type].plural}</SectionTitle>
          <div className="list">
            {g.list.map((it) => (
              <div key={it.id} className="with-action">
                <ItemRow item={it} />
                <button
                  className="icon-btn boxed"
                  aria-label={tr('Riattiva: {0}', it.title)}
                  onClick={() => {
                    sfx.reply();
                    actions.save({ ...it, someday: false });
                    actions.toast(tr('Riattivato.'));
                  }}
                >
                  <Icon name="Undo2" size={18} />
                </button>
              </div>
            ))}
          </div>
        </section>
      ))}
      {!list.length && (
        <Empty
          icon="Hourglass"
          title={tr('Nessuna idea in attesa')}
          text={tr('Nell’editor di qualsiasi elemento scegli “Un giorno, forse” per parcheggiarlo qui.')}
          action={
            <button className="btn primary" onClick={() => actions.create({ someday: true })}>
              <Icon name="Plus" size={18} />
              {tr('Aggiungi un’idea')}
            </button>
          }
        />
      )}
    </div>
  );
}

/* ---------- traguardi ---------- */
export function Achievements({ onBack }) {
  const { settings } = useApp();
  const known = settings.badges || {};
  const got = BADGES.filter((b) => known[b.id]).length;
  return (
    <div className="view spaces">
      <SubHeader title={tr('Traguardi')} onBack={onBack} />
      <div className="medal-summary">
        <strong>{got}</strong>
        <span>di {BADGES.length} medaglie</span>
        <Progress pct={got / BADGES.length} />
      </div>
      <div className="medals">
        {BADGES.map((b) => {
          const on = !!known[b.id];
          return (
            <div key={b.id} className={`medal t${b.tier} ${on ? 'on' : ''}`} title={b.text}>
              <span className="medal-art">
                <Icon name={on ? b.icon : 'Lock'} size={26} />
              </span>
              <strong>{b.name}</strong>
              <span className="medal-text">{b.text}</span>
              {on && <span className="medal-date">{shortDate(known[b.id])}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- statistiche ---------- */
const SPANS = [
  { id: 7, label: tr('{0} giorni', 7) },
  { id: 30, label: tr('{0} giorni', 30) },
  { id: 90, label: tr('{0} giorni', 90) },
];

export function Stats({ onBack }) {
  const { items, areas, today, itemById } = useApp();
  const [span, setSpan] = useState(30);
  const from = addDays(today, -(span - 1));

  const data = useMemo(() => {
    const events = doneEvents(items).filter((e) => e.day >= from && e.day <= today);
    const impegni = events.filter((e) => e.item.type === 'impegno');
    const byDay = {};
    events.forEach((e) => (byDay[e.day] = (byDay[e.day] || 0) + 1));
    // Fino a 31 giorni una barra al giorno, oltre una barra a settimana.
    const bars = [];
    if (span <= 31) for (let i = 0; i < span; i += 1) bars.push({ key: addDays(from, i), n: byDay[addDays(from, i)] || 0, label: String(fromStr(addDays(from, i)).getDate()) });
    else {
      const weeks = {};
      Object.entries(byDay).forEach(([d, n]) => (weeks[startOfWeek(d)] = (weeks[startOfWeek(d)] || 0) + n));
      for (let w = startOfWeek(from); w <= today; w = addDays(w, 7)) bars.push({ key: w, n: weeks[w] || 0, label: shortDate(w) });
    }
    const weekday = [0, 0, 0, 0, 0, 0, 0];
    events.forEach((e) => (weekday[(fromStr(e.day).getDay() + 6) % 7] += 1));
    const names = [tr('lunedì'), tr('martedì'), tr('mercoledì'), tr('giovedì'), tr('venerdì'), tr('sabato'), tr('domenica')];
    const bestDay = Math.max(...weekday) > 0 ? names[weekday.indexOf(Math.max(...weekday))] : null;
    const byPrio = PRIORITIES.map((p) => ({ ...p, n: impegni.filter((e) => e.item.priority === p.id).length }));
    const areaCount = {};
    events.forEach((e) => (areaCount[e.item.area || ''] = (areaCount[e.item.area || ''] || 0) + 1));
    const byArea = Object.entries(areaCount)
      .map(([id, n]) => ({ id, n, name: areas.find((a) => a.id === id)?.name || tr('Senza area'), icon: areas.find((a) => a.id === id)?.icon || 'Circle' }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 8);
    const habits = items.filter((it) => it.type === 'abitudine' && !it.someday).map((h) => ({ h, rate: habitRate(h, today, span), streak: habitStreak(h, today) }));
    const goals = items.filter((it) => it.type === 'obiettivo' && !isDone(it) && !it.someday).map((g) => ({ g, p: goalProgress(g, itemById) })).filter((x) => x.p);
    const open = items.filter((it) => it.type === 'impegno' && !isDone(it) && !it.someday);
    const oldest = open.reduce((o, it) => (!o || (it.createdAt || 0) < (o.createdAt || 0) ? it : o), null);
    const bought = items.filter((it) => it.type === 'oggetto' && isDone(it) && it.paidOn && it.paidOn >= from);
    const spent = bought.reduce((n, it) => n + (parsePrice(it.paid) || 0), 0);
    return {
      total: events.length,
      avg: events.length / span,
      bars,
      max: Math.max(1, ...bars.map((b) => b.n)),
      bestDay,
      byPrio,
      byArea,
      maxArea: Math.max(1, ...byArea.map((a) => a.n)),
      habits,
      goals,
      open: open.length,
      late: open.filter((it) => isOverdue(it, today)).length,
      oldest: oldest ? { title: oldest.title, days: diffDays(today, new Date(oldest.createdAt || Date.now()).toISOString().slice(0, 10)) } : null,
      bought: bought.length,
      spent,
    };
  }, [items, areas, today, from, span, itemById]);

  return (
    <div className="view spaces">
      <SubHeader title={tr('Statistiche')} onBack={onBack} />
      <div className="chips segmented" role="group" aria-label={tr('Periodo')}>
        {SPANS.map((s) => (
          <button
            key={s.id}
            className={`chip ${span === s.id ? 'on' : ''}`}
            aria-pressed={span === s.id}
            onClick={() => {
              sfx.tap();
              setSpan(s.id);
            }}
          >
            {s.label}
          </button>
        ))}
      </div>

      <div className="stat-grid">
        <div className="stat-card">
          <span className="stat-num">{data.total}</span>
          <span className="stat-label">{tr('cose completate')}</span>
        </div>
        <div className="stat-card">
          <span className="stat-num">{data.avg.toFixed(1)}</span>
          <span className="stat-label">{tr('al giorno')}</span>
        </div>
        <div className="stat-card">
          <span className="stat-num">{data.open}</span>
          <span className="stat-label">{tr('impegni aperti')}{data.late ? tr(', {0} scaduti', data.late) : ''}</span>
        </div>
        <div className="stat-card">
          <span className="stat-num small">{data.bestDay || '—'}</span>
          <span className="stat-label">{tr('giorno più produttivo')}</span>
        </div>
      </div>

      <section>
        <SectionTitle>{tr('Completate nel tempo')}</SectionTitle>
        <div className="bar-chart" role="img" aria-label={tr('Cose completate: {0} negli ultimi {1} giorni', data.total, span)}>
          {data.bars.map((b) => (
            <span key={b.key} className="bar-col" title={`${b.label}: ${b.n}`}>
              <i style={{ height: `${Math.max(b.n ? 6 : 2, (b.n / data.max) * 100)}%` }} className={b.n ? 'on' : ''} />
              {(span <= 7 || data.bars.length <= 14) && <em>{b.label}</em>}
            </span>
          ))}
        </div>
      </section>

      <section>
        <SectionTitle>{tr('Per importanza')}</SectionTitle>
        <div className="hbars">
          {data.byPrio.map((p) => (
            <div key={p.id} className={`hbar p-${p.id}`}>
              <span className="hbar-label">{p.label}</span>
              <span className="hbar-track">
                <i style={{ width: `${(p.n / Math.max(1, ...data.byPrio.map((x) => x.n))) * 100}%` }} />
              </span>
              <span className="hbar-n">{p.n}</span>
            </div>
          ))}
        </div>
      </section>

      {data.byArea.length > 0 && (
        <section>
          <SectionTitle>{tr('Per area')}</SectionTitle>
          <div className="hbars">
            {data.byArea.map((a) => (
              <div key={a.id || 'none'} className="hbar area">
                <span className="hbar-label">
                  <Icon name={a.icon} size={14} /> {a.name}
                </span>
                <span className="hbar-track">
                  <i style={{ width: `${(a.n / data.maxArea) * 100}%` }} />
                </span>
                <span className="hbar-n">{a.n}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {data.habits.length > 0 && (
        <section>
          <SectionTitle>{tr('Abitudini')}</SectionTitle>
          <div className="hbars">
            {data.habits.map(({ h, rate, streak }) => (
              <div key={h.id} className="hbar habit">
                <span className="hbar-label">{h.title}</span>
                <span className="hbar-track">
                  <i style={{ width: `${Math.round((rate || 0) * 100)}%` }} />
                </span>
                <span className="hbar-n">{rate == null ? '—' : `${Math.round(rate * 100)}%`}</span>
                {streak.n > 0 && (
                  <span className="hbar-streak">
                    <Icon name="Flame" size={12} /> {streak.n}
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {data.goals.length > 0 && (
        <section>
          <SectionTitle>{tr('Obiettivi in corso')}</SectionTitle>
          <div className="hbars">
            {data.goals.map(({ g, p }) => (
              <div key={g.id} className="hbar goal">
                <span className="hbar-label">{g.title}</span>
                <span className="hbar-track">
                  <i style={{ width: `${Math.round(p.pct * 100)}%` }} />
                </span>
                <span className="hbar-n">{Math.round(p.pct * 100)}%</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <SectionTitle>{tr('Altro')}</SectionTitle>
        <ul className="facts">
          {data.oldest && data.oldest.days > 0 && (
            <li>
              {tr('L’impegno aperto da più tempo è “')}{data.oldest.title}”: {data.oldest.days} {data.oldest.days === 1 ? tr('giorno') : tr('giorni')}.
            </li>
          )}
          {data.bought > 0 && (
            <li>
              {tr('Hai comprato ')}{data.bought} {data.bought === 1 ? tr('cosa') : tr('cose')}{tr(' dalla lista')}{data.spent > 0 ? tr(', per {0}', money(data.spent)) : ''}.
            </li>
          )}
          {!data.oldest && !data.bought && <li>{tr('Più usi Opifex, più cose compaiono qui.')}</li>}
        </ul>
      </section>
    </div>
  );
}

/* ---------- archivio ---------- */
export function ArchiveView({ onBack }) {
  const { items, areaById, today, actions } = useApp();
  const [q, setQ] = useState('');
  const [habits, setHabits] = useState(false);
  const events = useMemo(() => {
    const t = q.trim().toLowerCase();
    return doneEvents(items)
      .filter((e) => habits || e.item.type !== 'abitudine')
      .filter((e) => !t || `${e.item.title} ${e.item.notes || ''}`.toLowerCase().includes(t))
      .sort((a, b) => (a.day < b.day ? 1 : -1));
  }, [items, q, habits]);
  const last = q.trim() && events[0];
  let month = '';
  return (
    <div className="view spaces">
      <SubHeader title={tr('Archivio')} onBack={onBack} />
      <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Cerca tra le cose fatte… (es. caldaia)')} aria-label={tr('Cerca nell\'archivio')} />
      <label className="toggle-line">
        <input type="checkbox" checked={habits} onChange={(e) => setHabits(e.target.checked)} />
        {tr('Mostra anche le abitudini')}
      </label>
      {last && (
        <div className="advice-summary">
          <Icon name="History" size={20} />
          <p>
            {tr('L’ultima volta: ')}<strong>{last.item.title}</strong>, {longDate(last.day).toLowerCase()} ({diffDays(today, last.day) === 0 ? tr('oggi') : tr('{0} giorni fa', diffDays(today, last.day))}).
          </p>
        </div>
      )}
      <div className="archive">
        {events.slice(0, 400).map((e, i) => {
          const m = e.day.slice(0, 7);
          const head = m !== month;
          month = m;
          const area = areaById[e.item.area];
          return (
            <div key={`${e.item.id}-${e.day}-${i}`}>
              {head && <h3 className="archive-month">{monthLabel(`${m}-01`)}</h3>}
              <button className={`archive-row p-${e.item.priority}`} onClick={() => actions.edit(e.item)}>
                <span className="archive-day">{shortDate(e.day)}</span>
                <Icon name={TYPES[e.item.type]?.icon || 'Circle'} size={15} />
                <span className="archive-title">{e.item.title}</span>
                {area && (
                  <span className="archive-area">
                    <Icon name={area.icon} size={13} />
                  </span>
                )}
              </button>
            </div>
          );
        })}
      </div>
      {!events.length && <Empty icon="Archive" title={q ? tr('Niente trovato') : tr('Archivio vuoto')} text={q ? tr('Prova con un’altra parola.') : tr('Qui finisce tutto quello che completi.')} />}
    </div>
  );
}

/* ---------- riepilogo del mese ---------- */
export function MonthView({ onBack }) {
  const { items, settings, today, actions, areas } = useApp();
  const [month, setMonth] = useState(() => (Number(today.slice(8)) <= 5 ? addDays(`${today.slice(0, 8)}01`, -1).slice(0, 7) : today.slice(0, 7)));
  useEffect(() => {
    const last = addDays(`${today.slice(0, 8)}01`, -1).slice(0, 7);
    if (month === last && settings.monthSeen !== last) actions.saveSettings({ monthSeen: last });
  }, [month, today, settings.monthSeen, actions]);
  const shift = (n) => {
    sfx.tap();
    const [y, m] = month.split('-').map(Number);
    const d = new Date(y, m - 1 + n, 1);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };
  const r = useMemo(() => {
    const inM = (d) => (d || '').startsWith(month);
    const ev = doneEvents(items).filter((e) => inM(e.day));
    const tasks = ev.filter((e) => e.item.type !== 'abitudine');
    const checks = ev.filter((e) => e.item.type === 'abitudine');
    const byHabit = {};
    checks.forEach((e) => (byHabit[e.item.id] = { it: e.item, n: (byHabit[e.item.id]?.n || 0) + 1 }));
    const topHabits = Object.values(byHabit).sort((a, b) => b.n - a.n).slice(0, 3);
    const byDay = {};
    ev.forEach((e) => (byDay[e.day] = (byDay[e.day] || 0) + 1));
    const best = Object.entries(byDay).sort((a, b) => b[1] - a[1])[0];
    const byArea = {};
    tasks.forEach((e) => e.item.area && (byArea[e.item.area] = (byArea[e.item.area] || 0) + 1));
    const topArea = Object.entries(byArea).sort((a, b) => b[1] - a[1])[0];
    const medals = BADGES.filter((b) => inM(settings.badges?.[b.id]));
    const spent = items.filter((it) => it.type === 'oggetto' && inM(it.paidOn)).reduce((n, it) => n + (parsePrice(it.paid) || 0), 0);
    return {
      tasks: tasks.length,
      critical: tasks.filter((e) => e.item.priority === 'critico').length,
      checks: checks.length,
      topHabits,
      perfect: (settings.perfectDays || []).filter(inM).length,
      activeDays: Object.keys(byDay).length,
      best,
      topArea: topArea ? { area: areas.find((a) => a.id === topArea[0]), n: topArea[1] } : null,
      medals,
      spent,
      goals: items.filter((it) => it.type === 'obiettivo' && isDone(it) && inM(it.doneAt)),
    };
  }, [items, month, settings, areas]);
  const name = monthLabel(`${month}-01`);
  return (
    <div className="view spaces">
      <SubHeader title={tr('Il tuo mese')} onBack={onBack} />
      <div className="month-nav">
        <button className="icon-btn boxed" aria-label={tr('Mese prima')} onClick={() => shift(-1)}>
          <Icon name="ChevronLeft" />
        </button>
        <strong>{name}</strong>
        <button className="icon-btn boxed" aria-label={tr('Mese dopo')} disabled={month >= today.slice(0, 7)} onClick={() => shift(1)}>
          <Icon name="ChevronRight" />
        </button>
      </div>
      <div className="stat-grid">
        <div className="stat-card">
          <span className="stat-num">{r.tasks}</span>
          <span className="stat-label">{tr('cose completate')}{r.critical ? tr(', {0} critiche', r.critical) : ''}</span>
        </div>
        <div className="stat-card">
          <span className="stat-num">{r.perfect}</span>
          <span className="stat-label">{tr('giorni con gli anelli chiusi')}</span>
        </div>
        <div className="stat-card">
          <span className="stat-num">{r.checks}</span>
          <span className="stat-label">{tr('volte le tue abitudini')}</span>
        </div>
        <div className="stat-card">
          <span className="stat-num">{r.activeDays}</span>
          <span className="stat-label">{tr('giorni attivi')}</span>
        </div>
      </div>
      {r.medals.length > 0 && (
        <section>
          <SectionTitle>{tr('Medaglie del mese')}</SectionTitle>
          <div className="medals">
            {r.medals.map((b) => (
              <div key={b.id} className={`medal t${b.tier} on`}>
                <span className="medal-art">
                  <Icon name={b.icon} size={26} />
                </span>
                <strong>{b.name}</strong>
              </div>
            ))}
          </div>
        </section>
      )}
      <section>
        <SectionTitle>{tr('In breve')}</SectionTitle>
        <ul className="facts">
          {r.goals.length > 0 && <li>{tr('Obiettivi raggiunti: ')}{r.goals.map((g) => g.title).join(', ')}.</li>}
          {r.best && (
            <li>
              {tr('Il giorno più pieno è stato ')}{longDate(r.best[0]).toLowerCase()}{tr(', con ')}{r.best[1]}{tr(' cose fatte.')}
            </li>
          )}
          {r.topArea?.area && (
            <li>
              {tr('L’area più curata: ')}{r.topArea.area.name} ({r.topArea.n}).
            </li>
          )}
          {r.topHabits.length > 0 && <li>{tr('Abitudini più costanti: ')}{r.topHabits.map((h) => `${h.it.title} (${h.n})`).join(', ')}.</li>}
          {r.spent > 0 && <li>{tr('Spesi per le cose della lista: ')}{money(r.spent)}.</li>}
          {!r.tasks && !r.checks && <li>{tr('Niente registrato in ')}{name}.</li>}
        </ul>
      </section>
    </div>
  );
}

/* ---------- scadenze ricorrenti ---------- */
const TEMPLATES = [
  { title: tr('Bollo auto'), icon: 'Car', recur: 'yearly', advanceDays: 14 },
  { title: tr('Revisione auto'), icon: 'Car', recur: 'yearly', advanceDays: 30 },
  { title: tr('Assicurazione auto'), icon: 'ShieldCheck', recur: 'yearly', advanceDays: 30 },
  { title: tr('Manutenzione caldaia'), icon: 'Flame', recur: 'yearly', advanceDays: 30 },
  { title: tr('Cambio filtri condizionatore'), icon: 'Thermometer', recur: 'yearly', advanceDays: 14 },
  { title: tr('Rinnovo abbonamento'), icon: 'Repeat', recur: 'yearly', advanceDays: 7 },
  { title: tr('Bolletta'), icon: 'Zap', recur: 'monthly', advanceDays: 3 },
  { title: tr('Affitto'), icon: 'House', recur: 'monthly', advanceDays: 3 },
];

export function DeadlinesView({ onBack }) {
  const { items, today, actions } = useApp();
  const list = items
    .filter((it) => !isDone(it) && !it.someday && it.when?.kind === 'date' && it.when.date && (it.recur === 'yearly' || it.recur === 'monthly' || it.advanceDays > 0))
    .sort((a, b) => (a.when.date < b.when.date ? -1 : 1));
  const add = (t) =>
    actions.create(
      { title: t.title, recur: t.recur, advanceDays: t.advanceDays, priority: 'importante', when: { kind: 'date', date: addDays(today, 30) } },
      { banner: tr('Metti la data della prossima scadenza: poi te la ricordo in anticipo, ogni volta.') },
    );
  return (
    <div className="view spaces">
      <SubHeader title={tr('Scadenze')} onBack={onBack} onAdd={() => add({ title: '', recur: 'yearly', advanceDays: 14 })} addLabel={tr('Nuova')} />
      <p className="sheet-intro">{tr('Cose che tornano ogni mese o ogni anno. Te le ricordo in anticipo (compaiono in Oggi sotto “In arrivo”), e quando le segni fatte passano da sole alla volta dopo.')}</p>
      <div className="list">
        {list.map((it) => (
          <div key={it.id} className="deadline-line">
            <span className={`deadline-when ${diffDays(it.when.date, today) <= (it.advanceDays || 0) ? 'near' : ''}`}>
              <strong>{shortDate(it.when.date)}</strong>
              <em>{diffDays(it.when.date, today) < 0 ? tr('scaduta') : diffDays(it.when.date, today) === 0 ? tr('oggi') : tr('tra {0} gg', diffDays(it.when.date, today))}</em>
            </span>
            <ItemRow item={it} />
          </div>
        ))}
      </div>
      {!list.length && <p className="hint-line">{tr('Nessuna scadenza ancora. Parti da uno di questi:')}</p>}
      <SectionTitle>{tr('Aggiungi al volo')}</SectionTitle>
      <div className="template-grid">
        {TEMPLATES.map((t) => (
          <button key={t.title} className="template" onClick={() => add(t)}>
            <Icon name={t.icon} size={18} />
            <span>{t.title}</span>
            <em>{t.recur === 'yearly' ? tr('ogni anno') : tr('ogni mese')}</em>
          </button>
        ))}
      </div>
    </div>
  );
}
