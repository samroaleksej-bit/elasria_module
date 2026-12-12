const ROOT = "fa-nexus-assets";
const CDN = "https://r2-public.forgotten-adventures.net/assets/free_assets/";
const SOURCE = "data";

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
  ctx.globalCompositeOperation = "multiply";
  ctx.fillStyle = tint;
  ctx.fillRect(x, y, width, height);
  ctx.globalCompositeOperation = "source-over";
}

function sceneryFiles(picker) {
  const dir = `worlds/${game.world.id}/assets/arena-vojna/city-layout-v1`;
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
  fillTexture(ctx, await files.bitmap(ground.texture.src), 4 * grid, 0, 0, ctx.canvas.width, ctx.canvas.height, "#77664f");
  const rubble = await files.bitmap(stone.texture.src);
  ctx.save();
  ctx.globalAlpha = 0.6;
  for (const [left, top, w, h] of [
    [0, 0, padding, padding], [padding + width, 0, padding, padding],
    [0, padding + height, padding, padding], [padding + width, padding + height, padding, padding]
  ]) fillTexture(ctx, rubble, 4 * grid, left, top, w, h, "#685a4a");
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
    ctx.clip();
    fillTexture(ctx, await files.bitmap(first.texture.src), 4 * grid, 0, 0, width, height, first.texture.tint);
    const src = await files.save(ctx, `nastil-${tag}.webp`);
    surfaces.push({
      ...first, x, y, width, height, locked: false,
      texture: { ...first.texture, src, tint: "#ffffff" },
      flags: { ...first.flags, world: { ...first.flags.world, arenaVojnaSurfaceShape: shape } }
    });
  }
  return surfaces;
}

export async function prepareScene(picker, data) {
  const files = sceneryFiles(picker);
  const ground = data.tiles.filter(tile => terrainTag(tile, "grunt"));
  const x = Math.min(...ground.map(tile => tile.x));
  const y = Math.min(...ground.map(tile => tile.y));
  const grid = data.grid.size;
  const floor = raster(data.width, data.height);
  for (const tile of ground) {
    fillTexture(floor, await files.bitmap(tile.texture.src), 4 * grid,
      tile.x - x, tile.y - y, tile.width, tile.height, tile.texture.tint);
  }
  // Subtle circular gear track marking where the 4 rotating siege shields travel.
  floor.save();
  floor.strokeStyle = "rgba(245, 185, 85, 0.32)";
  floor.lineWidth = Math.max(8, Math.round(grid * 0.14));
  floor.setLineDash([Math.round(grid * 0.35), Math.round(grid * 0.25)]);
  floor.beginPath();
  floor.arc(data.width / 2, data.height / 2, 5.0 * grid, 0, Math.PI * 2);
  floor.stroke();
  floor.restore();

  data.background.src = await files.save(floor, "pole.webp");
  const backdrop = await buildBackdrop(picker, data, { x, y, width: data.width, height: data.height, padding: Math.min(x, y) }, files);
  const isSurface = tile => Number.isFinite(tile.flags.world?.arenaVojnaSurface);
  const surfaces = await assembleSurfaces(data.tiles.filter(isSurface), files, grid);
  data.tiles = data.tiles.filter(tile => !terrainTag(tile, "grunt") && !terrainTag(tile, "vojna-okruga") && !isSurface(tile));
  for (const tile of data.tiles) {
    const bitmap = await files.bitmap(tile.texture.src);
    const centerX = tile.x + tile.width / 2;
    const centerY = tile.y + tile.height / 2;
    const alongWall = ["palisade", "curb", "wall", "barricade"].some(tag => terrainTag(tile, tag));
    const scale = alongWall ? tile.width / bitmap.width : Math.min(tile.width / bitmap.width, tile.height / bitmap.height);
    tile.width = bitmap.width * scale;
    tile.height = bitmap.height * scale;
    tile.x = centerX - tile.width / 2;
    tile.y = centerY - tile.height / 2;
  }
  data.tiles.push(...surfaces, backdrop);
  return data;
}
