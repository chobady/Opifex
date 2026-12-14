import { useEffect, useMemo, useRef, useState } from 'react';
import { CAL_COLORS } from '../lib/calendars.js';
import { pingAssistant } from '../lib/ai.js';
import { exportBackup, importBackup, readBackupFile } from '../lib/backup.js';
import { isNative, notifyPermission, exactAlarms, openExactAlarmSettings, testReminder, apkVersion, latestApk } from '../lib/native.js';
import { reminderSettings } from '../lib/reminders.js';
import { Icon, ICON_GROUPS, AREA_SUGGESTIONS } from '../lib/icons.jsx';
import { useApp } from '../lib/ctx.js';
import { sfx, soundEnabled, setSoundEnabled } from '../lib/sound.js';
import { cloudEnabled, logout } from '../lib/firebase.js';
import { Sheet, Field, Empty, Chips } from './ui.jsx';
import { ItemRow, ItemMeta } from './ItemRow.jsx';
import { TYPES, isDone, matches, sortItems, uid, parsePrice, todayStr, diffDays } from '../lib/model.js';

/* ---------- proposte dell'assistente ---------- */
export function Proposals({ drafts, onEdit, onDiscard, onSaveAll, onClose }) {
  return (
    <Sheet
      title={`${drafts.length} proposte`}
      kicker="Assistente"
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Annulla
          </button>
          <span className="grow" />
          <button className="btn primary" onClick={onSaveAll} disabled={!drafts.length}>
            Salva tutto
          </button>
        </>
      }
    >
      <p className="sheet-intro">Ho trovato più cose nel tuo pensiero. Tocca una riga per sistemarla prima di salvare.</p>
      {drafts.map((it, i) => (
        <div key={it.id} className={`row p-${it.priority}`}>
          <span className="type-badge">
            <Icon name={TYPES[it.type]?.icon} size={18} />
          </span>
          <button className="row-main" onClick={() => onEdit(i)}>
            <span className="row-title">{it.title}</span>
            <ItemMeta item={it} showType />
          </button>
          <button className="icon-btn small" aria-label={`Scarta: ${it.title}`} onClick={() => onDiscard(i)}>
            <Icon name="X" size={16} />
          </button>
        </div>
      ))}
    </Sheet>
  );
}

/* ---------- ricerca ---------- */
export function SearchSheet({ onClose }) {
  const { items } = useApp();
  const [q, setQ] = useState('');
  const results = useMemo(() => (q.trim() ? sortItems(items.filter((it) => it.type !== 'diario' && matches(it, q))).slice(0, 60) : []), [items, q]);
  return (
    <Sheet title="Cerca" onClose={onClose}>
      <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cerca in tutto Opifex" aria-label="Cerca" autoFocus />
      <div className="list">
        {results.map((it) => (
          <ItemRow key={it.id} item={it} showType />
        ))}
      </div>
      {q.trim() && !results.length && <Empty icon="Search" title="Nessun risultato" text="Prova con un'altra parola." />}
    </Sheet>
  );
}

function CopyLine({ label, value }) {
  const { actions } = useApp();
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      actions.toast('Copiato.');
    } catch {
      actions.toast('Non sono riuscito a copiare: selezionalo a mano.');
    }
  }
  return (
    <div className="copy-line">
      <span className="field-label sub">{label}</span>
      <div className="copy-row">
        <code>{value}</code>
        <button type="button" className="icon-btn boxed" aria-label={`Copia: ${label}`} onClick={copy}>
          <Icon name="Copy" size={18} />
        </button>
      </div>
    </div>
  );
}

const SALVADANAIO_URL = 'https://salvadanaio11.vercel.app';

