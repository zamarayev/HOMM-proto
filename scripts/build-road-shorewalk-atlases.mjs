// @ts-check
// Детерминированный сборщик PNG32 RGBA атласов roads.png и shorewalks.png
// из сгенерированных исходников HOMM-стиля (Package 3.3C7).
// Использует ImageMagick `convert` только для декодирования JPG в сырой RGBA
// и встроенный Node.js zlib для записи валидного PNG32 RGBA без внешних пакетов.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SRC_DIR = path.join(ROOT, 'src', 'assets', 'images');
const OUT_DIR = path.join(ROOT, 'public', 'assets', 'atlas');

const TILE = 128;
const ROAD_BAND = 62;       // 62/128 = 0.484 T (с мягкой рваной кромкой ~0.55 T)
const SW_BAND = 58;         // 58/128 = 0.453 T (чёткая ширина дощатого настила)

const SOURCES = {
  roadStraight: 'road_straight_tile_1797760383935.jpg',
  roadCross: 'road_crossroads_tile_1797760382742.jpg',
  roadCorner: 'road_corner_tile_1797760386207.jpg',
  swStraight: 'shorewalk_straight_tile_1797760385888.jpg',
  swHub: 'shorewalk_hub_tile_1797760386286.jpg',
  swCorner: 'shorewalk_corner_tile_1797760386842.jpg'
};

/** @param {string} filename */
function loadRgba(filename) {
  const full = path.join(SRC_DIR, filename);
  const data = execFileSync('convert', [full, '-depth', '8', 'rgba:-'], {
    maxBuffer: 16 * 1024 * 1024
  });
  return { w: 1024, h: 1024, data: new Uint8Array(data) };
}

/** @param {number} w @param {number} h */
function makeImg(w, h) {
  return { w, h, data: new Uint8Array(w * h * 4) };
}

/** @param {number} v */
const clampByte = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

/**
 * Мягкое удаление chroma-key мадженты (#FF00FF) с деспиллом краевого ореола.
 * @param {{ w: number, h: number, data: Uint8Array }} img
 * @param {boolean} fillDarkCracks Если true — заменяет мелкие внутренние щели (между досками) тёмным деревом
 */
function keyMagenta(img, fillDarkCracks = false) {
  const { w, h, data } = img;
  const total = w * h;
  const isBg = new Uint8Array(total);
  for (let p = 0; p < total; p++) {
    const i = p * 4;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const m = Math.min(r, b) - g; // высокий у мадженты, отрицательный/низкий у дерева и земли
    if (m > 110 && r > 140 && b > 140) {
      data[i + 3] = 0;
      isBg[p] = 1;
    } else if (m > 38 && r > 90 && b > 90) {
      const a = 1 - Math.min(1, (m - 38) / 72);
      // Despill: подавляем избыток пурпура до уровня естественного тёмного края
      const cap = Math.min(255, g + 28);
      data[i] = clampByte(Math.min(r, cap + (r - cap) * 0.25));
      data[i + 2] = clampByte(Math.min(b, cap + (b - cap) * 0.15));
      data[i + 3] = clampByte(a * 255);
      if (a < 0.35) isBg[p] = 1;
    } else {
      // Лёгкий деспилл на пограничных пикселях от JPEG-компрессии
      if (m > 18 && b > r * 0.72) {
        data[i + 2] = clampByte(Math.min(b, Math.max(g + 12, r * 0.72)));
      }
      data[i + 3] = 255;
    }
  }

  // Flood-fill снаружи (от 4 краёв), чтобы отличить внешний фон от узких зазоров между досками
  if (fillDarkCracks) {
    const ext = new Uint8Array(total);
    const q = new Int32Array(total);
    let head = 0, tail = 0;
    const push = (idx) => {
      if (isBg[idx] && !ext[idx]) {
        ext[idx] = 1;
        q[tail++] = idx;
      }
    };
    for (let x = 0; x < w; x++) {
      push(x);
      push((h - 1) * w + x);
    }
    for (let y = 0; y < h; y++) {
      push(y * w);
      push(y * w + (w - 1));
    }
    while (head < tail) {
      const cur = q[head++];
      const x = cur % w, y = (cur / w) | 0;
      if (x > 0) push(cur - 1);
      if (x + 1 < w) push(cur + 1);
      if (y > 0) push(cur - w);
      if (y + 1 < h) push(cur + w);
    }
    // Внутренние дыры (isBg && !ext) заполняем тёмной тенью под настилом
    for (let p = 0; p < total; p++) {
      if (isBg[p] && !ext[p]) {
        const i = p * 4;
        data[i] = 36;
        data[i + 1] = 28;
        data[i + 2] = 20;
        data[i + 3] = 255;
      }
    }
  }
}

/**
 * Убирает остаточные тёмно-маджентовые края в 1-2 px, оставшиеся от сжатия JPEG.
 * @param {{ w: number, h: number, data: Uint8Array }} img
 */
