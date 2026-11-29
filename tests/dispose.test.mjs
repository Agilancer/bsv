// Long sessions: what goes away (a planet surface, a star system's bodies, a sunk ship, the guns a refit replaced,
// the title) must leave nothing behind. three keeps a render object for everything it drew, hung on shared materials
// and holding the scene's lights, so those are released (engine.release / releaseScene); engine systems left
// registered keep running and hold their scene too. (These leaked until long sessions ran out of memory.)
// And what is shared is never disposed: a disposed cached hull geometry leaves three's vertex state pointing at
// deleted buffers, and every ship that wears it stops drawing (that broke the game once).
import './support/three.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const THREE = await import('three/webgpu');
const { uniform } = await import('three/tsl');
const { FX } = await import('../src/fx/Particles.js');
const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

const fakeEngine = (scene) => ({
  scene, systems: [], uTime: uniform(0), time: 0, quality: 'low',
  add(s) { this.systems.push(s); s.engine = this; return s; },
  remove(s) { const i = this.systems.indexOf(s); if (i >= 0) this.systems.splice(i, 1); },
});
const disposed = (o) => { let n = 0; o.addEventListener('dispose', () => n++); return () => n; };

test('FX.dispose takes every layer off the engine and out of its scene', () => {
  const scene = new THREE.Scene(), E = fakeEngine(scene);
  const fx = new FX(E);
  assert.equal(E.systems.length, 5, 'glow, spark, smoke, flares and the FX itself');
  const mats = [fx.glow, fx.spark, fx.smoke, fx.flares].map((l) => disposed(l.mesh.material));
  fx.dispose();
  assert.equal(E.systems.length, 0);
  assert.equal(scene.children.length, 0);
  for (const n of mats) assert.equal(n(), 1);
});

test('what goes away is released, and nothing shared is disposed', () => {
  const pm = src('../src/game/planet/PlanetMode.js'), exit = pm.slice(pm.indexOf('  exit() {'), pm.indexOf('  returnToOrbit('));
  assert.match(exit, /releaseScene\(this\.scene\)/, 'PlanetMode.exit lets go of the surface');
  assert.match(exit, /this\.pfx\.dispose\(\)/, 'the surface particle layers leave the engine');
  assert.match(src('../src/game/planet/PlanetFX.js'), /dispose\(\) \{\s*this\.fx\.dispose\(\)/);
  const title = src('../src/fx/TitleScene.js');
  assert.match(title, /this\.fx\.dispose\(\);[\s\S]*releaseScene\(this\.scene\)/, 'the title lets go of its scene');
  assert.match(src('../src/game/World.js'), /engine\.release\(this\.bodies\)/, 'a jump lets go of the old system');
  assert.match(src('../src/game/station/Station.js'), /dispose\(\) \{[^}]*engine\.release\(this\.root\)/);
  const ship = src('../src/game/ship/Ship.js');
  assert.match(ship, /dispose\(\) \{[\s\S]*?this\.shieldMat\.dispose\(\)[\s\S]*?engine\.release\(this\.root\)/, 'a sunk ship frees its own shield and lets go of its hull');
  assert.match(ship, /body\.remove\(this\.weaponGroup\);[^\n]*release\(this\.weaponGroup\)/, 'a refit lets go of the guns it replaced');
  const eng = src('../src/engine/Engine.js');
  assert.match(eng, /this\.trackRenderObjects\(r\)/, 'every renderer notes its render objects');
  assert.match(eng, /buildPost\(\) \{\s*this\.disposePost\(\)/, 'a view change frees the old post chain');
  // the shared-cache paths never dispose geometry or materials wholesale (hull, gun, explorer, lander, prop caches)
  for (const f of ['../src/fx/TitleScene.js', '../src/game/planet/PlanetMode.js', '../src/game/World.js', '../src/game/station/Station.js']) {
    const t = src(f);
    assert.ok(!/disposeTree|traverse\([^)]*\)\s*=>[^\n]*(geometry|material)\.dispose\(\)/.test(t), `${f} must not dispose shared geometry or materials`);
  }
});
