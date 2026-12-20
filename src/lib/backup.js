// Backup completo di Opifex in un file JSON (elementi, aree, impostazioni, foto)
// e ripristino dallo stesso file.
import { tr } from './i18n.js';
import { store } from './store.js';

const KIND = 'opifex-backup';
// Impostazioni che dipendono dal dispositivo o dal giorno: non si salvano.
const SKIP_SETTINGS = ['push', 'morning', 'lastBackup'];

function fileName(today) {
  return tr('opifex-backup-{0}.json', today);
}

export async function exportBackup({ user, items, areas, settings, today }) {
  const photos = {};
  const ids = [...new Set(items.flatMap((it) => it.photos || []))];
  for (const id of ids) {
    try {
      const data = await store.getPhoto(user.uid, id);
      if (data) photos[id] = data;
    } catch {
      /* foto mancante: il resto del backup va comunque */
    }
  }
  const cleanSettings = Object.fromEntries(Object.entries(settings || {}).filter(([k]) => !SKIP_SETTINGS.includes(k)));
  const payload = { kind: KIND, version: 1, date: today, exportedAt: new Date().toISOString(), items, areas, settings: cleanSettings, photos };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const name = fileName(today);

  // Sull'iPhone il foglio di condivisione permette "Salva in File".
  const file = typeof File !== 'undefined' ? new File([blob], name, { type: 'application/json' }) : null;
  if (file && navigator.canShare?.({ files: [file] }) && /iPhone|iPad|iPod/.test(navigator.userAgent)) {
    await navigator.share({ files: [file], title: tr('Backup di Opifex') });
  } else {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  return { items: items.length, photos: Object.keys(photos).length };
}

export async function readBackupFile(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error(tr('Questo file non è un backup di Opifex (non riesco a leggerlo).'));
  }
  if (data?.kind !== KIND || !Array.isArray(data.items)) throw new Error(tr('Questo file non è un backup di Opifex.'));
  return {
    date: data.date || (data.exportedAt || '').slice(0, 10) || tr('data sconosciuta'),
    items: data.items.filter((it) => it && typeof it.id === 'string'),
    areas: Array.isArray(data.areas) ? data.areas.filter((a) => a && typeof a.id === 'string') : [],
    settings: data.settings && typeof data.settings === 'object' ? data.settings : {},
    photos: data.photos && typeof data.photos === 'object' ? data.photos : {},
  };
}

export async function importBackup({ user }, backup) {
  const uid = user.uid;
  let photos = 0;
  for (const [id, d] of Object.entries(backup.photos)) {
    if (typeof d !== 'string') continue;
    await store.savePhoto(uid, id, d);
    photos += 1;
  }
  for (const a of backup.areas) await store.saveArea(uid, a);
  for (const it of backup.items) await store.saveItem(uid, it);
  const settings = Object.fromEntries(Object.entries(backup.settings).filter(([k]) => !SKIP_SETTINGS.includes(k)));
  if (Object.keys(settings).length) await store.saveSettings(uid, settings);
  return { items: backup.items.length, areas: backup.areas.length, photos };
}