function cleanAlphaEdges(img) {
  const { w, h, data } = img;
  const nearTransparent = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (data[p * 4 + 3] < 24) {
        data[p * 4] = 0; data[p * 4 + 1] = 0; data[p * 4 + 2] = 0; data[p * 4 + 3] = 0;
        nearTransparent[p] = 1;
      }
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const i = p * 4;
      if (data[i + 3] === 0) continue;
      let touchesBg = false;
      for (let ky = -2; ky <= 2 && !touchesBg; ky++) {
        const ny = y + ky;
        if (ny < 0 || ny >= h) continue;
        for (let kx = -2; kx <= 2; kx++) {
          const nx = x + kx;
          if (nx < 0 || nx >= w) continue;
          if (nearTransparent[ny * w + nx]) { touchesBg = true; break; }
        }
      }
      if (touchesBg || data[i + 3] < 245) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const m = Math.min(r, b) - g;
        if (m > 4) {
          // Сдвигаем пурпурный ореол в естественный тёмно-земляной/древесный край
          const neutral = g * 0.92;
          data[i] = clampByte(Math.min(r, Math.max(g * 1.15, neutral + (r - g) * 0.25)));
          data[i + 2] = clampByte(Math.min(b, neutral + Math.max(0, b - g) * 0.12));
        }
      }
    }
  }
}

/**
 * Вычисляет средний RGB непрозрачных пикселей внутри области (для точного согласования тона).
 */
function meanRgb(img, x0, y0, x1, y1) {
  let sr = 0, sg = 0, sb = 0, n = 0;
  for (let y = Math.max(0, y0); y < Math.min(img.h, y1); y++) {
    for (let x = Math.max(0, x0); x < Math.min(img.w, x1); x++) {
      const i = (y * img.w + x) * 4;
      if (img.data[i + 3] > 230) {
        sr += img.data[i]; sg += img.data[i + 1]; sb += img.data[i + 2]; n++;
      }
    }
  }
  return n > 0 ? [sr / n, sg / n, sb / n] : [128, 128, 128];
}

function tintToward(img, srcMean, dstMean, strength = 0.72) {
  const kr = 1 + (dstMean[0] / Math.max(1, srcMean[0]) - 1) * strength;
  const kg = 1 + (dstMean[1] / Math.max(1, srcMean[1]) - 1) * strength;
  const kb = 1 + (dstMean[2] / Math.max(1, srcMean[2]) - 1) * strength;
  for (let i = 0; i < img.w * img.h * 4; i += 4) {
    if (img.data[i + 3] === 0) continue;
    img.data[i] = clampByte(img.data[i] * kr);
    img.data[i + 1] = clampByte(img.data[i + 1] * kg);
    img.data[i + 2] = clampByte(img.data[i + 2] * kb);
  }
}

/**
 * Билинейная выборка RGBA (премультиплицированная альфа для отсутствия тёмных/цветных швов).
 */
function sampleBilinear(img, fx, fy) {
  if (fx < 0 || fy < 0 || fx > img.w - 1 || fy > img.h - 1) return [0, 0, 0, 0];
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const x1 = Math.min(img.w - 1, x0 + 1), y1 = Math.min(img.h - 1, y0 + 1);
  const tx = fx - x0, ty = fy - y0;
  const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty, w11 = tx * ty;
  const i00 = (y0 * img.w + x0) * 4, i10 = (y0 * img.w + x1) * 4;
  const i01 = (y1 * img.w + x0) * 4, i11 = (y1 * img.w + x1) * 4;
  const d = img.data;
  const a00 = d[i00 + 3], a10 = d[i10 + 3], a01 = d[i01 + 3], a11 = d[i11 + 3];
  const a = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11;
  if (a < 0.5) return [0, 0, 0, 0];
  const r = (d[i00] * a00 * w00 + d[i10] * a10 * w10 + d[i01] * a01 * w01 + d[i11] * a11 * w11) / a;
  const g = (d[i00 + 1] * a00 * w00 + d[i10 + 1] * a10 * w10 + d[i01 + 1] * a01 * w01 + d[i11 + 1] * a11 * w11) / a;
  const b = (d[i00 + 2] * a00 * w00 + d[i10 + 2] * a10 * w10 + d[i01 + 2] * a01 * w01 + d[i11 + 2] * a11 * w11) / a;
  return [r, g, b, a];
}

function cropResize(src, sx, sy, sw, sh, dw, dh) {
  const out = makeImg(dw, dh);
  for (let y = 0; y < dh; y++) {
    const fy = sy + ((y + 0.5) / dh) * sh - 0.5;
    for (let x = 0; x < dw; x++) {
      const fx = sx + ((x + 0.5) / dw) * sw - 0.5;
      const [r, g, b, a] = sampleBilinear(src, fx, fy);
      const i = (y * dw + x) * 4;
      out.data[i] = clampByte(r);
      out.data[i + 1] = clampByte(g);
      out.data[i + 2] = clampByte(b);
      out.data[i + 3] = clampByte(a);
    }
  }
  return out;
}

/** Alpha-over композитинг (src поверх dst). */
function blitOver(dst, src, dx = 0, dy = 0, opacity = 1) {
  for (let y = 0; y < src.h; y++) {
    const ty = y + dy;
    if (ty < 0 || ty >= dst.h) continue;
    for (let x = 0; x < src.w; x++) {
      const tx = x + dx;
      if (tx < 0 || tx >= dst.w) continue;
      const si = (y * src.w + x) * 4;
      const sa = (src.data[si + 3] / 255) * opacity;
      if (sa <= 0) continue;
      const di = (ty * dst.w + tx) * 4;
      const da = dst.data[di + 3] / 255;
      const outA = sa + da * (1 - sa);
      if (outA <= 0) continue;
      dst.data[di] = clampByte((src.data[si] * sa + dst.data[di] * da * (1 - sa)) / outA);
      dst.data[di + 1] = clampByte((src.data[si + 1] * sa + dst.data[di + 1] * da * (1 - sa)) / outA);
      dst.data[di + 2] = clampByte((src.data[si + 2] * sa + dst.data[di + 2] * da * (1 - sa)) / outA);
      dst.data[di + 3] = clampByte(outA * 255);
    }
  }
}

