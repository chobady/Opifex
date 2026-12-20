// Lingua dell'interfaccia: italiano (testi originali nel codice) o inglese (dizionario en.js).
// tr('Testo con {0}', valore) traduce e sostituisce i segnaposto. Cambiare lingua ricarica l'app.
import { EN } from './i18n-en.js';

const KEY = 'opifex.lang';
const read = () => {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'en' || v === 'it') return v;
  } catch {
    /* storage non disponibile */
  }
  return typeof navigator !== 'undefined' && !/^it\b/i.test(navigator.language || 'it') ? 'en' : 'it';
};

export const LANG = read();
export const LOCALE = LANG === 'en' ? 'en-GB' : 'it-IT';

export function tr(text, ...args) {
  let s = LANG === 'en' ? (EN[text] ?? text) : text;
  if (args.length) s = s.replace(/\{(\d+)\}/g, (m, i) => (args[i] === undefined || args[i] === null ? '' : String(args[i])));
  return s.replace(/\{\{/g, '{').replace(/\}\}/g, '}');
}

export function setLang(lang) {
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    /* niente */
  }
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
}

if (typeof document !== 'undefined') document.documentElement.lang = LANG;
