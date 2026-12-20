import { tr } from './i18n.js';
// Ponte con l'app Android (Capacitor). Sul web non fa niente e non carica nulla.
export const isNative = () => typeof window !== 'undefined' && !!window.Capacitor?.isNativePlatform?.();

let mods = null;
const load = () =>
  (mods ||= Promise.all([import('@capacitor/local-notifications'), import('@capacitor/app')]).then(([ln, app]) => ({
    LN: ln.LocalNotifications,
    App: app.App,
  })));

const CHANNEL = 'opifex';
let channelReady = false;

async function ensureChannel(LN) {
  if (channelReady) return;
  await LN.createChannel({ id: CHANNEL, name: tr('Promemoria'), description: tr('Impegni, riepilogo e abitudini'), importance: 4, vibration: true, visibility: 1 });
  channelReady = true;
}

// Stato dei permessi: 'granted' | 'denied' | 'prompt'
export async function notifyPermission(ask = false) {
  if (!isNative()) return 'unsupported';
  const { LN } = await load();
  let p = (await LN.checkPermissions()).display;
  if (ask && p !== 'granted' && p !== 'denied') p = (await LN.requestPermissions()).display;
  return p;
}

export async function exactAlarms() {
  if (!isNative()) return 'granted';
  const { LN } = await load();
  try {
    return (await LN.checkExactNotificationSetting()).exact_alarm;
  } catch {
    return 'granted';
  }
}

export async function openExactAlarmSettings() {
  const { LN } = await load();
  return LN.changeExactNotificationSetting();
}

const toNative = (r) => ({
  id: r.id,
  title: r.title,
  body: r.body,
  largeBody: r.body,
  schedule: { at: r.at, allowWhileIdle: true },
  channelId: CHANNEL,
  smallIcon: 'ic_stat_opifex',
  iconColor: '#3DD6FF',
  extra: r.extra || null,
});

// Sostituisce tutti i promemoria in coda con la lista nuova.
export async function syncReminders(list) {
  if (!isNative()) return;
  const { LN } = await load();
  if ((await LN.checkPermissions()).display !== 'granted') return;
  await ensureChannel(LN);
  const pending = (await LN.getPending()).notifications || [];
  if (pending.length) await LN.cancel({ notifications: pending.map((n) => ({ id: n.id })) });
  if (list.length) await LN.schedule({ notifications: list.map(toNative) });
}

export async function testReminder() {
  const { LN } = await load();
  await ensureChannel(LN);
  await LN.schedule({
    notifications: [toNative({ id: 1, title: 'Opifex', body: tr('Le notifiche funzionano. Questo è un promemoria di prova.'), at: new Date(Date.now() + 4000) })],
  });
}

// Versione dell'APK installato (numero di build) e ultima pubblicata su GitHub.
export async function apkVersion() {
  const { App } = await load();
  const info = await App.getInfo();
  return { name: info.version, build: Number(info.build) || 0 };
}
export async function latestApk() {
  const r = await fetch('https://api.github.com/repos/chobady/Opifex/releases/latest', { headers: { Accept: 'application/vnd.github+json' } });
  if (!r.ok) throw new Error('GitHub non risponde, riprova più tardi.');
  const j = await r.json();
  return { build: Number(String(j.tag_name || '').replace(/\D/g, '')) || 0, url: j.assets?.find((a) => a.name === 'opifex.apk')?.browser_download_url };
}

// Notifiche push (assegnazioni nel gruppo): registra il telefono e restituisce il suo codice.
// Se l'APK non ha google-services.json la registrazione fallisce e restituisce null.
let pushTokenP = null;
export function registerPush(onOpen) {
  if (!isNative()) return Promise.resolve(null);
  return (pushTokenP ||= (async () => {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    const { LN } = await load();
    try {
      await ensureChannel(LN);
    } catch {
      /* canale gia' creato o non disponibile */
    }
    let p = (await PushNotifications.checkPermissions()).receive;
    if (p !== 'granted') p = (await PushNotifications.requestPermissions()).receive;
    if (p !== 'granted') return null;
    PushNotifications.addListener('pushNotificationActionPerformed', (e) => onOpen(e.notification?.data || {}));
    return new Promise((resolve) => {
      const done = (v) => resolve(v);
      PushNotifications.addListener('registration', (t) => done(t.value));
      PushNotifications.addListener('registrationError', () => done(null));
      PushNotifications.register().catch(() => done(null));
      setTimeout(() => done(null), 15000);
    });
  })().catch(() => null));
}

// Tocco su una notifica, tasto Indietro, ritorno in primo piano.
export async function nativeListeners({ onOpen, onBack, onResume }) {
  if (!isNative()) return () => {};
  const { LN, App } = await load();
  const subs = await Promise.all([
    LN.addListener('localNotificationActionPerformed', (e) => onOpen(e.notification?.extra || {})),
    App.addListener('backButton', () => {
      if (!onBack()) App.minimizeApp();
    }),
    App.addListener('resume', onResume),
  ]);
  return () => subs.forEach((s) => s.remove());
}
