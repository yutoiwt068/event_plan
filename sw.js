/* イベント手帳 オフライン対応（Service Worker）
   ・同じ場所の index.html を端末にキャッシュし、電波がなくても開けるようにします。
   ・開くたびに裏で最新版を確認し、変更があれば画面に「更新」の案内を出します。
   ・他サイト（地図・周辺検索・文字認識の部品など）には一切触れません。 */
const VER = 'evt-planner-v1';

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VER)
      .then((c) => c.addAll(['./', './index.html'].map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith('evt-planner-') && k !== VER).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function notify(msg) {
  const cs = await self.clients.matchAll({ type: 'window' });
  cs.forEach((c) => c.postMessage(msg));
}

self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin !== location.origin) return;
  const key = new Request(u.origin + u.pathname);   // 検索条件・#以降は無視して同じページとして扱う
  const isNav = r.mode === 'navigate';

  let finish;
  e.waitUntil(new Promise((res) => { finish = res; }));

  e.respondWith((async () => {
    const cache = await caches.open(VER);
    let hit = await cache.match(key);
    if (!hit && isNav && u.pathname.endsWith('/')) hit = await cache.match(new Request(u.origin + u.pathname + 'index.html'));

    const old = hit ? hit.clone() : null;   // 返す前に複製しておく（返したあとは本文を読めなくなるため）
    const revalidate = fetch(key.url, { cache: 'no-cache' })
      .then(async (res) => {
        if (res && res.ok) {
          let changed = false;
          if (old) {
            const [a, b] = await Promise.all([old.text(), res.clone().text()]);
            changed = a !== b;
          }
          await cache.put(key, res.clone());
          // 開いたばかりのページが受け取れる状態になるまで、少し待ってから知らせる
          if (changed && isNav) { await new Promise((r) => setTimeout(r, 2500)); await notify({ type: 'updated' }); }
        }
        return res;
      })
      .catch(() => null)
      .finally(() => finish());

    if (hit) return hit;               // 保存済みがあれば、通信を待たずにすぐ表示
    const res = await revalidate;      // 初回だけは通信して取得
    return res || Response.error();
  })());
});
