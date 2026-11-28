// Long sessions: a scene that goes away (a planet surface, a star system's bodies, a sunk ship's shield, the title)
// must leave nothing behind. three keeps compiled state for every material it drew, and that state pins the whole
// scene until the material is disposed; engine systems left registered keep running and hold their scene too.
// (Both leaked on every planet visit and every jump, until long sessions ran out of memory.)
import './support/three.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const THREE = await import('three/webgpu');
const { uniform } = await import('three/tsl');
const { FX } = await import('../src/fx/Particles.js');
const { disposeTree } = await import('../src/engine/dispose.js');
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

test('disposeTree frees what a scene holds, and spares what a scene still in use shares', () => {
  const going = new THREE.Group(), keep = new THREE.Scene();
  const own = new THREE.MeshBasicMaterial(), shared = new THREE.MeshBasicMaterial();
  const g1 = new THREE.BoxGeometry(), g2 = new THREE.BoxGeometry(), gs = new THREE.BoxGeometry();
  const a = new THREE.Mesh(g1, own), b = new THREE.Mesh(g2, [own, shared]), c = new THREE.Mesh(gs, shared);
  going.add(a); a.add(b); going.add(c);
  keep.add(new THREE.Mesh(gs, shared));
  const n = { own: disposed(own), shared: disposed(shared), g1: disposed(g1), g2: disposed(g2), gs: disposed(gs) };
  disposeTree([going], keep);
  assert.deepEqual({ own: n.own(), shared: n.shared(), g1: n.g1(), g2: n.g2(), gs: n.gs() }, { own: 1, shared: 0, g1: 1, g2: 1, gs: 0 });
});

test('the scenes that go away are disposed by their owners', () => {
  const pm = src('../src/game/planet/PlanetMode.js'), exit = pm.slice(pm.indexOf('  exit() {'), pm.indexOf('  returnToOrbit('));
  assert.match(exit, /disposeTree\(this\.scene/, 'PlanetMode.exit frees the surface');
  assert.ok(exit.indexOf('disposeTree(') < exit.indexOf('this.terrain.dispose()'), 'before the parts take themselves out of the scene');
  assert.match(exit, /this\.pfx\.dispose\(\)/, 'the surface particle layers leave the engine');
  assert.match(src('../src/game/planet/PlanetFX.js'), /dispose\(\) \{\s*this\.fx\.dispose\(\)/);
  assert.match(src('../src/fx/TitleScene.js'), /this\.fx\.dispose\(\);[\s\S]*disposeTree\(this\.scene/);
  assert.match(src('../src/game/World.js'), /disposeTree\(this\.bodies/, 'a jump frees the old system');
  assert.match(src('../src/game/station/Station.js'), /dispose\(\) \{[^}]*disposeTree\(this\.root/);
  assert.match(src('../src/game/ship/Ship.js'), /dispose\(\) \{[\s\S]*?this\.shieldMat\.dispose\(\)/, 'a ship frees its own shield');
  assert.match(src('../src/engine/Engine.js'), /buildPost\(\) \{\s*this\.disposePost\(\)/, 'a view change frees the old post chain');
  // a hull wears its yard's shared materials: its render objects are released with it, or the sunk ship stays
  assert.match(src('../src/engine/Engine.js'), /this\.trackRenderObjects\(r\)/, 'every renderer notes its render objects');
  assert.match(src('../src/game/ship/Ship.js'), /dispose\(\) \{[\s\S]*?engine\.release\(this\.root\)/, 'a sunk ship lets go of what was drawn for it');
  assert.match(src('../src/game/World.js'), /engine\.release\(this\.bodies\)/);
  assert.match(src('../src/game/ship/Ship.js'), /body\.remove\(this\.weaponGroup\);[^\n]*release\(this\.weaponGroup\)/, 'a refit lets go of the guns it replaced');
});
