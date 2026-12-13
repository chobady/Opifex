// Promemoria da programmare sul telefono (app Android): calcolati dagli impegni,
// poi native.js li consegna alle notifiche locali di Android.
import { isDone, todayStr, addDays, diffDays, upcoming, habitScheduled, doneOn } from './model.js';

const DAYS_AHEAD = 14;
const MAX = 60; // Android regge bene qualche decina di avvisi in coda
const prioRank = { critico: 0, importante: 1, normale: 2 };

// Id numerico stabile per ogni promemoria (serve ad Android per sostituirli).
function hashId(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 1) % 2000000000;
}

function at(day, hhmm) {
  const [h, m] = (hhmm || '09:00').split(':').map(Number);
  const d = new Date(`${day}T00:00:00`);
  d.setHours(h || 0, m || 0, 0, 0);
  return d;
}

const hhmmOk = (v, def) => (/^\d{2}:\d{2}$/.test(v || '') ? v : def);
const openTask = (it) => it.type === 'impegno' && !isDone(it) && !it.someday;
const byPrio = (a, b) => (prioRank[a.priority] ?? 2) - (prioRank[b.priority] ?? 2);

function weekdayShort(day) {
  return new Date(`${day}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long' });
}

function list(titles, max = 3) {
  const shown = titles.slice(0, max).join(', ');
  return titles.length > max ? `${shown} e altri ${titles.length - max}` : shown;
}

export function reminderSettings(settings = {}) {
  return {
    on: !settings.notifyOff,
    lead: Number(settings.notifyLead) || 60,
    digest: !settings.notifyDigestOff,
    digestAt: hhmmOk(settings.notifyDigestAt, '08:00'),
    habitsAt: settings.notifyHabitsAt === 'off' ? null : hhmmOk(settings.notifyHabitsAt, '20:30'),
  };
}

export function buildReminders(items, settings, now = new Date()) {
  const cfg = reminderSettings(settings);
  if (!cfg.on) return [];
  const today = todayStr();
  const out = [];
  const asap = items.filter((it) => openTask(it) && it.when?.kind === 'asap');

  for (let i = 0; i < DAYS_AHEAD; i++) {
    const day = addDays(today, i);
    const dated = items.filter((it) => openTask(it) && it.when?.kind === 'date' && it.when.date === day).sort(byPrio);

    // 1) Impegni con orario: avviso con l'anticipo scelto.
    for (const it of dated.filter((x) => x.when.time)) {
      const start = at(day, it.when.time);
      let when = new Date(start.getTime() - cfg.lead * 60000);
      if (start <= now) continue;
      if (when <= now) when = new Date(now.getTime() + 5000); // gia' dentro l'anticipo: avviso subito
      const mins = Math.round((start - when) / 60000);
      out.push({
        id: hashId(`t:${it.id}:${day}:${it.when.time}`),
        at: when,
        title: it.title || 'Impegno',
        body: `${mins >= 60 ? `Tra ${Math.round(mins / 6) / 10} h` : `Tra ${mins} min`}, alle ${it.when.time}${it.priority === 'critico' ? ' · critico' : ''}`,
        extra: { itemId: it.id },
      });
    }

    // 2) Riepilogo della giornata.
    if (cfg.digest) {
      const when = at(day, cfg.digestAt);
      if (when > now) {
        const late = i === 0 ? items.filter((it) => openTask(it) && it.when?.kind === 'date' && it.when.date < today).length : 0;
        const soon = upcoming(items, day);
        const parts = [];
        if (dated.length) parts.push(list(dated.map((it) => (it.when.time ? `${it.when.time} ${it.title}` : it.title))));
        if (late) parts.push(`${late} rimast${late === 1 ? 'o' : 'i'} indietro`);
        if (asap.length) parts.push(`${asap.length} prima possibile`);
        if (soon.length) {
          const f = soon[0];
          const n = diffDays(f.when.date, day);
          parts.push(`In arrivo: ${f.title} (${n === 1 ? 'domani' : weekdayShort(f.when.date)})`);
        }
        if (dated.length || late || soon.length) {
          const crit = dated.filter((it) => it.priority === 'critico').length;
          out.push({
            id: hashId(`d:${day}`),
            at: when,
            title: dated.length
              ? `Oggi: ${dated.length} ${dated.length === 1 ? 'impegno' : 'impegni'}${crit ? ` (${crit} ${crit === 1 ? 'critico' : 'critici'})` : ''}`
              : 'Opifex',
            body: parts.join(' · '),
            extra: { view: 'oggi' },
          });
        }
      }
    }

    // 3) Abitudini ancora da fare la sera.
    if (cfg.habitsAt) {
      const when = at(day, cfg.habitsAt);
      if (when > now) {
        const left = items.filter((it) => it.type === 'abitudine' && !it.someday && habitScheduled(it, day) && !doneOn(it, day));
        if (left.length)
          out.push({
            id: hashId(`h:${day}`),
            at: when,
            title: `${left.length === 1 ? 'Un’abitudine' : `${left.length} abitudini`} ancora da fare`,
            body: list(left.map((h) => h.title), 4),
            extra: { view: 'oggi' },
          });
      }
    }
  }
  return out.sort((a, b) => a.at - b.at).slice(0, MAX);
}
