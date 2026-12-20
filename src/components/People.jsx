import { tr } from '../lib/i18n.js';
import { useState } from 'react';
import { Icon } from '../lib/icons.jsx';
import { useApp } from '../lib/ctx.js';
import { sfx } from '../lib/sound.js';
import { Sheet, Empty, SectionTitle } from './ui.jsx';
import { ItemRow } from './ItemRow.jsx';
import { newItem, personItems, phoneDigits, isDone, sortItems } from '../lib/model.js';

const initials = (n) =>
  String(n || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

export function Avatar({ person, size = 40 }) {
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38 }} aria-hidden="true">
      {initials(person.title)}
    </span>
  );
}

// Scheda di una persona: contatti, cosa aspetti da lei, cose collegate.
export function PersonSheet({ person, onClose }) {
  const { items, actions } = useApp();
  const isNew = !items.some((it) => it.id === person.id);
  const [d, setD] = useState({ phone: '', email: '', ...person });
  const [confirm, setConfirm] = useState(false);
  const related = personItems(person, items);
  const waiting = sortItems(related.filter((it) => !isDone(it) && it.status === 'waiting'));
  const other = sortItems(related.filter((it) => !isDone(it) && it.status !== 'waiting'));
  const tel = phoneDigits(d.phone);
  const wa = tel.replace(/^\+/, '').replace(/^(?=3\d{8,9}$)/, '39');

  function save(close = true) {
    const title = (d.title || '').trim();
    if (!title) {
      sfx.error();
      actions.toast(tr('Scrivi il nome.'));
      return;
    }
    actions.save({ ...d, title, type: 'persona' });
    sfx.done();
    if (close) onClose();
  }

  return (
    <Sheet
      title={isNew ? tr('Nuova persona') : d.title}
      kicker={tr('Persona')}
      onClose={onClose}
      footer={
        <>
          {!isNew &&
            (confirm ? (
              <button
                className="btn danger"
                onClick={() => {
                  actions.remove(person);
                  onClose();
                }}
              >
                {tr('Elimina davvero')}
              </button>
            ) : (
              <button className="icon-btn boxed" aria-label={tr('Elimina persona')} onClick={() => setConfirm(true)}>
                <Icon name="Trash2" size={18} />
              </button>
            ))}
          <span className="grow" />
          <button className="btn primary" onClick={() => save()}>
            <Icon name="Check" size={18} />
            {tr('Salva')}
          </button>
        </>
      }
    >
      <label className="field">
        <span className="field-label">{tr('Nome')}</span>
        <input className="input" value={d.title || ''} onChange={(e) => setD({ ...d, title: e.target.value })} placeholder={tr('es. Marco Rossi')} autoFocus={isNew} />
      </label>
      <div className="when-grid">
        <label className="field">
          <span className="field-label">{tr('Telefono')}</span>
          <input className="input" type="tel" value={d.phone || ''} onChange={(e) => setD({ ...d, phone: e.target.value })} placeholder="+39 …" />
        </label>
        <label className="field">
          <span className="field-label">{tr('Email')}</span>
          <input className="input" type="email" value={d.email || ''} onChange={(e) => setD({ ...d, email: e.target.value })} placeholder={tr('nome@…')} />
        </label>
      </div>
      {(tel || d.email) && (
        <div className="contact-actions">
          {tel && (
            <a className="btn ghost" href={`tel:${tel}`}>
              <Icon name="Phone" size={18} />
              {tr('Chiama')}
            </a>
          )}
          {tel && (
            <a className="btn ghost" href={`sms:${tel}`}>
              <Icon name="MessageCircle" size={18} />
              {tr('Messaggio')}
            </a>
          )}
          {wa && (
            <a className="btn ghost" href={`https://wa.me/${wa.replace(/\D/g, '')}`} target="_blank" rel="noreferrer noopener">
              <Icon name="Send" size={18} />
              WhatsApp
            </a>
          )}
          {d.email && (
            <a className="btn ghost" href={`mailto:${d.email}`}>
              <Icon name="Mail" size={18} />
              {tr('Email')}
            </a>
          )}
        </div>
      )}
      <label className="field">
        <span className="field-label">{tr('Note')}</span>
        <textarea className="input" rows={2} value={d.notes || ''} onChange={(e) => setD({ ...d, notes: e.target.value })} placeholder={tr('Chi è, cosa ricordare…')} />
      </label>

      {!isNew && (
        <>
          <SectionTitle right={<span className="section-note">{waiting.length}</span>}>{tr('Aspetti da ')}{d.title?.split(' ')[0]}</SectionTitle>
          {waiting.length ? (
            <div className="list">
              {waiting.map((it) => (
                <ItemRow key={it.id} item={it} />
              ))}
            </div>
          ) : (
            <p className="hint-line">{tr('Niente. Metti un impegno “in attesa” e scrivi il suo nome, oppure collegalo.')}</p>
          )}
          {other.length > 0 && (
            <>
              <SectionTitle>{tr('Cose con ')}{d.title?.split(' ')[0]}</SectionTitle>
              <div className="list">
                {other.map((it) => (
                  <ItemRow key={it.id} item={it} showType />
                ))}
              </div>
            </>
          )}
          <button
            className="btn ghost wide"
            onClick={() => {
              save(false);
              onClose();
              actions.create({ links: [person.id], status: 'waiting', waitingFor: d.title }, { banner: tr('Collegato a {0}', d.title) });
            }}
          >
            <Icon name="Plus" size={18} />
            {tr('Aspetto qualcosa da ')}{d.title?.split(' ')[0]}
          </button>
        </>
      )}
    </Sheet>
  );
}

export function PeopleList() {
  const { items, actions } = useApp();
  const people = items.filter((it) => it.type === 'persona').sort((a, b) => (a.title || '').localeCompare(b.title || '', 'it'));
  if (!people.length)
    return (
      <Empty
        icon="Users"
        title={tr('Nessuna persona')}
        text={tr('Aggiungi le persone da cui aspetti qualcosa o con cui hai cose in sospeso. Puoi importarle dai contatti dell’iPhone con un Comando rapido (Impostazioni).')}
        action={
          <button className="btn primary" onClick={() => actions.edit(newItem({ type: 'persona' }))}>
            <Icon name="Plus" size={18} />
            {tr('Aggiungi persona')}
          </button>
        }
      />
    );
  return (
    <div className="list">
      {people.map((p) => {
        const rel = personItems(p, items).filter((it) => !isDone(it));
        const wait = rel.filter((it) => it.status === 'waiting').length;
        return (
          <button key={p.id} className="person-row" onClick={() => actions.edit(p)}>
            <Avatar person={p} />
            <span className="time-main">
              <strong>{p.title}</strong>
              <span className="behind-meta">
                {wait ? tr('aspetti {0} {1}', wait, wait === 1 ? tr('cosa') : tr('cose')) : rel.length ? tr('{0} {1} in sospeso', rel.length, rel.length === 1 ? tr('cosa') : tr('cose')) : p.phone || tr('nessuna cosa in sospeso')}
              </span>
            </span>
            {wait > 0 && <span className="quick-n">{wait}</span>}
            <Icon name="ChevronRight" size={18} />
          </button>
        );
      })}
    </div>
  );
}
