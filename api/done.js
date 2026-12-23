// «Segna come fatto …» dall'assistente vocale di Satori: trova l'impegno o l'abitudine più simile al testo
// detto e lo segna fatto (i ricorrenti passano alla data successiva, come nell'app). Protetto da CAPTURE_TOKEN.
// Risponde con una frase breve da leggere ad alta voce.
import { readBody } from './gemini.js';
import { fail, sameSecret, userDb, ownerUid, romeNow } from './_lib/fs.js';
import { complete, isDone, isDueToday, toggleHabitDay, doneOn } from '../src/lib/model.js';

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const VUOTE = new Set(['il', 'lo', 'la', 'i', 'gli', 'le', 'un', 'una', 'di', 'a', 'da', 'in', 'con', 'per', 'su', 'e', 'the', 'a', 'to', 'my', 'del', 'della', 'al', 'alla']);
const parole = (s) => norm(s).split(' ').filter((w) => w && !VUOTE.has(w));

// Quanto il titolo somiglia a quello che hai detto (0..1): parole in comune, con un po' di tolleranza sui finali.
function punteggio(detto, titolo) {
  const a = parole(detto);
  const b = parole(titolo);
  if (!a.length || !b.length) return 0;
  const simile = (x, y) => x === y || (x.length > 3 && y.length > 3 && (x.startsWith(y.slice(0, -1)) || y.startsWith(x.slice(0, -1))));
  const presi = a.filter((x) => b.some((y) => simile(x, y))).length;
  return (presi / a.length) * (0.8 + 0.2 * Math.min(1, a.length / b.length));
}

export default async function handler(req, res) {
  res.setHeader('content-type', 'text/plain; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  try {
    if (req.method !== 'POST') throw fail(405, 'Metodo non consentito.');
    const body = await readBody(req);
    if (!sameSecret(req.headers['x-opifex-token'] || body.token, process.env.CAPTURE_TOKEN)) throw fail(401, 'Codice non valido.');
    const text = String(body.text || '').trim();
    const id = String(body.id || '').trim(); // dal riquadro in home di Satori: l'impegno preciso, senza indovinare dal titolo
    if (!text && !id) throw fail(400, 'Cosa devo segnare come fatto?');

    const db = await userDb(ownerUid());
    const items = await db.listAll();
    const { date: today } = romeNow();
    if (id) {
      const it = items.find((x) => x.id === id && x.type === 'impegno');
      if (!it) throw fail(404, 'Questo impegno non c’è più in Opifex.');
      // già fatto, o ricorrente già passato alla prossima data: un secondo tocco non deve farlo saltare ancora
      if (!isDone(it) && !(it.doneLog || []).includes(today)) await db.putItem(complete(it, today));
      res.status(200).send(`Fatto: ${it.title}.`);
      return;
    }
    const aperti = items.filter(
      (it) => !it.someday && ((it.type === 'impegno' && !isDone(it)) || (it.type === 'abitudine' && !doneOn(it, today))),
    );
    const scored = aperti
      .map((it) => ({ it, s: punteggio(text, it.title) + (isDueToday(it, today) || it.focusDate === today ? 0.05 : 0) }))
      .filter((x) => x.s >= 0.6)
      .sort((a, b) => b.s - a.s);
    if (!scored.length) throw fail(404, `Non trovo «${text}» tra le cose da fare.`);
    if (scored.length > 1 && scored[1].s >= scored[0].s - 0.05 && !body.first) {
      res.status(300).send(`Ne ho trovati più di uno: ${scored.slice(0, 3).map((x) => x.it.title).join(', ')}.`);
      return;
    }
    const it = scored[0].it;
    const next = it.type === 'abitudine' ? toggleHabitDay(it, today) : complete(it, today);
    await db.putItem(next);
    res.status(200).send(it.type === 'abitudine' ? `Fatto: ${it.title}, segnato per oggi.` : `Fatto: ${it.title}.`);
  } catch (err) {
    if (!err.status) console.error(err);
    res.status(err.status || 500).send(err.status ? err.message : 'Errore interno.');
  }
}
