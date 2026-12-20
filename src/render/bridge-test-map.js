// @ts-check
// Временная диагностическая карта проверки модульного атласа мостов (?bridgeTest=1).
// Не изменяет основную генерацию карт (mapgen.js), SAVE_VERSION и игровые сохранения.
// Использует настоящий игровой рендерер AdventureView, collectBridgeDecks(),
// selectBridgeTilePlan(), prepareBridgeAtlasFrame() и drawRoads().
import { createHero, createResourcePool } from '../data/types.js';
import { SAVE_VERSION } from '../core/save.js';
import { getBridgeAtlasStatus, getRoadAtlasStatus, getShorewalkAtlasStatus } from './assets.js';
import {
  collectRoadSegments,
  collectBridgeDecks,
  selectBridgeTilePlan,
  selectRoadTilePlan
} from './adventure-view.js';

export const BRIDGE_TEST_MAP_WIDTH = 26;
export const BRIDGE_TEST_MAP_HEIGHT = 19;
export const BRIDGE_TEST_MAP_CENTER = Object.freeze({ x: 12.5, y: 9 });

/**
 * Включается строго при наличии ?bridgeTest=1.
 * @param {string} [search]
 * @returns {boolean}
 */
export function isBridgeTestEnabled(search) {
  const qs = typeof search === 'string'
    ? search
    : (typeof location === 'object' && location !== null && typeof location.search === 'string' ? location.search : '');
  if (!qs) return false;
  return new URLSearchParams(qs).get('bridgeTest') === '1';
}

/**
 * Детерминированная компактная карта с 11 изолированными тестовыми участками:
 * 1) Горизонтальный прямой мост (H)
 * 2) Вертикальный прямой мост (V)
 * 3) Диагональный мост NW→SE (+45°)
 * 4) Мост с поворотом на 90° (corner_90)
 * 5) Мост с диагональным поворотом 135° (E → NE, включает -45° и junction_hub)
 * 6) Т-образный мостовой узел deg=3 (junction_hub)
 * 7) Обычная горизонтальная дорога без воды
 * 8) Обычная вертикальная дорога без воды
 * 9) Обычная диагональная дорога без воды
 * 10) Обычный дорожный перекрёсток (+) без воды
 * 11) Отдельный обычный поворот дороги на 90°
 * 12) Отдельные диагональные повороты дороги на 45° и 135°
 * 13) Горизонтальный и вертикальный shorewalk вдоль берега воды
 */
