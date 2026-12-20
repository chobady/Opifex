import { tr, LANG, setLang } from '../lib/i18n.js';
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
      kicker={tr('Assistente')}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {tr('Annulla')}
          </button>
          <span className="grow" />
          <button className="btn primary" onClick={onSaveAll} disabled={!drafts.length}>
            {tr('Salva tutto')}
          </button>
        </>
      }
    >
      <p className="sheet-intro">{tr('Ho trovato più cose nel tuo pensiero. Tocca una riga per sistemarla prima di salvare.')}</p>
      {drafts.map((it, i) => (
        <div key={it.id} className={`row p-${it.priority}`}>
          <span className="type-badge">
            <Icon name={TYPES[it.type]?.icon} size={18} />
          </span>
          <button className="row-main" onClick={() => onEdit(i)}>
            <span className="row-title">{it.title}</span>
            <ItemMeta item={it} showType />
          </button>
          <button className="icon-btn small" aria-label={tr('Scarta: {0}', it.title)} onClick={() => onDiscard(i)}>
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
    <Sheet title={tr('Cerca')} onClose={onClose}>
      <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Cerca in tutto Opifex')} aria-label={tr('Cerca')} autoFocus />
      <div className="list">
        {results.map((it) => (
          <ItemRow key={it.id} item={it} showType />
        ))}
      </div>
      {q.trim() && !results.length && <Empty icon="Search" title={tr('Nessun risultato')} text={tr('Prova con un\'altra parola.')} />}
    </Sheet>
  );
}

function CopyLine({ label, value }) {
  const { actions } = useApp();
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      actions.toast(tr('Copiato.'));
    } catch {
      actions.toast(tr('Non sono riuscito a copiare: selezionalo a mano.'));
    }
  }
  return (
    <div className="copy-line">
      <span className="field-label sub">{label}</span>
      <div className="copy-row">
        <code>{value}</code>
        <button type="button" className="icon-btn boxed" aria-label={tr('Copia: {0}', label)} onClick={copy}>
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
    actions.toast(tr('Comprato. Conferma la spesa in Salvadanaio.'));
  }

  return (
    <Sheet title={tr('Comprato')} kicker={item.title} onClose={onClose}>
      <label className="field">
        <span className="field-label">{tr('Quanto l’hai pagato? (facoltativo)')}</span>
        <input className="input" value={paid} onChange={(e) => setPaid(e.target.value)} inputMode="decimal" placeholder={tr('es. 24,90')} autoFocus />
      </label>
      <button className="btn primary wide" onClick={confirm}>
        <Icon name="Check" size={18} />
        {tr('Segna comprato')}
      </button>
      <button className="btn ghost wide" onClick={toSalvadanaio}>
        <Icon name="Wallet" size={18} />
        {tr('Comprato e registra in Salvadanaio')}
      </button>
      <p className="field-hint">{tr('Salvadanaio si apre con la spesa già compilata: scegli la categoria e salva.')}</p>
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
      kicker={tr('Area')}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={() => onEditArea(area)}>
            <Icon name="Pencil" size={18} />
            {tr('Modifica area')}
          </button>
          <span className="grow" />
          <button className="btn primary" onClick={() => actions.create({ area: area.id })}>
            <Icon name="Plus" size={18} />
            {tr('Aggiungi')}
          </button>
        </>
      }
    >
      <div className="list">
        {open.map((it) => (
          <ItemRow key={it.id} item={it} showType showArea={false} />
        ))}
      </div>
      {!open.length && <Empty icon={area.icon} title={tr('Niente di aperto')} text={tr('In quest\'area è tutto a posto.')} />}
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
      actions.toast(tr('Dai un nome all’area.'));
      return;
    }
    actions.saveArea({ id: area?.id || uid(), name: n, icon, order: area?.order ?? Date.now() });
    sfx.done();
    onClose();
  }

  return (
    <Sheet
      title={isNew ? tr('Nuova area') : tr('Modifica area')}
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
                {tr('Conferma eliminazione')}
              </button>
            ) : (
              <button className="btn ghost" aria-label={tr('Elimina area')} onClick={() => setConfirm(true)}>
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
      <div className="area-preview">
        <span className="area-preview-icon">
          <Icon name={icon} size={30} />
        </span>
        <label className="field grow">
          <span className="field-label">{tr('Nome')}</span>
          <input className="input title-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('es. Casa')} autoFocus={isNew} />
        </label>
      </div>
      {isNew && suggestions.length > 0 && (
        <Field label={tr('Idee veloci')}>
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
      {confirm && <p className="field-hint">{tr('Gli elementi di quest’area non vengono cancellati: restano senza area.')}</p>}
      {ICON_GROUPS.map((g) => (
        <Field key={g.label} label={g.label}>
          <div className="icon-grid">
            {g.icons.map((n) => (
              <button
                key={n}
                type="button"
                className={`icon-pick ${icon === n ? 'on' : ''}`}
                aria-label={tr('Icona {0}', n)}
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
        <Icon name="Sunrise" size={18} />{tr(' Riepilogo del mattino')}
      </h3>
      <p className="sheet-intro">{tr('Due frasi di Gemini su cosa ti aspetta oggi, in cima alla Home. Compare la prima volta che apri Opifex dopo quest’ora.')}</p>
      <Chips
        options={[{ id: 'off', label: tr('No') }, ...['06:30', '07:00', '07:30', '08:00', '08:30'].map((t) => ({ id: t, label: t }))]}
        value={settings.morningOff ? 'off' : settings.morningAt || '07:00'}
        onChange={(v) => actions.saveSettings(v === 'off' ? { morningOff: true } : { morningOff: false, morningAt: v })}
        label={tr('Riepilogo del mattino')}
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
          <Icon name="Smartphone" size={18} />{tr(' App Android')}
        </h3>
        <p className="sheet-intro">{tr('Su Android Opifex può mandarti i promemoria da solo, senza server: installa l’app (dal telefono Android apri il link e consenti l’installazione).')}</p>
        <a className="btn ghost" href={APK_URL}>
          <Icon name="Download" size={18} />{tr(' Scarica l’APK')}
        </a>
      </section>
    );

  async function enable() {
    const p = await notifyPermission(true);
    setPerm(p);
    if (p === 'granted') actions.saveSettings({ notifyOff: false });
    else setMsg(tr('Android ha negato il permesso: attivalo da Impostazioni del telefono → App → Opifex → Notifiche.'));
  }
  async function test() {
    setMsg('');
    try {
      await testReminder();
      sfx.done();
      setMsg(tr('Fra pochi secondi arriva una notifica di prova.'));
    } catch (e) {
      setMsg(e.message || tr('Prova non riuscita.'));
    }
  }

  return (
    <section className="shortcut-box">
      <h3>
        <Icon name="BellRing" size={18} />{tr(' Promemoria sul telefono')}
      </h3>
      <p className="sheet-intro">{tr('Li programma il telefono stesso, anche ad app chiusa. Si aggiornano ogni volta che apri Opifex.')}</p>
      {perm !== 'granted' ? (
        <button className="btn primary" onClick={enable}>
          <Icon name="BellRing" size={18} />{tr(' Attiva le notifiche')}
        </button>
      ) : (
        <>
          <Chips options={[{ id: 'on', label: tr('Attivi') }, { id: 'off', label: tr('Spenti') }]} value={cfg.on ? 'on' : 'off'} onChange={(v) => actions.saveSettings({ notifyOff: v === 'off' })} label={tr('Promemoria')} />
          {cfg.on && (
            <>
              <span className="field-label sub">{tr('Avvisami prima degli impegni con orario')}</span>
              <Chips options={[15, 30, 60, 120].map((m) => ({ id: String(m), label: m < 60 ? `${m} min` : `${m / 60} h` }))} value={String(cfg.lead)} onChange={(v) => actions.saveSettings({ notifyLead: Number(v) })} label={tr('Anticipo')} />
              <span className="field-label sub">{tr('Riepilogo della giornata')}</span>
              <Chips
                options={[{ id: 'off', label: tr('No') }, ...['07:00', '07:30', '08:00', '08:30', '09:00'].map((t) => ({ id: t, label: t }))]}
                value={cfg.digest ? cfg.digestAt : 'off'}
                onChange={(v) => actions.saveSettings(v === 'off' ? { notifyDigestOff: true } : { notifyDigestOff: false, notifyDigestAt: v })}
                label={tr('Riepilogo')}
              />
              <span className="field-label sub">{tr('Abitudini ancora da fare, la sera')}</span>
              <Chips
                options={[{ id: 'off', label: tr('No') }, ...['20:00', '20:30', '21:00', '22:00'].map((t) => ({ id: t, label: t }))]}
                value={cfg.habitsAt || 'off'}
                onChange={(v) => actions.saveSettings({ notifyHabitsAt: v })}
                label={tr('Abitudini')}
              />
            </>
          )}
          <div className="row-btns">
            <button className="btn ghost" onClick={test}>
              <Icon name="Send" size={18} />{tr(' Prova')}
            </button>
            {exact !== 'granted' && (
              <button className="btn ghost" onClick={() => openExactAlarmSettings().then((r) => setExact(r.exact_alarm)).catch(() => {})}>
                <Icon name="AlarmClock" size={18} />{tr(' Orari precisi')}
              </button>
            )}
          </div>
          {exact !== 'granted' && <p className="field-hint">{tr('Senza “Orari precisi” Android può ritardare gli avvisi di qualche minuto.')}</p>}
        </>
      )}
      {msg && <p className="field-hint">{msg}</p>}
    </section>
  );
}

/* ---------- aggiornamento ---------- */
const APP_VERSION = '1.0.0';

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
      setState({ busy: true, msg: tr('Ricarico l’ultima versione…'), url: '' });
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
      if (last.build > (apk?.build || 0) && last.url) setState({ busy: false, msg: tr('C’è l’app Android versione {0} (tu hai la {1}).', last.build, apk?.build || '?'), url: last.url });
      else {
        setState({ busy: false, msg: tr('L’app è già aggiornata. Ricarico i contenuti…'), url: '' });
        setTimeout(() => location.reload(), 900);
      }
    } catch (e) {
      setState({ busy: false, msg: e.message, url: '' });
    }
  }

  return (
    <section className="update-box">
      <p className="version">
        {tr('Opifex ')}{APP_VERSION}
        {native && apk ? tr(' · app Android {0}', apk.build) : ''}
      </p>
      <button className="btn ghost" onClick={update} disabled={state.busy}>
        <Icon name={state.busy ? 'LoaderCircle' : 'RefreshCw'} size={18} /> {native ? tr('Cerca aggiornamenti') : tr('Aggiorna l’app')}
      </button>
      {state.msg && <p className="field-hint">{state.msg}</p>}
      {state.url && (
        <a className="btn primary" href={state.url}>
          <Icon name="Download" size={18} />{tr(' Scarica e installa')}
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
      setMsg(tr('Backup pronto: {0} elementi, {1} foto. Salvalo in File o su iCloud Drive.', r.items, r.photos));
    } catch (e) {
      if (e?.name !== 'AbortError') {
        sfx.error();
        setMsg(e.message || tr('Non sono riuscito a creare il backup.'));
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
      setMsg(tr('Ripristinati {0} elementi, {1} aree e {2} foto.', r.items, r.areas, r.photos));
      setPending(null);
    } catch (err) {
      sfx.error();
      setMsg(err.message || tr('Ripristino non riuscito.'));
    } finally {
      setBusy('');
    }
  }

  return (
    <section className="shortcut-box">
      <h3>
        <Icon name="HardDriveDownload" size={18} />{tr(' Backup')}
      </h3>
      <p className="sheet-intro">
        {tr('Un file con tutto: impegni, aree, impostazioni e foto. Tienine uno recente in File o su iCloud Drive.')}{' '}
        <strong className={age == null || age > 30 ? 'warn' : ''}>{last ? (age === 0 ? tr('Ultimo backup: oggi.') : tr('Ultimo backup: {0} {1} fa.', age, age === 1 ? tr('giorno') : tr('giorni'))) : tr('Non hai ancora fatto un backup.')}</strong>
      </p>
      <div className="row-btns">
        <button className="btn primary" disabled={!!busy} onClick={save}>
          <Icon name={busy === 'export' ? 'LoaderCircle' : 'Download'} size={18} />
          {tr('Scarica backup')}
        </button>
        <button className="btn ghost" disabled={!!busy} onClick={() => fileRef.current?.click()}>
          <Icon name="Upload" size={18} />
          {tr('Ripristina')}
        </button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={pick} />
      </div>
      {pending && (
        <div className="confirm-box">
          <p>
            {tr('Backup del ')}{pending.date}: {pending.items.length}{tr(' elementi, ')}{pending.areas.length}{tr(' aree, ')}{Object.keys(pending.photos).length}{tr(' foto. Gli elementi con lo stesso codice vengono sovrascritti, gli altri restano.')}
          </p>
          <div className="row-btns">
            <button className="btn primary" disabled={!!busy} onClick={restore}>
              <Icon name={busy === 'import' ? 'LoaderCircle' : 'RotateCcw'} size={18} />
              {tr('Ripristina ora')}
            </button>
            <button className="btn ghost" disabled={!!busy} onClick={() => setPending(null)}>
              {tr('Annulla')}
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
      setState({ ok: true, text: tr('Funziona. Modello in uso: {0}.', r.model || tr('Gemini')) });
    } catch (e) {
      sfx.error();
      setState({ ok: false, text: e.message || tr('Errore sconosciuto.') });
    }
  }
  return (
    <section className="shortcut-box">
      <h3>
        <Icon name="Sparkles" size={18} />{tr(' Assistente (Gemini)')}
      </h3>
      <button className="btn ghost" disabled={state?.busy} onClick={test}>
        <Icon name={state?.busy ? 'LoaderCircle' : 'Zap'} size={18} className={state?.busy ? 'spin' : ''} />
        {tr('Prova l’assistente')}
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
      actions.toast(tr('Incolla il link pubblico del calendario (inizia con webcal:// o https://).'));
      return;
    }
    sfx.done();
    save([...cals, { id: uid(), name: name.trim() || tr('Calendario {0}', cals.length + 1), url: u, color: CAL_COLORS[cals.length % CAL_COLORS.length], on: true }]);
    setName('');
    setUrl('');
  }
  return (
    <section className="shortcut-box">
      <h3>
        <Icon name="CalendarDays" size={18} />{tr(' Calendari Apple')}
      </h3>
      <p className="sheet-intro">{tr('I tuoi eventi di iCloud compaiono nel Calendario di Opifex, in sola lettura e con il loro colore.')}</p>
      {!cloudEnabled && <p className="field-hint">{tr('Servono il login e il cloud.')}</p>}
      {cals.map((c) => (
        <div key={c.id} className="cal-line" style={{ '--cc': c.color }}>
          <i />
          <span className="grow">{c.name}</span>
          <button
            className={`chip ${c.on !== false ? 'on' : ''}`}
            aria-pressed={c.on !== false}
            onClick={() => save(cals.map((x) => (x.id === c.id ? { ...x, on: x.on === false } : x)))}
          >
            {c.on !== false ? tr('Visibile') : tr('Nascosto')}
          </button>
          <button className="icon-btn small" aria-label={tr('Togli {0}', c.name)} onClick={() => (sfx.remove(), save(cals.filter((x) => x.id !== c.id)))}>
            <Icon name="Trash2" size={16} />
          </button>
        </div>
      ))}
      <div className="when-grid">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('Nome (es. Lavoro)')} aria-label={tr('Nome del calendario')} />
        <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={tr('webcal://p…icloud.com/…')} aria-label={tr('Link del calendario')} />
      </div>
      <button className="btn ghost" onClick={add}>
        <Icon name="Plus" size={18} />
        {tr('Aggiungi calendario')}
      </button>
      <ol className="solution-steps">
        <li>{tr('Sull’iPhone apri Calendario → Calendari in basso → tocca la (i) accanto al calendario.')}</li>
        <li>{tr('Attiva “Calendario pubblico”, tocca “Condividi link…” → Copia, e incollalo qui sopra. Ripeti per ogni calendario.')}</li>
        <li>{tr('Chi ha il link può vedere gli eventi di quel calendario: tienilo per te.')}</li>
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
      actions.toast(tr('Script copiato: incollalo in Scriptable.'));
    } catch {
      sfx.error();
      actions.toast(tr('Non sono riuscito a copiarlo.'));
    }
  }
  return (
    <section className="shortcut-box">
      <h3>
        <Icon name="LayoutGrid" size={18} />{tr(' Widget (iPhone e Mac)')}
      </h3>
      <ol className="solution-steps">
        <li>{tr('Installa l’app gratuita Scriptable dall’App Store.')}</li>
        <li>
          {tr('Tocca qui sotto “Copia lo script”, poi in Scriptable tocca + , incolla e chiama lo script “Opifex”.')}
        </li>
        <li>{tr('Sulla Home tieni premuto → + → Scriptable → scegli la misura → aggiungi. Poi tieni premuto il widget → Modifica widget: Script = Opifex, Parametro = il tuo CAPTURE_TOKEN.')}</li>
        <li>{tr('Sul Mac (macOS Sonoma o successivo, stesso account Apple): clic destro sulla scrivania → Modifica widget → cerca Scriptable tra i widget dell’iPhone.')}</li>
      </ol>
      <button className="btn primary" onClick={copyScript}>
        <Icon name="Copy" size={18} />
        {tr('Copia lo script')}
      </button>
    </section>
  );
}

function ContactsBox() {
  return (
    <section className="shortcut-box">
      <h3>
        <Icon name="Users" size={18} />{tr(' Persone dai contatti')}
      </h3>
      <p className="sheet-intro">{tr('Un Comando rapido che ti fa scegliere un contatto della rubrica e lo aggiunge alle Persone di Opifex.')}</p>
      <CopyLine label={tr('Indirizzo da usare nel comando')} value={`${window.location.origin}/api/person`} />
      <ol className="solution-steps">
        <li>{tr('Nuovo comando → azione “Seleziona contatto”.')}</li>
        <li>{tr('“Ottieni contenuto di URL”: indirizzo qui sopra, metodo POST, corpo JSON con: name = Contatto › Nome, phone = Contatto › Numeri di telefono, email = Contatto › Indirizzi email, token = il tuo CAPTURE_TOKEN.')}</li>
        <li>{tr('“Mostra notifica” con il risultato. Chiamalo “Persona in Opifex”.')}</li>
      </ol>
    </section>
  );
}

/* ---------- temi ---------- */
const THEMES = [
  { id: 'neon', label: tr('Neon'), c: '#3dd6ff' },
  { id: 'terminale', label: tr('Terminale'), c: '#39ff88' },
  { id: 'glaciale', label: tr('Glaciale'), c: '#8ab4ff' },
  { id: 'aurora', label: tr('Aurora'), c: '#2ff5d8' },
  { id: 'solare', label: tr('Solare'), c: '#ffd84d' },
];
function LanguageBox() {
  const { actions } = useApp();
  function choose(lang) {
    if (lang === LANG) return;
    sfx.tap();
    setLang(lang);
    // salvata anche nell'account, cosi' vale su tutti i tuoi dispositivi
    Promise.resolve(actions.saveSettings({ lang }))
      .catch(() => {})
      .finally(() => setTimeout(() => location.reload(), 250));
  }
  return (
    <section className="shortcut-box">
      <h3>
        <Icon name="Languages" size={18} /> Lingua · Language
      </h3>
      <Chips
        options={[
          { id: 'it', label: 'Italiano' },
          { id: 'en', label: 'English' },
        ]}
        value={LANG}
        onChange={choose}
        label="Lingua · Language"
      />
    </section>
  );
}

function ThemeBox() {
  const { settings, actions } = useApp();
  const cur = settings.theme || 'neon';
  return (
    <section className="shortcut-box">
      <h3>
        <Icon name="Palette" size={18} />{tr(' Tema')}
      </h3>
      <div className="themes" role="radiogroup" aria-label={tr('Tema')}>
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
      <p className="field-hint">{tr('Cambia il colore guida (e quello degli impegni normali). Critico e importante restano magenta e ambra.')}</p>
    </section>
  );
}

/* ---------- impostazioni ---------- */
export function SettingsSheet({ onClose }) {
  const { user, settings, actions } = useApp();
  const [sound, setSound] = useState(soundEnabled());
  const [sal, setSal] = useState(settings.salvadanaioUrl || '');
  return (
    <Sheet title={tr('Impostazioni')} onClose={onClose}>
      <LanguageBox />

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
          <strong>{tr('Suoni')}</strong>
          <span>{sound ? tr('Attivi') : tr('Disattivati')}</span>
        </span>
        <span className={`switch ${sound ? 'on' : ''}`} />
      </button>

      <div className="setting static">
        <Icon name={cloudEnabled ? 'Cloud' : 'HardDrive'} size={20} />
        <span className="setting-text">
          <strong>{cloudEnabled ? tr('Sincronizzazione attiva') : tr('Modalità locale')}</strong>
          <span>
            {cloudEnabled
              ? tr('Accesso come {0}. I dati si aggiornano su tutti i tuoi dispositivi.', user.email)
              : tr('I dati restano solo su questo dispositivo finché non colleghi Firebase (vedi README).')}
          </span>
        </span>
      </div>

      <label className="setting static">
        <Icon name="Wallet" size={20} />
        <span className="setting-text">
          <strong>{tr('Indirizzo di Salvadanaio')}</strong>
          <input
            className="input"
            type="url"
            value={sal}
            onChange={(e) => setSal(e.target.value)}
            onBlur={() => actions.saveSettings({ salvadanaioUrl: sal.trim() })}
            placeholder={SALVADANAIO_URL}
            aria-label={tr('Indirizzo di Salvadanaio')}
          />
        </span>
      </label>

      <section className="shortcut-box">
        <h3>
          <Icon name="Mic" size={18} />{tr(' Comandi Rapidi (dettatura)')}
        </h3>
        <p className="sheet-intro">
          {tr('Un pulsante sulla Home dell’iPhone: lo tocchi, detti, e Opifex fa ordinare il pensiero a Gemini e lo salva da solo. Funziona anche sull’Apple Watch.')}
        </p>
        <CopyLine label={tr('Indirizzo da usare nel comando')} value={`${window.location.origin}/api/capture`} />
        {user?.uid && <CopyLine label={tr('Il tuo codice utente (va in OWNER_UID su Vercel)')} value={user.uid} />}
        <ol className="solution-steps">
          <li>{tr('Su Vercel aggiungi le variabili CAPTURE_TOKEN (un codice segreto che inventi), OWNER_UID (quello qui sopra) e FIREBASE_SERVICE_ACCOUNT (la chiave di servizio di Firebase), poi Redeploy.')}</li>
          <li>{tr('Nell’app Comandi crea un comando nuovo con l’azione “Detta testo” (lingua italiana).')}</li>
          <li>{tr('Aggiungi “Ottieni contenuto di URL”: indirizzo qui sopra, metodo POST, corpo JSON con due campi di testo: text = il testo dettato, token = il tuo CAPTURE_TOKEN.')}</li>
          <li>{tr('Aggiungi “Mostra notifica” con il risultato dell’azione precedente.')}</li>
          <li>{tr('Chiama il comando “Opifex”, tocca i tre puntini in alto e scegli “Aggiungi alla schermata Home”.')}</li>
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
            <strong>{tr('Esci')}</strong>
            <span>{tr('Chiude la sessione su questo dispositivo.')}</span>
          </span>
        </button>
      )}
      <UpdateBox />
    </Sheet>
  );
}
