import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BIOME_LAYER_ORDER,
  BIOME_RANK,
  VISUAL_SUBGRID,
  cornerDepth,
  getTerrainVariant,
  computeCellTransitions
} from '../src/render/adventure-view.js';
import { TERRAIN } from '../src/data/terrain.js';

class MockPath2D {
  constructor() { this.ops = []; }
  moveTo(x, y) { this.ops.push(['M', x, y]); }
  lineTo(x, y) { this.ops.push(['L', x, y]); }
  bezierCurveTo(x1, y1, x2, y2, x, y) { this.ops.push(['C', x1, y1, x2, y2, x, y]); }
  quadraticCurveTo(x1, y1, x, y) { this.ops.push(['Q', x1, y1, x, y]); }
  closePath() { this.ops.push(['Z']); }
}

test('BIOME_LAYER_ORDER и BIOME_RANK строго соответствуют water < swamp < sand < dirt < rough < grass < snow', () => {
  assert.equal(BIOME_LAYER_ORDER.join('<'), 'water<swamp<sand<dirt<rough<grass<snow');
  assert.equal(VISUAL_SUBGRID, 4);
  for (let i = 0; i < TERRAIN.length; i++) {
    assert.equal(BIOME_LAYER_ORDER[BIOME_RANK[i]], TERRAIN[i].key);
  }
});

test('все 21 уникальная / 42 направленные пары биомов корректно строят замкнутые переходы в [0..1]', () => {
  let activePairs = 0;
  for (let a = 0; a < 7; a++) {
    for (let b = 0; b < 7; b++) {
      if (a === b) continue;
      const m = { width: 3, height: 3, terrain: new Uint8Array([a, a, a, a, a, b, a, a, a]) };
      const resA = computeCellTransitions(m, 1, 1, MockPath2D);
      const resB = computeCellTransitions(m, 2, 1, MockPath2D);
      if (BIOME_RANK[b] > BIOME_RANK[a]) {
        activePairs++;
        assert.equal(resA.layers.length, 1);
        assert.equal(resA.layers[0].tid, b);
        assert.equal(resA.layers[0].mask.e, true);
      } else {
        assert.equal(resA.layers.length, 0);
      }
      for (const layer of [...resA.layers, ...resB.layers]) {
        assert.ok(layer.path.ops.length > 0);
        assert.equal(layer.path.ops[layer.path.ops.length - 1][0], 'Z');
        for (const op of layer.path.ops) {
          for (let k = 1; k < op.length; k++) {
            assert.ok(Number.isFinite(op[k]) && op[k] >= -1e-9 && op[k] <= 1 + 1e-9, `coord OOB: ${JSON.stringify(op)}`);
          }
        }
      }
    }
  }
  assert.equal(activePairs, 21);
});

test('общие рёбра и углы соседних клеток стыкуются без расхождений по глобальным координатам', () => {
  const m = { width: 6, height: 6, terrain: new Uint8Array(36).fill(1) }; // dirt
  for (let x = 0; x < 6; x++) m.terrain[2 * 6 + x] = 0; // row y=2 is grass
  const left = computeCellTransitions(m, 2, 3, MockPath2D);
  const right = computeCellTransitions(m, 3, 3, MockPath2D);
  const leftRightEndY = left.layers[0].path.ops[2][2];
  const rightLeftEndY = right.layers[0].path.ops[4][6];
  assert.ok(Math.abs(leftRightEndY - rightLeftEndY) < 1e-12);
  assert.ok(Math.abs(leftRightEndY - cornerDepth(3, 3)) < 1e-12);
});

test('конфигурации 8 соседей: 4 разных биома вокруг угла, 1x1 изолированный тайл и границы карты', () => {
  // 4 разных биома вокруг (2, 2): TL=water(6), TR=sand(2), BL=dirt(1), BR=grass(0)
  const m = { width: 4, height: 4, terrain: new Uint8Array(16).fill(6) };
  m.terrain[0 * 4 + 2] = 2; m.terrain[0 * 4 + 3] = 2; m.terrain[1 * 4 + 2] = 2; m.terrain[1 * 4 + 3] = 2;
  m.terrain[2 * 4 + 0] = 1; m.terrain[2 * 4 + 1] = 1; m.terrain[3 * 4 + 0] = 1; m.terrain[3 * 4 + 1] = 1;
  m.terrain[2 * 4 + 2] = 0; m.terrain[2 * 4 + 3] = 0; m.terrain[3 * 4 + 2] = 0; m.terrain[3 * 4 + 3] = 0;

  const tl = computeCellTransitions(m, 1, 1, MockPath2D);
  const tr = computeCellTransitions(m, 2, 1, MockPath2D);
  const bl = computeCellTransitions(m, 1, 2, MockPath2D);
  const br = computeCellTransitions(m, 2, 2, MockPath2D);
  assert.deepEqual(tl.layers.map(l => l.key), ['sand', 'dirt', 'grass']);
  assert.deepEqual(tr.layers.map(l => l.key), ['dirt', 'grass']);
  assert.deepEqual(bl.layers.map(l => l.key), ['grass']);
  assert.equal(br.layers.length, 0);
  assert.ok(tl.shorePath && tl.shorePath.ops.length > 0);

  // Одиночный 1x1 тайл воды среди снега сохраняет внутренний центр (переходы <= 0.34)
  const isolated = { width: 3, height: 3, terrain: new Uint8Array(9).fill(3) };
  isolated.terrain[4] = 6;
  const c = computeCellTransitions(isolated, 1, 1, MockPath2D);
  assert.equal(c.layers.length, 1);
  assert.equal(c.layers[0].key, 'snow');
  assert.ok(c.shorePath && c.shorePath.ops.length > 0);

  // На границе однородной карты ложных переходов нет
  const uniformCorner = computeCellTransitions({ width: 3, height: 3, terrain: new Uint8Array(9).fill(2) }, 0, 0, MockPath2D);
  assert.equal(uniformCorner.layers.length, 0);

  // Детерминированность getTerrainVariant
  assert.equal(getTerrainVariant(12, 7), getTerrainVariant(12, 7));
});
