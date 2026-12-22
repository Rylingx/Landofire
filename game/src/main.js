import { Minimap } from './ui/Minimap.js';
import { Game } from './core/Game.js';
import { ThreeRenderingEngine } from './engines/rendering/ThreeRenderingEngine.js';
import { SimplePhysicsEngine } from './engines/physics/SimplePhysicsEngine.js';
import { TouchControls } from './ui/TouchControls.js';
import { Hud } from './ui/Hud.js';
import { StatusHud } from './ui/StatusHud.js';
import { createWorkerChunkBuilder } from './world/WorkerChunkBuilder.js';
import { setupMobile } from './ui/Mobile.js';
import { DriveHud } from './ui/DriveHud.js';
import { CarAudio } from './ui/CarAudio.js';

const canvas = document.getElementById('game');
const ui = document.getElementById('ui');
const boot = document.getElementById('boot');

function fatal(msg) {
  boot.classList.remove('hidden');
  boot.innerHTML = `<div class="boot-box"><h1>LAND OF FIRE</h1><p class="err">${msg}</p></div>`;
}

try {
  const game = new Game({ renderer: new ThreeRenderingEngine(), physics: new SimplePhysicsEngine(), canvas, chunkBuilder: createWorkerChunkBuilder() });
  const fit = () => game.resize(window.innerWidth, window.innerHeight);
  window.addEventListener('resize', fit); window.addEventListener('orientationchange', () => setTimeout(fit, 150));
  fit();

  game.input.bindKeyboard();
  const touch = new TouchControls({ root: ui, input: game.input });
  const driveHud = new DriveHud({ root: ui });
  const audio = new CarAudio();
  game.bus.on('car:crash', ({ speed }) => { audio.crash(speed); navigator.vibrate?.(Math.min(120, speed * 8)); });
  const hud = new Hud({ root: ui, onQuality: () => game.cycleQuality(1) });

  const minimap = new Minimap({ root: ui });
  const status = new StatusHud({ root: ui, bus: game.bus });

  // HUD refresh piggybacks on the render pass.
  const baseRender = game.render.bind(game);
  game.render = (alpha, dt) => {
    game.input.pollGamepad([...(navigator.getGamepads?.() ?? [])].find((p) => p?.connected && p.mapping === 'standard') ?? null, dt);
    baseRender(alpha, dt);
    minimap.update(dt, game);
    status.update(dt, game);
    const car = !!game.driving?.driving;
    touch.setDriving(car); driveHud.update(game.driving);
    audio.update(car ? game.driving.kmh : null);
    hud.update(dt, {
      fps: game.perf.fps, frameMs: game.perf.frameMs, quality: game.qualityName,
      pos: [game.player.body.x, game.player.body.y, game.player.body.z],
      chunks: game.world.stats.loaded, scale: game.resolution.scale, npc: game.npc ? game.npc.counts : null, drawCalls: game.renderer.getStats().drawCalls, state: game.player.state
    });
  };
  game.loop.render = (a, d) => game.render(a, d);

  document.addEventListener('visibilitychange', () => { if (document.hidden) { game.input.reset(); audio.suspend(); game.stop(); } else game.start(); });
  setupMobile({ root: ui });
  boot.classList.add('hidden');
  game.start();
  game.useCharacterModel();      // async: swaps the primitive character for the glTF model once it has loaded
  game.useNpcModels();           // async: animated pedestrians (until then, capsules)
  window.__game = game;     // debugging handle
} catch (e) {
  console.error(e);
  fatal('Başlatma xətası: ' + (e && e.message ? e.message : e));
}

// jump 6 game hours ahead (to see the night without waiting)
const clockButton = document.createElement('button');
clockButton.textContent = '🌙';
clockButton.className = 'hud-night';
clockButton.addEventListener('click', () => { const g = window.__game; if (g) g.hourShift = ((g.hourShift || 0) + 6) % 24; });
document.body.appendChild(clockButton);
