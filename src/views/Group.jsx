// Spazi → Famiglia: gruppi condivisi. Impegni, problemi e obiettivi in comune,
// con la possibilita' di assegnarli a un membro; si entra con un codice d'invito.
import { useState } from 'react';
import { Icon } from '../lib/icons.jsx';
import { useApp } from '../lib/ctx.js';
import { sfx } from '../lib/sound.js';
import { SubHeader } from './Extras.jsx';
import { SectionTitle, Empty } from '../components/ui.jsx';
import { ItemRow } from '../components/ItemRow.jsx';
import { isDone, sortItems } from '../lib/model.js';
import { cloudEnabled } from '../lib/firebase.js';

const APK_URL = 'https://github.com/chobady/Opifex/releases/latest/download/opifex.apk';
const APP_URL = 'https://opifex-rho.vercel.app';

function initials(name = '') {
  const p = name.trim().split(/\s+/);
  return ((p[0]?.[0] || '?') + (p[1]?.[0] || '')).toUpperCase();
}

export function GroupView({ onBack }) {
  const { groups, groupError, groupActions } = useApp();
  const [gid, setGid] = useState(null);
  const group = groups.find((g) => g.id === gid) || (groups.length === 1 ? groups[0] : null);

  if (group) return <OneGroup group={group} onBack={groups.length > 1 ? () => setGid(null) : onBack} />;

  return (
    <div className="view spaces">
      <SubHeader title="Famiglia" onBack={onBack} />
      {groupError === 'permission-denied' && (
        <p className="warn-box">
          Per i gruppi va aggiornata una regola di Firebase (Firestore → Regole): copia il contenuto del file <code>firestore.rules</code> del repo e pubblicalo.
        </p>
      )}
      {groups.length > 1 && (
        <div className="list">
          {groups.map((g) => (
            <button key={g.id} className="row group-pick" onClick={() => setGid(g.id)}>
              <Icon name="Users" size={18} /> <strong>{g.name}</strong>
              <span className="section-note">{(g.members || []).length} persone</span>
            </button>
          ))}
        </div>
      )}
      <NoGroup groupActions={groupActions} first={!groups.length} />
    </div>
  );
}

function NoGroup({ groupActions, first }) {
  const [name, setName] = useState('Famiglia');
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (!cloudEnabled) return <Empty icon="Users" title="Serve l’accesso" text="I gruppi funzionano solo con l’account (Firebase)." />;

  async function create() {
    setBusy(true);
    setMsg('');
    try {
      await groupActions.createGroup(name.trim() || 'Famiglia');
    } catch (e) {
      setMsg(e?.code === 'permission-denied' ? 'Firebase non lo permette: aggiorna prima le regole di Firestore.' : 'Non sono riuscito a creare il gruppo.');
    } finally {
      setBusy(false);
    }
  }
  async function join() {
    setBusy(true);
    setMsg('');
    try {
      await groupActions.join(code);
    } catch (e) {
      setMsg(e?.message === 'bad-code' ? 'Codice non valido: controlla le lettere o chiedine uno nuovo.' : e?.code === 'permission-denied' ? 'Firebase non lo permette: aggiorna prima le regole di Firestore.' : 'Non sono riuscito a entrare nel gruppo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {first && (
        <p className="sheet-intro">
          Un gruppo è uno spazio in comune con chi vive con te: impegni, problemi, obiettivi e stanze di casa condivisi. Puoi assegnare una cosa a una persona: entra solo nei suoi anelli.
        </p>
      )}
      <section className="shortcut-box">
        <h3>
          <Icon name="Plus" size={18} /> Crea un gruppo
        </h3>
        <div className="room-add">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} aria-label="Nome del gruppo" />
          <button className="btn primary" disabled={busy} onClick={create}>
            Crea
          </button>
        </div>
      </section>
      <section className="shortcut-box">
        <h3>
          <Icon name="KeyRound" size={18} /> Entra con un codice
        </h3>
        <p className="sheet-intro">Chi ha creato il gruppo tocca “Invita” e ti dà il codice.</p>
        <div className="room-add">
          <input className="input code-input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ES. K7QM2XPA" aria-label="Codice d’invito" autoCapitalize="characters" />
          <button className="btn primary" disabled={busy || code.trim().length < 6} onClick={join}>
            Entra
          </button>
        </div>
      </section>
      {msg && <p className="field-hint warn">{msg}</p>}
    </>
  );
}