/* ---------- oggetto comprato ---------- */
export function BoughtSheet({ item, onClose }) {
  const { actions, settings, today } = useApp();
  const guess = parsePrice(item.price);
  const [paid, setPaid] = useState(guess != null ? String(guess).replace('.', ',') : '');
  const url = ((settings.salvadanaioUrl || '').trim() || SALVADANAIO_URL).replace(/\/+$/, '');

  function confirm() {
    const n = parsePrice(paid);
    actions.save({
      ...item,
      status: 'done',
      doneAt: today || todayStr(),
      paid: n != null ? String(n) : '',
      paidOn: today || todayStr(),
    });
    sfx.done();
    onClose();
    return n;
  }
  // Apre Salvadanaio con la spesa già compilata (lì scegli la categoria e salvi).
  function toSalvadanaio() {
    const n = confirm();
    const q = new URLSearchParams({ nuova: '1', cosa: item.title, data: today || todayStr(), da: 'opifex' });
    if (n != null) q.set('importo', String(n));
    const where = (item.url || '').trim();
    if (where && !/^https?:/i.test(where)) q.set('dove', where);
    window.open(`${url}/?${q}`, '_blank', 'noopener');
    actions.toast('Comprato. Conferma la spesa in Salvadanaio.');
  }

  return (
    <Sheet title="Comprato" kicker={item.title} onClose={onClose}>
      <label className="field">
        <span className="field-label">Quanto l’hai pagato? (facoltativo)</span>
        <input className="input" value={paid} onChange={(e) => setPaid(e.target.value)} inputMode="decimal" placeholder="es. 24,90" autoFocus />
      </label>
      <button className="btn primary wide" onClick={confirm}>
        <Icon name="Check" size={18} />
        Segna comprato
      </button>
      <button className="btn ghost wide" onClick={toSalvadanaio}>
        <Icon name="Wallet" size={18} />
        Comprato e registra in Salvadanaio
      </button>
      <p className="field-hint">Salvadanaio si apre con la spesa già compilata: scegli la categoria e salva.</p>
    </Sheet>
  );
}

/* ---------- area: contenuto ---------- */
export function AreaSheet({ area, onClose, onEditArea }) {
  const { items, actions } = useApp();
  const open = sortItems(items.filter((it) => it.area === area.id && !isDone(it)));
  return (
    <Sheet
      title={area.name}
      kicker="Area"
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={() => onEditArea(area)}>
            <Icon name="Pencil" size={18} />
            Modifica area
          </button>
          <span className="grow" />
          <button className="btn primary" onClick={() => actions.create({ area: area.id })}>
            <Icon name="Plus" size={18} />
            Aggiungi
          </button>
        </>
      }
    >
      <div className="list">
        {open.map((it) => (
          <ItemRow key={it.id} item={it} showType showArea={false} />
        ))}
      </div>
      {!open.length && <Empty icon={area.icon} title="Niente di aperto" text="In quest'area è tutto a posto." />}
    </Sheet>
  );
}

