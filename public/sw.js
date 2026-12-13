/*
 * Muhabbet - masaüstü bildirimleri için minimal service worker.
 * Hiçbir isteği önbelleklemez, sayfa trafiğine karışmaz; sadece bildirim
 * gösterimini ve bildirime tıklanınca sekmeyi öne getirmeyi yönetir.
 */

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()

  const payload =
    event.notification.data && typeof event.notification.data === 'object' ? event.notification.data : {}

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const client of windows) {
        try {
          if (new URL(client.url).origin !== self.location.origin) continue
          await client.focus()
          client.postMessage({ type: 'muhabbet:notif-click', payload })
          return
        } catch {
          // Bu pencere odaklanamıyorsa sıradakini dene.
        }
      }
      const url = typeof payload.url === 'string' && payload.url ? payload.url : '/channels'
      if (self.clients.openWindow) await self.clients.openWindow(url)
    })(),
  )
})
