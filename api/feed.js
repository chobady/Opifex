// Calendario degli impegni di Opifex in formato .ics, in SOLA LETTURA, da abbonare con un'app calendario
// (su Android: ICSx5, poi lo vedono Etar e la schermata di blocco di Satori).
//   GET /api/feed?k=CHIAVE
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
    const { date: today } = romeNow();
    const body = buildIcs(await db.list('items'), today);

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