/* ---------- area: crea / modifica ---------- */
export function AreaEditor({ area, onClose }) {
  const { areas, actions } = useApp();
  const isNew = !area;
  const [name, setName] = useState(area?.name || '');
  const [icon, setIcon] = useState(area?.icon || 'House');
  const [confirm, setConfirm] = useState(false);
  const taken = areas.map((a) => a.name.toLowerCase());
  const suggestions = AREA_SUGGESTIONS.filter((s) => !taken.includes(s.name.toLowerCase()));

  function save() {
    const n = name.trim();
    if (!n) {
      sfx.error();
      actions.toast('Dai un nome all’area.');
      return;
    }
    actions.saveArea({ id: area?.id || uid(), name: n, icon, order: area?.order ?? Date.now() });
    sfx.done();
    onClose();
  }

  return (
    <Sheet
      title={isNew ? 'Nuova area' : 'Modifica area'}
      onClose={onClose}
      footer={
        <>
          {!isNew &&
            (confirm ? (
              <button
                className="btn danger"
                onClick={() => {
                  actions.removeArea(area);
                  onClose();
                }}
              >
                Conferma eliminazione
              </button>
            ) : (
              <button className="btn ghost" aria-label="Elimina area" onClick={() => setConfirm(true)}>
                <Icon name="Trash2" size={18} />
              </button>
            ))}
          <span className="grow" />
          <button className="btn ghost" onClick={onClose}>
            Annulla
          </button>
          <button className="btn primary" onClick={save}>
            Salva
          </button>
        </>
      }
    >
      <div className="area-preview">
        <span className="area-preview-icon">
          <Icon name={icon} size={30} />
        </span>
        <label className="field grow">
          <span className="field-label">Nome</span>
          <input className="input title-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="es. Casa" autoFocus={isNew} />
        </label>
      </div>
      {isNew && suggestions.length > 0 && (
        <Field label="Idee veloci">
          <div className="chips">
            {suggestions.map((s) => (
              <button
                key={s.name}
                type="button"
                className="chip"
                onClick={() => {
                  sfx.tap();
                  setName(s.name);
                  setIcon(s.icon);
                }}
              >
                <Icon name={s.icon} size={16} />
                {s.name}
              </button>
            ))}
          </div>
        </Field>
      )}
      {confirm && <p className="field-hint">Gli elementi di quest’area non vengono cancellati: restano senza area.</p>}
      {ICON_GROUPS.map((g) => (
        <Field key={g.label} label={g.label}>
          <div className="icon-grid">
            {g.icons.map((n) => (
              <button
                key={n}
                type="button"
                className={`icon-pick ${icon === n ? 'on' : ''}`}
                aria-label={`Icona ${n}`}
                aria-pressed={icon === n}
                onClick={() => {
                  sfx.tap();
                  setIcon(n);
                }}
              >
                <Icon name={n} size={22} />
              </button>
            ))}
          </div>
        </Field>
      ))}
    </Sheet>
  );
}

/* ---------- riepilogo del mattino ---------- */
function MorningBox() {
  const { settings, actions } = useApp();
  return (
    <section className="shortcut-box">
      <h3>
        <Icon name="Sunrise" size={18} /> Riepilogo del mattino
      </h3>
      <p className="sheet-intro">Due frasi di Gemini su cosa ti aspetta oggi, in cima alla Home. Compare la prima volta che apri Opifex dopo quest’ora.</p>
      <Chips
        options={[{ id: 'off', label: 'No' }, ...['06:30', '07:00', '07:30', '08:00', '08:30'].map((t) => ({ id: t, label: t }))]}
        value={settings.morningOff ? 'off' : settings.morningAt || '07:00'}
        onChange={(v) => actions.saveSettings(v === 'off' ? { morningOff: true } : { morningOff: false, morningAt: v })}
        label="Riepilogo del mattino"
      />
    </section>
  );
}

/* ---------- app Android: promemoria ---------- */
const APK_URL = 'https://github.com/chobady/Opifex/releases/latest/download/opifex.apk';

