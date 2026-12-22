// Phone niceties: keep the screen on while playing and offer a full-screen + landscape button.
export function setupMobile({ root }) {
  let lock = null;
  const keepAwake = async () => {
    try { if (!document.hidden && (!lock || lock.released)) lock = await navigator.wakeLock?.request('screen'); } catch { /* not allowed: fine */ }
  };
  document.addEventListener('visibilitychange', keepAwake);
  window.addEventListener('pointerdown', keepAwake);

  const el = document.documentElement;
  // APK artıq tam ekran və yalnız üfüqidir, düyməyə ehtiyac yoxdur.
  if (!el.requestFullscreen || /LandOfFireApk/.test(navigator.userAgent)) return;
  const btn = document.createElement('button');
  btn.className = 'hud-full'; btn.textContent = '⛶'; btn.title = 'Tam ekran';
  btn.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else { await el.requestFullscreen({ navigationUI: 'hide' }); await screen.orientation?.lock?.('landscape'); }
    } catch { /* orientation lock is optional */ }
  });
  root.appendChild(btn);
}
