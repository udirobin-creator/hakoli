// הקול שלי – service worker: offline app shell + receiving shared audio files
const CACHE = 'hakoli-v4';
const ASSETS = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', e => {
  // cache:'reload' skips the browser's HTTP cache so a new version is really fetched
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(ASSETS.map(u => new Request(u, {cache: 'reload'}))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// same database as the page (keep in sync with index.html)
function openDB(){
  return new Promise((res, rej) => {
    const r = indexedDB.open('hakoli', 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('recs')) db.createObjectStore('recs', {keyPath: 'id'});
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
function putRec(db, rec){
  return new Promise((res, rej) => {
    const tx = db.transaction('recs', 'readwrite');
    tx.objectStore('recs').put(rec);
    tx.oncomplete = res; tx.onerror = () => rej(tx.error);
  });
}

async function handleShare(request){
  let n = 0;
  try {
    const fd = await request.formData();
    const files = fd.getAll('audio').filter(f => f && typeof f === 'object' && f.size);
    const db = await openDB();
    for (const f of files){
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      const blob = new Blob([f], {type: f.type || 'audio/ogg'});
      await putRec(db, {
        id, name: (f.name || '').replace(/\.[^.]+$/, '') || 'הקלטה משותפת', category: '', fav: false,
        duration: 0, created: Date.now(), mime: blob.type, blob
      });
      n++;
    }
  } catch (e){}
  return Response.redirect(new URL('./?shared=' + n, self.registration.scope).href, 303);
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.pathname.endsWith('/share')){
    e.respondWith(handleShare(e.request));
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.endsWith('.zip')) return; // big download, never cache

  // the page itself: network first, so updates show up right away; cache when offline
  if (e.request.mode === 'navigate'){
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const r = await fetch(e.request, {cache: 'no-cache'});
        if (r && r.ok){ cache.put('./', r.clone()); return r; }
      } catch (err){}
      return (await cache.match('./')) || (await cache.match('./index.html')) || Response.error();
    })());
    return;
  }

  // icons and manifest: cache first, refresh in the background
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(e.request, {ignoreSearch: true});
    const net = fetch(e.request).then(r => {
      if (r && r.ok) cache.put(e.request, r.clone());
      return r;
    }).catch(() => null);
    return cached || (await net) || Response.error();
  })());
});
