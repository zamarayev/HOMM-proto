// @ts-check
// Карта ключей игры -> место спрайта в атласе (public/assets/atlas/<atlas>.png или .svg).
// Координаты x, y, w, h — в пикселях атласа.
// Ключ, которого нет в карте, отрисовывается процедурно, как раньше.

/** @type {Record<string, { atlas: string, x: number, y: number, w: number, h: number }>} */
export const ASSET_MAP = {
  'unit.spearman': { atlas: 'units', x: 384, y: 0, w: 128, h: 128 },
  'unit.archer': { atlas: 'units', x: 128, y: 0, w: 128, h: 128 },
  'unit.swordsman': { atlas: 'units', x: 256, y: 0, w: 128, h: 128 },
  'unit.griffin': { atlas: 'units', x: 512, y: 0, w: 128, h: 128 },
  'res.mercury': { atlas: 'objects', x: 512, y: 512, w: 64, h: 64 },
  'res.sulfur': { atlas: 'objects', x: 640, y: 512, w: 64, h: 64 },
  'res.gold': { atlas: 'objects', x: 384, y: 640, w: 64, h: 64 },
  'res.ore': { atlas: 'objects', x: 768, y: 512, w: 64, h: 64 },
  'res.crystal': { atlas: 'objects', x: 0, y: 640, w: 64, h: 64 },
  'res.gems': { atlas: 'objects', x: 128, y: 640, w: 64, h: 64 },
  'res.wood': { atlas: 'objects', x: 256, y: 640, w: 64, h: 64 },
  'mine.wood': { atlas: 'objects', x: 128, y: 0, w: 128, h: 128 },
  'mine.gold': { atlas: 'objects', x: 256, y: 0, w: 128, h: 128 },
  'mine.gems': { atlas: 'objects', x: 512, y: 384, w: 128, h: 128 },
  'town.castle': { atlas: 'buildings', x: 256, y: 0, w: 256, h: 256 },
  'portrait.default': { atlas: 'interface', x: 64, y: 192, w: 64, h: 64 },
  'skill.attack': { atlas: 'icons', x: 0, y: 0, w: 64, h: 64 },
  'skill.defense': { atlas: 'icons', x: 128, y: 0, w: 64, h: 64 },
  'skill.power': { atlas: 'icons', x: 512, y: 256, w: 64, h: 64 },
  'skill.knowledge': { atlas: 'icons', x: 128, y: 128, w: 64, h: 64 },
  'tile.grass': { atlas: 'tiles', x: 1, y: 1, w: 51, h: 51 },
  'tile.sand': { atlas: 'tiles', x: 321, y: 4, w: 51, h: 51 },
  'tile.snow': { atlas: 'tiles', x: 449, y: 73, w: 51, h: 51 },
  'tile.swamp': { atlas: 'tiles', x: 263, y: 71, w: 51, h: 51 },
  'tile.water': { atlas: 'tiles', x: 257, y: 140, w: 51, h: 51 },
  'bridge.straight_mid': { atlas: 'bridges', x: 0, y: 0, w: 128, h: 128 },
  'bridge.straight_end': { atlas: 'bridges', x: 128, y: 0, w: 128, h: 128 },
  'bridge.diagonal': { atlas: 'bridges', x: 256, y: 0, w: 128, h: 128 },
  'bridge.corner_90': { atlas: 'bridges', x: 384, y: 0, w: 128, h: 128 },
  'bridge.junction_hub': { atlas: 'bridges', x: 512, y: 0, w: 128, h: 128 },
  'bridge.bend_135': { atlas: 'bridge_junctions', x: 0, y: 0, w: 128, h: 128 },
  'bridge.t_junction': { atlas: 'bridge_junctions', x: 128, y: 0, w: 128, h: 128 },
  'bridge.crossroads': { atlas: 'bridge_junctions', x: 256, y: 0, w: 128, h: 128 },
  'road.straight_mid': { atlas: 'roads', x: 0, y: 0, w: 128, h: 128 },
  'road.diagonal': { atlas: 'roads', x: 128, y: 0, w: 128, h: 128 },
  'road.corner_90': { atlas: 'roads', x: 256, y: 0, w: 128, h: 128 },
  'road.corner_diag': { atlas: 'roads', x: 384, y: 0, w: 128, h: 128 },
  'road.t_junction': { atlas: 'roads', x: 512, y: 0, w: 128, h: 128 },
  'road.crossroads': { atlas: 'roads', x: 640, y: 0, w: 128, h: 128 },
  'road.dead_end': { atlas: 'roads', x: 768, y: 0, w: 128, h: 128 },
  'road.bridge_join': { atlas: 'roads', x: 896, y: 0, w: 128, h: 128 },
  'shorewalk.straight_mid': { atlas: 'shorewalks', x: 0, y: 0, w: 128, h: 128 },
  'shorewalk.diagonal': { atlas: 'shorewalks', x: 128, y: 0, w: 128, h: 128 },
  'shorewalk.corner_90': { atlas: 'shorewalks', x: 256, y: 0, w: 128, h: 128 },
  'shorewalk.junction_hub': { atlas: 'shorewalks', x: 384, y: 0, w: 128, h: 128 },
  'shorewalk.dead_end': { atlas: 'shorewalks', x: 512, y: 0, w: 128, h: 128 },
  'shorewalk.road_join': { atlas: 'shorewalks', x: 640, y: 0, w: 128, h: 128 },
  'shorewalk.bridge_join': { atlas: 'shorewalks', x: 768, y: 0, w: 128, h: 128 },
};