function PhoneBox() {
  const { settings, actions } = useApp();
  const [perm, setPerm] = useState('');
  const [exact, setExact] = useState('granted');
  const [msg, setMsg] = useState('');
  const native = isNative();
  const cfg = reminderSettings(settings);
  useEffect(() => {
    if (!native) return;
    notifyPermission().then(setPerm).catch(() => setPerm('denied'));
    exactAlarms().then(setExact).catch(() => {});
  }, [native]);

  if (!native)
    return (
      <section className="shortcut-box">
        <h3>
          <Icon name="Smartphone" size={18} /> App Android
        </h3>
        <p className="sheet-intro">Su Android Opifex può mandarti i promemoria da solo, senza server: installa l’app (dal telefono Android apri il link e consenti l’installazione).</p>
        <a className="btn ghost" href={APK_URL}>
          <Icon name="Download" size={18} /> Scarica l’APK
        </a>
      </section>
    );

  async function enable() {
    const p = await notifyPermission(true);
    setPerm(p);
    if (p === 'granted') actions.saveSettings({ notifyOff: false });
    else setMsg('Android ha negato il permesso: attivalo da Impostazioni del telefono → App → Opifex → Notifiche.');
  }
  async function test() {
    setMsg('');
    try {
      await testReminder();
      sfx.done();
      setMsg('Fra pochi secondi arriva una notifica di prova.');
    } catch (e) {
      setMsg(e.message || 'Prova non riuscita.');
    }
  }

  return (
    <section className="shortcut-box">
      <h3>
        <Icon name="BellRing" size={18} /> Promemoria sul telefono
      </h3>
      <p className="sheet-intro">Li programma il telefono stesso, anche ad app chiusa. Si aggiornano ogni volta che apri Opifex.</p>
      {perm !== 'granted' ? (
        <button className="btn primary" onClick={enable}>
          <Icon name="BellRing" size={18} /> Attiva le notifiche
        </button>
      ) : (
        <>
          <Chips options={[{ id: 'on', label: 'Attivi' }, { id: 'off', label: 'Spenti' }]} value={cfg.on ? 'on' : 'off'} onChange={(v) => actions.saveSettings({ notifyOff: v === 'off' })} label="Promemoria" />
          {cfg.on && (
            <>
              <span className="field-label sub">Avvisami prima degli impegni con orario</span>
              <Chips options={[15, 30, 60, 120].map((m) => ({ id: String(m), label: m < 60 ? `${m} min` : `${m / 60} h` }))} value={String(cfg.lead)} onChange={(v) => actions.saveSettings({ notifyLead: Number(v) })} label="Anticipo" />
              <span className="field-label sub">Riepilogo della giornata</span>
              <Chips
                options={[{ id: 'off', label: 'No' }, ...['07:00', '07:30', '08:00', '08:30', '09:00'].map((t) => ({ id: t, label: t }))]}
                value={cfg.digest ? cfg.digestAt : 'off'}
                onChange={(v) => actions.saveSettings(v === 'off' ? { notifyDigestOff: true } : { notifyDigestOff: false, notifyDigestAt: v })}
                label="Riepilogo"
              />
              <span className="field-label sub">Abitudini ancora da fare, la sera</span>
              <Chips
                options={[{ id: 'off', label: 'No' }, ...['20:00', '20:30', '21:00', '22:00'].map((t) => ({ id: t, label: t }))]}
                value={cfg.habitsAt || 'off'}
                onChange={(v) => actions.saveSettings({ notifyHabitsAt: v })}
                label="Abitudini"
              />
            </>
          )}
          <div className="row-btns">
            <button className="btn ghost" onClick={test}>
              <Icon name="Send" size={18} /> Prova
            </button>
            {exact !== 'granted' && (
              <button className="btn ghost" onClick={() => openExactAlarmSettings().then((r) => setExact(r.exact_alarm)).catch(() => {})}>
                <Icon name="AlarmClock" size={18} /> Orari precisi
              </button>
            )}
          </div>
          {exact !== 'granted' && <p className="field-hint">Senza “Orari precisi” Android può ritardare gli avvisi di qualche minuto.</p>}
        </>
      )}
      {msg && <p className="field-hint">{msg}</p>}
    </section>
  );
}

/* ---------- aggiornamento ---------- */
const APP_VERSION = '0.9.0';

