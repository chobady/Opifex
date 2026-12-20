import { tr, LANG } from './i18n.js';
import { idToken } from './firebase.js';
import { todayStr, weekdayLong, isDone, PRIORITY } from './model.js';

async function call(payload) {
  const token = await idToken();
  let res;
  try {
    res = await fetch('/api/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ ...payload, lang: LANG }),
    });
  } catch {
    throw new Error(tr('Assistente non raggiungibile: controlla la connessione.'));
  }
  const raw = await res.text().catch(() => '');
  let data = null;
  try {
    data = JSON.parse(raw);
  } catch {
    /* risposta non JSON: errore di Vercel (tempo scaduto, funzione bloccata) */
  }
  if (res.ok && data) return data;
  if (data?.error) throw new Error(data.error);
  const hint = res.status === 504 || /TIMEOUT/i.test(raw) ? tr(' (tempo scaduto sul server)') : '';
  const code = (raw.match(/[A-Z_]{12,}/) || [])[0] || raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  throw new Error(tr('L\'assistente non ha risposto{0}. Codice {1}{2}.', hint, res.status, code ? `: ${code}` : ''));
}

// Trasforma un pensiero (testo, foto o audio) in una o piu' proposte di elementi.
export async function captureThought({ text, image, audio, areas }) {
  const today = todayStr();
  const data = await call({
    mode: 'capture',
    text: text || '',
    image: image || null,
    audio: audio || null,
    today,
    weekday: weekdayLong(today),
    areas: areas.map((a) => a.name),
  });
  return Array.isArray(data.items) ? data.items : [];
}

function compactItems(items, areas, limit = 300) {
  const today = todayStr();
  const areaName = Object.fromEntries(areas.map((a) => [a.id, a.name]));
  return items
    .filter((it) => !isDone(it) || (it.doneAt && it.doneAt >= addDaysStr(today, -7)))
    .slice(0, limit)
    .map((it) => ({
      tipo: it.type,
      titolo: it.title,
      area: areaName[it.area] || null,
      importanza: PRIORITY[it.priority]?.label || tr('Normale'),
      stato: it.someday ? tr('un giorno forse') : it.status,
      quando: it.when?.kind === 'asap' ? tr('prima possibile') : it.when?.kind === 'date' ? `${it.when.date}${it.when.time ? ' ' + it.when.time : ''}` : null,
      ricorrenza: it.recur || (it.type === 'abitudine' ? it.habit?.mode || 'daily' : null),
      fattoIl: it.doneAt || null,
      umore: it.mood || undefined,
      note: it.notes ? it.notes.slice(0, 200) : undefined,
    }));
}

export async function askAssistant({ question, history, items, areas }) {
  const today = todayStr();
  const data = await call({ mode: 'chat', question, history: history.slice(-8), today, weekday: weekdayLong(today), data: compactItems(items, areas) });
  return data.text || '';
}

const problemPayload = (item, areas) => ({
  title: item.title,
  notes: item.notes || '',
  area: areas.find((a) => a.id === item.area)?.name || '',
});

// Soluzioni per un problema (con ricerca sul web lato server).
export async function solveProblem({ item, areas, items, extra, images = [] }) {
  const today = todayStr();
  const others = items.filter((it) => it.id !== item.id && (it.type === 'impegno' || it.type === 'abitudine') && !it.someday);
  return call({
    mode: 'solve',
    images: images.slice(0, 3).map((data) => ({ mime: 'image/jpeg', data })),
    problem: problemPayload(item, areas),
    extra: extra || '',
    today,
    weekday: weekdayLong(today),
    data: compactItems(others, areas, 120),
  });
}

// Riepilogo del mattino (due frasi) a partire dai fatti della giornata.
export async function morningSummary(facts, today) {
  const data = await call({ mode: 'morning', facts, today, weekday: weekdayLong(today) });
  const text = String(data.text || '').trim();
  if (!text) throw new Error('vuoto');
  return text;
}

// Stima quanti minuti servono per un impegno.
export async function estimateMinutes({ item, areas }) {
  const data = await call({
    mode: 'estimate',
    item: {
      title: item.title || '',
      notes: item.notes || '',
      area: areas.find((a) => a.id === item.area)?.name || '',
      steps: (item.checklist || []).filter((c) => !c.done).map((c) => c.t),
    },
  });
  return { minutes: Number(data.minutes) || null, why: String(data.why || '') };
}

// Divide un impegno in passi concreti (testi brevi, in ordine).
export async function suggestSteps({ item, areas }) {
  const today = todayStr();
  const data = await call({
    mode: 'steps',
    item: {
      type: item.type,
      title: item.title || '',
      notes: item.notes || '',
      area: areas.find((a) => a.id === item.area)?.name || '',
      priority: item.priority || 'normale',
      date: item.when?.kind === 'date' ? item.when.date || '' : item.when?.kind === 'asap' ? tr('prima possibile') : '',
      minutes: item.minutes || null,
      steps: (item.checklist || []).map((c) => ({ t: c.t, done: !!c.done })),
    },
    today,
    weekday: weekdayLong(today),
  });
  return Array.isArray(data.steps) ? data.steps.filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim()) : [];
}

// Trasforma la soluzione scelta in impegni e oggetti da proporre.
export async function planSolution({ item, solution, areas, items, extra }) {
  const today = todayStr();
  const others = items.filter((it) => it.id !== item.id && (it.type === 'impegno' || it.type === 'abitudine') && !it.someday);
  const data = await call({
    mode: 'plan',
    problem: problemPayload(item, areas),
    solution,
    extra: extra || '',
    areas: areas.map((a) => a.name),
    today,
    weekday: weekdayLong(today),
    data: compactItems(others, areas, 120),
  });
  return Array.isArray(data.items) ? data.items : [];
}

function addDaysStr(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

/* ---------- media ---------- */
export function fileToResizedJpeg(file, max = 1280) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve({ mime: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.82).split(',')[1] });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(tr('Non riesco a leggere questa immagine.')));
    };
    img.src = url;
  });
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(new Error(tr('Non riesco a leggere l\'audio.')));
    r.readAsDataURL(blob);
  });
}

// Prova veloce dalle impostazioni: risponde con il modello usato o con l'errore esatto.
export async function pingAssistant() {
  return call({ mode: 'ping' });
}
