// Cache-first оболочка приложения. При изменении файлов поднимай CACHE.
const CACHE = 'homm-proto-v58';
const ASSETS = [
  './', './index.html', './manifest.json',
  './icons/icon-192.png', './icons/icon-512.png',
  './assets/atlas/units.png',
  './assets/atlas/objects.png',
  './assets/atlas/mines.webp',
  './assets/atlas/mines.svg',
  './assets/atlas/buildings.png',
  './assets/atlas/icons.png',
  './assets/atlas/interface.png',
  './assets/atlas/tiles.png',
  './assets/atlas/mountains.png',
  './assets/atlas/forest.svg',
  './assets/atlas/snow_forest.svg',
  './assets/atlas/snow_mountains.png',
  './assets/atlas/mountain-atlas.json',
  './assets/atlas/terrain_expansion.png',
  './assets/atlas/terrain_expansion.json',
  './assets/atlas/bridges.png',
  './assets/atlas/bridges.json',
  './assets/atlas/bridge_junctions.svg',
  './assets/atlas/bridge_junctions.json',
  './assets/atlas/roads.png',
  './assets/atlas/roads.json',
  './assets/atlas/shorewalks.png',
  './assets/atlas/shorewalks.json',
  './src/main.js',
  './src/core/scenario-loader.js',
  './src/scenarios/index.js',
  './src/scenarios/classic/scenario.js',
  './src/scenarios/large/scenario.js',
  './src/scenarios/large/map.js',
  './src/audio/sfx.js',
  './src/core/state-machine.js', './src/core/pathfinding.js', './src/core/adventure.js',
  './src/core/turn-system.js', './src/core/town-recovery.js', './src/core/save.js', './src/core/town.js', './src/core/combat.js',
  './src/data/mapgen.js', './src/data/types.js', './src/data/terrain.js',
  './src/data/creatures.js', './src/data/resources.js', './src/data/buildings.js', './src/data/assetMap.js',
  './src/render/sprites.js', './src/render/assets.js', './src/render/scale-config.js', './src/render/adventure-view.js', './src/render/feature-components.js', './src/render/town-view.js', './src/render/combat-view.js', './src/render/hero-view.js',
  './src/rules/formulas.js'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
    const copy = res.clone();
    caches.open(CACHE).then(c => c.put(e.request, copy));
    return res;
  }).catch(() => caches.match('./index.html'))));
});
