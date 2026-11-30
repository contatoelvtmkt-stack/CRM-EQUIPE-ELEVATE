// Service worker do CRM Elevate: recebe as cobranças do Jeremias (push) mesmo com o CRM fechado.
const FN = 'https://yzpxyiisadexrwplcljp.supabase.co/functions/v1/jeremias-push';
const KEY = 'sb_publishable_KdUF5mwUOCO0H1sSbPRo4Q_e3zs4SMB';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // com o CRM aberto, ele mostra o pop-up com som
    wins.forEach((w) => w.postMessage({ type: 'jeremias', ...d }));
    await self.registration.showNotification(d.title || 'Jeremias', {
      body: d.body || 'Como estão as demandas?',
      icon: 'assets/img/icon-512.png',
      badge: 'assets/img/favicon-32.png',
      tag: 'jeremias', renotify: true, requireInteraction: true, vibrate: [120, 60, 120],
      data: d,
      actions: [{ action: 'ok', title: '✅ Tudo certo!' }, { action: 'devagar', title: '🐢 Devagar hoje' }]
    });
  })());
});

self.addEventListener('notificationclick', (e) => {
  const d = e.notification.data || {};
  e.notification.close();
  e.waitUntil((async () => {
    if (e.action === 'ok' || e.action === 'devagar') {
      // respondeu direto na notificação (Android / computador)
      await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: KEY }, body: JSON.stringify({ action: 'answer', answer: e.action, u: d.u, slot: d.slot, sig: d.sig }) }).catch(() => {});
      return;
    }
    // tocou na notificação: abre o CRM com o pop-up para responder
    const url = new URL(`./?jer=${encodeURIComponent(d.slot || '')}`, self.registration.scope).href;
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const w = wins.find((x) => x.url.startsWith(self.registration.scope));
    if (w) { await w.focus(); w.postMessage({ type: 'jeremias', ...d, open: true }); }
    else await self.clients.openWindow(url);
  })());
});