/**
 * Поворот изображения на угол 90°*k (0..3) относительно центра.
 */
function rotate90(src, k) {
  const out = makeImg(src.w, src.h);
  const steps = ((k % 4) + 4) % 4;
  for (let y = 0; y < src.h; y++) {
    for (let x = 0; x < src.w; x++) {
      let tx = x, ty = y;
      if (steps === 1) { tx = src.h - 1 - y; ty = x; }
      else if (steps === 2) { tx = src.w - 1 - x; ty = src.h - 1 - y; }
      else if (steps === 3) { tx = y; ty = src.w - 1 - x; }
      const si = (y * src.w + x) * 4;
      const di = (ty * out.w + tx) * 4;
      out.data[di] = src.data[si];
      out.data[di + 1] = src.data[si + 1];
      out.data[di + 2] = src.data[si + 2];
      out.data[di + 3] = src.data[si + 3];
    }
  }
  return out;
}

/**
 * Делает горизонтальный тайл бесшовным по оси X (плавный кросс-фейд 14 px по левому/правому краю).
 */
function makeSeamlessX(tile, blend = 16) {
  const out = makeImg(tile.w, tile.h);
  out.data.set(tile.data);
  const half = blend;
  for (let y = 0; y < tile.h; y++) {
    for (let dx = 0; dx < half; dx++) {
      const t = dx / half; // 0 на самой границе -> 1 внутри
      const lx = dx;
      const rx = tile.w - 1 - dx;
      const li = (y * tile.w + lx) * 4;
      const ri = (y * tile.w + rx) * 4;
      const la = tile.data[li + 3] / 255;
      const ra = tile.data[ri + 3] / 255;
      // Средний край с плавным переходом к оригиналу
      const ma = (la + ra) * 0.5;
      const mr = ma > 0 ? (tile.data[li] * la + tile.data[ri] * ra) / (la + ra) : 0;
      const mg = ma > 0 ? (tile.data[li + 1] * la + tile.data[ri + 1] * ra) / (la + ra) : 0;
      const mb = ma > 0 ? (tile.data[li + 2] * la + tile.data[ri + 2] * ra) / (la + ra) : 0;
      const mix = (orig, mid, wOrig) => clampByte(orig * wOrig + mid * (1 - wOrig));
      const wO = 0.5 + 0.5 * t;
      out.data[li] = mix(tile.data[li], mr, wO);
      out.data[li + 1] = mix(tile.data[li + 1], mg, wO);
      out.data[li + 2] = mix(tile.data[li + 2], mb, wO);
      out.data[li + 3] = clampByte(la * wO * 255 + ma * (1 - wO) * 255);
      out.data[ri] = mix(tile.data[ri], mr, wO);
      out.data[ri + 1] = mix(tile.data[ri + 1], mg, wO);
      out.data[ri + 2] = mix(tile.data[ri + 2], mb, wO);
      out.data[ri + 3] = clampByte(ra * wO * 255 + ma * (1 - wO) * 255);
    }
  }
  return out;
}

/**
 * Добавляет мягкую направленную тень (снизу-справа) под непрозрачными пикселями тайла.
 */
function addDropShadow(tile, ox, oy, alpha = 0.36, blurR = 2) {
  const { w, h, data } = tile;
  const sh = makeImg(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0, cnt = 0;
      for (let ky = -blurR; ky <= blurR; ky++) {
        for (let kx = -blurR; kx <= blurR; kx++) {
          const sx = x - ox + kx, sy = y - oy + ky;
          cnt++;
          if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
            sum += data[(sy * w + sx) * 4 + 3];
          }
        }
      }
      const sa = (sum / (cnt * 255)) * alpha;
      const i = (y * w + x) * 4;
      sh.data[i] = 18;
      sh.data[i + 1] = 12;
      sh.data[i + 2] = 6;
      sh.data[i + 3] = clampByte(sa * 255);
    }
  }
  blitOver(sh, tile, 0, 0, 1);
  return sh;
}

/**
 * Кодирует RGBA буфер в валидный PNG32 RGBA (без внешних библиотек).
 */