function UpdateBox() {
  const native = isNative();
  const [apk, setApk] = useState(null);
  const [state, setState] = useState({ busy: false, msg: '', url: '' });
  useEffect(() => {
    if (native) apkVersion().then(setApk).catch(() => {});
  }, [native]);

  async function update() {
    sfx.tap();
    if (!native) {
      // Web: scarico di nuovo la pagina e i file dell'ultima versione pubblicata.
      setState({ busy: true, msg: 'Ricarico l’ultima versione…', url: '' });
      try {
        const reg = await navigator.serviceWorker?.getRegistration();
        await reg?.update();
      } catch {
        /* niente service worker: basta ricaricare */
      }
      location.replace(`${location.pathname}?v=${Date.now()}`);
      return;
    }
    // App Android: il contenuto si aggiorna da solo; qui controllo se c'e' un APK nuovo.
    setState({ busy: true, msg: '', url: '' });
    try {
      const last = await latestApk();
      if (last.build > (apk?.build || 0) && last.url) setState({ busy: false, msg: `C’è l’app Android versione ${last.build} (tu hai la ${apk?.build || '?'}).`, url: last.url });
      else {
        setState({ busy: false, msg: 'L’app è già aggiornata. Ricarico i contenuti…', url: '' });
        setTimeout(() => location.reload(), 900);
      }
    } catch (e) {
      setState({ busy: false, msg: e.message, url: '' });
    }
  }

  return (
    <section className="update-box">
      <p className="version">
        Opifex {APP_VERSION}
        {native && apk ? ` · app Android ${apk.build}` : ''}
      </p>
      <button className="btn ghost" onClick={update} disabled={state.busy}>
        <Icon name={state.busy ? 'LoaderCircle' : 'RefreshCw'} size={18} /> {native ? 'Cerca aggiornamenti' : 'Aggiorna l’app'}
      </button>
      {state.msg && <p className="field-hint">{state.msg}</p>}
      {state.url && (
        <a className="btn primary" href={state.url}>
          <Icon name="Download" size={18} /> Scarica e installa
        </a>
      )}
    </section>
  );
}

/* ---------- backup ---------- */
function BackupBox() {
  const app = useApp();
  const { settings, actions, today } = app;
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, setPending] = useState(null);
  const fileRef = useRef(null);
  const last = settings.lastBackup;
  const age = last ? diffDays(today, last) : null;

  async function save() {
    setBusy('export');
    setMsg('');
    try {
      const r = await exportBackup(app);
      actions.saveSettings({ lastBackup: today });
      sfx.done();
      setMsg(`Backup pronto: ${r.items} elementi, ${r.photos} foto. Salvalo in File o su iCloud Drive.`);
    } catch (e) {
      if (e?.name !== 'AbortError') {
        sfx.error();
        setMsg(e.message || 'Non sono riuscito a creare il backup.');
      }
    } finally {
      setBusy('');
    }
  }
  async function pick(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMsg('');
    try {
      setPending(await readBackupFile(file));
    } catch (err) {
      sfx.error();
      setMsg(err.message);
    }
  }
  async function restore() {
    setBusy('import');
    try {
      const r = await importBackup(app, pending);
      sfx.ring();
      setMsg(`Ripristinati ${r.items} elementi, ${r.areas} aree e ${r.photos} foto.`);
      setPending(null);
    } catch (err) {
      sfx.error();
      setMsg(err.message || 'Ripristino non riuscito.');
    } finally {
      setBusy('');
    }
  }

  return (
    <section className="shortcut-box">
      <h3>
        <Icon name="HardDriveDownload" size={18} /> Backup
      </h3>
      <p className="sheet-intro">
        Un file con tutto: impegni, aree, impostazioni e foto. Tienine uno recente in File o su iCloud Drive.{' '}
        <strong className={age == null || age > 30 ? 'warn' : ''}>{last ? (age === 0 ? 'Ultimo backup: oggi.' : `Ultimo backup: ${age} ${age === 1 ? 'giorno' : 'giorni'} fa.`) : 'Non hai ancora fatto un backup.'}</strong>
      </p>
      <div className="row-btns">
        <button className="btn primary" disabled={!!busy} onClick={save}>
          <Icon name={busy === 'export' ? 'LoaderCircle' : 'Download'} size={18} />
          Scarica backup
        </button>
        <button className="btn ghost" disabled={!!busy} onClick={() => fileRef.current?.click()}>
          <Icon name="Upload" size={18} />
          Ripristina
        </button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={pick} />
      </div>
      {pending && (
        <div className="confirm-box">
          <p>
            Backup del {pending.date}: {pending.items.length} elementi, {pending.areas.length} aree, {Object.keys(pending.photos).length} foto. Gli elementi con lo stesso codice vengono sovrascritti, gli altri restano.
          </p>
          <div className="row-btns">
            <button className="btn primary" disabled={!!busy} onClick={restore}>
              <Icon name={busy === 'import' ? 'LoaderCircle' : 'RotateCcw'} size={18} />
              Ripristina ora
            </button>
            <button className="btn ghost" disabled={!!busy} onClick={() => setPending(null)}>
              Annulla
            </button>
          </div>
        </div>
      )}
      {msg && <p className="field-hint">{msg}</p>}
    </section>
  );
}

