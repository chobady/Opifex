import { tr, LANG, setLang } from './lib/i18n.js';
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppCtx } from './lib/ctx.js';
import { Icon } from './lib/icons.jsx';
import { sfx } from './lib/sound.js';
import { store } from './lib/store.js';
import { cloudEnabled, onAuth, lastUser, idToken } from './lib/firebase.js';
import { newItem, complete, reopen, isDone, todayStr, relativeDate, uid, toggleHabitDay, habitStreak, doneOn, TYPES } from './lib/model.js';
import { morningFacts, fallbackMorning } from './lib/morning.js';
import { morningSummary } from './lib/ai.js';
import { isNative, nativeListeners, notifyPermission, syncReminders, registerPush } from './lib/native.js';
import { buildReminders } from './lib/reminders.js';
import { BADGES, badgeStats, earnedBadges } from './lib/badges.js';
import { Today } from './views/Today.jsx';
import { Login, Logo } from './views/Login.jsx';
// Le parti che non servono all'apertura arrivano in pacchetti separati, quando le apri.
function lazyNamed(load, name) {
  return lazy(() => load().then((m) => ({ default: m[name] })));
}
// Dopo l'avvio scarico in sottofondo le parti piu' usate, cosi' poi si aprono all'istante.
function preload() {
  const run = () => {
    import('./components/Editor.jsx');
    import('./components/Sheets.jsx');
    import('./views/Board.jsx');
    import('./views/Calendar.jsx');
    import('./views/Spaces.jsx');
  };
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 3000 });
  else setTimeout(run, 1500);
}
const Calendar = lazyNamed(() => import('./views/Calendar.jsx'), 'Calendar');
const Board = lazyNamed(() => import('./views/Board.jsx'), 'Board');
const Spaces = lazyNamed(() => import('./views/Spaces.jsx'), 'Spaces');
const Assistant = lazyNamed(() => import('./views/Assistant.jsx'), 'Assistant');
const Editor = lazyNamed(() => import('./components/Editor.jsx'), 'Editor');
const Proposals = lazyNamed(() => import('./components/Sheets.jsx'), 'Proposals');
const SearchSheet = lazyNamed(() => import('./components/Sheets.jsx'), 'SearchSheet');
const AreaSheet = lazyNamed(() => import('./components/Sheets.jsx'), 'AreaSheet');
const AreaEditor = lazyNamed(() => import('./components/Sheets.jsx'), 'AreaEditor');
const SettingsSheet = lazyNamed(() => import('./components/Sheets.jsx'), 'SettingsSheet');
const BoughtSheet = lazyNamed(() => import('./components/Sheets.jsx'), 'BoughtSheet');
const Advisor = lazyNamed(() => import('./components/Advisor.jsx'), 'Advisor');
const Focus = lazyNamed(() => import('./components/Focus.jsx'), 'Focus');
const PersonSheet = lazyNamed(() => import('./components/People.jsx'), 'PersonSheet');
const WaitingSheet = lazyNamed(() => import('./components/Waiting.jsx'), 'WaitingSheet');
const CatchUp = lazyNamed(() => import('./components/Review.jsx'), 'CatchUp');
const TimeSheet = lazyNamed(() => import('./components/Review.jsx'), 'TimeSheet');
const WeeklyReview = lazyNamed(() => import('./components/Review.jsx'), 'WeeklyReview');

const NAV = [
  { id: 'oggi', label: tr('Oggi'), icon: 'CircleDot' },
  { id: 'calendario', label: tr('Calendario'), icon: 'CalendarDays' },
  { id: 'bacheca', label: tr('Bacheca'), icon: 'Columns3' },
  { id: 'spazi', label: tr('Spazi'), icon: 'LayoutGrid' },
  { id: 'assistente', label: tr('Assistente'), icon: 'Sparkles' },
];