export function createBridgeTestMap() {
  const width = BRIDGE_TEST_MAP_WIDTH;
  const height = BRIDGE_TEST_MAP_HEIGHT;
  const terrain = new Uint8Array(width * height); // 0 = grass
  const roads = new Array(width * height).fill(false);

  const setWater = (x, y) => {
    if (x >= 0 && y >= 0 && x < width && y < height) terrain[y * width + x] = 6;
  };
  const setRoad = (x, y) => {
    if (x >= 0 && y >= 0 && x < width && y < height) roads[y * width + x] = true;
  };

  // 1. Горизонтальный прямой мост (y=2, x=2..6)
  for (let x = 2; x <= 6; x++) setRoad(x, 2);
  for (let x = 3; x <= 5; x++) {
    setWater(x, 1);
    setWater(x, 3);
  }

  // 2. Вертикальный прямой мост (x=10, y=1..5)
  for (let y = 1; y <= 5; y++) setRoad(10, y);
  for (let y = 2; y <= 4; y++) {
    setWater(9, y);
    setWater(11, y);
  }

  // 3. Диагональный прямой мост NW→SE (+45°): (15,1)-(16,2)-(17,3)-(18,4)
  const diagNWSE = [[15, 1], [16, 2], [17, 3], [18, 4]];
  for (const [x, y] of diagNWSE) setRoad(x, y);
  for (let i = 0; i < diagNWSE.length - 1; i++) {
    const [x1, y1] = diagNWSE[i];
    const [x2, y2] = diagNWSE[i + 1];
    setWater(x2, y1);
    setWater(x1, y2);
  }

  // 4. Мост с поворотом на 90°: W (2,7)-(3,7)-(4,7) -> S (4,8)-(4,9)
  const corner90 = [[2, 7], [3, 7], [4, 7], [4, 8], [4, 9]];
  for (const [x, y] of corner90) setRoad(x, y);
  setWater(3, 6);
  setWater(3, 8);
  setWater(5, 8);
  setWater(4, 6);
  setWater(5, 7);

  // 5. Мост с диагональным поворотом 135° (E → NE, включает -45°): (7,9)-(8,9)-(9,9)-(10,8)-(11,7)
  const bend135 = [[7, 9], [8, 9], [9, 9], [10, 8], [11, 7]];
  for (const [x, y] of bend135) setRoad(x, y);
  setWater(8, 8);
  setWater(8, 10);
  setWater(9, 8);
  setWater(9, 10);
  setWater(10, 9);
  setWater(10, 7);
  setWater(11, 8);

  // 6. Т-образный мостовой узел deg=3: H (14,8)-(18,8) + S (16,9)-(16,10)
  const tee = [[14, 8], [15, 8], [16, 8], [17, 8], [18, 8], [16, 9], [16, 10]];
  for (const [x, y] of tee) setRoad(x, y);
  setWater(15, 7);
  setWater(15, 9);
  setWater(16, 7);
  setWater(17, 7);
  setWater(17, 9);

  // 6b. Полноценный четырёхсторонний мостовой перекрёсток (+), центр (22,3).
  // Вода охватывает внешние концы каждого плеча; центральные дорожные клетки остаются сухими.
  for (const [x, y] of [[21, 3], [22, 3], [23, 3], [22, 2], [22, 4]]) setRoad(x, y);
  for (const [x, y] of [[21, 2], [21, 4], [23, 2], [23, 4]]) setWater(x, y);

  // 7. Обычная горизонтальная дорога без воды (y=13, x=1..5)
  for (let x = 1; x <= 5; x++) setRoad(x, 13);

  // 8. Обычная вертикальная дорога без воды (x=8, y=12..16)
  for (let y = 12; y <= 16; y++) setRoad(8, y);

  // 9. Обычная диагональная дорога без воды: (10,12)-(11,13)-(12,14)-(13,15)
  for (let i = 0; i < 4; i++) setRoad(10 + i, 12 + i);

  // 10. Обычный дорожный перекрёсток (+) без воды: центр (17,14)
  for (let x = 15; x <= 19; x++) setRoad(x, 14);
  for (let y = 12; y <= 16; y++) setRoad(17, y);

  // 11. Обычный поворот дороги на 90°: E → S, узел (2,10).
  // Расположен отдельно от моста; южное плечо естественно подходит к дороге y=13.
  for (const [x, y] of [[0, 10], [1, 10], [2, 10], [2, 11], [2, 12]]) setRoad(x, y);

  // 12a. Диагональный поворот дороги на 45°: E → SE, узел (14,11).
  for (const [x, y] of [[13, 11], [14, 11], [15, 12]]) setRoad(x, y);

  // 12b. Диагональный поворот дороги на 135°: E → NE, узел (21,10).
  for (const [x, y] of [[20, 10], [21, 10], [22, 9]]) setRoad(x, y);

  // 13a. Горизонтальный shorewalk вдоль берега (вода только с юга)
  for (let x = 1; x <= 6; x++) setRoad(x, 16);
  for (let x = 2; x <= 5; x++) setWater(x, 17);

  // 13b. Вертикальный shorewalk вдоль берега (вода только с востока)
  for (let y = 12; y <= 16; y++) setRoad(22, y);
  for (let y = 13; y <= 15; y++) setWater(23, y);

  return {
    width,
    height,
    terrain,
    roads,
    objects: [],
    seed: 0,
    isBridgeTest: true
  };
}

/**
 * Полное временное состояние для запуска в настоящем AdventureView (никогда не сохраняется).
 */
export function createBridgeTestState() {
  const hero = createHero({
    id: 'bt-h1',
    name: 'Инспектор',
    gender: 'male',
    x: 0,
    y: 0,
    attack: 1,
    defense: 1
  });
  return {
    version: SAVE_VERSION,
    day: 1,
    currentPlayer: 0,
    players: [
      { id: 0, name: 'Игрок', isAI: false, resources: createResourcePool({}) },
      { id: 1, name: 'ИИ', isAI: true, resources: createResourcePool({}) }
    ],
    heroes: [hero],
    towns: [],
    map: createBridgeTestMap()
  };
}

/**
 * Программно проверяет результат настоящей классификации collectBridgeDecks()
 * и плана selectBridgeTilePlan() на переданной карте.
 * @param {any} map
 */
