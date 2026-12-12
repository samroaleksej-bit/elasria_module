const ROOT = "fa-nexus-assets";
const CDN = "https://r2-public.forgotten-adventures.net/assets/free_assets/";
const SOURCE = "data";

const FLOOR_TEXTURES = {
  dirt: "Woodlands/!Wilderness/Textures/Dirt/Dirt_C_01.jpg",
  cracked: "Woodlands/!Wilderness/Textures/Dirt/Cracked_Dirt_C_01.jpg",
  mud: "Swamp/!Wilderness/Textures/Mud/Wet_Mud_A_01.jpg",
  cobble: "!Core_Settlements/Textures/Stone_Floors/Cobblestone_A_Dirt1.jpg",
  grass: "Woodlands/!Wilderness/Textures/Grass/Grass_A_01.jpg"
};

function assetStore(picker) {
  const folders = new Map();
  async function list(path) {
    if (!folders.has(path)) folders.set(path, await picker.browse(SOURCE, path));
    return folders.get(path);
  }
  async function ensureFolder(path) {
    try {
      return await list(path);
    } catch {
      const parent = path.slice(0, path.lastIndexOf("/"));
      if (parent) await ensureFolder(parent);
      const result = await picker.createDirectory(SOURCE, path);
      if (result?.error) throw new Error(result.error);
      return list(path);
    }
  }
  function has(listing, name) {
    return listing.files.some(file => {
      const basename = file.split("/").at(-1);
      try {
        return decodeURIComponent(basename) === name;
      } catch {
        return basename === name;
      }
    });
  }
  return { list, ensureFolder, has };
}

function location(relative) {
  const parts = relative.split("/");
  const name = parts.pop();
  return { dir: [ROOT, ...parts].join("/"), name };
}

export async function checkAssets(picker, assets) {
  const store = assetStore(picker);
  const missing = [];
  for (const relative of assets) {
    const { dir, name } = location(relative);
    const listing = await store.list(dir).catch(() => null);
    if (!listing || !store.has(listing, name)) missing.push(relative);
  }
  return missing;
}

export async function downloadAssets(picker, assets) {
  const store = assetStore(picker);
  const failed = [];
  let uploaded = 0;
  let skipped = 0;
  for (const relative of assets) {
    const { dir, name } = location(relative);
    try {
      const listing = await store.ensureFolder(dir);
      if (store.has(listing, name)) {
        skipped++;
        continue;
      }
      const url = CDN + relative.split("/").map(encodeURIComponent).join("/");
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      const result = await picker.upload(SOURCE, dir, new File([blob], name, { type: blob.type }), {}, { notify: false });
      if (!result?.path || result.error) throw new Error(result?.error || "Foundry не принял файл.");
      uploaded++;
    } catch (error) {
      console.warn("Война: ассет FA Nexus", relative, error);
      failed.push(relative);
    }
  }
  return { uploaded, skipped, failed };
}

function raster(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext("2d");
}

function fillTexture(ctx, bitmap, period, x, y, width, height, tint) {
  const pattern = ctx.createPattern(bitmap, "repeat");
  const scale = period / bitmap.width;
  pattern.setTransform(new DOMMatrix().scale(scale));
  ctx.fillStyle = pattern;
  ctx.fillRect(x, y, width, height);
  if (tint && tint !== "#ffffff") {
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = tint;
    ctx.fillRect(x, y, width, height);
    ctx.globalCompositeOperation = "source-over";
  }
}

// Deterministic 2D value noise + FBM for rich organic multi-texture ground blending.
function hash2(ix, iy, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise(x, y, seed) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

function fbm(x, y, seed, scale) {
  return (
    valueNoise(x / scale, y / scale, seed) * 0.55 +
    valueNoise((x / scale) * 2.1, (y / scale) * 2.1, seed + 7) * 0.3 +
    valueNoise((x / scale) * 4.3, (y / scale) * 4.3, seed + 13) * 0.15
  );
}

function inPolygon(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j], [bx, by] = poly[i];
    if ((ay > y) !== (by > y) && x < ax + ((bx - ax) * (y - ay)) / (by - ay)) inside = !inside;
  }
  return inside;
}

