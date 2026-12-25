// Start-up sequence: "RG Games" -> logo -> main menu -> loading screen with slides and music -> game.
import { loadingPercent, shuffledOrder } from './loadingLogic.js';

const DIR = 'assets/ui/';
const SLIDES = [1, 2, 3, 4, 5].map((i) => `${DIR}slide${i}.webp`);
const SLIDE_SECONDS = 5, MUSIC_VOLUME = 0.8;      // the fade itself is in styles.css (intro-slide)

export function createIntro({ isBlocked = () => false } = {}) {
  const root = document.createElement('div');
  root.id = 'intro';
  document.body.appendChild(root);

  const music = new Audio('assets/radio/vice-city-vibe.mp3');
  music.loop = true; music.preload = 'auto';
  let musicOn = false;
  const syncMusic = () => {
    if (!musicOn || document.hidden || isBlocked()) music.pause();
    else music.play().catch(() => {});
  };
  document.addEventListener('visibilitychange', syncMusic);
  const upright = matchMedia('(orientation: portrait)');
  upright.addEventListener('change', () => setTimeout(syncMusic));
  // if the browser refused to play, the next touch starts it
  root.addEventListener('pointerdown', () => { if (musicOn && music.paused) syncMusic(); });

  // Pictures and fonts are fetched at once, so nothing pops in or changes after it is already on screen.
  [`${DIR}logo.webp`, `${DIR}menu.webp`].forEach((src) => { new Image().src = src; });
  const slides = SLIDES.map((src) => {
    const img = new Image();
    img.className = 'cover slide'; img.alt = ''; img.decoding = 'sync'; img.src = src;
    return img;
  });
  const fonts = Promise.all(['Intro Serif', 'Intro Menu'].map((f) => document.fonts?.load(`40px "${f}"`))).catch(() => {});

  // One clock for everything: it stands still while the phone is upright or the tab is hidden.
  const run = (step) => new Promise((done) => {
    let last = performance.now();
    const tick = (now) => {
      const dt = isBlocked() ? 0 : Math.min(0.25, Math.max(0, (now - last) / 1000));
      last = now;
      if (step(dt) === true) done(); else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const wait = (sec) => run((dt) => (sec -= dt) <= 0);
  const screen = (cls, html) => {
    const el = document.createElement('div');
    el.className = 'intro-screen ' + cls; el.innerHTML = html;
    root.appendChild(el);
    return el;
  };

  // black screen, the picture appears, flickers once, fades away
  async function flash(el) {
    await wait(0.4);
    el.classList.add('flash');
    await run((dt) => { el.style.setProperty('--play', isBlocked() ? 'paused' : 'running'); return (el._left = (el._left ?? 3.8) - dt) <= 0; });
    el.remove();
  }

  return {
    async splash() {
      await fonts;
      await flash(screen('studio', '<div class="studio-name">RG Games</div>'));
      await flash(screen('logo', `<img src="${DIR}logo.webp" alt="Land of Fire">`));
    },

    // resolves when "Başla" is pressed
    menu() {
      const el = screen('menu', `<img class="cover" src="${DIR}menu.webp" alt="">
        <nav><button class="start">Başla</button><button class="settings">Ayarlar</button></nav>`);
      // "Ayarlar" does nothing yet: the settings screen comes later
      return new Promise((done) => {
        el.querySelector('.start').addEventListener('click', async () => {
          musicOn = true; music.volume = MUSIC_VOLUME; syncMusic();      // inside the tap, or browsers block it
          if (matchMedia('(pointer: coarse)').matches) {
            try { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); await window.screen.orientation?.lock?.('landscape'); } catch { /* optional */ }
          }
          el.remove();
          done();
        }, { once: true });
      });
    },

    // prepare() builds the city meanwhile; the screen closes at 100 %, never before MIN_LOAD_SECONDS
    async loading(prepare) {
      const el = screen('loading', `<div class="load-status"><div class="spinner"></div><span class="percent">0%</span></div>`);
      const label = el.querySelector('.percent');
      let ready = false;
      // a failed preparation must not leave the player stuck: the game then loads things as it goes
      Promise.resolve().then(prepare).catch((e) => console.warn('Preparation failed:', e)).then(() => { ready = true; });

      let total = 0, slide = SLIDE_SECONDS, order = [], current = -1, full = 0;
      await run((dt) => {
        total += dt; slide += dt;
        el.classList.toggle('paused', isBlocked());
        if (slide >= SLIDE_SECONDS) {
          slide = 0;
          if (!order.length) order = shuffledOrder(slides.length, current);
          slides[current]?.remove();
          current = order.shift();
          el.prepend(slides[current]);            // entering the page starts its animation from the beginning
        }
        // preparation that hangs (a model that never answers) is given up on after 90 s
        const percent = loadingPercent(total, ready || total > 90);
        label.textContent = percent + '%';
        if (percent === 100) full += dt;
        return full > 0.6;
      });
    },

    // fade to the running game and release the music
    finish() {
      musicOn = false;
      root.classList.add('out');
      const from = music.volume;
      let t = 0;
      const tick = () => {
        t += 0.05;
        music.volume = Math.max(0, from * (1 - t));
        if (t < 1) return void setTimeout(tick, 50);
        music.pause(); music.removeAttribute('src'); music.load();
        document.removeEventListener('visibilitychange', syncMusic);
        musicOn = false;
        root.remove();
      };
      tick();
    }
  };
}