export function analyzeBridgeTestMap(map) {
  const segments = collectRoadSegments(map);
  const { decks } = collectBridgeDecks(map, 0, 0, map.width - 1, map.height - 1, segments);
  const bridgeDecks = decks.filter(d => d.kind === 'bridge');
  const shorewalkDecks = decks.filter(d => d.kind === 'shorewalk');
  const plan = selectBridgeTilePlan(decks);

  /** @type {Record<string, number>} */
  const tileCountsByKey = {
    'bridge.straight_mid': 0,
    'bridge.straight_end': 0,
    'bridge.diagonal': 0,
    'bridge.corner_90': 0,
    'bridge.bend_135': 0,
    'bridge.t_junction': 0,
    'bridge.crossroads': 0,
    'bridge.junction_hub': 0
  };
  for (const item of [...plan.spans, ...plan.endpoints, ...plan.junctions]) {
    tileCountsByKey[item.key] = (tileCountsByKey[item.key] || 0) + 1;
  }

  const hasHorizBridge = bridgeDecks.some(d => d.y1 === d.y2);
  const hasVertBridge = bridgeDecks.some(d => d.x1 === d.x2);
  const hasDiagPos45 = bridgeDecks.some(d => d.x1 !== d.x2 && d.y1 !== d.y2 && Math.abs(d.angle - Math.PI / 4) < 1e-6);
  const hasDiagNeg45 = bridgeDecks.some(d => d.x1 !== d.x2 && d.y1 !== d.y2 && Math.abs(d.angle + Math.PI / 4) < 1e-6);
  const hasCorner90 = plan.junctions.some(j => j.kind === 'corner_90');
  const hasDiagTurn = plan.junctions.some(j => j.kind === 'bend_135');
  const hasJunction = plan.junctions.some(j => j.kind === 'hub' || j.kind === 'tee' || j.kind === 'crossroads');

  // Обычные дорожные сегменты — сегменты, не попавшие ни в bridge, ни в shorewalk
  const deckKey = (x1, y1, x2, y2) => `${x1},${y1}:${x2},${y2}`;
  const classified = new Set();
  for (const d of decks) {
    classified.add(deckKey(d.x1, d.y1, d.x2, d.y2));
    classified.add(deckKey(d.x2, d.y2, d.x1, d.y1));
  }
  const plainRoadSegments = segments.filter(s => !classified.has(deckKey(s.x1, s.y1, s.x2, s.y2)));
  const plainRoadPlan = selectRoadTilePlan(plainRoadSegments, []);
  const plainRoadTileCounts = Object.create(null);
  for (const item of [...plainRoadPlan.spans, ...plainRoadPlan.joints, ...plainRoadPlan.plazas]) {
    plainRoadTileCounts[item.key] = (plainRoadTileCounts[item.key] || 0) + 1;
  }

  // Подсчёт степеней узлов среди обычных дорожных сегментов для проверки перекрёстка (+)
  const plainDeg = new Map();
  const bumpDeg = (x, y) => {
    const k = `${x},${y}`;
    plainDeg.set(k, (plainDeg.get(k) || 0) + 1);
  };
  for (const s of plainRoadSegments) {
    bumpDeg(s.x1, s.y1);
    bumpDeg(s.x2, s.y2);
  }
  const hasPlainHoriz = plainRoadSegments.some(s => s.y1 === s.y2);
  const hasPlainVert = plainRoadSegments.some(s => s.x1 === s.x2);
  const hasPlainDiag = plainRoadSegments.some(s => s.x1 !== s.x2 && s.y1 !== s.y2);
  const hasPlainCrossroads = [...plainDeg.values()].some(deg => deg >= 4);
  const hasPlainCorner90 = plainRoadPlan.joints.some(j => j.key === 'road.corner_90');
  const plainDiagonalTurns = plainRoadPlan.joints.filter(j => j.key === 'road.corner_diag').length;
  const hasShorewalkHoriz = shorewalkDecks.some(d => d.y1 === d.y2);
  const hasShorewalkVert = shorewalkDecks.some(d => d.x1 === d.x2);

  return {
    totalRoadSegments: segments.length,
    plainRoadCount: plainRoadSegments.length,
    bridgeCount: bridgeDecks.length,
    shorewalkCount: shorewalkDecks.length,
    spans: plan.spans.length,
    endpoints: plan.endpoints.length,
    junctions: plan.junctions.length,
    tileCountsByKey,
    plainRoadTileCounts,
    categories: {
      horizontal: hasHorizBridge,
      vertical: hasVertBridge,
      diagonal: hasDiagPos45 || hasDiagNeg45,
      diagonalPos45: hasDiagPos45,
      diagonalNeg45: hasDiagNeg45,
      corner90: hasCorner90,
      diagonalTurn: hasDiagTurn,
      junction: hasJunction,
      plainRoad: plainRoadSegments.length > 0,
      plainHoriz: hasPlainHoriz,
      plainVert: hasPlainVert,
      plainDiag: hasPlainDiag,
      plainCrossroads: hasPlainCrossroads,
      plainCorner90: hasPlainCorner90,
      plainDiagonalTurns: plainDiagonalTurns >= 2,
      shorewalk: shorewalkDecks.length > 0,
      shorewalkHoriz: hasShorewalkHoriz,
      shorewalkVert: hasShorewalkVert
    }
  };
}

