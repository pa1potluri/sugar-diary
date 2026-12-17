// Offline for the iPhone home-screen version. Bump V when any file changes.
const V="sd-v8",F=["./","index.html","style.css","i18n.js","app.js","sw.js","manifest.json","icon-192.png","icon-512.png","apple-touch-icon.png"];
if (typeof document === "undefined") {
self.oninstall=e=>e.waitUntil(caches.open(V).then(c=>c.addAll(F)).then(()=>self.skipWaiting()));
self.onactivate=e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim()));
self.onfetch=e=>e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(r=>r||fetch(e.request)));
}