function encodePng(w, h, rgba) {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, payload) => {
    const typeBuf = Buffer.from(type, 'ascii');
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(payload.length, 0);
    const body = Buffer.concat([typeBuf, payload]);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(body), 0);
    return Buffer.concat([lenBuf, body, crcBuf]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    const off = y * (1 + w * 4);
    raw[off] = 0; // filter None
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, off + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

function packAtlas(frames, outPng, outJson) {
  const width = frames.length * TILE;
  const height = TILE;
  const atlas = makeImg(width, height);
  const metaFrames = [];
  for (let i = 0; i < frames.length; i++) {
    const { id, img } = frames[i];
    blitOver(atlas, img, i * TILE, 0, 1);
    metaFrames.push({ id, x: i * TILE, y: 0, width: TILE, height: TILE });
  }
  fs.writeFileSync(outPng, encodePng(width, height, atlas.data));
  fs.writeFileSync(outJson, JSON.stringify({
    width,
    height,
    tileWidth: TILE,
    tileHeight: TILE,
    frameCount: metaFrames.length,
    frames: metaFrames
  }, null, 2) + '\n');
  return { width, height, count: metaFrames.length };
}

/**
 * Гладкий 2-октавный детерминированный шум [0..1) для органичной (не «пушистой») кромки земли.
 */
function hash2(ix, iy) {
  const s = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}
function smoothNoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function edgeNoise(x, y) {
  return smoothNoise(x * 0.16, y * 0.16) * 0.68 + smoothNoise(x * 0.36, y * 0.36) * 0.32;
}

// ---------- 1. Загрузка и chroma-key всех 6 исходников ----------
const roadStraightSrc = loadRgba(SOURCES.roadStraight);
keyMagenta(roadStraightSrc, false);
cleanAlphaEdges(roadStraightSrc);

const roadCrossSrc = loadRgba(SOURCES.roadCross);
keyMagenta(roadCrossSrc, false);
cleanAlphaEdges(roadCrossSrc);

const roadCornerSrc = loadRgba(SOURCES.roadCorner);
keyMagenta(roadCornerSrc, false);
cleanAlphaEdges(roadCornerSrc);

const swStraightSrc = loadRgba(SOURCES.swStraight);
keyMagenta(swStraightSrc, true);
cleanAlphaEdges(swStraightSrc);

const swHubSrc = loadRgba(SOURCES.swHub);
keyMagenta(swHubSrc, true);
cleanAlphaEdges(swHubSrc);

const swCornerSrc = loadRgba(SOURCES.swCorner);
keyMagenta(swCornerSrc, true);
cleanAlphaEdges(swCornerSrc);

// Согласуем тон dirt road между straight, crossroads и corner
const targetDirtMean = meanRgb(roadStraightSrc, 120, 320, 904, 704);
tintToward(roadCrossSrc, meanRgb(roadCrossSrc, 420, 420, 604, 604), targetDirtMean, 0.85);
tintToward(roadCornerSrc, meanRgb(roadCornerSrc, 100, 100, 450, 400), targetDirtMean, 0.85);

// Согласуем тон shorewalk между straight, hub и corner
const targetWoodMean = meanRgb(swStraightSrc, 160, 260, 940, 760);
tintToward(swHubSrc, meanRgb(swHubSrc, 200, 200, 824, 824), targetWoodMean, 0.72);
tintToward(swCornerSrc, meanRgb(swCornerSrc, 160, 140, 500, 400), targetWoodMean, 0.65);

// ---------- 2. Построение ROADS атласа (8 кадров × 128×128) ----------
// 2.1. road.straight_mid: берём всю полосу [0..1024] × [246..778] и укладываем ровно в y=[31..97] (высота ~66 px с рваным краем)
const roadStraightBand = makeImg(TILE, TILE);
const rsCoreH = 68; // включает рваную кромку; твёрдое ядро ~60..62 px
const rsResized = cropResize(roadStraightSrc, 0, 240, 1024, 544, TILE, rsCoreH);
blitOver(roadStraightBand, rsResized, 0, Math.round((TILE - rsCoreH) * 0.5), 1);
const roadStraightMid = makeSeamlessX(roadStraightBand, 14);

// 2.2. road.diagonal: сдвинутая по фазе и зеркаленная по Y текстура той же ширины (исключает однообразие при повороте ±45°)
const roadDiagRaw = makeImg(TILE, TILE);
for (let y = 0; y < TILE; y++) {
  for (let x = 0; x < TILE; x++) {
    const sx = (x + 54) % TILE;
    const sy = TILE - 1 - y;
    const si = (sy * TILE + sx) * 4;
    const di = (y * TILE + x) * 4;
    roadDiagRaw.data[di] = roadStraightMid.data[si];
    roadDiagRaw.data[di + 1] = roadStraightMid.data[si + 1];
    roadDiagRaw.data[di + 2] = roadStraightMid.data[si + 2];
    roadDiagRaw.data[di + 3] = roadStraightMid.data[si + 3];
  }
}
const roadDiagonal = makeSeamlessX(roadDiagRaw, 12);

// 2.3. road.crossroads: чистая вырезка [288..736]×[288..736] с руками шириной ~62 px, усиленная стыковочными полосами
const roadCrossRaw = cropResize(roadCrossSrc, 286, 286, 452, 452, TILE, TILE);
const roadCrossroads = makeImg(TILE, TILE);
// Подкладываем по 28 px бесшовного края с 4 сторон, чтобы толщина рук идеально совпала с straight_mid
for (const rot of [0, 1, 2, 3]) {
  const arm = makeImg(TILE, TILE);
  const srcArm = rotate90(roadStraightMid, rot);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      let keep = 0;
      if (rot === 0) keep = x < 30 ? 1 : x < 48 ? (48 - x) / 18 : 0;
      else if (rot === 1) keep = y < 30 ? 1 : y < 48 ? (48 - y) / 18 : 0;
      else if (rot === 2) keep = x > 97 ? 1 : x > 79 ? (x - 79) / 18 : 0;
      else keep = y > 97 ? 1 : y > 79 ? (y - 79) / 18 : 0;
      if (keep <= 0) continue;
      const i = (y * TILE + x) * 4;
      arm.data[i] = srcArm.data[i];
      arm.data[i + 1] = srcArm.data[i + 1];
      arm.data[i + 2] = srcArm.data[i + 2];
      arm.data[i + 3] = clampByte(srcArm.data[i + 3] * keep);
    }
  }
  blitOver(roadCrossroads, arm, 0, 0, 1);
}
blitOver(roadCrossroads, roadCrossRaw, 0, 0, 1);

