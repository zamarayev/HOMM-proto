// @ts-check
// Процедурная 2D-графика на Canvas для карты приключений, отрядов, замка, шахт и ресурсов.
import { drawAsset } from './assets.js';
import { DEFAULT_SCALE_CONFIG, getScale } from './scale-config.js';

const UNIT_ASSET_KEYS = {
  spearman: 'unit.spearman',
  archer: 'unit.archer',
  swordsman: 'unit.swordsman',
  griffin: 'unit.griffin'
};

const MINE_ATLAS_FRAMES = Object.freeze({
  wood: { x: 0, y: 0 },
  ore: { x: 128, y: 0 },
  gold: { x: 256, y: 0 },
  mercury: { x: 384, y: 0 },
  sulfur: { x: 512, y: 0 },
  crystal: { x: 640, y: 0 },
  gems: { x: 768, y: 0 }
});
const RESOURCE_ATLAS_FRAMES = Object.freeze({
  wood: { x: 0, y: 128 },
  ore: { x: 128, y: 128 },
  gold: { x: 256, y: 128 },
  mercury: { x: 384, y: 128 },
  sulfur: { x: 512, y: 128 },
  crystal: { x: 640, y: 128 },
  gems: { x: 768, y: 128 }
});

/** @type {Map<string, { img: HTMLImageElement, ok: boolean }>} */
const extraAtlasCache = new Map();

/**
 * Отрисовка дополнительного кадра из загруженного атласа с уведомлением о загрузке.
 * @param {CanvasRenderingContext2D} c
 * @param {string} src
 * @param {number} fx @param {number} fy @param {number} fw @param {number} fh
 * @param {number} cx @param {number} cy @param {number} size
 * @param {1 | -1} [facing=1]
 */
function drawExtraAtlas(c, src, fx, fy, fw, fh, cx, cy, size, facing = 1) {
  if (typeof Image === 'undefined') return false;
  let entry = extraAtlasCache.get(src);
  if (!entry) {
    const img = new Image();
    entry = { img, ok: false };
    img.onload = () => {
      entry.ok = true;
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('homm-asset-loaded'));
    };
    img.src = src;
    extraAtlasCache.set(src, entry);
  }
  if (!entry.ok) return false;
  c.save();
  c.translate(cx, cy);
  c.scale(facing, 1);
  c.drawImage(entry.img, fx, fy, fw, fh, -size / 2, -size / 2, size, size);
  c.restore();
  return true;
}

/**
 * Рисует скруглённый прямоугольник (совместимо со старыми WebView без ctx.roundRect).
 * @param {CanvasRenderingContext2D} c
 * @param {number} x @param {number} y @param {number} w @param {number} h @param {number} r
 */
export function roundRectPath(c, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rad, y);
  c.lineTo(x + w - rad, y);
  c.quadraticCurveTo(x + w, y, x + w, y + rad);
  c.lineTo(x + w, y + h - rad);
  c.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  c.lineTo(x + rad, y + h);
  c.quadraticCurveTo(x, y + h, x, y + h - rad);
  c.lineTo(x, y + rad);
  c.quadraticCurveTo(x, y, x + rad, y);
  c.closePath();
}

/**
 * Детализированная куча ресурса на карте.
 * @param {CanvasRenderingContext2D} c
 * @param {string} resource
 * @param {number} cx
 * @param {number} cy
 * @param {number} T
 * @param {{ context?: 'map' | 'ui' }} [opts]
 */
export function drawResourceSprite(c, resource, cx, cy, T, opts = {}) {
  const scale = opts.context === 'ui' ? DEFAULT_SCALE_CONFIG.resourceMap : getScale('resourceMap');
  const resourceFrame = RESOURCE_ATLAS_FRAMES[resource];
  if (resourceFrame && drawExtraAtlas(c, '/assets/atlas/mines.svg', resourceFrame.x, resourceFrame.y, 128, 128, cx, cy, T * scale)) return;
  if (drawAsset(c, 'res.' + resource, cx, cy, T * scale)) return;
  const s = (T / 48) * (scale / DEFAULT_SCALE_CONFIG.resourceMap);
  c.save();
  c.translate(cx, cy);
  c.scale(s, s);

  // Мягкая тень на земле
  c.fillStyle = 'rgba(10, 8, 6, 0.36)';
  c.beginPath();
  c.ellipse(0, 13, 15, 6, 0, 0, Math.PI * 2);
  c.fill();

  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.strokeStyle = '#17120e';
  c.lineWidth = 1.6;

  if (resource === 'wood') {
    const drawLog = (lx, ly, ang) => {
      c.save();
      c.translate(lx, ly);
      c.rotate(ang);
      // Бревно
      c.fillStyle = '#7c4d27';
      roundRectPath(c, -11, -4, 22, 8, 3);
      c.fill(); c.stroke();
      // Кора / блик
      c.strokeStyle = '#573316';
      c.lineWidth = 1;
      c.beginPath(); c.moveTo(-6, -1); c.lineTo(5, -1); c.stroke();
      // Срез с годовыми кольцами
      c.fillStyle = '#d9b07e';
      c.strokeStyle = '#17120e';
      c.lineWidth = 1.3;
      c.beginPath(); c.ellipse(9, 0, 3.2, 4, 0, 0, Math.PI * 2); c.fill(); c.stroke();
      c.fillStyle = '#9c6838';
      c.beginPath(); c.arc(9, 0, 1.2, 0, Math.PI * 2); c.fill();
      c.restore();
    };
    drawLog(-1, 7, -0.05);
    drawLog(2, 2, 0.08);
    drawLog(-1, -4, -0.04);
    // Верёвка, стягивающая связку
    c.strokeStyle = '#d6b67c';
    c.lineWidth = 2;
    c.beginPath(); c.moveTo(-3, -8); c.lineTo(-3, 11); c.stroke();
  } else if (resource === 'ore') {
    const stones = [
      { pts: [[-13, 11], [-10, -2], [-2, -5], [3, 11]], fill: '#6c727a', hi: '#9aa0a6' },
      { pts: [[0, 12], [3, -4], [12, 0], [14, 11]], fill: '#575d66', hi: '#858c96' },
      { pts: [[-7, 5], [-4, -10], [6, -9], [8, 5]], fill: '#7f8691', hi: '#b6bcc7' }
    ];
    for (const st of stones) {
      c.fillStyle = st.fill;
      c.beginPath();
      st.pts.forEach(([x, y], i) => (i === 0 ? c.moveTo(x, y) : c.lineTo(x, y)));
      c.closePath();
      c.fill(); c.stroke();
      // Блестящая грань руды
      c.fillStyle = st.hi;
      c.beginPath();
      c.moveTo(st.pts[1][0] + 1.5, st.pts[1][1] + 1);
      c.lineTo(st.pts[2][0] - 1, st.pts[2][1] + 1);
      c.lineTo((st.pts[1][0] + st.pts[2][0]) / 2, (st.pts[1][1] + st.pts[3][1]) / 2);
      c.closePath();
      c.fill();
    }
    // Металлическая прожилка
    c.strokeStyle = '#cbd5e1';
    c.lineWidth = 1.4;
    c.beginPath(); c.moveTo(-3, -6); c.lineTo(2, -1); c.lineTo(5, -4); c.stroke();
  } else if (resource === 'gold') {
    // Небольшой сундук с горой золотых монет
    c.fillStyle = '#6e3f1c';
    roundRectPath(c, -12, 1, 24, 12, 2);
    c.fill(); c.stroke();
    // Оковка сундука
    c.fillStyle = '#c89b3c';
    c.fillRect(-10, 1, 3, 12);
    c.fillRect(7, 1, 3, 12);
    // Куча монет сверху
    const coins = [[-6, 1], [0, 1], [6, 1], [-3, -3], [4, -3], [0, -7]];
    for (const [mx, my] of coins) {
      c.fillStyle = '#facc15';
      c.beginPath(); c.arc(mx, my, 4.2, 0, Math.PI * 2); c.fill(); c.stroke();
      c.fillStyle = '#fef08a';
      c.beginPath(); c.arc(mx - 1.2, my - 1.2, 1.4, 0, Math.PI * 2); c.fill();
    }
    // Замок сундука
    c.fillStyle = '#fde047';
    c.fillRect(-2, 4, 4, 4);
  } else if (resource === 'mercury') {
    // Алхимическая колба с серебристой ртутью
    c.fillStyle = '#8b6f47';
    c.fillRect(-3, -14, 6, 4); c.strokeRect(-3, -14, 6, 4);
    c.fillStyle = '#cbd5e1';
    c.beginPath();
    c.moveTo(-3, -10); c.lineTo(3, -10);
    c.lineTo(4, -5);
    c.bezierCurveTo(13, -2, 13, 12, 0, 12);
    c.bezierCurveTo(-13, 12, -13, -2, -4, -5);
    c.closePath();
    c.fill(); c.stroke();
    // Уровень живого металла внутри
    c.fillStyle = '#64748b';
    c.beginPath();
    c.ellipse(0, 5, 9, 5.5, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#f8fafc';
    c.beginPath();
    c.ellipse(-3, 2, 3, 1.8, -0.4, 0, Math.PI * 2);
    c.fill();
  } else if (resource === 'sulfur') {
    // Кристаллы жёлтой серы
    const shards = [
      [[-10, 11], [-8, -2], [-2, -6], [2, 11]],
      [[1, 11], [4, -4], [11, 1], [10, 11]],
      [[-4, 11], [-1, -12], [6, -7], [5, 11]]
    ];
    for (const sh of shards) {
      c.fillStyle = '#eab308';
      c.beginPath();
      sh.forEach(([x, y], i) => (i === 0 ? c.moveTo(x, y) : c.lineTo(x, y)));
      c.closePath(); c.fill(); c.stroke();
      c.fillStyle = '#fef08a';
      c.beginPath();
      c.moveTo(sh[1][0], sh[1][1]);
      c.lineTo(sh[2][0], sh[2][1]);
      c.lineTo((sh[0][0] + sh[3][0]) / 2, sh[1][1] + 7);
      c.closePath(); c.fill();
    }
  } else if (resource === 'crystal') {
    const spikes = [
      [[-11, 11], [-9, -1], [-4, -4], [-2, 11], '#be123c', '#fda4af'],
      [[2, 11], [4, -3], [11, 0], [10, 11], '#9f1239', '#fb7185'],
      [[-5, 12], [-2, -13], [4, -10], [6, 12], '#e11d48', '#fecdd3']
    ];
    for (const [p0, p1, p2, p3, fill, hi] of spikes) {
      c.fillStyle = fill;
      c.beginPath(); c.moveTo(p0[0], p0[1]); c.lineTo(p1[0], p1[1]); c.lineTo(p2[0], p2[1]); c.lineTo(p3[0], p3[1]); c.closePath();
      c.fill(); c.stroke();
      c.fillStyle = hi;
      c.beginPath(); c.moveTo(p1[0] + 1, p1[1] + 1); c.lineTo(p2[0] - 1, p2[1] + 1); c.lineTo((p0[0] + p3[0]) / 2, p0[1] - 2); c.closePath();
      c.fill();
    }
  } else {
    // Самоцветы (gems)
    const gems = [
      { x: -6, y: 5, r: 5.5, col: '#10b981', hi: '#a7f3d0' },
      { x: 6, y: 5, r: 5.5, col: '#2563eb', hi: '#93c5fd' },
      { x: 0, y: -3, r: 6.8, col: '#06b6d4', hi: '#cffafe' }
    ];
    for (const g of gems) {
      c.fillStyle = g.col;
      c.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        const px = g.x + Math.cos(a) * g.r, py = g.y + Math.sin(a) * g.r;
        if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
      }
      c.closePath(); c.fill(); c.stroke();
      c.fillStyle = g.hi;
      c.beginPath(); c.arc(g.x - 1.5, g.y - 2, g.r * 0.3, 0, Math.PI * 2); c.fill();
    }
  }
  c.restore();
}