/**
 * Человекочитаемый статус загрузки модульного атласа мостов.
 * @param {ReturnType<typeof getBridgeAtlasStatus>} status
 * @returns {'LOADING' | 'READY' | 'FAILED'}
 */
export function formatBridgeAtlasState(status) {
  if (!status) return 'FAILED';
  if (status.imageFailed || status.junctionAtlasFailed || (status.imageOk && !status.ready)) return 'FAILED';
  if (status.ready && (!status.junctionAtlasRequested || status.junctionAtlasReady)) return 'READY';
  return 'LOADING';
}

/**
 * Подключает компактную диагностическую панель режима ?bridgeTest=1.
 * Не запускает постоянных таймеров и обновляется только по событиям рендера/кнопкам.
 * @param {{ view: any, getMap: () => any }} opts
 */
export function initBridgeTestDiagnostics({ view, getMap }) {
  if (typeof document !== 'object' || document === null) return null;

  const existing = document.getElementById('bridge-test-panel');
  if (existing) existing.remove();

  const panel = document.createElement('aside');
  panel.id = 'bridge-test-panel';
  panel.setAttribute('aria-label', 'Диагностика атласа мостов');
  panel.style.cssText = [
    'position:fixed',
    'top:74px',
    'right:8px',
    'z-index:30',
    'max-width:250px',
    'background:rgba(20,17,15,0.92)',
    'border:1px solid #c8a45a',
    'border-radius:8px',
    'padding:8px 10px',
    'color:#e8dcc0',
    'font:12px/1.35 system-ui,sans-serif',
    'font-variant-numeric:tabular-nums',
    'box-shadow:0 4px 16px rgba(0,0,0,0.45)'
  ].join(';');

  const header = document.createElement('div');
  header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;color:#e6c981;font-weight:700';
  const title = document.createElement('span');
  title.textContent = 'Bridge Atlas Test';
  const btnRow = document.createElement('div');
  btnRow.style.cssText = 'display:flex;gap:4px';

  const centerBtn = document.createElement('button');
  centerBtn.type = 'button';
  centerBtn.textContent = 'Центр';
  centerBtn.style.cssText = 'min-height:24px;padding:0 7px;font-size:11px;border:1px solid #c8a45a;border-radius:4px;background:#2a2420;color:#e8dcc0';
  centerBtn.onclick = () => {
    view.centerOn(BRIDGE_TEST_MAP_CENTER.x, BRIDGE_TEST_MAP_CENTER.y);
    view.requestFrame();
  };

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.textContent = '−';
  toggleBtn.setAttribute('aria-label', 'Свернуть панель');
  toggleBtn.style.cssText = 'min-height:24px;min-width:24px;padding:0;font-size:12px;border:1px solid #5a4b3c;border-radius:4px;background:#2a2420;color:#e8dcc0';

  btnRow.append(centerBtn, toggleBtn);
  header.append(title, btnRow);

  const body = document.createElement('div');
  body.style.cssText = 'display:flex;flex-direction:column;gap:5px';

  view._roadWidthScale = 0.75;
  view._continuousRoadTurns = true;
  const widthRow = document.createElement('div');
  widthRow.style.cssText = 'display:flex;align-items:center;gap:4px;flex-wrap:wrap;padding-bottom:4px;border-bottom:1px solid #3a322b';
  const widthLabel = document.createElement('span');
  widthLabel.textContent = 'Ширина:';
  widthLabel.style.cssText = 'color:#cbbba0;margin-right:2px';
  const widthButtons = [];
  const syncWidthButtons = () => {
    for (const item of widthButtons) {
      const active = item.scale === view._roadWidthScale;
      item.button.style.background = active ? '#806a3d' : '#2a2420';
      item.button.style.borderColor = active ? '#e6c981' : '#5a4b3c';
      item.button.style.color = active ? '#fff3d1' : '#e8dcc0';
      item.button.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  };
  for (const scale of [1, 0.75, 0.5]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = `${Math.round(scale * 100)}%`;
    button.style.cssText = 'min-height:25px;min-width:42px;padding:0 6px;font-size:11px;border:1px solid #5a4b3c;border-radius:4px;background:#2a2420;color:#e8dcc0';
    button.onclick = () => {
      view._roadWidthScale = scale;
      syncWidthButtons();
      view.requestFrame();
    };
    widthButtons.push({ scale, button });
    widthRow.appendChild(button);
  }
  widthRow.insertBefore(widthLabel, widthRow.firstChild);
  syncWidthButtons();

  let collapsed = false;
  toggleBtn.onclick = () => {
    collapsed = !collapsed;
    body.hidden = collapsed;
    toggleBtn.textContent = collapsed ? '+' : '−';
  };

  const rowAtlas = document.createElement('div');
  const rowSegs = document.createElement('div');
  const rowCalls = document.createElement('div');
  const rowTiles = document.createElement('div');
  rowTiles.style.cssText = 'margin-top:2px;color:#cbbba0;font-size:11px;white-space:pre-line';
  const rowNote = document.createElement('div');
  rowNote.style.cssText = 'margin-top:3px;color:#9f927d;font-size:11px;border-top:1px solid #3a322b;padding-top:3px';
  rowNote.textContent = 'Мосты: H·V·Diag·90°·135°·T·+ · Дороги: H·V·Diag·+ и отдельные повороты 90°·45°·135° · Shorewalk H·V';

  body.append(widthRow, rowAtlas, rowSegs, rowCalls, rowTiles, rowNote);
  rowNote.textContent += ' · Повороты: непрерывные, без круглых узлов';
  panel.append(header, body);
  document.body.appendChild(panel);

  const mapAnalysis = analyzeBridgeTestMap(getMap());
  const update = (frameStats) => {
    const bState = formatBridgeAtlasState(getBridgeAtlasStatus());
    const rState = formatBridgeAtlasState(getRoadAtlasStatus());
    const swState = formatBridgeAtlasState(getShorewalkAtlasStatus());
    const allReady = bState === 'READY' && rState === 'READY' && swState === 'READY';
    const anyFailed = bState === 'FAILED' || rState === 'FAILED' || swState === 'FAILED';
    rowAtlas.textContent = `Атласы: B=${bState} R=${rState} SW=${swState}`;
    rowAtlas.style.color = allReady ? '#86efac' : anyFailed ? '#f87171' : '#fde047';

    const br = frameStats ? frameStats.bridgeSegments : mapAnalysis.bridgeCount;
    const sw = frameStats ? frameStats.shorewalkSegments : mapAnalysis.shorewalkCount;
    const rd = (frameStats && Number.isFinite(frameStats.roadSegments)) ? frameStats.roadSegments : mapAnalysis.plainRoadCount;
    rowSegs.textContent = `bridge: ${br} · shorewalk: ${sw} · road: ${rd}`;

    const okBr = frameStats ? frameStats.drawFrameSuccess : 0;
    const okRd = (frameStats && Number.isFinite(frameStats.roadDrawSuccess)) ? frameStats.roadDrawSuccess : 0;
    const okSw = (frameStats && Number.isFinite(frameStats.shorewalkDrawSuccess)) ? frameStats.shorewalkDrawSuccess : 0;
    const modeLabel = frameStats ? (frameStats.usedModular ? 'modular' : frameStats.bridgeSegments > 0 ? 'fallback' : 'idle') : 'wait';
    rowCalls.textContent = `drawFrame B/R/SW: ${okBr}/${okRd}/${okSw} (${modeLabel})`;

    const tc = (frameStats && frameStats.tileCounts && Object.keys(frameStats.tileCounts).length > 0)
      ? frameStats.tileCounts
      : mapAnalysis.tileCountsByKey;
    rowTiles.textContent = [
      `straight_mid: ${tc['bridge.straight_mid'] || 0}  straight_end: ${tc['bridge.straight_end'] || 0}`,
      `diagonal: ${tc['bridge.diagonal'] || 0}  corner_90: ${tc['bridge.corner_90'] || 0}`,
      `junction_hub: ${tc['bridge.junction_hub'] || 0}`
    ].join('\n');
  };

  view.setBridgeDiagListener(update);
  update(view.getLastBridgeDiagStats ? view.getLastBridgeDiagStats() : null);

  return {
    panel,
    update,
    analysis: mapAnalysis,
    destroy() {
      view.setBridgeDiagListener(null);
      panel.remove();
    }
  };
}
