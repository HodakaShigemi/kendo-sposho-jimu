export async function registerPwa(notice: HTMLElement) {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.register('/sw.js', {updateViaCache: 'none'});
    const showWaiting = () => {
      if (!registration.waiting || !registration.active) return;
      notice.textContent = '新しい版があります。入力を保存してから、このアプリのタブとホーム画面のアプリをすべて閉じ、開き直してください。';
      notice.hidden = false;
    };
    showWaiting();
    registration.addEventListener('updatefound', () => {
      registration.installing?.addEventListener('statechange', showWaiting);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void registration.update().catch(() => {});
    });
    // No skipWaiting, clients.claim, or controllerchange reload: active drafts stay put.
  } catch {
    notice.textContent = 'ホーム画面用の起動準備ができませんでした。通常のブラウザで引き続き操作できます。';
    notice.hidden = false;
  }
}

// The connected site has no service worker. Only compare the static build marker.
// Never replace the current page, including when an update arrives during a save.
export function watchConnectedVersion(notice:HTMLElement, button:HTMLButtonElement, status:HTMLElement) {
  const current = document.querySelector<HTMLMetaElement>('meta[name="dashboard-version"]')?.content;
  if (!current) return;
  const label = document.querySelector('[data-running-version]');
  if (label) label.textContent = '表示中の版　' + current.slice(0,8);
  let pending = false;
  button.hidden = false;
  async function check() {
    if (pending) return;
    pending = true;
    status.textContent = '新版を確認中…';
    const controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(),10000);
    try {
      const response = await fetch('/connected.html',{
        cache:'no-store', credentials:'same-origin', mode:'same-origin', redirect:'error',
        signal:controller.signal,
      });
      if (!response.ok || !response.headers.get('content-type')?.startsWith('text/html')) throw Error();
      const version = (await response.text()).match(/<meta name="dashboard-version" content="([a-f0-9]{20})"/)?.[1];
      if (!version) throw Error();
      notice.hidden = current === version;
      notice.textContent = notice.hidden ? '' :
        '新しい版があります。入力を保存してから、画面を閉じて開き直してください。';
      status.textContent = notice.hidden ? '最新版を使用中です。' : '新しい版があります。配信中の版　' + version.slice(0,8);
    } catch {
      status.textContent = '新版を確認できませんでした。時間をおいて再度お試しください。';
    } finally {
      clearTimeout(timer);
      pending = false;
    }
  }
  button.onclick = check;
  document.addEventListener('visibilitychange',()=>{
    if (document.visibilityState === 'visible' && navigator.onLine) void check();
  });
  window.addEventListener('online',check);
}
