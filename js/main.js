// ===== Bootstrap: load models, build game, pointer lock, menu buttons, loop =====
import * as THREE from 'three';
import { Game } from './game.js';
import { preloadModels } from './models.js';

const canvas = document.getElementById('game-canvas');
const startBtn = document.getElementById('btn-start');

let game = null;        // created only after the models have loaded
function lock() { canvas.requestPointerLock(); }

// --- preload the glTF models FIRST, then build the game ---
// Stations (e.g. the sauce bottles) reference the models at construction, so the
// game can't be built until they're ready. The menu is already on screen.
startBtn.disabled = true;
startBtn.textContent = 'Lade Modelle…';
preloadModels((done, total) => { startBtn.textContent = `Lade Modelle… ${done}/${total}`; })
  .catch((e) => console.warn('Einige Modelle konnten nicht geladen werden (nutze Voxel-Fallback):', e))
  .finally(() => {
    game = new Game(canvas);
    window.game = game;        // handy for debugging in the browser console
    game.resize();
    startBtn.disabled = false;
    startBtn.textContent = 'Schicht starten!';
  });

window.addEventListener('resize', () => game?.resize());

// --- pointer lock handling ---
document.addEventListener('pointerlockchange', () => {
  if (!game) return;
  const locked = document.pointerLockElement === canvas;
  if (!locked && game.state === 'playing') {
    game.state = 'paused';     // Esc pressed mid-game → pause
    game.ui.show('pause');
  } else if (locked && game.state === 'paused') {
    game.state = 'playing';
    game.ui.show('none');
  }
});

// --- menu buttons ---
startBtn.addEventListener('click', () => {
  if (!game) return;
  game.sounds.ensure();        // unlock audio with the user gesture
  game.startDay();
  lock();
});
document.getElementById('btn-resume').addEventListener('click', () => lock());
document.getElementById('btn-to-shop').addEventListener('click', () => game?.openShop());
document.getElementById('btn-next-day').addEventListener('click', () => { game?.nextDay(); lock(); });

// --- main loop (runs once the game exists) ---
const clock = new THREE.Clock();
function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(clock.getDelta(), 0.05); // clamp huge tab-switch deltas
  if (game) { game.update(dt); game.render(); }
}
loop();
