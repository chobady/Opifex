// Riepilogo del mattino: i fatti della giornata e un testo di riserva se Gemini non risponde.
import { tr } from './i18n.js';
import { stageStats, upcoming, habitScheduled, isDone, sortItems } from './model.js';

export function morningFacts(items, today) {
  const st = stageStats(items, today);
  const open = [...st.todo, ...st.doing];
  const timed = sortItems(open.filter((it) => it.when?.time)).sort((a, b) => (a.when.time < b.when.time ? -1 : 1));
  const habits = items.filter((it) => it.type === 'abitudine' && !it.someday && habitScheduled(it, today));
  const soon = upcoming(items, today);
  return {
    total: open.length,
    critical: open.filter((it) => it.priority === 'critico').map((it) => it.title).slice(0, 5),
    timed: timed.map((it) => `${it.when.time} ${it.title}`).slice(0, 6),
    late: open.filter((it) => it.when?.kind === 'date' && it.when.date < today).length,
    habits: habits.map((h) => h.title).slice(0, 8),
    soon: soon.map((it) => `${it.title} (${it.when.date})`).slice(0, 5),
    goals: items.filter((it) => it.type === 'obiettivo' && !isDone(it) && !it.someday).length,
  };
}

export function fallbackMorning(f) {
  if (!f.total && !f.habits.length) return tr('Giornata libera: nessun impegno in programma. Buon momento per un obiettivo.');
  const parts = [tr('Oggi hai {0} {1}', f.total, f.total === 1 ? tr('impegno') : tr('impegni'))];
  if (f.critical.length) parts[0] += `, ${f.critical.length} ${f.critical.length === 1 ? tr('critico') : tr('critici')}: ${f.critical[0]}`;
  if (f.timed.length) parts.push(tr('Primo appuntamento: {0}', f.timed[0]));
  if (f.habits.length) parts.push(tr('{0} abitudini da fare', f.habits.length));
  return parts.join('. ') + '.';
}
