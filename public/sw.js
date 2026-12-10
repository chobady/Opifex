// Service worker di Opifex: serve solo a rendere l'app installabile sulla Home.
// (Le notifiche sono state tolte: alla prima attivazione annullo eventuali iscrizioni vecchie.)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) =>
  e.waitUntil(
    Promise.all([
      self.clients.claim(),
      self.registration.pushManager
        ?.getSubscription()
        .then((s) => s && s.unsubscribe())
        .catch(() => {}),
    ]),
  ),
);