function OneGroup({ group, onBack }) {
  const { allItems, user, actions, groupActions } = useApp();
  const [code, setCode] = useState('');
  const [editName, setEditName] = useState(false);
  const [myName, setMyName] = useState(groupActions.myName);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const members = Object.entries(group.memberInfo || {}).filter(([id]) => (group.members || []).includes(id));
  const nameOf = (id) => (id === user.uid ? 'Tu' : group.memberInfo?.[id]?.name || 'Qualcuno');

  const shared = allItems.filter((it) => it.group === group.id && !it.room);
  const open = sortItems(shared.filter((it) => !isDone(it)));
  const done = shared.filter((it) => isDone(it)).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  const mine = open.filter((it) => it.assignee === user.uid);
  const anyone = open.filter((it) => !it.assignee);
  const others = members.filter(([id]) => id !== user.uid).map(([id]) => ({ id, list: open.filter((it) => it.assignee === id) }));

  async function invite() {
    sfx.tap();
    try {
      setCode(await groupActions.invite(group.id));
    } catch {
      actions.toast('Non sono riuscito a creare il codice.');
    }
  }
  function share() {
    const text = `Entra nel gruppo “${group.name}” su Opifex con il codice ${code}.\nApp Android: ${APK_URL}\nSul web o iPhone: ${APP_URL}`;
    if (navigator.share) navigator.share({ title: 'Opifex', text }).catch(() => {});
    else navigator.clipboard?.writeText(text).then(() => actions.toast('Invito copiato.'));
  }

  const add = () => actions.create({ group: group.id });

  return (
    <div className="view spaces group-view">
      <SubHeader title={group.name} kicker="Gruppo" onBack={onBack} onAdd={add} />

      <div className="members">
        {members.map(([id, m]) => (
          <div key={id} className={`member ${id === user.uid ? 'me' : ''}`}>
            <span className="member-avatar">{initials(m.name || m.email)}</span>
            <span className="member-name">{id === user.uid ? `${m.name || 'Tu'} (tu)` : m.name || m.email}</span>
          </div>
        ))}
        <button className="member member-add" onClick={invite}>
          <span className="member-avatar">
            <Icon name="UserPlus" size={18} />
          </span>
          <span className="member-name">Invita</span>
        </button>
      </div>

      {code && (
        <div className="invite-box">
          <p>Dai questo codice a chi vuoi invitare: lo inserisce in Spazi → Famiglia → “Entra con un codice”.</p>
          <strong className="invite-code">{code}</strong>
          <button className="btn primary" onClick={share}>
            <Icon name="Share2" size={18} /> Manda l’invito
          </button>
        </div>
      )}

      <Section title="Tocca a te" list={mine} empty={null} />
      <Section title="Per chiunque" list={anyone} empty={null} />
      {others.map((o) => (
        <Section key={o.id} title={`Tocca a ${nameOf(o.id)}`} list={o.list} empty={null} />
      ))}
      {!open.length && (
        <Empty
          icon="Users"
          title="Niente in sospeso"
          text="Aggiungi un impegno, un problema o un obiettivo in comune. Puoi anche condividere un elemento esistente dal suo editor (“Condividi”)."
          action={
            <button className="btn primary" onClick={add}>
              <Icon name="Plus" size={18} /> Nuovo in comune
            </button>
          }
        />
      )}

      {done.length > 0 && (
        <section>
          <button className="link-btn" onClick={() => setShowDone((v) => !v)}>
            {showDone ? 'Nascondi' : 'Mostra'} i fatti ({done.length})
          </button>
          {showDone && (
            <div className="list">
              {done.slice(0, 30).map((it) => (
                <ItemRow key={it.id} item={it} />
              ))}
            </div>
          )}
        </section>
      )}

      <section className="shortcut-box">
        <h3>
          <Icon name="UserRound" size={18} /> Il tuo nome nel gruppo
        </h3>
        {editName ? (
          <div className="room-add">
            <input className="input" value={myName} onChange={(e) => setMyName(e.target.value)} aria-label="Il tuo nome" />
            <button
              className="btn primary"
              onClick={() => {
                groupActions.rename(myName.trim() || groupActions.myName);
                setEditName(false);
              }}
            >
              Salva
            </button>
          </div>
        ) : (
          <button className="btn ghost" onClick={() => setEditName(true)}>
            {groupActions.myName} · cambia
          </button>
        )}
        {confirmLeave ? (
          <div className="row-btns">
            <button
              className="btn danger"
              onClick={() => {
                sfx.remove();
                groupActions.leave(group.id);
                onBack();
              }}
            >
              Sì, esci dal gruppo
            </button>
            <button className="btn ghost" onClick={() => setConfirmLeave(false)}>
              Annulla
            </button>
          </div>
        ) : (
          <button className="link-btn" onClick={() => setConfirmLeave(true)}>
            Esci dal gruppo
          </button>
        )}
      </section>
    </div>
  );
}

function Section({ title, list }) {
  if (!list.length) return null;
  return (
    <section>
      <SectionTitle right={<span className="section-note">{list.length}</span>}>{title}</SectionTitle>
      <div className="list">
        {list.map((it) => (
          <ItemRow key={it.id} item={it} steps />
        ))}
      </div>
    </section>
  );
}
