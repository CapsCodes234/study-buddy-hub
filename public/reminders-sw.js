// Imported by the existing Workbox service worker. No separate scope or auth storage.
(() => {
  const cacheName = 'sbh-device-v1';
  const slot = '/__sbh-reminder-binding';
  const destination = new URL('/exams', self.location.origin).href;
  async function binding() {
    if (!(await caches.has(cacheName))) return null;
    const response = await (await caches.open(cacheName)).match(slot);
    return response ? response.json() : null;
  }

  self.addEventListener('push', event => {
    event.waitUntil((async () => {
      let message;
      try { message = event.data?.json(); } catch { return; }
      const local = await binding();
      if (!local?.id || local.id !== message?.device || !local.enabled) return;
      const test = message.test === true;
      await self.registration.showNotification('Study Buddy Hub', {
        body: test ? 'Test reminder received on this device.' : 'You have a study reminder. Open your planner.',
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        tag: test ? 'study-buddy-test' : 'study-buddy-reminder',
        renotify: false,
        data: { device: local.id },
      });
    })());
  });

  self.addEventListener('notificationclick', event => {
    event.notification.close();
    event.waitUntil((async () => {
      const local = await binding();
      if (!local?.enabled || local.id !== event.notification.data?.device) return;
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      // Leave unsaved work in other tabs alone. The normal route still requires a session.
      const planner = windows.find(client => client.url === destination);
      if (planner) await planner.focus();
      else await self.clients.openWindow(destination);
    })());
  });

  self.addEventListener('pushsubscriptionchange', event => {
    // Rebind only from a signed-in page, never put a user session in the worker.
    event.waitUntil((async () => {
      const local = await binding();
      if (!local) return;
      for (const client of await self.clients.matchAll({type: 'window', includeUncontrolled: true})) {
        client.postMessage({type: 'SBH_SUBSCRIPTION_CHANGED'});
      }
    })());
  });
})();
