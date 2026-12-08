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