// Вспомогательный бесшовный патч грунта из середины straight_mid для заливки внутренних стыков углов
function makeRoadFillPatch(size) {
  return cropResize(roadStraightSrc, 180, 320, 664, 384, size, size);
}

// 2.4. road.corner_90 (W ↔ S): плавное скруглённое колено из настоящих текстур road_straight_tile + road_corner_tile
const roadCorner90 = makeImg(TILE, TILE);
const roadVert = rotate90(roadStraightMid, 1);
const cornerTex = makeRoadFillPatch(TILE);
const rInner = 64 - ROAD_BAND * 0.50;
const rOuter = 64 + ROAD_BAND * 0.50;
for (let y = 0; y < TILE; y++) {
  for (let x = 0; x < TILE; x++) {
    const dist = Math.hypot(x - 0, y - 128);
    const n = (edgeNoise(x, y) - 0.5) * 4.2;
    const edgeA = Math.min(1, Math.max(0, (dist - (rInner + n) + 1.2) / 2.2))
      * Math.min(1, Math.max(0, ((rOuter + n) - dist + 1.2) / 2.2));
    if (edgeA <= 0) continue;
    const ang = Math.atan2(128 - y, x); // 0..pi/2
    const u = Math.max(0, Math.min(1, (dist - rInner) / (rOuter - rInner)));
    const sx = 60 + Math.cos(ang) * (500 + u * 400);
    const sy = 960 - Math.sin(ang) * (500 + u * 400);
    const [r, g, b, sa] = sampleBilinear(roadCornerSrc, Math.min(1023, Math.max(0, sx)), Math.min(1023, Math.max(0, sy)));
    const i = (y * TILE + x) * 4;
    const useTex = sa > 210;
    const br = useTex ? r : cornerTex.data[i];
    const bg = useTex ? g : cornerTex.data[i + 1];
    const bb = useTex ? b : cornerTex.data[i + 2];
    const rim = Math.min(1, Math.min(u, 1 - u) * 5.6);
    const dark = 0.50 + 0.50 * rim;
    roadCorner90.data[i] = clampByte(br * dark);
    roadCorner90.data[i + 1] = clampByte(bg * dark);
    roadCorner90.data[i + 2] = clampByte(bb * dark);
    roadCorner90.data[i + 3] = clampByte(edgeA * 255);
  }
}
// Мягкий кросс-фейд с straight_mid на краях W (0..32) и S (96..127)
for (let y = 0; y < TILE; y++) {
  for (let x = 0; x < 32; x++) {
    const t = x / 32;
    const w = 1 - t * t * (3 - 2 * t);
    const i = (y * TILE + x) * 4;
    const sa = roadStraightMid.data[i + 3] / 255;
    const a = roadCorner90.data[i + 3] / 255;
    const outA = sa * w + a * (1 - w);
    if (outA <= 0.01) continue;
    const wk = (sa * w) / outA;
    roadCorner90.data[i] = clampByte(roadStraightMid.data[i] * wk + roadCorner90.data[i] * (1 - wk));
    roadCorner90.data[i + 1] = clampByte(roadStraightMid.data[i + 1] * wk + roadCorner90.data[i + 1] * (1 - wk));
    roadCorner90.data[i + 2] = clampByte(roadStraightMid.data[i + 2] * wk + roadCorner90.data[i + 2] * (1 - wk));
    roadCorner90.data[i + 3] = clampByte(outA * 255);
  }
}
for (let y = TILE - 32; y < TILE; y++) {
  const t = (TILE - 1 - y) / 31;
  const w = 1 - t * t * (3 - 2 * t);
  for (let x = 0; x < TILE; x++) {
    const i = (y * TILE + x) * 4;
    const sa = roadVert.data[i + 3] / 255;
    const a = roadCorner90.data[i + 3] / 255;
    const outA = sa * w + a * (1 - w);
    if (outA <= 0.01) continue;
    const wk = (sa * w) / outA;
    roadCorner90.data[i] = clampByte(roadVert.data[i] * wk + roadCorner90.data[i] * (1 - wk));
    roadCorner90.data[i + 1] = clampByte(roadVert.data[i + 1] * wk + roadCorner90.data[i + 1] * (1 - wk));
    roadCorner90.data[i + 2] = clampByte(roadVert.data[i + 2] * wk + roadCorner90.data[i + 2] * (1 - wk));
    roadCorner90.data[i + 3] = clampByte(outA * 255);
  }
}

// 2.5. road.corner_diag (135° гладкое круглое соединение для стыков H↔D и V↔D)
const roadCornerDiag = makeImg(TILE, TILE);
const hubR = ROAD_BAND * 0.50;
for (let y = 0; y < TILE; y++) {
  for (let x = 0; x < TILE; x++) {
    const d = Math.hypot(x - 63.5, y - 63.5);
    const n = (edgeNoise(x, y) - 0.5) * 4.0;
    const a = Math.min(1, Math.max(0, ((hubR + n) - d + 1.2) / 2.4));
    if (a <= 0) continue;
    const i = (y * TILE + x) * 4;
    const rim = Math.min(1, Math.max(0, ((hubR + n) - d) / 9));
    const dark = 0.50 + 0.50 * rim;
    roadCornerDiag.data[i] = clampByte(cornerTex.data[i] * dark);
    roadCornerDiag.data[i + 1] = clampByte(cornerTex.data[i + 1] * dark);
    roadCornerDiag.data[i + 2] = clampByte(cornerTex.data[i + 2] * dark);
    roadCornerDiag.data[i + 3] = clampByte(a * 255);
  }
}