function makeMaskCanvas(size, weightFn) {
  const ctx = raster(size, size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const a = Math.max(0, Math.min(1, weightFn(px, py)));
      const idx = (py * size + px) * 4;
      d[idx] = 255;
      d[idx + 1] = 255;
      d[idx + 2] = 255;
      d[idx + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return ctx.canvas;
}

function sceneryFiles(picker) {
  const dir = `worlds/${game.world.id}/assets/arena-vojna/ring-gears-v3`;
  const store = assetStore(picker);
  const bitmaps = new Map();
  function bitmap(path) {
    if (!bitmaps.has(path)) {
      bitmaps.set(path, (async () => {
        const url = path.split("/").map(encodeURIComponent).join("/");
        const response = await fetch(url);
        if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
        return createImageBitmap(await response.blob());
      })());
    }
    return bitmaps.get(path);
  }
  async function save(ctx, name) {
    const listing = await store.ensureFolder(dir);
    if (store.has(listing, name)) return `${dir}/${name}`;
    const blob = await new Promise(resolve => ctx.canvas.toBlob(resolve, "image/webp", 0.9));
    if (!blob) throw new Error(`Не удалось подготовить ${name}.`);
    const result = await picker.upload(SOURCE, dir, new File([blob], name, { type: "image/webp" }), {}, { notify: false });
    if (!result?.path || result.error) throw new Error(result?.error || `Foundry не принял ${name}.`);
    return result.path;
  }
  return { bitmap, save };
}

function terrainTag(tile, tag) {
  return tile.flags?.tagger?.tags?.includes(tag);
}

export async function buildBackdrop(picker, template, bounds, files = sceneryFiles(picker)) {
  const { x, y, width, height, padding } = bounds;
  const stone = template.tiles.find(tile => terrainTag(tile, "cracked"));
  const ground = template.tiles.find(tile => terrainTag(tile, "dirt"));
  const ctx = raster(width + 2 * padding, height + 2 * padding);
  const grid = template.grid.size;
  fillTexture(ctx, await files.bitmap(ground.texture.src), 4 * grid, 0, 0, ctx.canvas.width, ctx.canvas.height, "#6a5944");
  const rubble = await files.bitmap(stone.texture.src);
  ctx.save();
  ctx.globalAlpha = 0.55;
  for (const [left, top, w, h] of [
    [0, 0, padding, padding], [padding + width, 0, padding, padding],
    [0, padding + height, padding, padding], [padding + width, padding + height, padding, padding]
  ]) fillTexture(ctx, rubble, 4 * grid, left, top, w, h, "#54483a");
  ctx.restore();
  ctx.clearRect(padding, padding, width, height);
  const src = await files.save(ctx, `okruga-${width}-${height}-${padding}-${grid}.webp`);
  return {
    x: x - padding, y: y - padding, width: ctx.canvas.width, height: ctx.canvas.height,
    texture: { src }, elevation: -20, sort: -100000, locked: true, hidden: true,
    flags: { "arena-vojna": { backdrop: 0 }, tagger: { tags: ["vojna-okruga"] } }
  };
}

async function assembleSurfaces(tiles, files, grid) {
  const groups = Map.groupBy(tiles, tile => tile.flags.tagger.tags[1]);
  const surfaces = [];
  for (const [tag, pieces] of groups) {
    const first = pieces[0];
    const elev = Number(first.flags.world?.arenaVojnaSurface ?? 0);
    const x = Math.min(...pieces.map(tile => tile.x));
    const y = Math.min(...pieces.map(tile => tile.y));
    const width = Math.max(...pieces.map(tile => tile.x + tile.width)) - x;
    const height = Math.max(...pieces.map(tile => tile.y + tile.height)) - y;
    const ctx = raster(width, height);
    ctx.beginPath();
    const shape = pieces.map(tile => {
      const left = tile.x - x;
      const top = tile.y - y;
      ctx.rect(left, top, tile.width, tile.height);
      return [left / width, top / height, tile.width / width, tile.height / height];
    });
    ctx.save();
    ctx.clip();
    fillTexture(ctx, await files.bitmap(first.texture.src), 4 * grid, 0, 0, width, height, first.texture.tint);

    // Add carved edge depth for elevated stone/wood platforms (+10 / +15 ft) or dark moat edge (-5 ft).
    if (elev > 0) {
      ctx.strokeStyle = "rgba(255, 238, 198, 0.25)";
      ctx.lineWidth = 10;
      ctx.stroke();
      ctx.strokeStyle = "rgba(18, 13, 8, 0.78)";
      ctx.lineWidth = 6;
      ctx.stroke();
    } else if (elev < 0) {
      const grad = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.12, width / 2, height / 2, Math.max(width, height) * 0.65);
      grad.addColorStop(0, "rgba(0, 0, 0, 0.15)");
      grad.addColorStop(1, "rgba(4, 5, 8, 0.62)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.restore();

    const src = await files.save(ctx, `nastil-${tag}.webp`);
    surfaces.push({
      ...first, x, y, width, height, locked: false,
      texture: { ...first.texture, src, tint: "#ffffff" },
      flags: { ...first.flags, world: { ...first.flags.world, arenaVojnaSurfaceShape: shape } }
    });
  }
  return surfaces;
}

async function paintOrganicBattlefield(data, files) {
  const grid = data.grid.size;
  const cells = Math.round(data.width / grid);
  const center = cells / 2;
  const terrain = data.flags?.world?.arenaVojnaTerrain ?? [];
  const moatPolys = terrain.filter(p => p.height < 0).map(p => p.polygon);
  const elevatedPolys = terrain.filter(p => p.height > 0).map(p => p.polygon);

  const floor = raster(data.width, data.height);
  const maskRes = cells * 6; // 144x144 smooth mask resolution

  // Base layer: warm weathered battlefield dirt
  const dirtBmp = await files.bitmap(`${ROOT}/${FLOOR_TEXTURES.dirt}`);
  fillTexture(floor, dirtBmp, 4 * grid, 0, 0, data.width, data.height, "#8d7456");

  // Procedural blended layers
  const layerSpecs = [
    {
      path: `${ROOT}/${FLOOR_TEXTURES.cracked}`,
      tint: "#7e6b53",
      fn: (px, py) => {
        const cx = (px / maskRes) * cells, cy = (py / maskRes) * cells;
        return Math.max(0, (fbm(cx, cy, 11, 3.4) - 0.36) * 2.1);
      }
    },
    {
      path: `${ROOT}/${FLOOR_TEXTURES.grass}`,
      tint: "#606a41",
      fn: (px, py) => {
        const cx = (px / maskRes) * cells, cy = (py / maskRes) * cells;
        const d = Math.hypot(cx - center, cy - center);
        if (d < 8.0) return 0;
        return Math.max(0, (fbm(cx, cy, 29, 2.8) - 0.5) * 2.2);
      }
    },
    {
      path: `${ROOT}/${FLOOR_TEXTURES.cobble}`,
      tint: "#938876",
      fn: (px, py) => {
        const cx = (px / maskRes) * cells, cy = (py / maskRes) * cells;
        const d = Math.hypot(cx - center, cy - center);
        const ring = Math.max(0, 1 - Math.abs(d - 4.9) / 2.6);
        return ring * Math.min(1, fbm(cx, cy, 43, 2.6) * 1.45);
      }
    },
    {
      path: `${ROOT}/${FLOOR_TEXTURES.mud}`,
      tint: "#574a3c",
      fn: (px, py) => {
        const cx = (px / maskRes) * cells, cy = (py / maskRes) * cells;
        if (moatPolys.some(poly => inPolygon(poly, cx, cy))) return 0.92;
        return Math.max(0, (fbm(cx, cy, 67, 2.2) - 0.56) * 1.9);
      }
    }
  ];

  const layerCanvas = raster(data.width, data.height);
  for (const spec of layerSpecs) {
    const bmp = await files.bitmap(spec.path);
    const mask = makeMaskCanvas(maskRes, spec.fn);
    layerCanvas.globalCompositeOperation = "source-over";
    layerCanvas.clearRect(0, 0, data.width, data.height);
    fillTexture(layerCanvas, bmp, 4 * grid, 0, 0, data.width, data.height, spec.tint);
    layerCanvas.globalCompositeOperation = "destination-in";
    layerCanvas.imageSmoothingEnabled = true;
    layerCanvas.imageSmoothingQuality = "high";
    layerCanvas.drawImage(mask, 0, 0, data.width, data.height);
    floor.drawImage(layerCanvas.canvas, 0, 0);
  }

  // Deep moat chasm shadows & sloped embankment edges (-5 ft)
  for (const poly of moatPolys) {
    floor.save();
    floor.beginPath();
    poly.forEach(([px, py], i) => {
      if (i === 0) floor.moveTo(px * grid, py * grid);
      else floor.lineTo(px * grid, py * grid);
    });
    floor.closePath();
    floor.fillStyle = "rgba(8, 7, 6, 0.42)";
    floor.fill();
    floor.clip();
    floor.shadowColor = "rgba(0, 0, 0, 0.92)";
    floor.shadowBlur = 42;
    floor.shadowOffsetX = 12;
    floor.shadowOffsetY = 14;
    floor.lineWidth = 26;
    floor.strokeStyle = "rgba(10, 8, 6, 0.85)";
    floor.stroke();
    floor.restore();
  }

  // Soft cast shadows beneath elevated bridges (+10 ft) and central redoubt (+15 ft)
  for (const poly of elevatedPolys) {
    floor.save();
    floor.beginPath();
    poly.forEach(([px, py], i) => {
      if (i === 0) floor.moveTo(px * grid, py * grid);
      else floor.lineTo(px * grid, py * grid);
    });
    floor.closePath();
    floor.shadowColor = "rgba(0, 0, 0, 0.78)";
    floor.shadowBlur = 32;
    floor.shadowOffsetX = 16;
    floor.shadowOffsetY = 18;
    floor.fillStyle = "rgba(0, 0, 0, 0.35)";
    floor.fill();
    floor.restore();
  }

  // Gear-shield track ring (recessed metal groove + 45° brass ticks)
  const cxPx = data.width / 2, cyPx = data.height / 2, trackR = 5.0 * grid;
  floor.save();
  floor.strokeStyle = "rgba(10, 9, 7, 0.65)";
  floor.lineWidth = Math.round(grid * 0.24);
  floor.beginPath();
  floor.arc(cxPx, cyPx, trackR, 0, Math.PI * 2);
  floor.stroke();

  floor.strokeStyle = "rgba(225, 170, 75, 0.42)";
  floor.lineWidth = Math.max(6, Math.round(grid * 0.08));
  floor.setLineDash([Math.round(grid * 0.38), Math.round(grid * 0.24)]);
  floor.beginPath();
  floor.arc(cxPx, cyPx, trackR, 0, Math.PI * 2);
  floor.stroke();
  floor.restore();

  // Scorch & blast craters in tactical zones + atmospheric edge vignette
  for (const [sx, sy, sr] of [[8.2, 8.2, 1.5], [15.8, 8.2, 1.5], [15.8, 15.8, 1.5], [8.2, 15.8, 1.5], [12, 12, 2.2]]) {
    const g = floor.createRadialGradient(sx * grid, sy * grid, 0, sx * grid, sy * grid, sr * grid);
    g.addColorStop(0, "rgba(10, 8, 6, 0.45)");
    g.addColorStop(1, "rgba(10, 8, 6, 0)");
    floor.fillStyle = g;
    floor.beginPath();
    floor.arc(sx * grid, sy * grid, sr * grid, 0, Math.PI * 2);
    floor.fill();
  }

  const vig = floor.createRadialGradient(cxPx, cyPx, data.width * 0.32, cxPx, cyPx, data.width * 0.72);
  vig.addColorStop(0, "rgba(0, 0, 0, 0)");
  vig.addColorStop(1, "rgba(5, 5, 7, 0.56)");
  floor.fillStyle = vig;
  floor.fillRect(0, 0, data.width, data.height);

  return floor;
}

export async function prepareScene(picker, data) {
  const files = sceneryFiles(picker);
  const ground = data.tiles.filter(tile => terrainTag(tile, "grunt"));
  const x = Math.min(...ground.map(tile => tile.x));
  const y = Math.min(...ground.map(tile => tile.y));
  const grid = data.grid.size;

  const floor = await paintOrganicBattlefield(data, files);
  data.background.src = await files.save(floor, "pole.webp");

  const backdrop = await buildBackdrop(picker, data, { x, y, width: data.width, height: data.height, padding: Math.min(x, y) }, files);
  const isSurface = tile => Number.isFinite(tile.flags.world?.arenaVojnaSurface);
  const surfaces = await assembleSurfaces(data.tiles.filter(isSurface), files, grid);
  data.tiles = data.tiles.filter(tile => !terrainTag(tile, "grunt") && !terrainTag(tile, "vojna-okruga") && !isSurface(tile));
  for (const tile of data.tiles) {
    const bitmap = await files.bitmap(tile.texture.src);
    const centerX = tile.x + tile.width / 2;
    const centerY = tile.y + tile.height / 2;
    const stretch = ["palisade", "curb", "wall", "barricade", "stairs"].some(tag => terrainTag(tile, tag));
    const scale = stretch ? tile.width / bitmap.width : Math.min(tile.width / bitmap.width, tile.height / bitmap.height);
    tile.width = bitmap.width * scale;
    tile.height = bitmap.height * scale;
    tile.x = centerX - tile.width / 2;
    tile.y = centerY - tile.height / 2;
  }
  data.tiles.push(...surfaces, backdrop);
  return data;
}