/* ---------- prova dell'assistente ---------- */
function AssistantBox() {
  const [state, setState] = useState(null);
  async function test() {
    setState({ busy: true });
    try {
      const r = await pingAssistant();
      sfx.done();
      setState({ ok: true, text: `Funziona. Modello in uso: ${r.model || 'Gemini'}.` });
    } catch (e) {
      sfx.error();
      setState({ ok: false, text: e.message || 'Errore sconosciuto.' });
    }
  }
  return (
    <section className="shortcut-box">
      <h3>
        <Icon name="Sparkles" size={18} /> Assistente (Gemini)
      </h3>
      <button className="btn ghost" disabled={state?.busy} onClick={test}>
        <Icon name={state?.busy ? 'LoaderCircle' : 'Zap'} size={18} className={state?.busy ? 'spin' : ''} />
        Prova l’assistente
      </button>
      {state?.text && <p className={`field-hint ${state.ok ? '' : 'error-text'}`}>{state.text}</p>}
    </section>
  );
}

/* ---------- calendari Apple ---------- */
function CalendarsBox() {
  const { settings, actions } = useApp();
  const cals = settings.calendars || [];
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const save = (next) => actions.saveSettings({ calendars: next });
  function add() {
    const u = url.trim();
    if (!/^(webcals?|https):\/\//i.test(u)) {
      sfx.error();
      actions.toast('Incolla il link pubblico del calendario (inizia con webcal:// o https://).');
      return;
    }
    sfx.done();
    save([...cals, { id: uid(), name: name.trim() || `Calendario ${cals.length + 1}`, url: u, color: CAL_COLORS[cals.length % CAL_COLORS.length], on: true }]);
    setName('');
    setUrl('');
  }
  return (
    <section className="shortcut-box">
      <h3>
        <Icon name="CalendarDays" size={18} /> Calendari Apple
      </h3>
      <p className="sheet-intro">I tuoi eventi di iCloud compaiono nel Calendario di Opifex, in sola lettura e con il loro colore.</p>
      {!cloudEnabled && <p className="field-hint">Servono il login e il cloud.</p>}
      {cals.map((c) => (
        <div key={c.id} className="cal-line" style={{ '--cc': c.color }}>
          <i />
          <span className="grow">{c.name}</span>
          <button
            className={`chip ${c.on !== false ? 'on' : ''}`}
            aria-pressed={c.on !== false}
            onClick={() => save(cals.map((x) => (x.id === c.id ? { ...x, on: x.on === false } : x)))}
          >
            {c.on !== false ? 'Visibile' : 'Nascosto'}
          </button>
          <button className="icon-btn small" aria-label={`Togli ${c.name}`} onClick={() => (sfx.remove(), save(cals.filter((x) => x.id !== c.id)))}>
            <Icon name="Trash2" size={16} />
          </button>
        </div>
      ))}
      <div className="when-grid">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome (es. Lavoro)" aria-label="Nome del calendario" />
        <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="webcal://p…icloud.com/…" aria-label="Link del calendario" />
      </div>
      <button className="btn ghost" onClick={add}>
        <Icon name="Plus" size={18} />
        Aggiungi calendario
      </button>
      <ol className="solution-steps">
        <li>Sull’iPhone apri Calendario → Calendari in basso → tocca la (i) accanto al calendario.</li>
        <li>Attiva “Calendario pubblico”, tocca “Condividi link…” → Copia, e incollalo qui sopra. Ripeti per ogni calendario.</li>
        <li>Chi ha il link può vedere gli eventi di quel calendario: tienilo per te.</li>
      </ol>
    </section>
  );
}