// 2.6. road.t_junction (W + E + S — копия crossroads с аккуратно закрытым верхним рукавом)
const roadTJunction = makeImg(TILE, TILE);
roadTJunction.data.set(roadCrossroads.data);
for (let y = 0; y < 38; y++) {
  for (let x = 0; x < TILE; x++) {
    const i = (y * TILE + x) * 4;
    const n = (edgeNoise(x, y) - 0.5) * 3.5;
    const cutY = 32 + n;
    if (y < cutY - 2) {
      roadTJunction.data[i + 3] = 0;
    } else if (y < cutY + 7) {
      const t = (y - (cutY - 2)) / 9;
      const rimDark = 0.46 + 0.54 * t;
      roadTJunction.data[i] = clampByte(roadTJunction.data[i] * rimDark);
      roadTJunction.data[i + 1] = clampByte(roadTJunction.data[i + 1] * rimDark);
      roadTJunction.data[i + 2] = clampByte(roadTJunction.data[i + 2] * rimDark);
      roadTJunction.data[i + 3] = clampByte(roadTJunction.data[i + 3] * Math.min(1, t * 2.2));
    }
  }
}

// 2.7. road.dead_end (дорога приходит слева x=0 и органически завершается скруглённым тупиком в x=64)
const roadDeadEnd = makeImg(TILE, TILE);
for (let y = 0; y < TILE; y++) {
  for (let x = 0; x < TILE; x++) {
    const i = (y * TILE + x) * 4;
    if (x <= 56) {
      roadDeadEnd.data[i] = roadStraightMid.data[i];
      roadDeadEnd.data[i + 1] = roadStraightMid.data[i + 1];
      roadDeadEnd.data[i + 2] = roadStraightMid.data[i + 2];
      roadDeadEnd.data[i + 3] = roadStraightMid.data[i + 3];
    } else {
      const d = Math.hypot(x - 62, y - 63.5);
      const n = (edgeNoise(x, y) - 0.5) * 4.0;
      const capA = Math.min(1, Math.max(0, ((ROAD_BAND * 0.50 + n) - d + 1.2) / 2.2));
      const rim = Math.min(1, Math.max(0, ((ROAD_BAND * 0.50 + n) - d) / 9));
      const dark = 0.52 + 0.48 * rim;
      const cr = cornerTex.data[i] * dark, cg = cornerTex.data[i + 1] * dark, cb = cornerTex.data[i + 2] * dark;
      const blendW = x < 68 ? (x - 56) / 12 : 1;
      const sa = roadStraightMid.data[i + 3] / 255;
      const outA = x < 68 ? sa * (1 - blendW) + capA * blendW : capA;
      if (outA <= 0.01) continue;
      roadDeadEnd.data[i] = clampByte(roadStraightMid.data[i] * (1 - blendW) + cr * blendW);
      roadDeadEnd.data[i + 1] = clampByte(roadStraightMid.data[i + 1] * (1 - blendW) + cg * blendW);
      roadDeadEnd.data[i + 2] = clampByte(roadStraightMid.data[i + 2] * (1 - blendW) + cb * blendW);
      roadDeadEnd.data[i + 3] = clampByte(outA * 255);
    }
  }
}

// 2.8. road.bridge_join (расширяющийся земляной подход к мосту или деревянному настилу)
const roadBridgeJoin = makeImg(TILE, TILE);
for (let y = 0; y < TILE; y++) {
  for (let x = 0; x < TILE; x++) {
    if (x > 88) continue;
    const t = x / 88;
    const halfH = (ROAD_BAND * 0.50) + t * 6;
    const dy = Math.abs(y - 63.5);
    const n = (edgeNoise(x, y) - 0.5) * 3.2;
    const edgeA = Math.min(1, Math.max(0, ((halfH + n) - dy + 1.2) / 2.2));
    if (edgeA <= 0) continue;
    const endFade = x > 80 ? Math.max(0, (88 - x) / 8) : 1;
    const i = (y * TILE + x) * 4;
    const rim = Math.min(1, Math.max(0, ((halfH + n) - dy) / 8));
    const dark = 0.52 + 0.48 * rim;
    roadBridgeJoin.data[i] = clampByte(cornerTex.data[i] * dark);
    roadBridgeJoin.data[i + 1] = clampByte(cornerTex.data[i + 1] * dark);
    roadBridgeJoin.data[i + 2] = clampByte(cornerTex.data[i + 2] * dark);
    roadBridgeJoin.data[i + 3] = clampByte(edgeA * endFade * 255);
  }
}

const roadAtlasInfo = packAtlas([
  { id: 'road.straight_mid', img: roadStraightMid },
  { id: 'road.diagonal', img: roadDiagonal },
  { id: 'road.corner_90', img: roadCorner90 },
  { id: 'road.corner_diag', img: roadCornerDiag },
  { id: 'road.t_junction', img: roadTJunction },
  { id: 'road.crossroads', img: roadCrossroads },
  { id: 'road.dead_end', img: roadDeadEnd },
  { id: 'road.bridge_join', img: roadBridgeJoin }
], path.join(OUT_DIR, 'roads.png'), path.join(OUT_DIR, 'roads.json'));

