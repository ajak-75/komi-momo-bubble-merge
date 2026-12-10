/* PWA — 홈 화면 설치와 오프라인 셸.
   이 파일은 등록만 담당합니다. 캐시 규칙은 sw.js 에 있습니다.
   서비스 워커는 https(또는 localhost)에서만 동작하고, 등록에 실패해도 게임은 그대로 돌아갑니다. */
(function () {
  if (!('serviceWorker' in navigator)) return;
  var https = location.protocol === 'https:';
  var local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (!https && !local) return;
  window.addEventListener('load', function () {
    navigator.serviceWorker
      .register('./sw.js', { scope: './', updateViaCache: 'none' })
      .then(function (reg) { try { reg.update(); } catch (e) {} })
      .catch(function () { /* 오프라인 캐시는 없어도 게임은 그대로 동작합니다 */ });
  });
})();