/**
 * Флагшток с развевающимся знаменем владельца шахты.
 * @param {CanvasRenderingContext2D} c
 * @param {string} flagColor
 * @param {number} swayPhase
 */
function drawMineFlag(c, flagColor, swayPhase) {
  const wave = Math.sin(swayPhase) * 1.4;
  c.save();
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.strokeStyle = '#baa98a';
  c.lineWidth = 1.4;
  c.beginPath(); c.moveTo(14, 3); c.lineTo(14, -20); c.stroke();
  c.fillStyle = '#d6c5a3';
  c.beginPath(); c.arc(14, -20.4, 1.1, 0, Math.PI * 2); c.fill();

  const tracePennant = () => {
    c.beginPath();
    c.moveTo(14, -20);
    c.quadraticCurveTo(19, -18 + wave, 24, -16.5 + wave * 0.6);
    c.quadraticCurveTo(19, -13 + wave, 14, -12);
    c.closePath();
  };
  tracePennant();
  c.fillStyle = flagColor;
  c.fill();
  // Лёгкая складка ткани без плоского залитого треугольника
  c.fillStyle = 'rgba(0, 0, 0, 0.18)';
  c.beginPath();
  c.moveTo(14, -15.5);
  c.quadraticCurveTo(19, -15 + wave * 0.8, 24, -16.5 + wave * 0.6);
  c.quadraticCurveTo(19, -13 + wave, 14, -12);
  c.closePath();
  c.fill();
  c.strokeStyle = 'rgba(24, 18, 12, 0.68)';
  c.lineWidth = 0.9;
  tracePennant();
  c.stroke();
  c.restore();
}

/**
 * Детализированная шахта для каждого из 7 ресурсов.
 * @param {CanvasRenderingContext2D} c
 * @param {string} resource
 * @param {number} px @param {number} py @param {number} T
 * @param {string} flagColor
 * @param {number} swayPhase
 */