/* ---------- widget e contatti ---------- */
function WidgetBox() {
  const { actions } = useApp();
  async function copyScript() {
    try {
      const code = (await (await fetch('/opifex-widget.js', { cache: 'no-store' })).text()).replace('__SITE__', window.location.origin);
      await navigator.clipboard.writeText(code);
      sfx.done();
      actions.toast('Script copiato: incollalo in Scriptable.');
    } catch {
      sfx.error();
      actions.toast('Non sono riuscito a copiarlo.');
    }
  }
  return (
    <section className="shortcut-box">
      <h3>
        <Icon name="LayoutGrid" size={18} /> Widget (iPhone e Mac)
      </h3>
      <ol className="solution-steps">
        <li>Installa l’app gratuita Scriptable dall’App Store.</li>
        <li>
          Tocca qui sotto “Copia lo script”, poi in Scriptable tocca + , incolla e chiama lo script “Opifex”.
        </li>
        <li>Sulla Home tieni premuto → + → Scriptable → scegli la misura → aggiungi. Poi tieni premuto il widget → Modifica widget: Script = Opifex, Parametro = il tuo CAPTURE_TOKEN.</li>
        <li>Sul Mac (macOS Sonoma o successivo, stesso account Apple): clic destro sulla scrivania → Modifica widget → cerca Scriptable tra i widget dell’iPhone.</li>
      </ol>
      <button className="btn primary" onClick={copyScript}>
        <Icon name="Copy" size={18} />
        Copia lo script
      </button>
    </section>
  );
}

function ContactsBox() {
  return (
    <section className="shortcut-box">
      <h3>
        <Icon name="Users" size={18} /> Persone dai contatti
      </h3>
      <p className="sheet-intro">Un Comando rapido che ti fa scegliere un contatto della rubrica e lo aggiunge alle Persone di Opifex.</p>
      <CopyLine label="Indirizzo da usare nel comando" value={`${window.location.origin}/api/person`} />
      <ol className="solution-steps">
        <li>Nuovo comando → azione “Seleziona contatto”.</li>
        <li>“Ottieni contenuto di URL”: indirizzo qui sopra, metodo POST, corpo JSON con: name = Contatto › Nome, phone = Contatto › Numeri di telefono, email = Contatto › Indirizzi email, token = il tuo CAPTURE_TOKEN.</li>
        <li>“Mostra notifica” con il risultato. Chiamalo “Persona in Opifex”.</li>
      </ol>
    </section>
  );
}

/* ---------- temi ---------- */
const THEMES = [
  { id: 'neon', label: 'Neon', c: '#3dd6ff' },
  { id: 'terminale', label: 'Terminale', c: '#39ff88' },
  { id: 'glaciale', label: 'Glaciale', c: '#8ab4ff' },
  { id: 'aurora', label: 'Aurora', c: '#2ff5d8' },
  { id: 'solare', label: 'Solare', c: '#ffd84d' },
];
function ThemeBox() {
  const { settings, actions } = useApp();
  const cur = settings.theme || 'neon';
  return (
    <section className="shortcut-box">
      <h3>
        <Icon name="Palette" size={18} /> Tema
      </h3>
      <div className="themes" role="radiogroup" aria-label="Tema">
        {THEMES.map((t) => (
          <button
            key={t.id}
            role="radio"
            aria-checked={cur === t.id}
            className={`theme-swatch ${cur === t.id ? 'on' : ''}`}
            style={{ '--sw': t.c }}
            onClick={() => {
              sfx.tap();
              document.documentElement.dataset.theme = t.id;
              actions.saveSettings({ theme: t.id });
            }}
          >
            <i />
            {t.label}
          </button>
        ))}
      </div>
      <p className="field-hint">Cambia il colore guida (e quello degli impegni normali). Critico e importante restano magenta e ambra.</p>
    </section>
  );
}

