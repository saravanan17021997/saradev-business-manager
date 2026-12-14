// SaraDev service worker — makes the app installable.
// It does NOT cache your data or pages: every figure always comes live from Supabase.
// Only if the phone has no internet does it show a small "You're offline" page.

const OFFLINE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>SaraDev – offline</title>
<style>body{font-family:system-ui,sans-serif;background:#f1f5f9;color:#0f172a;display:grid;place-items:center;
min-height:100vh;margin:0;text-align:center}div{padding:24px}h1{font-size:20px;margin:0 0 8px}
p{color:#64748b;margin:0 0 16px}button{background:#2550eb;color:#fff;border:0;border-radius:10px;
padding:10px 18px;font-weight:600;font-size:15px}</style></head><body><div>
<h1>You're offline</h1><p>SaraDev needs internet to show live stock and sales.</p>
<button onclick="location.reload()">Try again</button></div></body></html>`

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return // API calls, images, scripts: untouched
  event.respondWith(
    fetch(event.request).catch(
      () => new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
    ),
  )
})