export function drawMineSprite(c, resource, px, py, T, flagColor, swayPhase = 0) {
  const scale = getScale('mineMap');
  const ratio = scale / DEFAULT_SCALE_CONFIG.mineMap;
  const s = T / 48;
  c.save();
  c.translate(px + T / 2, py + T / 2);
  c.scale(s, s);
  c.strokeStyle = 'rgba(32, 24, 18, 0.78)';
  c.lineWidth = 1.25;
  c.lineJoin = 'round';
  c.lineCap = 'round';

  // Мягкая двухслойная тень основания (гармонично сажает постройку на любой биом)
  c.fillStyle = 'rgba(14, 10, 8, 0.15)';
  c.beginPath(); c.ellipse(0, 17.5 * ratio, 22 * ratio, 7.2 * ratio, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = 'rgba(14, 10, 8, 0.24)';
  c.beginPath(); c.ellipse(0, 17.2 * ratio, 17 * ratio, 5.2 * ratio, 0, 0, Math.PI * 2); c.fill();

  const atlasFrame = MINE_ATLAS_FRAMES[resource];
  if (atlasFrame && drawExtraAtlas(
    c, '/assets/atlas/mines.svg',
    atlasFrame.x, atlasFrame.y, 128, 128,
    0, 0, 48 * scale
  )) {
    drawMineFlag(c, flagColor, swayPhase);
    c.restore();
    return;
  }
  if (drawAsset(c, 'mine.' + resource, 0, 0, 48 * scale)) {
    drawMineFlag(c, flagColor, swayPhase);
    c.restore();
    return;
  }
  c.scale(ratio, ratio);

  if (resource === 'wood') {
    // Лесопилка: деревянный навес и штабель брёвен
    c.fillStyle = '#5b391e';
    c.fillRect(-16, 4, 32, 13); c.strokeRect(-16, 4, 32, 13);
    c.fillStyle = '#8b572a';
    c.beginPath();
    c.moveTo(-19, 5); c.lineTo(0, -10); c.lineTo(19, 5); c.closePath();
    c.fill(); c.stroke();
    // Циркулярная / пилорамная деталь и брёвна
    c.fillStyle = '#d4d4d8';
    c.beginPath(); c.arc(6, 10, 5, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = '#d9b07e';
    for (const [bx, by] of [[-11, 13], [-5, 13], [-8, 9]]) {
      c.beginPath(); c.arc(bx, by, 3, 0, Math.PI * 2); c.fill(); c.stroke();
    }
  } else if (resource === 'mercury') {
    // Лаборатория ртути: каменная башня с патинированным куполом и нишей
    c.fillStyle = '#685e54';
    c.fillRect(-13, -3, 26, 20); c.strokeRect(-13, -3, 26, 20);
    c.fillStyle = '#475569';
    c.beginPath(); c.arc(0, -3, 13, Math.PI, 0); c.closePath(); c.fill(); c.stroke();
    // Карниз и затенённая арка входа
    c.fillStyle = '#85796c';
    c.fillRect(-14, -4.5, 28, 3);
    c.fillStyle = '#2b241d';
    c.beginPath(); c.arc(0, 10, 5.2, Math.PI, 0); c.lineTo(5.2, 17); c.lineTo(-5.2, 17); c.closePath(); c.fill();
    // Перегонный сосуд в нише (без резкого плоского белого круга)
    c.fillStyle = '#94a3b8';
    c.beginPath(); c.arc(0, 9, 3.6, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#cbd5e1';
    c.beginPath(); c.arc(-1, 8, 1.4, 0, Math.PI * 2); c.fill();
  } else {
    // Скальный свод шахты (руда, золото, кристаллы, сера, самоцветы)
    const rockColors = {
      ore: ['#666a70', '#818790'],
      gold: ['#695941', '#8a7351'],
      crystal: ['#57464b', '#755c63'],
      sulfur: ['#7c6d3e', '#a18c4d'],
      gems: ['#4b5861', '#687985']
    };
    const [rockMain, rockHi] = rockColors[/** @type {keyof typeof rockColors} */ (resource)] ?? ['#5e5750', '#7a7168'];

    c.fillStyle = rockMain;
    c.beginPath();
    c.moveTo(-20, 17);
    c.lineTo(-15, -3);
    c.lineTo(-4, -14);
    c.lineTo(8, -11);
    c.lineTo(18, 2);
    c.lineTo(20, 17);
    c.closePath();
    c.fill(); c.stroke();

    // Грань освещения скалы
    c.fillStyle = rockHi;
    c.beginPath();
    c.moveTo(-14, -2); c.lineTo(-4, -13); c.lineTo(2, -4); c.lineTo(-8, 4); c.closePath();
    c.fill();

    // Деревянная рама штольни и тёмный вход
    c.fillStyle = '#5c3a1f';
    c.fillRect(-10, 1, 20, 16); c.strokeRect(-10, 1, 20, 16);
    c.fillStyle = '#120f0d';
    c.fillRect(-7, 4, 14, 13);

    // Рельсы из штольни
    c.strokeStyle = '#a1a1aa';
    c.lineWidth = 1.4;
    c.beginPath(); c.moveTo(-4, 17); c.lineTo(-2, 10); c.moveTo(4, 17); c.lineTo(2, 10); c.stroke();

    // Вкрапления ресурса на скале
    c.strokeStyle = '#14110f';
    c.lineWidth = 1.2;
    if (resource === 'gold') {
      c.fillStyle = '#facc15';
      for (const [gx, gy] of [[-8, -5], [8, -2], [11, 8]]) {
        c.beginPath(); c.arc(gx, gy, 2.7, 0, Math.PI * 2); c.fill(); c.stroke();
      }
    } else if (resource === 'crystal') {
      c.fillStyle = '#e11d48';
      c.beginPath(); c.moveTo(-11, 2); c.lineTo(-8, -8); c.lineTo(-5, 1); c.closePath(); c.fill(); c.stroke();
      c.beginPath(); c.moveTo(9, 4); c.lineTo(13, -5); c.lineTo(15, 5); c.closePath(); c.fill(); c.stroke();
    } else if (resource === 'sulfur') {
      c.fillStyle = '#eab308';
      c.beginPath(); c.arc(-9, 1, 3.2, 0, Math.PI * 2); c.fill(); c.stroke();
      c.beginPath(); c.arc(11, 4, 3.4, 0, Math.PI * 2); c.fill(); c.stroke();
    } else if (resource === 'gems') {
      c.fillStyle = '#10b981';
      c.beginPath(); c.arc(-9, 0, 2.8, 0, Math.PI * 2); c.fill(); c.stroke();
      c.fillStyle = '#38bdf8';
      c.beginPath(); c.arc(10, 3, 2.8, 0, Math.PI * 2); c.fill(); c.stroke();
    } else {
      c.fillStyle = '#9ca3af';
      c.beginPath(); c.arc(10, 4, 3, 0, Math.PI * 2); c.fill(); c.stroke();
    }
  }

  // Флагшток с развевающимся знаменем владельца
  drawMineFlag(c, flagColor, swayPhase);

  c.restore();
}

/**
 * Централизованные метрики непрозрачной области и визуальной точки опоры (bottom-center)
 * для спрайтов городов в `public/assets/atlas/buildings.png`.
 * Позволяют привязывать основание/вход города к логическому тайлу и дороге без влияния прозрачных полей.
 */
export const TOWN_SPRITE_METRICS = Object.freeze({
  'town.castle': Object.freeze({
    assetKey: 'town.castle',
    frame: Object.freeze({ x: 256, y: 0, w: 256, h: 256 }),
    opaqueBounds: Object.freeze({ x: 42, y: 87, w: 171, h: 169 }),
    anchorPx: Object.freeze({ x: 127.5, y: 255.5 }),
    tileAnchor: Object.freeze({ x: 0.5, y: 0.9 })
  }),
  'town.tower': Object.freeze({
    src: '/assets/atlas/buildings.png',
    frame: Object.freeze({ x: 1024, y: 768, w: 256, h: 256 }),
    opaqueBounds: Object.freeze({ x: 57, y: 58, w: 141, h: 196 }),
    anchorPx: Object.freeze({ x: 127.5, y: 253.5 }),
    tileAnchor: Object.freeze({ x: 0.5, y: 0.9 })
  })
});

/**
 * Вычисляет центр и размер отрисовки кадра города так, чтобы его визуальный bottom-center (anchorPx)
 * всегда оставался закреплён за точкой опоры на тайле (tileAnchor) при любом `townMap` scale и размере тайла `T`,
 * сохраняя исходные пропорции спрайта (1:1).
 * @param {number} px @param {number} py @param {number} T @param {number} scale
 * @param {{ frame: { w: number, h: number }, anchorPx: { x: number, y: number }, tileAnchor: { x: number, y: number } }} metrics
 * @returns {{ cx: number, cy: number, drawSize: number }}
 */
export function getTownSpriteDrawCenter(px, py, T, scale, metrics) {
  const drawSize = T * scale;
  const drawW = drawSize;
  const drawH = drawSize * (metrics.frame.h / metrics.frame.w);
  const normAnchorX = metrics.anchorPx.x / metrics.frame.w;
  const normAnchorY = metrics.anchorPx.y / metrics.frame.h;
  const targetX = px + T * metrics.tileAnchor.x;
  const targetY = py + T * metrics.tileAnchor.y;
  return {
    cx: targetX + (0.5 - normAnchorX) * drawW,
    cy: targetY + (0.5 - normAnchorY) * drawH,
    drawSize
  };
}

/**
 * Детализированный замок города на карте приключений.
 * Отображает улучшения в зависимости от построенных зданий!
 * @param {CanvasRenderingContext2D} c
 * @param {number} px @param {number} py @param {number} T
 * @param {string} flagColor
 * @param {Record<string, boolean>} buildings
 * @param {number} swayPhase
 * @param {string} [faction]
 */
export function drawTownSprite(c, px, py, T, flagColor, buildings = {}, swayPhase = 0, faction = 'castle') {
  const scale = getScale('townMap');
  const isTower = faction && faction !== 'castle';
  const isDuskhold = faction === 'duskhold';
  // Мягкая тень основания замка и каменный порог для естественного стыка с дорогой
  c.save();
  c.fillStyle = 'rgba(120, 98, 66, 0.22)';
  c.beginPath();
  c.ellipse(px + T * 0.5, py + T * 0.87, T * 0.44, T * 0.14, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = 'rgba(14, 11, 8, 0.18)';
  c.beginPath();
  c.ellipse(px + T * 0.5, py + T * 0.86, T * 0.54, T * 0.15, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = 'rgba(14, 11, 8, 0.26)';
  c.beginPath();
  c.ellipse(px + T * 0.5, py + T * 0.85, T * 0.39, T * 0.10, 0, 0, Math.PI * 2);
  c.fill();
  c.restore();
  if (isTower && !isDuskhold) {
    const m = TOWN_SPRITE_METRICS['town.tower'];
    const { cx, cy, drawSize } = getTownSpriteDrawCenter(px, py, T, scale, m);
    if (drawExtraAtlas(c, m.src, m.frame.x, m.frame.y, m.frame.w, m.frame.h, cx, cy, drawSize)) return;
  } else if (!isDuskhold) {
    const m = TOWN_SPRITE_METRICS['town.castle'];
    const { cx, cy, drawSize } = getTownSpriteDrawCenter(px, py, T, scale, m);
    if (drawAsset(c, m.assetKey, cx, cy, drawSize)) return;
  }
  const s = (T / 48) * (scale / DEFAULT_SCALE_CONFIG.townMap);
  c.save();
  c.translate(px + T / 2, py + T / 2);
  c.scale(s, s);
  c.strokeStyle = '#14110f';
  c.lineWidth = 1.5;
  c.lineJoin = 'round';

  // Тень замка
  c.fillStyle = 'rgba(0,0,0,0.36)';
  c.beginPath(); c.ellipse(0, 19, 22, 6, 0, 0, Math.PI * 2); c.fill();

  // Донжон / Ратуша сзади по центру
  const hasCitadel = !!buildings.citadel;
  const hasTownHall = !!buildings.town_hall;
  const keepH = hasCitadel ? 26 : (isTower ? 24 : 20);
  c.fillStyle = isDuskhold ? '#66516f' : isTower ? '#dbeafe' : '#c8bca6';
  c.fillRect(-10, 14 - keepH, 20, keepH);
  c.strokeRect(-10, 14 - keepH, 20, keepH);

  // Крыша донжона
  c.fillStyle = isDuskhold ? '#7e22ce' : isTower ? '#1d4ed8' : (hasTownHall ? '#b45309' : '#8f2d2d');
  c.beginPath();
  c.moveTo(-12, 14 - keepH);
  c.lineTo(0, (isTower ? 1 : 4) - keepH);
  c.lineTo(12, 14 - keepH);
  c.closePath();
  c.fill(); c.stroke();

  // Золотой купол/шпиль при построенной Ратуше
  if (hasTownHall) {
    c.fillStyle = '#facc15';
    c.beginPath(); c.arc(0, 7 - keepH, 3.2, 0, Math.PI * 2); c.fill(); c.stroke();
  }

  // Башня грифонов справа сзади, если построена
  if (buildings.dwelling_griffin) {
    c.fillStyle = '#bfb29c';
    c.fillRect(8, -10, 8, 22); c.strokeRect(8, -10, 8, 22);
    c.fillStyle = '#ca8a04';
    c.beginPath(); c.moveTo(7, -10); c.lineTo(12, -17); c.lineTo(17, -10); c.closePath(); c.fill(); c.stroke();
  }

  // Крепостная стена
  c.fillStyle = isDuskhold ? '#8b7893' : isTower ? '#e2e8f0' : '#ddd1ba';
  c.fillRect(-17, 2, 34, 15); c.strokeRect(-17, 2, 34, 15);
  // Зубцы на стене
  for (let bx = -13; bx <= 10; bx += 6) {
    c.fillStyle = isTower ? '#e2e8f0' : '#ddd1ba';
    c.fillRect(bx, -1, 4, 3); c.strokeRect(bx, -1, 4, 3);
  }

  // Левая и правая угловые башни
  for (const tx of [-19, 11]) {
    c.fillStyle = isDuskhold ? '#75617f' : isTower ? '#cbd5e1' : '#cfc2aa';
    c.fillRect(tx, -5, 8, 22); c.strokeRect(tx, -5, 8, 22);
    c.fillStyle = isDuskhold ? '#a855f7' : isTower ? '#2563eb' : '#8f2d2d';
    c.beginPath();
    c.moveTo(tx - 1.5, -5); c.lineTo(tx + 4, -13); c.lineTo(tx + 9.5, -5); c.closePath();
    c.fill(); c.stroke();
  }

  // Ворота замка с решёткой
  c.fillStyle = '#3b2414';
  c.beginPath();
  c.arc(0, 11, 5.5, Math.PI, 0);
  c.lineTo(5.5, 17); c.lineTo(-5.5, 17); c.closePath();
  c.fill(); c.stroke();
  c.strokeStyle = '#78716c';
  c.lineWidth = 1;
  c.beginPath(); c.moveTo(-2, 7); c.lineTo(-2, 17); c.moveTo(2, 7); c.lineTo(2, 17); c.stroke();

  // Флаг владельца на вершине
  const topY = 4 - keepH;
  const wave = Math.sin(swayPhase) * 1.4;
  c.strokeStyle = '#f8f0dc';
  c.lineWidth = 1.5;
  c.beginPath(); c.moveTo(0, topY); c.lineTo(0, topY - 9); c.stroke();
  c.fillStyle = flagColor;
  c.strokeStyle = '#14110f';
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(0, topY - 9);
  c.quadraticCurveTo(5, topY - 8 + wave, 10, topY - 6 + wave * 0.5);
  c.quadraticCurveTo(5, topY - 4 + wave, 0, topY - 3);
  c.closePath();
  c.fill(); c.stroke();

  c.restore();
}

/**
 * Рисует детализированный спрайт существа (для карты приключений и тактического боя).
 * @param {CanvasRenderingContext2D} c
 * @param {string} creatureId
 * @param {number} cx
 * @param {number} cy
 * @param {number} size Диаметр/масштаб (~36-44 на карте, ~R*1.6 в бою)
 * @param {1 | -1} facing 1 = вправо, -1 = влево
 * @param {{ side?: 'attacker'|'defender', defending?: boolean, context?: 'map'|'combat'|'portrait'|'panorama' }} [opts]
 */
function drawDuskholdCreatureSprite(c, creatureId, cx, cy, size, facing, scale, opts = {}) {
  const palette = {
    duskguard: { main: '#51405f', light: '#a78bba', metal: '#c4b8ce' },
    shadebow: { main: '#30263f', light: '#8b5cf6', metal: '#c4b5fd' },
    wraith: { main: '#6d5a91', light: '#ddd6fe', metal: '#a78bfa' },
    nightstalker: { main: '#30243d', light: '#a855f7', metal: '#e9d5ff' }
  }[creatureId];
  if (!palette) return false;
  const enemy = opts.side === 'defender';
  const main = enemy ? '#475569' : palette.main;
  const accent = enemy ? '#cbd5e1' : palette.light;
  c.save();
  c.translate(cx, cy);
  c.scale(facing * scale, scale);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.strokeStyle = '#17111d';
  c.lineWidth = 1.7;
  c.fillStyle = 'rgba(0,0,0,0.34)';
  c.beginPath(); c.ellipse(0, 15, creatureId === 'nightstalker' ? 18 : 12, 4.5, 0, 0, Math.PI * 2); c.fill();
  if (creatureId === 'duskguard') {
    c.fillStyle = '#4b3b57';
    c.beginPath(); c.moveTo(-8, 12); c.lineTo(-7, -3); c.lineTo(7, -3); c.lineTo(8, 12); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = main; c.beginPath(); c.arc(0, -7, 6, Math.PI, 0); c.lineTo(5, -2); c.lineTo(-5, -2); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = palette.metal; c.fillRect(-4, -5, 8, 3); c.strokeRect(-4, -5, 8, 3);
    c.fillStyle = accent; c.beginPath(); c.moveTo(-11, -2); c.lineTo(-1, -2); c.lineTo(-1, 8); c.quadraticCurveTo(-6, 14, -11, 8); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = palette.metal; c.beginPath(); c.arc(-6, 3, 2, 0, Math.PI * 2); c.fill();
    c.strokeStyle = palette.metal; c.lineWidth = 2.2; c.beginPath(); c.moveTo(8, 11); c.lineTo(12, -17); c.stroke();
    c.fillStyle = '#e9d5ff'; c.beginPath(); c.moveTo(12, -21); c.lineTo(15, -15); c.lineTo(9, -15); c.closePath(); c.fill(); c.stroke();
  } else if (creatureId === 'shadebow') {
    c.fillStyle = main; c.beginPath(); c.moveTo(-9, 13); c.lineTo(-7, -4); c.lineTo(5, -4); c.lineTo(8, 13); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#17111d'; c.beginPath(); c.arc(-1, -8, 7, Math.PI * 0.9, Math.PI * 2.1); c.lineTo(5, -2); c.lineTo(-7, -2); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#d8c6e8'; c.beginPath(); c.arc(1, -6, 3.2, 0, Math.PI * 2); c.fill();
    c.strokeStyle = accent; c.lineWidth = 2.2; c.beginPath(); c.arc(7, 1, 12, -Math.PI * 0.48, Math.PI * 0.48); c.stroke();
    c.strokeStyle = '#e9d5ff'; c.lineWidth = 1; c.beginPath(); c.moveTo(8, -10); c.lineTo(8, 12); c.stroke();
    c.strokeStyle = palette.metal; c.lineWidth = 1.5; c.beginPath(); c.moveTo(-2, 1); c.lineTo(17, 1); c.stroke();
  } else if (creatureId === 'wraith') {
    c.fillStyle = main; c.beginPath(); c.moveTo(-9, 4); c.quadraticCurveTo(-11, -12, 0, -15); c.quadraticCurveTo(12, -12, 9, 4); c.lineTo(14, 13); c.lineTo(5, 8); c.lineTo(0, 15); c.lineTo(-5, 8); c.lineTo(-14, 13); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = accent; c.beginPath(); c.arc(-3, -7, 1.7, 0, Math.PI * 2); c.arc(4, -7, 1.7, 0, Math.PI * 2); c.fill();
    c.strokeStyle = palette.metal; c.lineWidth = 2.3; c.beginPath(); c.moveTo(8, 7); c.lineTo(16, -15); c.stroke();
    c.fillStyle = '#ede9fe'; c.beginPath(); c.moveTo(16, -19); c.lineTo(19, -12); c.lineTo(13, -12); c.closePath(); c.fill(); c.stroke();
  } else {
    c.fillStyle = main; c.beginPath(); c.ellipse(-2, 5, 15, 8, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = '#21172d'; c.beginPath(); c.moveTo(5, 2); c.lineTo(11, -10); c.lineTo(19, -8); c.lineTo(15, 0); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = accent; c.beginPath(); c.moveTo(17, -7); c.lineTo(23, -4); c.lineTo(16, -2); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = main; c.beginPath(); c.moveTo(-5, 0); c.quadraticCurveTo(-19, -19, -22, -7); c.quadraticCurveTo(-13, -2, -5, 7); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = palette.metal; c.beginPath(); c.moveTo(-9, -3); c.lineTo(-16, -17); c.lineTo(-3, -8); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#7e22ce'; c.beginPath(); c.arc(17, -7, 1.4, 0, Math.PI * 2); c.fill();
  }
  if (opts.defending) {
    c.fillStyle = '#3b82f6'; c.strokeStyle = '#eff6ff'; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(-15, -15); c.lineTo(-8, -15); c.lineTo(-8, -9); c.quadraticCurveTo(-11.5, -5, -15, -9); c.closePath(); c.fill(); c.stroke();
  }
  c.restore();
  return true;
}

export function drawUnitSprite(c, creatureId, cx, cy, size, facing = 1, opts = {}) {
  const ctxKind = opts.context ?? 'portrait';
  const baseScale = ctxKind === 'combat'
    ? DEFAULT_SCALE_CONFIG.unitCombat
    : ctxKind === 'map'
      ? DEFAULT_SCALE_CONFIG.unitMap
      : DEFAULT_SCALE_CONFIG.unitPortrait;
  const scale = ctxKind === 'combat'
    ? getScale('unitCombat')
    : ctxKind === 'map'
      ? getScale('unitMap')
      : ctxKind === 'panorama'
        ? DEFAULT_SCALE_CONFIG.unitPortrait
        : getScale('unitPortrait');
  const s = (size / 40) * (scale / baseScale);
  if (drawDuskholdCreatureSprite(c, creatureId, cx, cy, size, facing, s, opts)) return;
  const assetKey = UNIT_ASSET_KEYS[creatureId];
  if (assetKey) {
    const drawSize = size * scale;
    if (opts.context === 'combat' || opts.context === 'map') {
      c.save();
      c.translate(cx, cy);
      c.fillStyle = opts.context === 'combat'
        ? (opts.side === 'defender' ? 'rgba(30, 58, 138, 0.45)' : 'rgba(127, 29, 29, 0.42)')
        : 'rgba(10, 8, 6, 0.3)';
      c.beginPath();
      c.ellipse(0, drawSize * 0.39, drawSize * (creatureId === 'griffin' ? 0.36 : 0.28), drawSize * 0.09, 0, 0, Math.PI * 2);
      c.fill();
      if (opts.context === 'combat') {
        c.strokeStyle = opts.side === 'defender' ? 'rgba(96, 165, 250, 0.85)' : 'rgba(248, 113, 113, 0.8)';
        c.lineWidth = Math.max(1.2, drawSize * 0.032);
        c.stroke();
      }
      c.restore();
    }
    if (drawAsset(c, assetKey, cx, cy, drawSize, facing)) {
      if (opts.defending) {
        c.save();
        c.translate(cx, cy);
        c.scale(facing * s, s);
        c.fillStyle = '#3b82f6';
        c.strokeStyle = '#eff6ff';
        c.lineWidth = 1.3;
        c.beginPath();
        c.moveTo(-15, -15); c.lineTo(-8, -15); c.lineTo(-8, -9); c.quadraticCurveTo(-11.5, -5, -15, -9); c.closePath();
        c.fill(); c.stroke();
        c.restore();
      }
      return;
    }
  }

  const isEnemy = opts.side === 'defender';
  const clothMain = isEnemy
    ? ({ spearman: '#64748b', archer: '#1f6f5b', swordsman: '#2563eb', griffin: '#7c3aed' }[creatureId] ?? '#475569')
    : ({ spearman: '#b45309', archer: '#15803d', swordsman: '#991b1b', griffin: '#ca8a04' }[creatureId] ?? '#b45309');
  const clothAccent = isEnemy ? '#cbd5e1' : '#facc15';

  c.save();
  c.translate(cx, cy);
  c.scale(facing * s, s);
  c.strokeStyle = '#14110f';
  c.lineWidth = 1.5;
  c.lineJoin = 'round';
  c.lineCap = 'round';

  // Тень под ногами
  c.fillStyle = 'rgba(0,0,0,0.34)';
  c.beginPath();
  c.ellipse(0, 14, creatureId === 'griffin' ? 18 : 12, 4.5, 0, 0, Math.PI * 2);
  c.fill();

  if (creatureId === 'spearman') {
    // Копьё за фигурой
    c.strokeStyle = '#5c3a1f';
    c.lineWidth = 2.4;
    c.beginPath(); c.moveTo(6, 14); c.lineTo(9, -15); c.stroke();
    // Металлический наконечник копья
    c.fillStyle = '#e2e8f0';
    c.strokeStyle = '#14110f';
    c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(9, -20); c.lineTo(12, -13); c.lineTo(6, -13); c.closePath(); c.fill(); c.stroke();

    // Туника/тело
    c.fillStyle = clothMain;
    c.beginPath(); c.moveTo(-7, 13); c.lineTo(-6, -2); c.lineTo(6, -2); c.lineTo(7, 13); c.closePath(); c.fill(); c.stroke();

    // Голова и стальной шлем
    c.fillStyle = '#eab68c';
    c.beginPath(); c.arc(0, -6, 5, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = '#94a3b8';
    c.beginPath(); c.arc(0, -8, 5.6, Math.PI, 0); c.lineTo(5.6, -5); c.lineTo(-5.6, -5); c.closePath(); c.fill(); c.stroke();

    // Каплевидный щит спереди
    c.fillStyle = '#475569';
    c.beginPath();
    c.moveTo(-9, -2); c.lineTo(1, -2); c.lineTo(1, 6); c.quadraticCurveTo(-4, 13, -9, 6); c.closePath();
    c.fill(); c.stroke();
    c.fillStyle = clothAccent;
    c.beginPath(); c.arc(-4, 3, 2, 0, Math.PI * 2); c.fill();
  } else if (creatureId === 'archer') {
    // Колчан за спиной
    c.fillStyle = '#78350f';
    c.save(); c.rotate(-0.35);
    c.fillRect(-8, -6, 4.5, 13); c.strokeRect(-8, -6, 4.5, 13);
    c.restore();

    // Плащ и туника стрелка
    c.fillStyle = clothMain;
    c.beginPath(); c.moveTo(-8, 13); c.lineTo(-6, -2); c.lineTo(5, -2); c.lineTo(7, 13); c.closePath(); c.fill(); c.stroke();
    // Капюшон
    c.fillStyle = clothMain;
    c.beginPath(); c.arc(-1, -7, 5.8, Math.PI * 0.7, Math.PI * 2.1); c.lineTo(4, -3); c.lineTo(-6, -2); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#eab68c';
    c.beginPath(); c.arc(1, -6, 3.6, 0, Math.PI * 2); c.fill();

    // Лук и стрела
    c.strokeStyle = '#92400e';
    c.lineWidth = 2.4;
    c.beginPath(); c.arc(4, 1, 11, -Math.PI * 0.44, Math.PI * 0.44); c.stroke();
    // Тетива
    c.strokeStyle = '#e5e7eb';
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(6, -9.8); c.lineTo(1, 1); c.lineTo(6, 11.8); c.stroke();
    // Стрела
    c.strokeStyle = '#fef3c7';
    c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(1, 1); c.lineTo(17, 1); c.stroke();
    c.fillStyle = '#cbd5e1';
    c.beginPath(); c.moveTo(19, 1); c.lineTo(15, -1.5); c.lineTo(15, 3.5); c.closePath(); c.fill();
  } else if (creatureId === 'swordsman') {
    // Латный корпус и наплечники
    c.fillStyle = '#94a3b8';
    c.beginPath(); c.moveTo(-8, 13); c.lineTo(-7, -3); c.lineTo(7, -3); c.lineTo(8, 13); c.closePath(); c.fill(); c.stroke();
    // Гербовая накидка
    c.fillStyle = clothMain;
    c.fillRect(-5, 0, 10, 12); c.strokeRect(-5, 0, 10, 12);

    // Плюмаж на шлеме
    c.fillStyle = clothAccent;
    c.beginPath(); c.moveTo(-5, -12); c.quadraticCurveTo(-1, -19, 5, -13); c.lineTo(1, -9); c.closePath(); c.fill(); c.stroke();

    // Закрытый рыцарский шлем
    c.fillStyle = '#cbd5e1';
    roundRectPath(c, -5.5, -12, 11, 10, 4);
    c.fill(); c.stroke();
    c.fillStyle = '#1e293b';
    c.fillRect(0, -8, 5, 2.2);

    // Меч (поднятый клинок)
    c.strokeStyle = '#e2e8f0';
    c.lineWidth = 3;
    c.beginPath(); c.moveTo(8, 2); c.lineTo(16, -15); c.stroke();
    c.strokeStyle = '#14110f';
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(8, 2); c.lineTo(16, -15); c.stroke();
    c.strokeStyle = '#facc15';
    c.lineWidth = 2.4;
    c.beginPath(); c.moveTo(5, 0); c.lineTo(11, 4); c.stroke();

    // Большой рыцарский щит
    c.fillStyle = clothMain;
    c.strokeStyle = '#e2e8f0';
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(-11, -2); c.lineTo(0, -2); c.lineTo(0, 7); c.quadraticCurveTo(-5.5, 14, -11, 7); c.closePath();
    c.fill(); c.stroke();
    c.fillStyle = clothAccent;
    c.fillRect(-6.5, 1, 2, 7);
    c.fillRect(-8.5, 3, 6, 2);
  } else {
    // Грифон (львиное туловище + крылья + орлиная голова)
    // Заднее крыло
    c.fillStyle = '#78350f';
    c.beginPath();
    c.moveTo(-2, -3); c.quadraticCurveTo(-15, -18, -19, -7); c.quadraticCurveTo(-11, -3, -4, 3); c.closePath();
    c.fill(); c.stroke();

    // Львиное тело
    c.fillStyle = '#b45309';
    c.beginPath();
    c.ellipse(-2, 5, 13, 6.5, 0, 0, Math.PI * 2);
    c.fill(); c.stroke();

    // Хвост
    c.strokeStyle = '#92400e';
    c.lineWidth = 2.2;
    c.beginPath(); c.moveTo(-14, 4); c.quadraticCurveTo(-19, -2, -16, -7); c.stroke();

    // Лапы
    c.strokeStyle = '#14110f';
    c.lineWidth = 1.5;
    c.fillStyle = '#d97706';
    c.fillRect(-10, 9, 3.5, 5); c.strokeRect(-10, 9, 3.5, 5);
    c.fillRect(5, 9, 3.5, 5); c.strokeRect(5, 9, 3.5, 5);

    // Переднее крыло (светлее)
    c.fillStyle = clothMain;
    c.beginPath();
    c.moveTo(0, -2); c.quadraticCurveTo(-10, -20, -14, -6); c.quadraticCurveTo(-6, 0, 2, 4); c.closePath();
    c.fill(); c.stroke();

    // Шея и орлиная голова
    c.fillStyle = '#f5f0dc';
    c.beginPath();
    c.ellipse(9, -4, 6.5, 5.5, 0.2, 0, Math.PI * 2);
    c.fill(); c.stroke();

    // Хохолок/уши
    c.beginPath(); c.moveTo(6, -9); c.lineTo(3, -14); c.lineTo(9, -9); c.closePath(); c.fill(); c.stroke();

    // Золотой клюв и глаз
    c.fillStyle = '#facc15';
    c.beginPath(); c.moveTo(14, -5); c.lineTo(20, -2); c.lineTo(14, -1); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#14110f';
    c.beginPath(); c.arc(11.5, -5.5, 1.3, 0, Math.PI * 2); c.fill();
  }

  // Синий щиток при активной стойке защиты
  if (opts.defending) {
    c.fillStyle = '#3b82f6';
    c.strokeStyle = '#eff6ff';
    c.lineWidth = 1.3;
    c.beginPath();
    c.moveTo(-15, -15); c.lineTo(-8, -15); c.lineTo(-8, -9); c.quadraticCurveTo(-11.5, -5, -15, -9); c.closePath();
    c.fill(); c.stroke();
  }

  c.restore();
}

/**
 * Герой верхом на коне со знаменем/копьём.
 * @param {CanvasRenderingContext2D} c
 * @param {number} cx @param {number} cy @param {number} T
 * @param {1 | -1} facing
 * @param {string} flagColor
 * @param {number} phase Анимация покачивания/галопа
 * @param {'male'|'female'} [gender]
 */
export function drawHeroSprite(c, cx, cy, T, facing, flagColor, phase = 0, gender = 'male') {
  const s = (T / 48) * getScale('heroMap');
  const bob = Math.sin(phase) * 1.1;
  const isFemale = gender === 'female';
  c.save();
  c.translate(cx, cy + bob);
  c.scale(facing * s, s);

  // Подсветка и тень героя
  c.fillStyle = 'rgba(0, 0, 0, 0.42)';
  c.beginPath(); c.ellipse(0, 15 - bob, 16, 5.5, 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = isFemale ? 'rgba(56, 189, 248, 0.78)' : 'rgba(250, 204, 21, 0.72)';
  c.lineWidth = 1.6;
  c.beginPath(); c.ellipse(0, 14 - bob, 16.5, 6, 0, 0, Math.PI * 2); c.stroke();

  c.strokeStyle = '#14110f';
  c.lineWidth = 1.5;
  c.lineJoin = 'round';
  c.lineCap = 'round';

  // Хвост коня
  c.fillStyle = isFemale ? '#1c1917' : '#291c12';
  c.beginPath(); c.moveTo(-12, 3); c.quadraticCurveTo(-19, 4, -17, 12); c.lineTo(-12, 9); c.closePath(); c.fill(); c.stroke();

  // Ноги коня
  c.fillStyle = isFemale ? '#6b3e26' : '#d6c7b2';
  c.fillRect(-10, 7, 3.2, 7); c.strokeRect(-10, 7, 3.2, 7);
  c.fillRect(6, 7, 3.2, 7); c.strokeRect(6, 7, 3.2, 7);

  // Тело коня и попона
  c.fillStyle = isFemale ? '#7c4a2d' : '#ede3d2';
  c.beginPath(); c.ellipse(-1, 4, 12, 6, 0, 0, Math.PI * 2); c.fill(); c.stroke();
  c.fillStyle = isFemale ? '#0f766e' : flagColor;
  c.beginPath(); c.moveTo(-9, 0); c.lineTo(6, 0); c.lineTo(5, 7); c.lineTo(-8, 7); c.closePath(); c.fill(); c.stroke();

  // Шея и голова коня
  c.fillStyle = isFemale ? '#7c4a2d' : '#ede3d2';
  c.beginPath();
  c.moveTo(6, 3); c.lineTo(10, -7); c.lineTo(16, -5); c.lineTo(15, -1); c.lineTo(9, 4); c.closePath();
  c.fill(); c.stroke();
  // Грива
  c.fillStyle = isFemale ? '#27170e' : '#4a3525';
  c.beginPath(); c.moveTo(6, 0); c.lineTo(9, -7); c.lineTo(11, -5); c.lineTo(8, 1); c.closePath(); c.fill();

  // Развевающийся плащ всадника
  c.fillStyle = isFemale ? '#0d9488' : flagColor;
  c.beginPath();
  c.moveTo(-2, -9); c.quadraticCurveTo(-13, -7, -15, 1); c.lineTo(-5, 1); c.closePath();
  c.fill(); c.stroke();

  if (isFemale) {
    // Всадница Настенька: изумрудно-серебряная кираса, золотая коса и диадема
    c.fillStyle = '#15803d';
    c.beginPath(); c.moveTo(-4.5, 2); c.lineTo(-3.5, -9); c.lineTo(3.5, -9); c.lineTo(4.5, 2); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#cbd5e1';
    c.fillRect(-3.5, -7, 7, 3.2);
    // Золотистые волосы / коса назад
    c.fillStyle = '#facc15';
    c.beginPath(); c.moveTo(-2, -13); c.quadraticCurveTo(-8, -11, -10, -4); c.lineTo(-6, -3); c.closePath(); c.fill(); c.stroke();
    // Лицо и диадема
    c.fillStyle = '#f4c7a1';
    c.beginPath(); c.arc(0.5, -13, 4, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = '#facc15';
    c.beginPath(); c.arc(0.5, -14.8, 4.2, Math.PI, 0); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#38bdf8';
    c.fillRect(-0.5, -17, 2.2, 2);
  } else {
    // Всадник в золотых латах
    c.fillStyle = '#d4af37';
    c.beginPath(); c.moveTo(-5, 2); c.lineTo(-4, -9); c.lineTo(4, -9); c.lineTo(5, 2); c.closePath(); c.fill(); c.stroke();

    // Шлем всадника
    c.fillStyle = '#e5e7eb';
    c.beginPath(); c.arc(0, -13, 4.5, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = '#facc15';
    c.fillRect(-1.5, -18, 4, 2.5);
  }

  // Щит и копьё со знаменем
  c.fillStyle = isFemale ? '#38bdf8' : '#c8a45a';
  c.beginPath(); c.arc(2, -3, 3.8, 0, Math.PI * 2); c.fill(); c.stroke();
  c.strokeStyle = '#f8f0dc';
  c.lineWidth = 1.6;
  c.beginPath(); c.moveTo(-6, 2); c.lineTo(-6, -21); c.stroke();
  c.fillStyle = isFemale ? '#0d9488' : flagColor;
  c.strokeStyle = '#14110f';
  c.lineWidth = 1;
  c.beginPath(); c.moveTo(-6, -21); c.lineTo(3, -18); c.lineTo(-6, -15); c.closePath(); c.fill(); c.stroke();

  c.restore();
}

/**
 * Портрет героя для экрана города и окна встречи.
 * @param {CanvasRenderingContext2D} c
 * @param {number} cx @param {number} cy @param {number} size
 * @param {string} [bannerColor]
 * @param {'male'|'female'} [gender]
 */
export function drawHeroPortrait(c, cx, cy, size, bannerColor = '#b91c1c', gender = 'male') {
  const isFemale = gender === 'female';
  const scale = getScale('heroPortrait');
  if (isFemale) {
    if (drawExtraAtlas(c, '/assets/atlas/interface.png', 128, 192, 64, 64, cx, cy, size * scale)) return;
  } else {
    if (drawAsset(c, 'portrait.default', cx, cy, size * scale)) return;
  }
  const s = (size / 48) * (scale / DEFAULT_SCALE_CONFIG.heroPortrait);
  c.save();
  c.translate(cx, cy);
  c.scale(s, s);

  // Фон медальона
  const bg = c.createRadialGradient(0, -4, 3, 0, 0, 22);
  bg.addColorStop(0, isFemale ? '#1e3a5f' : '#4a3525');
  bg.addColorStop(1, '#1a1410');
  c.fillStyle = bg;
  c.beginPath(); c.arc(0, 0, 21, 0, Math.PI * 2); c.fill();
  c.strokeStyle = '#c8a45a';
  c.lineWidth = 2;
  c.stroke();

  // Плащ и плечи
  c.strokeStyle = '#14110f';
  c.lineWidth = 1.4;
  c.fillStyle = isFemale ? '#0f766e' : bannerColor;
  c.beginPath();
  c.moveTo(-15, 16); c.quadraticCurveTo(-13, 4, 0, 4); c.quadraticCurveTo(13, 4, 15, 16);
  c.closePath(); c.fill(); c.stroke();

  if (isFemale) {
    // Нагрудник воительницы и золотые косы
    c.fillStyle = '#15803d';
    c.beginPath();
    c.moveTo(-10, 17); c.lineTo(-8, 5); c.lineTo(8, 5); c.lineTo(10, 17); c.closePath();
    c.fill(); c.stroke();
    c.fillStyle = '#facc15';
    c.beginPath();
    c.moveTo(-8, -8); c.quadraticCurveTo(-13, 2, -9, 13); c.lineTo(-5, 12); c.closePath(); c.fill(); c.stroke();
    c.beginPath();
    c.moveTo(8, -8); c.quadraticCurveTo(13, 2, 9, 13); c.lineTo(5, 12); c.closePath(); c.fill(); c.stroke();
    // Лицо и венец
    c.fillStyle = '#f4c7a1';
    c.beginPath(); c.arc(0, -2.5, 7, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = '#facc15';
    c.beginPath(); c.arc(0, -6, 7.6, Math.PI, 0); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#e2e8f0';
    c.fillRect(-7, -7, 14, 2.2);
    c.fillStyle = '#38bdf8';
    c.beginPath(); c.arc(0, -6, 1.8, 0, Math.PI * 2); c.fill();
  } else {
    // Нагрудник рыцаря
    c.fillStyle = '#94a3b8';
    c.beginPath();
    c.moveTo(-10, 17); c.lineTo(-9, 5); c.lineTo(9, 5); c.lineTo(10, 17); c.closePath();
    c.fill(); c.stroke();
    c.fillStyle = '#facc15';
    c.fillRect(-3, 7, 6, 3);

    // Лицо и борода
    c.fillStyle = '#eab68c';
    c.beginPath(); c.arc(0, -3, 7.5, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = '#5c3a1f';
    c.beginPath(); c.arc(0, -1, 7.2, 0.15, Math.PI - 0.15); c.fill();

    // Шлем-корона с плюмажем
    c.fillStyle = '#cbd5e1';
    c.beginPath(); c.arc(0, -6, 8, Math.PI, 0); c.lineTo(8, -4); c.lineTo(-8, -4); c.closePath();
    c.fill(); c.stroke();
    c.fillStyle = '#facc15';
    c.fillRect(-8, -6, 16, 2.2);
    c.fillStyle = bannerColor;
    c.beginPath(); c.moveTo(-2, -14); c.quadraticCurveTo(0, -21, 5, -15); c.lineTo(2, -12); c.closePath(); c.fill(); c.stroke();
  }

  c.restore();
}

/**
 * Панорама города на Canvas для TOWN_SCREEN: рисует природу и все построенные здания.
 * Возвращает список прямоугольников построек в CSS-пикселях для тапа.
 * @param {CanvasRenderingContext2D} c
 * @param {number} w
 * @param {number} h
 * @param {Record<string, boolean>} buildings
 * @param {string} [flagColor]
 * @param {string} [faction]
 * @returns {Array<{id:string, x:number, y:number, w:number, h:number}>}
 */
export function drawTownPanorama(c, w, h, buildings = {}, flagColor = '#d9483b', faction = 'castle') {
  /** @type {Array<{id:string, x:number, y:number, w:number, h:number}>} */
  const hitboxes = [];
  const isTower = faction && faction !== 'castle';
  const isDuskhold = faction === 'duskhold';
  const roofMain = isDuskhold ? '#7e22ce' : isTower ? '#1d4ed8' : '#8f2d2d';
  const wallLight = isDuskhold ? '#e9d5ff' : isTower ? '#dbeafe' : '#dcd0b8';
  const wallStone = isDuskhold ? '#a78bba' : isTower ? '#cbd5e1' : '#c8bca6';
  c.save();

  // Небо (закат для замка / северное сияние и луна для башни)
  const sky = c.createLinearGradient(0, 0, 0, h * 0.65);
  if (isTower) {
    sky.addColorStop(0, '#0f172a');
    sky.addColorStop(0.55, '#1e3a5f');
    sky.addColorStop(1, '#38bdf8');
  } else {
    sky.addColorStop(0, '#1e293b');
    sky.addColorStop(0.55, '#5b4b5c');
    sky.addColorStop(1, '#c2855c');
  }
  c.fillStyle = sky;
  c.fillRect(0, 0, w, h);

  // Светило
  if (isTower) {
    c.fillStyle = 'rgba(186, 230, 253, 0.25)';
    c.beginPath(); c.arc(w * 0.78, h * 0.26, h * 0.16, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#e0f2fe';
    c.beginPath(); c.arc(w * 0.78, h * 0.26, h * 0.08, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#162d4c';
    c.beginPath(); c.arc(w * 0.78 + h * 0.035, h * 0.24, h * 0.07, 0, Math.PI * 2); c.fill();
  } else {
    c.fillStyle = 'rgba(253, 224, 71, 0.25)';
    c.beginPath(); c.arc(w * 0.22, h * 0.32, h * 0.17, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(254, 240, 138, 0.75)';
    c.beginPath(); c.arc(w * 0.22, h * 0.32, h * 0.08, 0, Math.PI * 2); c.fill();
  }

  // Дальние горы и холмы
  c.fillStyle = isTower ? '#334155' : '#2d3748';
  c.beginPath();
  c.moveTo(0, h * 0.56);
  c.lineTo(w * 0.14, h * 0.35);
  c.lineTo(w * 0.32, h * 0.52);
  c.lineTo(w * 0.54, h * 0.28);
  c.lineTo(w * 0.74, h * 0.46);
  c.lineTo(w * 0.9, h * 0.24);
  c.lineTo(w, h * 0.42);
  c.lineTo(w, h * 0.65);
  c.lineTo(0, h * 0.65);
  c.closePath();
  c.fill();

  // Земля и холм города
  const ground = c.createLinearGradient(0, h * 0.54, 0, h);
  if (isTower) {
    ground.addColorStop(0, '#335c67');
    ground.addColorStop(1, '#1e3a4c');
  } else {
    ground.addColorStop(0, '#3f622c');
    ground.addColorStop(1, '#283d1c');
  }
  c.fillStyle = ground;
  c.fillRect(0, h * 0.55, w, h * 0.45);

  // Здания и передний план масштабируются централизованным коэффициентом townPanorama относительно опорного горизонта.
  const panoScale = getScale('townPanorama');
  const baseH = panoScale > 1 ? h / panoScale : h;
  const panoCx = w * 0.5;
  const panoCy = h * 0.68;
  const baseCy = baseH * 0.68;
  const clampX = (frac, halfW = 26) => {
    const d = w * frac - panoCx;
    const maxD = Math.max(0, (w * 0.5 - 4) / panoScale - halfW);
    return panoCx + Math.sign(d) * Math.min(Math.abs(d), maxD);
  };
  c.save();
  c.translate(panoCx, panoCy);
  c.scale(panoScale, panoScale);
  c.translate(-panoCx, -baseCy);

  // Дорога к городу и пруд спереди слева
  const pondCx = clampX(0.16, w * 0.14);
  c.fillStyle = isTower ? '#0284c7' : '#24486e';
  c.beginPath(); c.ellipse(pondCx, baseH * 0.87, w * 0.15, baseH * 0.09, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = isTower ? '#94a3b8' : '#b99b6a';
  c.beginPath();
  c.moveTo(w * 0.44, baseH * 0.76);
  c.lineTo(w * 0.56, baseH * 0.76);
  c.lineTo(w * 0.64, baseH);
  c.lineTo(w * 0.38, baseH);
  c.closePath();
  c.fill();

  c.strokeStyle = '#14110f';
  c.lineWidth = 1.5;
  c.lineJoin = 'round';

  const reg = (id, x, y, bw, bh) => {
    hitboxes.push({
      id,
      x: panoCx + (x - panoCx) * panoScale,
      y: panoCy + (y - baseCy) * panoScale,
      w: bw * panoScale,
      h: bh * panoScale
    });
  };

  // 1. Гнездовье грифонов (высокая скала справа на дальнем плане)
  if (buildings.dwelling_griffin) {
    const gx = clampX(0.82, 28), gy = baseH * 0.44;
    c.fillStyle = isTower ? '#64748b' : '#6b635b';
    c.beginPath();
    c.moveTo(gx - 28, gy + 36); c.lineTo(gx - 18, gy - 26); c.lineTo(gx + 16, gy - 28); c.lineTo(gx + 28, gy + 36);
    c.closePath(); c.fill(); c.stroke();
    c.fillStyle = isTower ? '#0284c7' : '#a16207';
    c.beginPath(); c.ellipse(gx, gy - 27, 17, 6, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    drawUnitSprite(c, 'griffin', gx, gy - 36, 26, -1, { side: 'attacker', context: 'panorama' });
    reg('dwelling_griffin', gx - 28, gy - 46, 56, 82);
  }

  // 2. Стрельбище (слева за стеной)
  if (buildings.dwelling_archer) {
    const ax = clampX(0.15, 34), ay = baseH * 0.62;
    c.fillStyle = isTower ? '#cbd5e1' : '#7c4d27';
    c.fillRect(ax - 20, ay - 18, 40, 26); c.strokeRect(ax - 20, ay - 18, 40, 26);
    c.fillStyle = isTower ? '#0284c7' : '#15803d';
    c.beginPath(); c.moveTo(ax - 24, ay - 18); c.lineTo(ax, ay - 36); c.lineTo(ax + 24, ay - 18); c.closePath(); c.fill(); c.stroke();
    // Мишень
    c.fillStyle = '#f8fafc'; c.beginPath(); c.arc(ax + 26, ay + 2, 7, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = isTower ? '#2563eb' : '#dc2626'; c.beginPath(); c.arc(ax + 26, ay + 2, 3.5, 0, Math.PI * 2); c.fill();
    reg('dwelling_archer', ax - 24, ay - 36, 58, 46);
  }

  // 3. Ратуша / Магистрат / Капитолий (главное административное здание в центре)
  const hallTier = buildings.capitol ? 4 : buildings.city_hall ? 3 : buildings.town_hall ? 2 : 1;
  const hallId = hallTier === 4 ? 'capitol' : hallTier === 3 ? 'city_hall' : hallTier === 2 ? 'town_hall' : 'village_hall';
  const hx = panoCx, hy = baseH * 0.58;
  const hw = 44 + hallTier * 10;
  const hh = 24 + hallTier * 7;
  c.fillStyle = hallTier >= 2 || isTower ? wallLight : '#9c6b43';
  c.fillRect(hx - hw / 2, hy - hh, hw, hh);
  c.strokeRect(hx - hw / 2, hy - hh, hw, hh);
  c.fillStyle = isDuskhold
    ? (hallTier === 4 ? '#f59e0b' : '#7e22ce')
    : isTower
      ? (hallTier === 4 ? '#f59e0b' : '#2563eb')
    : (hallTier === 4 ? '#d97706' : hallTier === 3 ? '#1e40af' : '#8f2d2d');
  c.beginPath();
  c.moveTo(hx - hw / 2 - 6, hy - hh);
  c.lineTo(hx, hy - hh - (14 + hallTier * 4 + (isTower ? 8 : 0)));
  c.lineTo(hx + hw / 2 + 6, hy - hh);
  c.closePath(); c.fill(); c.stroke();
  if (hallTier === 4) {
    c.fillStyle = '#facc15';
    c.beginPath(); c.arc(hx, hy - hh - 20, 8, 0, Math.PI * 2); c.fill(); c.stroke();
  } else if (hallTier >= 2 || isTower) {
    c.fillStyle = isTower ? '#bae6fd' : '#fef3c7';
    c.beginPath(); c.arc(hx, hy - hh + 10, 5, 0, Math.PI * 2); c.fill(); c.stroke();
  }
  reg(hallId, hx - hw / 2 - 6, hy - hh - 28, hw + 12, hh + 28);

  // 4. Оружейная палата (справа в глубине)
  if (buildings.dwelling_swordsman) {
    const sx = clampX(0.72, 26), sy = baseH * 0.62;
    c.fillStyle = isTower ? '#cbd5e1' : '#94a3b8';
    c.fillRect(sx - 24, sy - 24, 48, 30); c.strokeRect(sx - 24, sy - 24, 48, 30);
    c.fillStyle = isTower ? '#1d4ed8' : '#1e3a8a';
    c.beginPath(); c.moveTo(sx - 26, sy - 24); c.lineTo(sx - 12, sy - 42); c.lineTo(sx, sy - 24); c.closePath(); c.fill(); c.stroke();
    c.beginPath(); c.moveTo(sx, sy - 24); c.lineTo(sx + 12, sy - 42); c.lineTo(sx + 26, sy - 24); c.closePath(); c.fill(); c.stroke();
    reg('dwelling_swordsman', sx - 26, sy - 42, 52, 48);
  }

  // 5. Частокол / Цитадель (стена и башни перед ратушей)
  if (buildings.fort || buildings.citadel) {
    const wy = baseH * 0.72;
    const isCitadel = !!buildings.citadel;
    const wallLeft = clampX(0.28, 13);
    const wallRight = clampX(0.72, 13);
    c.fillStyle = isTower ? '#cbd5e1' : (isCitadel ? '#b8ad99' : '#7c4d27');
    c.fillRect(wallLeft, wy - 14, wallRight - wallLeft, 18);
    c.strokeRect(wallLeft, wy - 14, wallRight - wallLeft, 18);
    for (const tx of [wallLeft, wallRight]) {
      c.fillStyle = isTower ? '#e2e8f0' : (isCitadel ? '#cfc2aa' : '#8b5a2b');
      c.fillRect(tx - 11, wy - (isCitadel ? 32 : 24), 22, isCitadel ? 36 : 28);
      c.strokeRect(tx - 11, wy - (isCitadel ? 32 : 24), 22, isCitadel ? 36 : 28);
      c.fillStyle = roofMain;
      c.beginPath();
      c.moveTo(tx - 13, wy - (isCitadel ? 32 : 24));
      c.lineTo(tx, wy - (isCitadel ? 46 : 36));
      c.lineTo(tx + 13, wy - (isCitadel ? 32 : 24));
      c.closePath(); c.fill(); c.stroke();
    }
    // Ворота
    c.fillStyle = '#291a0f';
    c.beginPath(); c.arc(panoCx, wy - 2, 10, Math.PI, 0); c.lineTo(panoCx + 10, wy + 4); c.lineTo(panoCx - 10, wy + 4); c.closePath();
    c.fill(); c.stroke();
    reg(isCitadel ? 'citadel' : 'fort', wallLeft - 13, wy - 44, (wallRight - wallLeft) + 26, 48);
  }

  // 6. Казарма копейщиков (передний план слева)
  if (buildings.dwelling_spearman) {
    const kx = clampX(0.34, 25), ky = baseH * 0.82;
    c.fillStyle = wallStone;
    c.fillRect(kx - 22, ky - 18, 44, 22); c.strokeRect(kx - 22, ky - 18, 44, 22);
    c.fillStyle = isTower ? '#1e40af' : '#991b1b';
    c.beginPath(); c.moveTo(kx - 25, ky - 18); c.lineTo(kx, ky - 32); c.lineTo(kx + 25, ky - 18); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = flagColor;
    c.fillRect(kx - 2, ky - 42, 10, 6);
    reg('dwelling_spearman', kx - 25, ky - 42, 50, 46);
  }

  // 7. Трактир (передний план справа от ворот)
  if (buildings.tavern) {
    const tx = clampX(0.67, 21), ty = baseH * 0.83;
    c.fillStyle = '#8b5a2b';
    c.fillRect(tx - 18, ty - 16, 36, 20); c.strokeRect(tx - 18, ty - 16, 36, 20);
    c.fillStyle = '#4d3319';
    c.beginPath(); c.moveTo(tx - 21, ty - 16); c.lineTo(tx, ty - 29); c.lineTo(tx + 21, ty - 16); c.closePath(); c.fill(); c.stroke();
    // Тёплые светящиеся окна
    c.fillStyle = '#facc15';
    c.fillRect(tx - 11, ty - 10, 6, 6);
    c.fillRect(tx + 5, ty - 10, 6, 6);
    reg('tavern', tx - 21, ty - 29, 42, 33);
  }

  // 8. Рынок (торговые шатры справа)
  if (buildings.marketplace) {
    const mx = clampX(0.85, 21), my = baseH * 0.84;
    for (const ox of [-11, 11]) {
      c.fillStyle = '#e8dcc0';
      c.fillRect(mx + ox - 8, my - 10, 16, 12); c.strokeRect(mx + ox - 8, my - 10, 16, 12);
      c.fillStyle = ox < 0 ? '#dc2626' : '#2563eb';
      c.beginPath(); c.moveTo(mx + ox - 10, my - 10); c.lineTo(mx + ox, my - 21); c.lineTo(mx + ox + 10, my - 10); c.closePath();
      c.fill(); c.stroke();
    }
    reg('marketplace', mx - 21, my - 21, 42, 25);
  }

  c.restore();
  c.restore();
  return hitboxes;
}

/**
 * Иконки 4 первичных навыков героя в стиле HoMM 3 (атака, защита, сила магии, знания).
 * @param {CanvasRenderingContext2D} c
 * @param {'attack'|'defense'|'power'|'knowledge'} skill
 * @param {number} size
 */
export function drawPrimarySkillIcon(c, skill, size = 28) {
  if (drawAsset(c, 'skill.' + skill, size / 2, size / 2, size)) return;
  const s = size / 28;
  c.save();
  c.translate(size / 2, size / 2);
  c.scale(s, s);
  c.lineJoin = 'round';
  c.lineCap = 'round';

  // Подложка-медальон
  const bgColors = {
    attack: '#7f1d1d',
    defense: '#1e3a8a',
    power: '#581c87',
    knowledge: '#14532d'
  };
  c.fillStyle = bgColors[skill] ?? '#2a2420';
  c.strokeStyle = '#c8a45a';
  c.lineWidth = 1.6;
  roundRectPath(c, -12, -12, 24, 24, 5);
  c.fill();
  c.stroke();

  if (skill === 'attack') {
    // Скрещённые мечи / клинок
    c.strokeStyle = '#e2e8f0';
    c.lineWidth = 2.4;
    c.beginPath(); c.moveTo(-7, 7); c.lineTo(7, -7); c.stroke();
    c.strokeStyle = '#facc15';
    c.lineWidth = 2;
    c.beginPath(); c.moveTo(-7, 3); c.lineTo(-3, 7); c.stroke();
    c.fillStyle = '#facc15';
    c.beginPath(); c.arc(-7.5, 7.5, 1.8, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#94a3b8';
    c.lineWidth = 1.8;
    c.beginPath(); c.moveTo(7, 7); c.lineTo(-4, -4); c.stroke();
  } else if (skill === 'defense') {
    // Щит с золотой каймой
    c.fillStyle = '#94a3b8';
    c.strokeStyle = '#facc15';
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(-7, -7); c.lineTo(7, -7); c.lineTo(7, 1);
    c.quadraticCurveTo(0, 9, -7, 1);
    c.closePath();
    c.fill(); c.stroke();
    c.fillStyle = '#1e3a8a';
    c.fillRect(-1.5, -5, 3, 9);
    c.fillRect(-4.5, -2.5, 9, 2.5);
  } else if (skill === 'power') {
    // Магическая сфера и разряд молнии
    c.fillStyle = '#c084fc';
    c.strokeStyle = '#fef08a';
    c.lineWidth = 1.4;
    c.beginPath(); c.arc(0, 1, 6, 0, Math.PI * 2); c.fill(); c.stroke();
    c.strokeStyle = '#fef08a';
    c.lineWidth = 2;
    c.beginPath(); c.moveTo(2, -9); c.lineTo(-3, 0); c.lineTo(2, 0); c.lineTo(-2, 8); c.stroke();
  } else {
    // Раскрытая книга знаний
    c.fillStyle = '#fef3c7';
    c.strokeStyle = '#14110f';
    c.lineWidth = 1.3;
    c.beginPath(); c.moveTo(0, -5); c.lineTo(-8, -7); c.lineTo(-8, 6); c.lineTo(0, 8); c.closePath(); c.fill(); c.stroke();
    c.beginPath(); c.moveTo(0, -5); c.lineTo(8, -7); c.lineTo(8, 6); c.lineTo(0, 8); c.closePath(); c.fill(); c.stroke();
    c.strokeStyle = '#92400e';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(-6, -2); c.lineTo(-2, -1);
    c.moveTo(-6, 2); c.lineTo(-2, 3);
    c.moveTo(2, -1); c.lineTo(6, -2);
    c.moveTo(2, 3); c.lineTo(6, 2);
    c.stroke();
  }

  c.restore();
}