// ---------- 3. Построение SHOREWALKS атласа (7 кадров × 128×128) ----------
// 3.1. shorewalk.straight_mid: берём равномерно освещённую центральную часть [280..900] (убираем скачок света по стыку)
const swRawStrip = cropResize(swStraightSrc, 280, 176, 620, 716, TILE, SW_BAND);
const swStraightBase = makeImg(TILE, TILE);
blitOver(swStraightBase, swRawStrip, 0, Math.round((TILE - SW_BAND) * 0.5), 1);
// Выравниваем яркость по горизонтали (нормализация среднего RGB столбцов к общему среднему)
{
  let sumR = 0, sumG = 0, sumB = 0, cnt = 0;
  for (let y = 38; y < 90; y++) {
    for (let x = 0; x < TILE; x++) {
      const i = (y * TILE + x) * 4;
      if (swStraightBase.data[i + 3] > 200) { sumR += swStraightBase.data[i]; sumG += swStraightBase.data[i + 1]; sumB += swStraightBase.data[i + 2]; cnt++; }
    }
  }
  const avg = cnt > 0 ? (sumR + sumG + sumB) / (3 * cnt) : 128;
  for (let x = 0; x < TILE; x++) {
    let cs = 0, cc = 0;
    for (let y = 38; y < 90; y++) {
      const i = (y * TILE + x) * 4;
      if (swStraightBase.data[i + 3] > 200) { cs += (swStraightBase.data[i] + swStraightBase.data[i + 1] + swStraightBase.data[i + 2]) / 3; cc++; }
    }
    if (cc < 10) continue;
    const colAvg = cs / cc;
    const gain = Math.max(0.84, Math.min(1.18, 1 + (avg / Math.max(1, colAvg) - 1) * 0.72));
    for (let y = 0; y < TILE; y++) {
      const i = (y * TILE + x) * 4;
      if (swStraightBase.data[i + 3] === 0) continue;
      swStraightBase.data[i] = clampByte(swStraightBase.data[i] * gain);
      swStraightBase.data[i + 1] = clampByte(swStraightBase.data[i + 1] * gain);
      swStraightBase.data[i + 2] = clampByte(swStraightBase.data[i + 2] * gain);
    }
  }
}
const swStraightMid = addDropShadow(makeSeamlessX(swStraightBase, 8), 1, 3, 0.34, 2);

// 3.2. shorewalk.diagonal: другая фаза досок (устраняет заметную цикличность на длинных диагоналях)
const swDiagBase = makeImg(TILE, TILE);
for (let y = 0; y < TILE; y++) {
  for (let x = 0; x < TILE; x++) {
    const sx = (x + 48) % TILE;
    const si = (y * TILE + sx) * 4;
    const di = (y * TILE + x) * 4;
    swDiagBase.data[di] = swStraightBase.data[si];
    swDiagBase.data[di + 1] = swStraightBase.data[si + 1];
    swDiagBase.data[di + 2] = swStraightBase.data[si + 2];
    swDiagBase.data[di + 3] = swStraightBase.data[si + 3];
  }
}
const swDiagonal = addDropShadow(makeSeamlessX(swDiagBase, 6), 1, 3, 0.34, 2);

// 3.3. shorewalk.corner_90 (W ↔ S): собираем идеально выровненный угол 90° из настоящих досок shorewalk_corner_tile и shorewalk_straight_tile
const swCornerBase = makeImg(TILE, TILE);
// Вырезаем верхний левый угол реального усового стыка с железной стяжкой из shorewalk_corner_tile
// В исходнике: левый рукав x=[60..500], y=[60..474]; правый внешний борт x=962, верхний y=60; нижний x=[473..962], y=[474..962]
const swVertArm = rotate90(swStraightBase, 1);
// Сначала рисуем выровненные рукава W (x=0..93) и S (y=35..127)
for (let y = 0; y < TILE; y++) {
  for (let x = 0; x <= 93; x++) {
    const i = (y * TILE + x) * 4;
    if (swStraightBase.data[i + 3] > 0) {
      swCornerBase.data[i] = swStraightBase.data[i];
      swCornerBase.data[i + 1] = swStraightBase.data[i + 1];
      swCornerBase.data[i + 2] = swStraightBase.data[i + 2];
      swCornerBase.data[i + 3] = swStraightBase.data[i + 3];
    }
  }
}
for (let y = 35; y < TILE; y++) {
  for (let x = 0; x < TILE; x++) {
    const i = (y * TILE + x) * 4;
    if (swVertArm.data[i + 3] > 0) {
      swCornerBase.data[i] = swVertArm.data[i];
      swCornerBase.data[i + 1] = swVertArm.data[i + 1];
      swCornerBase.data[i + 2] = swVertArm.data[i + 2];
      swCornerBase.data[i + 3] = swVertArm.data[i + 3];
    }
  }
}
// Поверх стыка кладём чистую центральную деревянную платформу из shorewalk_hub_tile (66×66 px — перекрывает угол и железные уголки ровно по внешним балкам!)
const swCornerCap = cropResize(swHubSrc, 61, 61, 902, 902, 64, 64);
blitOver(swCornerBase, swCornerCap, 32, 32, 1);
const swCorner90 = addDropShadow(swCornerBase, 1, 3, 0.34, 2);

// 3.4. shorewalk.junction_hub: полноценная квадратная деревянная площадка (84×84 px) для T-junction / crossroads / 135°
const swHubBase = makeImg(TILE, TILE);
const swHubResized = cropResize(swHubSrc, 61, 61, 902, 902, 82, 82);
blitOver(swHubBase, swHubResized, 23, 23, 1);
const swJunctionHub = addDropShadow(swHubBase, 1, 3, 0.36, 2);