export default function App() {
  // Se sei gia' entrato da questo telefono parto subito con l'ultimo utente;
  // Firebase conferma (o ti rimanda al login) appena si e' caricato.
  const [user, setUser] = useState(cloudEnabled ? lastUser() || undefined : { uid: 'local', email: null });
  useEffect(() => (cloudEnabled ? onAuth((u) => setUser(u || null)) : undefined), []);
  if (user === undefined)
    return (
      <div className="splash">
        <Logo size={88} />
      </div>
    );
  if (!user) return <Login />;
  return <Shell key={user.uid} user={user} />;
}

function useToday() {
  const [today, setToday] = useState(todayStr);
  useEffect(() => {
    const tick = () => setToday((t) => (t === todayStr() ? t : todayStr()));
    const id = setInterval(tick, 60000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return today;
}

function Shell({ user }) {
  const [data, setData] = useState({ items: [], areas: [], settings: {}, groups: [], ready: false });
  const [syncError, setSyncError] = useState(false);
  const [view, setView] = useState('oggi');
  const [spaceTab, setSpaceTab] = useState(null);
  const [editor, setEditor] = useState(null);
  const [proposals, setProposals] = useState(null);
  const [sheet, setSheet] = useState(null);
  const [toast, setToast] = useState(null);
  const [focus, setFocus] = useState(null);
  const [chat, setChat] = useState([]);
  const today = useToday();
  const toastTimer = useRef(null);

  useEffect(() => store.subscribe(user.uid, setData, () => setSyncError(true)), [user.uid]);
  useEffect(preload, []);

  // App Android: registro il telefono per le notifiche delle assegnazioni e salvo il suo codice
  // nel gruppo (cosi' chi ti assegna qualcosa sa dove mandare l'avviso).
  const groupIds = (data.groups || []).map((g) => g.id).join(',');
  useEffect(() => {
    if (!isNative() || !data.ready || !groupIds) return;
    registerPush((x) => openRef.current(x)).then((token) => {
      if (!token) return;
      for (const g of data.groups || []) {
        const info = g.memberInfo?.[user.uid] || {};
        const list = Array.isArray(info.push) ? info.push : [];
        if (list[0] === token && info.lang === LANG) continue;
        store.setMemberInfo(g.id, user.uid, { ...info, push: [token, ...list.filter((t) => t !== token)].slice(0, 3), lang: LANG }).catch(() => {});
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.ready, groupIds, user.uid]);

  // Lingua salvata nell'account (scelta su un altro dispositivo): la applico e ricarico una volta.
  useEffect(() => {
    const want = data.settings.lang;
    if (!data.ready || (want !== 'it' && want !== 'en') || want === LANG) return;
    try {
      if (sessionStorage.getItem('opifex.langReload') === want) return;
      sessionStorage.setItem('opifex.langReload', want);
    } catch {
      return;
    }
    setLang(want);
    location.reload();
  }, [data.ready, data.settings.lang]);

  // App Android: promemoria programmati sul telefono (si ricalcolano a ogni modifica).
  const [nativeTick, setNativeTick] = useState(0);
  useEffect(() => {
    if (!isNative()) return undefined;
    let off = () => {};
    let alive = true;
    nativeListeners({
      onOpen: (x) => openRef.current(x),
      onBack: () => backRef.current(),
      onResume: () => setNativeTick((t) => t + 1),
    }).then((f) => (alive ? (off = f) : f()));
    return () => {
      alive = false;
      off();
    };
  }, []);
  const askedNotify = useRef(false);
  useEffect(() => {
    if (!isNative() || !data.ready || data.settings.notifyOff || askedNotify.current) return;
    askedNotify.current = true;
    notifyPermission(true)
      .then(() => setNativeTick((t) => t + 1))
      .catch(() => {});
  }, [data.ready, data.settings.notifyOff]);
  useEffect(() => {
    if (!isNative() || !data.ready) return undefined;
    const t = setTimeout(() => {
      syncReminders(buildReminders(itemsRef.current, data.settings)).catch(() => {});
    }, 1500);
    return () => clearTimeout(t);
  }, [data.ready, data.items, data.settings, nativeTick]);

  // Elementi condivisi assegnati a un altro membro del gruppo: li vedi nello spazio del gruppo,
  // ma non entrano nei tuoi anelli, in Oggi, in Bacheca o nei promemoria.
  const { areas } = data;
  const allItems = data.items;
  const groups = useMemo(() => data.groups || [], [data.groups]);
  const items = useMemo(() => allItems.filter((it) => !(it.group && it.assignee && it.assignee !== user.uid)), [allItems, user.uid]);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const announced = useRef(new Set());
  const itemById = useMemo(() => Object.fromEntries(allItems.map((it) => [it.id, it])), [allItems]);
  const itemByIdRef = useRef(itemById);
  itemByIdRef.current = itemById;
  const myName = data.settings.displayName || (user.email || '').split('@')[0] || tr('Io');
  const areaById = useMemo(() => Object.fromEntries(areas.map((a) => [a.id, a])), [areas]);

  // Tema colori.
  const theme = data.settings.theme || 'neon';
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // opts.undo: funzione per il tasto "Annulla" (il messaggio resta piu' a lungo).
  const showToast = useCallback((text, opts = {}) => {
    clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text, undo: opts.undo || null });
    toastTimer.current = setTimeout(() => setToast(null), opts.undo ? 7000 : 3400);
  }, []);

  // Riepilogo del mattino: lo prepara Gemini la prima volta che apri l'app dopo l'ora scelta.
  const morningAsked = useRef('');
  useEffect(() => {
    const s = data.settings;
    if (!data.ready || !cloudEnabled || s.morningOff || s.morning?.date === today || morningAsked.current === today) return;
    const at = /^\d{2}:\d{2}$/.test(s.morningAt || '') ? s.morningAt : '07:00';
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    if (hhmm < at) return;
    morningAsked.current = today;
    const facts = morningFacts(items, today);
    morningSummary(facts, today)
      .catch(() => fallbackMorning(facts))
      .then((text) => store.saveSettings(user.uid, { morning: { date: today, text } }))
      .catch(() => {});
  }, [data.ready, data.settings, items, today, user.uid]);

  // Medaglie: si sbloccano da sole e si ricordano nelle impostazioni.
  useEffect(() => {
    if (!data.ready) return;
    const known = data.settings.badges || {};
    const fresh = earnedBadges(badgeStats(items, areas, data.settings, today)).filter((id) => !known[id] && !announced.current.has(id));
    if (!fresh.length) return;
    fresh.forEach((id) => announced.current.add(id));
    store.saveSettings(user.uid, { badges: { ...known, ...Object.fromEntries(fresh.map((id) => [id, today])) } }).catch(() => {});
    sfx.ring();
    const first = BADGES.find((b) => b.id === fresh[0]);
    showToast(fresh.length === 1 ? tr('Nuovo traguardo: {0}.', first.name) : tr('{0} nuovi traguardi sbloccati.', fresh.length));
  }, [items, areas, data.settings, data.ready, today, user.uid, showToast]);


  const persist = useCallback(
    (item) => {
      const prev = itemByIdRef.current[item.id];
      const next = { ...item, updatedAt: Date.now() };
      if (next.group) {
        next.createdBy ||= prev?.createdBy || user.uid;
        next.updatedBy = user.uid;
        if (isDone(next) && !(prev && isDone(prev))) next.doneBy = user.uid;
      } else {
        delete next.assignee;
      }
      // Avviso sul telefono degli altri (app Android): quando un elemento entra nel gruppo
      // (a tutti, o solo a chi deve farlo) e quando lo assegni a un altro membro.
      const newInGroup = next.group && prev?.group !== next.group;
      const newAssignee = next.group && next.assignee && next.assignee !== user.uid && prev?.assignee !== next.assignee;
      const notify = cloudEnabled && !isDone(next) && (newInGroup || newAssignee) && !(newInGroup && next.assignee === user.uid);
      return store
        .saveItem(user.uid, next, prev ? prev.group || null : undefined)
        .then(() => {
          if (notify)
            idToken()
              .then((tok) =>
                fetch('/api/assign', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
                  body: JSON.stringify({ gid: next.group, itemId: next.id }),
                }),
              )
              .catch(() => {});
        })
        .catch(() => {
        sfx.error();
        showToast(tr('Non sono riuscito a salvare. Controlla la connessione.'));
      });
    },
    [user.uid, showToast],
  );

  // Elimina un elemento (e i collegamenti verso di lui) con la possibilita' di tornare indietro.
  const removeWithUndo = useCallback(
    (draft) => {
      sfx.remove();
      // Ripristino la versione salvata, non le modifiche non salvate dell'editor.
      const item = itemById[draft.id] || draft;
      const linked = (item.links || []).map((id) => itemById[id]).filter(Boolean);
      linked.forEach((other) => persist({ ...other, links: (other.links || []).filter((x) => x !== item.id) }));
      store.removeItem(user.uid, item.id, item.group || null).catch(() => showToast(tr('Non sono riuscito a eliminare.')));
      showToast(tr('Eliminato: {0}.', item.title || TYPES[item.type]?.label || tr('elemento')), {
        undo: () => {
          persist(item);
          linked.forEach((other) => persist(other));
        },
      });
    },
    [itemById, persist, showToast, user.uid],
  );

  const actions = useMemo(() => {
    const draftToItem = (d, linkTo = null) => {
      const area = areas.find((a) => a.name.toLowerCase() === String(d.area || '').toLowerCase());
      const habit = d.type === 'abitudine';
      const mode = d.recur === 'weekdays' ? 'weekdays' : d.recur === 'weekly' || d.recur === 'monthly' ? 'times' : 'daily';
      return newItem({
        type: d.type,
        title: d.title,
        notes: d.notes || '',
        area: area?.id || null,
        priority: d.priority,
        when: habit ? { kind: 'none', date: null, time: null } : { kind: d.whenKind, date: d.date || null, time: d.time || null },
        recur: habit ? '' : d.recur || '',
        habit: habit ? { mode, perWeek: mode === 'times' ? (d.recur === 'monthly' ? 1 : 1) : 3 } : null,
        links: linkTo ? [linkTo] : [],
        checklist: (d.checklist || []).map((t) => ({ id: uid(), t, done: false })),
        price: d.price || '',
        minutes: d.type === 'impegno' && d.minutes ? d.minutes : null,
      });
    };
    return {
      toast: showToast,
      go(v, sub = null) {
        sfx.nav();
        setView(v);
        if (v === 'spazi') setSpaceTab(sub);
        window.scrollTo(0, 0);
      },
      edit(item) {
        sfx.open();
        if (item.type === 'persona') {
          setSheet({ kind: 'person', person: item });
          return;
        }
        setEditor({ item, isNew: false });
      },
      create(partial = {}, opts = {}) {
        sfx.open();
        // Un nuovo impegno parte da oggi (si cambia nel campo Quando).
        const dated = (partial.type || 'impegno') === 'impegno' && !partial.when && !partial.someday;
        const base = dated ? { ...partial, when: { kind: 'date', date: todayStr(), time: null } } : partial;
        setEditor({ item: newItem(base), isNew: true, banner: opts.banner || null });
      },
      propose(drafts, opts = {}) {
        const list = drafts.map((d) => draftToItem(d, opts.linkTo || null));
        if (list.length === 1) setEditor({ item: list[0], isNew: true, banner: opts.banner || tr('Proposta dell’assistente: controlla e salva.') });
        else setProposals(list);
      },
      save: persist,
      saveSettings(patch) {
        return store.saveSettings(user.uid, patch).catch(() => showToast(tr('Non sono riuscito a salvare le impostazioni.')));
      },
      remove(item) {
        removeWithUndo(item);
      },
      advise(item) {
        sfx.open();
        setSheet({ kind: 'advisor', itemId: item.id });
      },
      toggleDone(item) {
        if (item.type === 'abitudine') {
          const wasDone = doneOn(item, today);
          const next = toggleHabitDay(item, today);
          if (wasDone) sfx.undo();
          else sfx.done();
          persist(next);
          if (!wasDone) {
            const st = habitStreak(next, today);
            if (st.n >= 2) showToast(tr('Serie: {0} {1}. Continua così.', st.n, st.unit));
          }
          return;
        }
        if (isDone(item)) {
          sfx.undo();
          persist(reopen(item));
          return;
        }
        if (item.type === 'oggetto') {
          sfx.open();
          setSheet({ kind: 'bought', itemId: item.id });
          return;
        }
        const next = complete(item, today);
        sfx.done();
        persist(next);
        if (item.recur && next.when?.date) showToast(tr('Fatto. Prossima volta: {0}.', relativeDate(next.when.date, today)));
      },
      toggleFocus(item) {
        if (item.focusDate === today) {
          sfx.tap();
          persist({ ...item, focusDate: null });
          return;
        }
        const count = items.filter((it) => it.focusDate === today && !isDone(it)).length;
        if (count >= 3) {
          sfx.error();
          showToast(tr('Il focus di oggi è già pieno: massimo tre cose.'));
          return;
        }
        sfx.reply();
        persist({ ...item, focusDate: today });
      },
      setStatus(item, status) {
        if (status === 'waiting') {
          sfx.open();
          setSheet({ kind: 'waiting', itemId: item.id });
          return;
        }
        if (status === 'done') {
          sfx.done();
          persist(complete(item, today));
        } else {
          sfx.tap();
          persist({ ...item, status, doneAt: null });
        }
      },
      saveArea(area) {
        store.saveArea(user.uid, area).catch(() => showToast(tr('Non sono riuscito a salvare l’area.')));
      },
      removeArea(area) {
        sfx.remove();
        const inside = items.filter((it) => it.area === area.id);
        inside.forEach((it) => persist({ ...it, area: null }));
        store.removeArea(user.uid, area.id).catch(() => showToast(tr('Non sono riuscito a eliminare l’area.')));
        setSheet(null);
        showToast(tr('Area “{0}” eliminata.', area.name), {
          undo: () => {
            store.saveArea(user.uid, area).catch(() => {});
            inside.forEach((it) => persist(it));
          },
        });
      },
      newArea() {
        sfx.open();
        setSheet({ kind: 'areaEditor', area: null });
      },
      editArea(area) {
        sfx.open();
        setSheet({ kind: 'areaEditor', area });
      },
      openArea(area) {
        sfx.open();
        setSheet({ kind: 'area', areaId: area.id });
      },
      openSettings() {
        sfx.open();
        setSheet({ kind: 'settings' });
      },
      openSearch() {
        sfx.open();
        setSheet({ kind: 'search' });
      },
      open(kind) {
        sfx.open();
        setSheet({ kind });
      },
      focus(item) {
        sfx.open();
        setFocus({ itemId: item.id });
      },
    };
  }, [areas, items, today, persist, showToast, removeWithUndo, user.uid]);

  function saveFromEditor(next) {
    if (editor.draftIndex != null) {
      setProposals((p) => p.map((x, i) => (i === editor.draftIndex ? next : x)));
      setEditor(null);
      sfx.tap();
      return;
    }
    commit(next);
    sfx.done();
    setEditor(null);
  }

  function commit(next) {
    const prev = itemById[next.id];
    let out = next;
    if (next.status === 'done' && prev?.status !== 'done') out = complete({ ...next, status: 'todo' }, today);
    else if (next.status !== 'done') out = { ...next, doneAt: null };
    persist(out);
    // I collegamenti valgono in entrambe le direzioni.
    const before = new Set(prev?.links || []);
    const after = new Set(out.links || []);
    after.forEach((id) => {
      const other = itemById[id];
      if (other && !before.has(id) && !(other.links || []).includes(out.id)) persist({ ...other, links: [...(other.links || []), out.id] });
    });
    before.forEach((id) => {
      const other = itemById[id];
      if (other && !after.has(id)) persist({ ...other, links: (other.links || []).filter((x) => x !== out.id) });
    });
    return out;
  }

  function editorAction(next, kind) {
    const out = commit(next);
    if (kind === 'advise') {
      setEditor(null);
      sfx.open();
      setSheet({ kind: 'advisor', itemId: out.id });
    } else if (kind === 'focus') {
      setEditor(null);
      sfx.open();
      setFocus({ itemId: out.id });
    } else if (kind === 'newLinked') {
      sfx.open();
      setEditor({ item: newItem({ links: [out.id], area: out.area }), isNew: true, banner: tr('Collegato a: {0}', out.title) });
    }
  }

  function deleteFromEditor(item) {
    removeWithUndo(item);
    setEditor(null);
  }

  function saveAllProposals() {
    proposals.forEach((it) => persist(it));
    // Gli elementi nati da un altro (es. il piano di un problema) vanno collegati anche nell'altro verso.
    const parents = {};
    proposals.forEach((it) => (it.links || []).forEach((pid) => (parents[pid] = [...(parents[pid] || []), it.id])));
    Object.entries(parents).forEach(([pid, ids]) => {
      const parent = itemById[pid];
      if (parent) persist({ ...parent, links: [...new Set([...(parent.links || []), ...ids])] });
    });
    sfx.ring();
    showToast(tr('{0} elementi salvati.', proposals.length));
    setProposals(null);
  }

  const closeSheet = useCallback(() => {
    sfx.close();
    setSheet(null);
  }, []);
  const closeEditor = useCallback(() => {
    sfx.close();
    setEditor(null);
  }, []);
  const closeProposals = useCallback(() => {
    sfx.close();
    setProposals(null);
  }, []);

  const groupActions = {
    myName,
    async createGroup(name) {
      const gid = await store.createGroup(user.uid, { name, me: { name: myName, email: user.email || '' } });
      sfx.ring();
      return gid;
    },
    invite: (gid) => store.createInvite(user.uid, gid),
    async join(code) {
      const gid = await store.joinGroup(user.uid, code, { name: myName, email: user.email || '' });
      sfx.ring();
      return gid;
    },
    leave: (gid) => store.leaveGroup(user.uid, gid),
    save: (gid, patch) => store.saveGroup(gid, patch),
    async rename(name) {
      await store.saveSettings(user.uid, { displayName: name });
      await Promise.all(groups.map((g) => store.setMemberInfo(g.id, user.uid, { ...(g.memberInfo?.[user.uid] || {}), name, email: user.email || '' })));
    },
  };
  const ctx = {
    user,
    items,
    allItems,
    areas,
    itemById,
    areaById,
    settings: data.settings,
    ready: data.ready,
    today,
    actions,
    spaceTab,
    chat,
    setChat,
    groups,
    groupError: data.groupError || null,
    groupActions,
  };
  const sheetArea = sheet?.kind === 'area' ? areaById[sheet.areaId] : null;

  // App Android: tasto Indietro e tocco sulle notifiche.
  const backRef = useRef(() => false);
  backRef.current = () => {
    if (focus) return setFocus(null), true;
    if (editor) return closeEditor(), true;
    if (proposals) return closeProposals(), true;
    if (sheet) return closeSheet(), true;
    if (view !== 'oggi') return setView('oggi'), true;
    return false;
  };
  const openRef = useRef(() => {});
  openRef.current = (extra) => {
    const it = extra?.itemId && itemById[extra.itemId];
    if (it) actions.edit(it);
    else setView(extra?.view || 'oggi');
  };

  return (
    <AppCtx.Provider value={ctx}>
      <div className="app">
        <nav className="nav" aria-label={tr('Sezioni')}>
          <div className="nav-brand">
            <Logo size={34} />
            <span className="wordmark">OPIFEX</span>
          </div>
          {NAV.map((n) => (
            <button key={n.id} className={`nav-btn ${view === n.id ? 'on' : ''}`} aria-current={view === n.id ? 'page' : undefined} onClick={() => actions.go(n.id)}>
              <Icon name={n.icon} size={22} strokeWidth={view === n.id ? 1.9 : 1.6} />
              <span>{n.label}</span>
            </button>
          ))}
          <button className="nav-btn nav-settings" onClick={() => actions.openSettings()}>
            <Icon name="Settings" size={22} />
            <span>{tr('Impostazioni')}</span>
          </button>
        </nav>

        <main className="main">
          {syncError && (
            <div className="banner error" role="alert">
              <Icon name="CloudOff" size={18} />
              <span>{tr('Sincronizzazione bloccata: controlla le regole di Firestore (README, passo 4).')}</span>
            </div>
          )}
          {view === 'oggi' && <Today />}
          <Suspense fallback={<div className="view-loading" aria-label={tr('Caricamento')} />}>
            {view === 'calendario' && <Calendar />}
            {view === 'bacheca' && <Board />}
            {view === 'spazi' && <Spaces />}
            {view === 'assistente' && <Assistant />}
          </Suspense>
        </main>
      </div>

      <Suspense fallback={null}>
      {sheet?.kind === 'settings' && <SettingsSheet onClose={closeSheet} />}
      {sheet?.kind === 'search' && <SearchSheet onClose={closeSheet} />}
      {sheet?.kind === 'bought' && itemById[sheet.itemId] && <BoughtSheet item={itemById[sheet.itemId]} onClose={closeSheet} />}
      {sheet?.kind === 'advisor' && itemById[sheet.itemId] && <Advisor item={itemById[sheet.itemId]} onClose={closeSheet} />}
      {sheetArea && <AreaSheet area={sheetArea} onClose={closeSheet} onEditArea={(a) => setSheet({ kind: 'areaEditor', area: a })} />}
      {sheet?.kind === 'areaEditor' && <AreaEditor area={sheet.area} onClose={closeSheet} />}
      {sheet?.kind === 'person' && <PersonSheet key={sheet.person.id} person={itemById[sheet.person.id] || sheet.person} onClose={closeSheet} />}
      {sheet?.kind === 'waiting' && itemById[sheet.itemId] && <WaitingSheet item={itemById[sheet.itemId]} onClose={closeSheet} />}
      {sheet?.kind === 'catchup' && <CatchUp onClose={closeSheet} />}
      {sheet?.kind === 'time' && <TimeSheet onClose={closeSheet} />}
      {sheet?.kind === 'review' && <WeeklyReview onClose={closeSheet} />}
      {proposals && (
        <Proposals
          drafts={proposals}
          onClose={closeProposals}
          onSaveAll={saveAllProposals}
          onDiscard={(i) => {
            sfx.remove();
            setProposals((p) => p.filter((_, j) => j !== i));
          }}
          onEdit={(i) => {
            sfx.open();
            setEditor({ item: proposals[i], isNew: true, draftIndex: i, banner: tr('Sistema la proposta, poi salvala insieme alle altre.') });
          }}
        />
      )}
      {editor && (
        <Editor
          key={editor.item.id}
          item={editor.item}
          isNew={editor.isNew}
          banner={editor.banner}
          onSave={saveFromEditor}
          onAction={editorAction}
          onDelete={deleteFromEditor}
          onClose={closeEditor}
        />
      )}
      {focus && itemById[focus.itemId] && <Focus item={itemById[focus.itemId]} onClose={() => (sfx.close(), setFocus(null))} />}
      </Suspense>
      {toast && (
        <div key={toast.id} className={`toast ${toast.undo ? 'has-undo' : ''}`} role="status">
          <span>{toast.text}</span>
          {toast.undo && (
            <button
              className="toast-undo"
              onClick={() => {
                const run = toast.undo;
                clearTimeout(toastTimer.current);
                setToast(null);
                sfx.tap();
                run();
              }}
            >
              <Icon name="Undo2" size={16} />{tr(' Annulla')}
            </button>
          )}
        </div>
      )}
    </AppCtx.Provider>
  );
}