/* ---------- impostazioni ---------- */
export function SettingsSheet({ onClose }) {
  const { user, settings, actions } = useApp();
  const [sound, setSound] = useState(soundEnabled());
  const [sal, setSal] = useState(settings.salvadanaioUrl || '');
  return (
    <Sheet title="Impostazioni" onClose={onClose}>
      <button
        className="setting"
        aria-pressed={sound}
        onClick={() => {
          setSoundEnabled(!sound);
          setSound(!sound);
        }}
      >
        <Icon name={sound ? 'Volume2' : 'VolumeX'} size={20} />
        <span className="setting-text">
          <strong>Suoni</strong>
          <span>{sound ? 'Attivi' : 'Disattivati'}</span>
        </span>
        <span className={`switch ${sound ? 'on' : ''}`} />
      </button>

      <div className="setting static">
        <Icon name={cloudEnabled ? 'Cloud' : 'HardDrive'} size={20} />
        <span className="setting-text">
          <strong>{cloudEnabled ? 'Sincronizzazione attiva' : 'Modalità locale'}</strong>
          <span>
            {cloudEnabled
              ? `Accesso come ${user.email}. I dati si aggiornano su tutti i tuoi dispositivi.`
              : 'I dati restano solo su questo dispositivo finché non colleghi Firebase (vedi README).'}
          </span>
        </span>
      </div>

      <label className="setting static">
        <Icon name="Wallet" size={20} />
        <span className="setting-text">
          <strong>Indirizzo di Salvadanaio</strong>
          <input
            className="input"
            type="url"
            value={sal}
            onChange={(e) => setSal(e.target.value)}
            onBlur={() => actions.saveSettings({ salvadanaioUrl: sal.trim() })}
            placeholder={SALVADANAIO_URL}
            aria-label="Indirizzo di Salvadanaio"
          />
        </span>
      </label>

      <section className="shortcut-box">
        <h3>
          <Icon name="Mic" size={18} /> Comandi Rapidi (dettatura)
        </h3>
        <p className="sheet-intro">
          Un pulsante sulla Home dell’iPhone: lo tocchi, detti, e Opifex fa ordinare il pensiero a Gemini e lo salva da solo. Funziona anche sull’Apple Watch.
        </p>
        <CopyLine label="Indirizzo da usare nel comando" value={`${window.location.origin}/api/capture`} />
        {user?.uid && <CopyLine label="Il tuo codice utente (va in OWNER_UID su Vercel)" value={user.uid} />}
        <ol className="solution-steps">
          <li>Su Vercel aggiungi le variabili CAPTURE_TOKEN (un codice segreto che inventi), OWNER_UID (quello qui sopra) e FIREBASE_SERVICE_ACCOUNT (la chiave di servizio di Firebase), poi Redeploy.</li>
          <li>Nell’app Comandi crea un comando nuovo con l’azione “Detta testo” (lingua italiana).</li>
          <li>Aggiungi “Ottieni contenuto di URL”: indirizzo qui sopra, metodo POST, corpo JSON con due campi di testo: text = il testo dettato, token = il tuo CAPTURE_TOKEN.</li>
          <li>Aggiungi “Mostra notifica” con il risultato dell’azione precedente.</li>
          <li>Chiama il comando “Opifex”, tocca i tre puntini in alto e scegli “Aggiungi alla schermata Home”.</li>
        </ol>
      </section>

      <ThemeBox />

      <AssistantBox />

      <CalendarsBox />

      <WidgetBox />

      <ContactsBox />

      <PhoneBox />

      <MorningBox />

      <BackupBox />

      {cloudEnabled && (
        <button className="setting" onClick={() => logout()}>
          <Icon name="LogOut" size={20} />
          <span className="setting-text">
            <strong>Esci</strong>
            <span>Chiude la sessione su questo dispositivo.</span>
          </span>
        </button>
      )}
      <UpdateBox />
    </Sheet>
  );
}
