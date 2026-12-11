/* KOMI & MOMO BUBBLE SHOOTER — service worker
   새 배포가 바로 보이도록 HTML·CSS·JS·JSON·매니페스트는 **네트워크 우선**(실패할 때만 캐시),
   아이콘·이미지·사운드 같은 자산은 **캐시 우선**(받아 둔 것을 먼저 쓰고 뒤에서 갱신)으로 엽니다.
   다른 출처의 요청은 건드리지 않습니다. */
const VER = 'bubble-shooter-v2';
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './favicon-32.png',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png'
];

/* 셸은 하나씩 받아 둡니다. 하나가 없어도 설치가 멈추지 않게 실패는 삼킵니다. */
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VER)
      .then((c) => Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

/* 새 버전이 켜지면 예전 캐시를 지우고 바로 화면을 맡습니다. */
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VER).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const isCode = (url, req) =>
  req.mode === 'navigate' ||
  url.pathname.endsWith('/') ||
  /\.(?:html|css|js|json|webmanifest)$/.test(url.pathname);

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  /* 문서·코드·데이터: 네트워크가 먼저. 받은 것은 캐시에도 남겨 오프라인에서 씁니다. */
  if (isCode(url, req)) {
    e.respondWith(
      fetch(req, { cache: 'reload' })
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(VER).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() =>
          caches.match(req, { ignoreSearch: true }).then((hit) => {
            if (hit) return hit;
            if (req.mode === 'navigate') return caches.match('./index.html');
            return Response.error();
          })
        )
    );
    return;
  }

  /* 아이콘·이미지·사운드: 캐시가 먼저, 뒤에서 조용히 새로 받아 둡니다. */
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      if (hit) {
        fetch(req).then((res) => {
          if (res && res.ok) caches.open(VER).then((c) => c.put(req, res)).catch(() => {});
        }).catch(() => {});
        return hit;
      }
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(VER).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => Response.error());
    })
  );
});