export const BRIDGE_ATLAS = 'bridges';
export const BRIDGE_ATLAS_SIZE = Object.freeze({
  width: 640,
  height: 128,
  tileWidth: 128,
  tileHeight: 128,
  frameCount: 5
});
export const BRIDGE_ATLAS_KEYS = Object.freeze([
  'bridge.straight_mid',
  'bridge.straight_end',
  'bridge.diagonal',
  'bridge.corner_90',
  'bridge.junction_hub'
]);

export const BRIDGE_JUNCTION_ATLAS = 'bridge_junctions';
export const BRIDGE_JUNCTION_ATLAS_SIZE = Object.freeze({ width: 384, height: 128, tileWidth: 128, tileHeight: 128, frameCount: 3 });
export const BRIDGE_JUNCTION_ATLAS_KEYS = Object.freeze([
  'bridge.bend_135',
  'bridge.t_junction',
  'bridge.crossroads'
]);

export const ROAD_ATLAS = 'roads';
export const ROAD_ATLAS_SIZE = Object.freeze({
  width: 1024,
  height: 128,
  tileWidth: 128,
  tileHeight: 128,
  frameCount: 8
});
export const ROAD_ATLAS_KEYS = Object.freeze([
  'road.straight_mid',
  'road.diagonal',
  'road.corner_90',
  'road.corner_diag',
  'road.t_junction',
  'road.crossroads',
  'road.dead_end',
  'road.bridge_join'
]);

export const SHOREWALK_ATLAS = 'shorewalks';
export const SHOREWALK_ATLAS_SIZE = Object.freeze({
  width: 896,
  height: 128,
  tileWidth: 128,
  tileHeight: 128,
  frameCount: 7
});
export const SHOREWALK_ATLAS_KEYS = Object.freeze([
  'shorewalk.straight_mid',
  'shorewalk.diagonal',
  'shorewalk.corner_90',
  'shorewalk.junction_hub',
  'shorewalk.dead_end',
  'shorewalk.road_join',
  'shorewalk.bridge_join'
]);

export const MOUNTAIN_ATLAS_SIZE = Object.freeze({ width: 512, height: 512, columns: 4, rows: 4, tileWidth: 128, tileHeight: 128, frameCount: 16 });
export const MOUNTAIN_ATLASES = Object.freeze({ normal: 'mountains', snow: 'snow_mountains' });

export const TERRAIN_EXPANSION_ATLAS = 'terrain_expansion';
export const TERRAIN_EXPANSION_SIZE = Object.freeze({
  width: 256,
  height: 448,
  columns: 4,
  rows: 7,
  tileWidth: 64,
  tileHeight: 64,
  frameCount: 28
});
export const TERRAIN_EXPANSION_INSET = 1;
export const TERRAIN_EXPANSION_BIOMES = Object.freeze(['grass', 'dirt', 'sand', 'snow', 'swamp', 'rough', 'water']);
export const TERRAIN_EXPANSION_VARIANTS = 4;

/** @param {string} biome @param {number} variation */
export function getTerrainTileKey(biome, variation) {
  return `tile.${biome}.${variation}`;
}

/**
 * Регистрирует кадры расширенного атласа в ASSET_MAP с безопасным внутренним отступом (inset),
 * предотвращающим билинейное затягивание пикселей соседних строк/столбцов при масштабировании.
 * @param {string} atlasName
 * @param {Array<{ biome: string, variation: number, x: number, y: number, width: number, height: number }>} frames
 */
export function registerTerrainAtlasFrames(atlasName, frames) {
  const inset = atlasName === TERRAIN_EXPANSION_ATLAS ? TERRAIN_EXPANSION_INSET : 0;
  for (const f of frames) {
    const applyInset = inset > 0 && f.width > inset * 2 && f.height > inset * 2;
    ASSET_MAP[getTerrainTileKey(f.biome, f.variation)] = {
      atlas: atlasName,
      x: applyInset ? f.x + inset : f.x,
      y: applyInset ? f.y + inset : f.y,
      w: applyInset ? f.width - inset * 2 : f.width,
      h: applyInset ? f.height - inset * 2 : f.height
    };
  }
}

