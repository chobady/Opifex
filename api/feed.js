// Calendario degli impegni di Opifex in formato .ics, in SOLA LETTURA, da abbonare con un'app calendario
// (su Android: ICSx5, poi lo vedono Etar e la schermata di blocco di Satori).
//   GET /api/feed?k=CHIAVE                  → calendario .ics
//   GET /api/feed?k=CHIAVE&formato=json     → i prossimi impegni in JSON (lo usa Satori per la schermata di blocco, sempre aggiornata)
// La CHIAVE non è il CAPTURE_TOKEN ma ne deriva (HMAC-SHA256(CAPTURE_TOKEN, "opifex-feed"), primi 32 caratteri):
// chi la conosce può solo leggere gli impegni, non crearne. Satori la calcola da sé dal codice di cattura.
import { createHmac } from 'node:crypto';
import { fail, sameSecret, userDb, ownerUid, romeNow, TZ } from './_lib/fs.js';
import { addDays, isDone, occursOn } from '../src/lib/model.js';

export const feedKey = (captureToken) =>
  createHmac('sha256', String(captureToken || '')).update('opifex-feed').digest('hex').slice(0, 32);

const PAST_DAYS = 7;
const AHEAD_DAYS = 90;
const PRIORITY_MARK = { critico: '‼ ', importante: '! ' };

const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const compact = (d) => d.replace(/-/g, '');
const hhmm = (t) => t.replace(':', '') + '00';

// Righe .ics piegate a 75 caratteri, come vuole lo standard.
function fold(line) {
  const out = [];
  let s = line;
  while (s.length > 74) {
    out.push(s.slice(0, 74));
    s = ' ' + s.slice(74);
  }
  out.push(s);
  return out.join('\r\n');
}

function endTime(date, time, minutes) {
  const [h, m] = time.split(':').map(Number);
  const total = h * 60 + m + (minutes > 0 ? minutes : 30);
  const days = Math.floor(total / 1440);
  const rest = total % 1440;
  const t = `${String(Math.floor(rest / 60)).padStart(2, '0')}:${String(rest % 60).padStart(2, '0')}`;
  return { date: days ? addDays(date, days) : date, time: t };
}

function vevent(it, day, stamp) {
  const lines = ['BEGIN:VEVENT', `UID:${it.id}-${compact(day)}@opifex`, `DTSTAMP:${stamp}`];
  const time = it.when?.time;
  if (time) {
    const end = endTime(day, time, it.minutes);
    lines.push(`DTSTART;TZID=${TZ}:${compact(day)}T${hhmm(time)}`, `DTEND;TZID=${TZ}:${compact(end.date)}T${hhmm(end.time)}`);
  } else {
    lines.push(`DTSTART;VALUE=DATE:${compact(day)}`, `DTEND;VALUE=DATE:${compact(addDays(day, 1))}`);
  }
  lines.push(`SUMMARY:${esc((PRIORITY_MARK[it.priority] || '') + (it.title || 'Impegno'))}`);
  if (it.notes) lines.push(`DESCRIPTION:${esc(it.notes)}`);
  if (it.status === 'doing') lines.push('STATUS:CONFIRMED');
  lines.push('END:VEVENT');
  return lines.map(fold).join('\r\n');
}

export default async function handler(req, res) {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw fail(405, 'Metodo non consentito.');
    const url = new URL(req.url, 'http://x');
    const token = process.env.CAPTURE_TOKEN;
    if (!token) throw fail(500, 'Manca CAPTURE_TOKEN su Vercel.');
    if (!sameSecret(url.searchParams.get('k'), feedKey(token))) throw fail(401, 'Chiave non valida.');

    const db = await userDb(ownerUid());
    const { date: today, time } = romeNow();
    const all = await db.list('items');
    if (url.searchParams.get('formato') === 'json') {
      res.setHeader('cache-control', 'no-store');
      res.status(200).json({ today, time, next: upcoming(all, today, time, 20) });
      return;
    }
    const body = buildIcs(all, today);

    res.setHeader('content-type', 'text/calendar; charset=utf-8');
    res.setHeader('content-disposition', 'inline; filename="opifex.ics"');
    res.setHeader('cache-control', 'no-store');
    res.status(200).send(req.method === 'HEAD' ? '' : body);
  } catch (err) {
    if (!err.status) console.error(err);
    res.setHeader('content-type', 'text/plain; charset=utf-8');
    res.status(err.status || 500).send(err.status ? err.message : 'Errore interno.');
  }
}

const dated = (all) =>
  all.filter((it) => it.type === 'impegno' && !it.someday && it.when?.kind === 'date' && it.when.date && !(isDone(it) && !it.recur));

function occurrences(all, from, to) {
  const out = [];
  for (const it of dated(all)) {
    if (!it.recur) {
      if (it.when.date >= from && it.when.date <= to) out.push({ it, day: it.when.date });
      continue;
    }
    for (let d = it.when.date > from ? it.when.date : from; d <= to; d = addDays(d, 1)) {
      if (occursOn(it, d)) out.push({ it, day: d });
    }
  }
  return out;
}

// I prossimi n impegni da adesso: quelli con orario finiti da poco (fine passata) non contano più.
export function upcoming(all, today, now, n = 5) {
  const list = occurrences(all, today, addDays(today, 30))
    .filter(({ it, day }) => {
      if (day > today || !it.when.time) return true;
      return endTime(day, it.when.time, it.minutes).time > now || endTime(day, it.when.time, it.minutes).date > day;
    })
    .sort((a, b) => (a.day + (a.it.when.time || '00:00')).localeCompare(b.day + (b.it.when.time || '00:00')));
  return list.slice(0, n).map(({ it, day }) => ({
    title: (PRIORITY_MARK[it.priority] || '') + (it.title || 'Impegno'),
    date: day,
    time: it.when.time || null,
  }));
}

// Il file .ics con gli impegni datati (anche ricorrenti) da 7 giorni fa a 90 giorni avanti.
export function buildIcs(all, today) {
    const items = all.filter(
      (it) => it.type === 'impegno' && !it.someday && it.when?.kind === 'date' && it.when.date && !(isDone(it) && !it.recur)
    );
    const from = addDays(today, -PAST_DAYS);
    const to = addDays(today, AHEAD_DAYS);
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

    const events = [];
    for (const it of items) {
      if (!it.recur) {
        if (it.when.date >= from && it.when.date <= to) events.push(vevent(it, it.when.date, stamp));
        continue;
      }
      for (let d = it.when.date > from ? it.when.date : from; d <= to; d = addDays(d, 1)) {
        if (occursOn(it, d)) events.push(vevent(it, d, stamp));
      }
    }

    const body = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Opifex//Impegni//IT',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:Opifex',
      `X-WR-TIMEZONE:${TZ}`,
      'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
      'X-PUBLISHED-TTL:PT1H',
      'BEGIN:VTIMEZONE',
      `TZID:${TZ}`,
      'BEGIN:STANDARD',
      'DTSTART:19701025T030000',
      'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
      'TZOFFSETFROM:+0200',
      'TZOFFSETTO:+0100',
      'TZNAME:CET',
      'END:STANDARD',
      'BEGIN:DAYLIGHT',
      'DTSTART:19700329T020000',
      'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
      'TZOFFSETFROM:+0100',
      'TZOFFSETTO:+0200',
      'TZNAME:CEST',
      'END:DAYLIGHT',
      'END:VTIMEZONE',
      ...events,
      'END:VCALENDAR',
      '',
    ].join('\r\n');
    return body;
}
