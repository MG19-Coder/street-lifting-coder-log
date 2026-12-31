const prefix = 'coder-log-'
const cacheName = prefix + 'v25'
const assets = ['./','./index.html','./style.css','./app.js','./model.js','./database.js',
  './sync.js','./periodization.js','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png']

self.addEventListener('install', event => {
  event.waitUntil(Promise.all([
    caches.open(cacheName).then(cache => cache.addAll(assets)),
    self.skipWaiting()
  ]))
})
self.addEventListener('activate', event => {
  event.waitUntil(Promise.all([
    caches.keys().then(keys => Promise.all(keys
      .filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)))),
    self.clients.claim()
  ]))
})
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !event.request.url.startsWith(self.registration.scope)) return
  event.respondWith(caches.open(cacheName).then(async cache => {
    if (event.request.mode === 'navigate') {
      try { return await fetch(event.request) } catch { return cache.match('./index.html') }
    }
    return await cache.match(event.request) ?? fetch(event.request)
  }))
})
