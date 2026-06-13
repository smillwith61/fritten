// ===== Bootstrap: game instance, pointer lock, menu buttons, main loop =====
import * as THREE from 'three';
import { Game } from './game.js';

const canvas = document.getElementById('game-canvas');
const game = new Game(canvas);
window.game = game; // handy for debugging in the browser console

window.addEventListener('resize', () => game.resize());

// --- pointer lock handling ---
function lock() { canvas.requestPointerLock(); }

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  if (!locked && game.state === 'playing') {
    // Esc pressed mid-game → pause
    game.state = 'paused';
    game.ui.show('pause');
  } else if (locked && game.state === 'paused') {
    game.state = 'playing';
    game.ui.show('none');
  }
});

// --- menu buttons ---
document.getElementById('btn-start').addEventListener('click', () => {
  game.sounds.ensure(); // unlock audio with the user gesture
  game.startDay();
  lock();
});

document.getElementById('btn-resume').addEventListener('click', () => {
  lock(); // pointerlockchange flips state back to 'playing'
});

document.getElementById('btn-to-shop').addEventListener('click', () => {
  game.openShop();
});

document.getElementById('btn-next-day').addEventListener('click', () => {
  game.nextDay();
  lock();
});

// --- main loop ---
const clock = new THREE.Clock();
function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(clock.getDelta(), 0.05); // clamp huge tab-switch deltas
  game.update(dt);
  game.render();
}
loop();