// Вспомогательная торцевая балка из правого борта shorewalk_hub_tile (для dead_end и стыков!)
const swEndBeam = cropResize(swHubSrc, 868, 61, 95, 902, 11, SW_BAND + 4);

// 3.5. shorewalk.dead_end (приходит слева x=0, завершается в x=84 плотной поперечной балкой)
const swDeadEndBase = makeImg(TILE, TILE);
for (let y = 0; y < TILE; y++) {
  for (let x = 0; x < 84; x++) {
    const i = (y * TILE + x) * 4;
    swDeadEndBase.data[i] = swStraightBase.data[i];
    swDeadEndBase.data[i + 1] = swStraightBase.data[i + 1];
    swDeadEndBase.data[i + 2] = swStraightBase.data[i + 2];
    swDeadEndBase.data[i + 3] = swStraightBase.data[i + 3];
  }
}
blitOver(swDeadEndBase, swEndBeam, 78, Math.round((TILE - (SW_BAND + 4)) * 0.5), 1);
const swDeadEnd = addDropShadow(swDeadEndBase, 1, 3, 0.34, 2);

// 3.6. shorewalk.road_join: стык boardwalk (слева) с мягким грунтовым порогом (справа)
const swRoadJoinBase = makeImg(TILE, TILE);
// Мягкий земляной подпорожек справа
const dirtThreshold = cropResize(roadStraightSrc, 140, 290, 500, 444, 54, SW_BAND + 8);
for (let y = 0; y < dirtThreshold.h; y++) {
  for (let x = 0; x < dirtThreshold.w; x++) {
    const t = x / dirtThreshold.w;
    const fade = t < 0.7 ? 1 : (1 - t) / 0.3;
    const i = (y * dirtThreshold.w + x) * 4;
    dirtThreshold.data[i + 3] = clampByte(dirtThreshold.data[i + 3] * fade);
  }
}
blitOver(swRoadJoinBase, dirtThreshold, 70, Math.round((TILE - (SW_BAND + 8)) * 0.5), 1);
// Поверх слева — чистый конец досок с крепёжной поперечной балкой
blitOver(swRoadJoinBase, swDeadEndBase, 0, 0, 1);
const swRoadJoin = addDropShadow(swRoadJoinBase, 1, 3, 0.34, 2);

// 3.7. shorewalk.bridge_join: усиленный деревянный порог (утолщённая балка + накладка) для стыка shorewalk ↔ bridge
const swBridgeJoinBase = makeImg(TILE, TILE);
const swHeavyPlate = cropResize(swHubSrc, 61, 61, 902, 902, 68, 68);
blitOver(swBridgeJoinBase, swHeavyPlate, 30, 30, 1);
const swBridgeJoin = addDropShadow(swBridgeJoinBase, 2, 4, 0.38, 2);

const swAtlasInfo = packAtlas([
  { id: 'shorewalk.straight_mid', img: swStraightMid },
  { id: 'shorewalk.diagonal', img: swDiagonal },
  { id: 'shorewalk.corner_90', img: swCorner90 },
  { id: 'shorewalk.junction_hub', img: swJunctionHub },
  { id: 'shorewalk.dead_end', img: swDeadEnd },
  { id: 'shorewalk.road_join', img: swRoadJoin },
  { id: 'shorewalk.bridge_join', img: swBridgeJoin }
], path.join(OUT_DIR, 'shorewalks.png'), path.join(OUT_DIR, 'shorewalks.json'));

// ---------- 4. Сборка превью-листа для визуальной проверки (не попадает в dist/) ----------
const previewW = 8 * TILE;
const previewH = 2 * TILE;
const preview = makeImg(previewW, previewH);
for (let y = 0; y < previewH; y++) {
  for (let x = 0; x < previewW; x++) {
    const i = (y * previewW + x) * 4;
    if (y < TILE) {
      // Фон зелёной травы для дорог
      const n = ((x * 13 + y * 7) % 17) - 8;
      preview.data[i] = clampByte(66 + n);
      preview.data[i + 1] = clampByte(102 + n);
      preview.data[i + 2] = clampByte(46 + n);
      preview.data[i + 3] = 255;
    } else {
      // Фон трава + полоса воды снизу для shorewalk
      const isWater = y > TILE + 76;
      const n = ((x * 11 + y * 19) % 13) - 6;
      preview.data[i] = clampByte((isWater ? 44 : 66) + n);
      preview.data[i + 1] = clampByte((isWater ? 88 : 102) + n);
      preview.data[i + 2] = clampByte((isWater ? 132 : 46) + n);
      preview.data[i + 3] = 255;
    }
  }
}
const roadFrames = [roadStraightMid, roadDiagonal, roadCorner90, roadCornerDiag, roadTJunction, roadCrossroads, roadDeadEnd, roadBridgeJoin];
roadFrames.forEach((f, idx) => blitOver(preview, f, idx * TILE, 0, 1));
const swFrames = [swStraightMid, swDiagonal, swCorner90, swJunctionHub, swDeadEnd, swRoadJoin, swBridgeJoin];
swFrames.forEach((f, idx) => blitOver(preview, f, idx * TILE, TILE, 1));
fs.writeFileSync('/tmp/c7_tiles_preview.png', encodePng(previewW, previewH, preview.data));

console.log('Generated roads.png:', roadAtlasInfo);
console.log('Generated shorewalks.png:', swAtlasInfo);
console.log('Preview saved to /tmp/c7_tiles_preview.png');
