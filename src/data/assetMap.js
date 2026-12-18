// @ts-check
// Карта ключей игры -> место спрайта в атласе (public/assets/atlas/<atlas>.png).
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
};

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
export const TERRAIN_EXPANSION_BIOMES = Object.freeze(['grass', 'dirt', 'sand', 'snow', 'swamp', 'rough', 'water']);
export const TERRAIN_EXPANSION_VARIANTS = 4;

/** @param {string} biome @param {number} variation */
export function getTerrainTileKey(biome, variation) {
  return `tile.${biome}.${variation}`;
}

/**
 * Регистрирует кадры расширенного атласа в ASSET_MAP напрямую из JSON-метаданных.
 * @param {string} atlasName
 * @param {Array<{ biome: string, variation: number, x: number, y: number, width: number, height: number }>} frames
 */
export function registerTerrainAtlasFrames(atlasName, frames) {
  for (const f of frames) {
    ASSET_MAP[getTerrainTileKey(f.biome, f.variation)] = {
      atlas: atlasName,
      x: f.x,
      y: f.y,
      w: f.width,
      h: f.height
    };
  }
}

