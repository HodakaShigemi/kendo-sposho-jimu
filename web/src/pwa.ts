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
