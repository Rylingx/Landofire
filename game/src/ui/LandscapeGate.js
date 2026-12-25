// The game is landscape-only. While the screen is portrait, a full-screen "rotate your phone" panel
// covers everything and the caller pauses the game.
export function createLandscapeGate({ onChange }) {
  const query = window.matchMedia('(orientation: portrait)');
  const gate = document.createElement('div');
  gate.id = 'rotate';
  gate.innerHTML = '<div class="rotate-phone"></div><h1>LAND OF FIRE</h1><p>Oynamaq üçün telefonu yatay çevirin</p>';

  // Android: full screen + orientation lock turns the game sideways even with auto-rotate off.
  // iPhone Safari has neither, so there the panel simply waits for the phone to be turned.
  const el = document.documentElement;
  if (el.requestFullscreen && screen.orientation?.lock) {
    const btn = document.createElement('button');
    btn.textContent = 'Yatay rejimə keç';
    btn.addEventListener('click', async () => {
      try {
        if (!document.fullscreenElement) await el.requestFullscreen({ navigationUI: 'hide' });
        await screen.orientation.lock('landscape');
      } catch { /* not supported: the user rotates by hand */ }
    });
    gate.appendChild(btn);
  }
  // taps on the panel must not reach the game (it would wake the audio)
  gate.addEventListener('pointerdown', (e) => e.stopPropagation());
  document.body.appendChild(gate);

  const apply = () => { gate.classList.toggle('show', query.matches); onChange(); };
  query.addEventListener('change', apply);
  return { get blocked() { return query.matches; }, apply };
}
