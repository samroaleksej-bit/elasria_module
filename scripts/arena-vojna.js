import { installMedia } from "./war-media.js";
import { checkAssets, downloadAssets } from "./war-map.js";
import { runEncounter } from "./war-encounters.js";

const ID = "arena-vojna";
const NAME = "Война";
const musicSlugs = ["banner", "mines", "shell", "oath", "battle"];
let pendingInstall;
let pendingMusic = Promise.resolve();

async function get(path, text = false) {
  const res = await fetch(`modules/${ID}/${path}`);
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return text ? res.text() : res.json();
}

async function folder(type) {
  return game.folders.find(entry => entry.type === type && entry.name === NAME && !entry.folder)
    ?? Folder.create({ name: NAME, type, color: "#9a623d" });
}
function canManage() {
  return game.user.isGM && (!game.users.activeGM || game.users.activeGM.id === game.user.id);
}
function requireManager() {
  if (canManage()) return true;
  ui.notifications.warn("«Война»: действие выполняет активный ведущий.");
  return false;
}
function find(key, value, collection) {
  return collection.find(doc => doc.getFlag(ID, key) === value);
}
let pendingScene;
let pendingAssets;
function picker() {
  return foundry.applications.apps.FilePicker.implementation;
}
function fetchAssets() {
  if (!requireManager()) return;
  return pendingAssets ??= (async () => {
    const assets = await get("fa-assets.json");
    ui.notifications.info("«Война»: докачиваю ассеты FA Nexus.");
    const { uploaded, skipped, failed } = await downloadAssets(picker(), assets);
    if (failed.length) throw new Error(`Не скачались ${failed.length}: ${failed.map(path => path.split("/").at(-1)).join(", ")}`);
    ui.notifications.info(`Ассеты FA Nexus: скачано ${uploaded}, уже на сервере ${skipped}.`);
  })().catch(reportMapError).finally(() => { pendingAssets = undefined; });
}
function reportMapError(error) {
  console.error(ID, error);
  ui.notifications.error(`«Война»: ${error.message}`);
}
function buildScene() {
  if (!requireManager()) return;
  return pendingScene ??= (async () => {
    await pendingAssets;
    const missing = await checkAssets(picker(), await get("fa-assets.json"));
    if (missing.length) throw new Error(`Не хватает ассетов FA Nexus (${missing.length}). Запусти «Война • Докачать ассеты».`);
    const data = await get("scene.json");
    const originalName = data.name;
    const used = new Set(game.scenes.map(scene => scene.name));
    for (let n = 2; used.has(data.name); n++) data.name = `${originalName} ${n}`;
    data.folder = (await folder("Scene")).id;
    const scene = await Scene.create(data);
    try {
      const thumbnail = await scene.createThumbnail();
      if (thumbnail?.thumb) await scene.update({ thumb: thumbnail.thumb });
    } catch (error) {
      console.warn(ID, "миниатюра сцены", error);
    }
    await scene.view();
    ui.notifications.info(`Сцена «${scene.name}» собрана.`);
  })().catch(reportMapError).finally(() => { pendingScene = undefined; });
}
async function restoreBackdrop() {
  if (!requireManager()) return;
  const scene = canvas.scene;
  if (!scene?.getFlag(ID, "scene")) return ui.notifications.warn("Открой новую сцену «Война».");
  try {
    const template = await get("scene.json");
    const backdrop = template.tiles.filter(tile => Number.isInteger(tile.flags[ID]?.backdrop));
    const existing = new Map(scene.tiles.filter(tile => Number.isInteger(tile.getFlag(ID, "backdrop")))
      .map(tile => [tile.getFlag(ID, "backdrop"), tile]));
    const missing = backdrop.filter(tile => !existing.has(tile.flags[ID].backdrop));
    const visible = [...existing.values()].filter(tile => !tile.hidden);
    if (missing.length) await scene.createEmbeddedDocuments("Tile", missing);
    if (visible.length) await scene.updateEmbeddedDocuments("Tile", visible.map(tile => ({ _id: tile.id, hidden: true })));
    ui.notifications.info("Задний фон доступен ведущему.");
  } catch (error) {
    reportMapError(error);
  }
}
async function installMacros() {
  const list = await get("macros/index.json");
  const dir = await folder("Macro");
  let changes = 0;
  for (const { id, name, oldName } of list) {
    const command = await get(`macros/${id}.js`, true);
    const existing = find("macro", id, game.macros);
    if (existing) {
      const changes = {};
      if (existing.command !== command) changes.command = command;
      if (oldName && existing.name === oldName) changes.name = name;
      if (!Object.keys(changes).length) continue;
      await existing.update(changes);
    } else {
      await Macro.create({ type: "script", name, command, folder: dir.id,
        flags: { [ID]: { macro: id } } });
    }
    changes++;
  }
  return changes;
}
async function installPlaylists() {
  const entries = await get("playlists.json");
  const dir = await folder("Playlist");
  const description = "Музыка из личной подборки ведущего. См. «Саундтрек Войны» для сведений об авторах.";
  let changes = 0;
  for (const entry of entries) {
    const sounds = entry.tracks.map(track => ({
      name: track.name, path: track.path, repeat: false, volume: .32, fade: 1500
    }));
    const existing = find("playlist", entry.slug, game.playlists);
    if (existing) {
      const paths = new Set(existing.sounds.map(sound => sound.path));
      const missing = sounds.filter(sound => !paths.has(sound.path));
      if (!missing.length) continue;
      await existing.createEmbeddedDocuments("PlaylistSound", missing);
    } else {
      await Playlist.create({ name: `Война • ${entry.title}`, folder: dir.id,
        mode: CONST.PLAYLIST_MODES.SEQUENTIAL, fade: 1500, description, sounds,
        flags: { [ID]: { playlist: entry.slug } } });
    }
    changes++;
  }
  return changes;
}
function install() {
  if (!requireManager()) return;
  if (game.system.id !== "dnd5e") return ui.notifications.warn("«Война» рассчитана на dnd5e.");
  return pendingInstall ??= (async () => {
    const macros = await installMacros();
    const playlists = await installPlaylists();
    ui.notifications.info(`Война: обновлено макросов ${macros}, плейлистов ${playlists}.`);
    return { macros, playlists };
  })().finally(() => { pendingInstall = undefined; });
}

function play(slug) {
  if (!requireManager()) return;
  if (slug !== null && !musicSlugs.includes(slug)) throw new Error("Неизвестный плейлист «Войны».");
  const next = pendingMusic.catch(() => {}).then(async () => {
    const all = game.playlists.filter(entry => musicSlugs.includes(entry.getFlag(ID, "playlist")));
    const target = slug === null ? null : all.find(entry => entry.getFlag(ID, "playlist") === slug);
    if (slug !== null && !target) {
      ui.notifications.warn("Плейлист «Войны» не найден. Запусти ArenaVojna.install().");
      return;
    }
    for (const entry of all) {
      if (entry !== target && entry.playing) await entry.stopAll();
    }
    if (target && !target.playing) await target.playAll();
  });
  pendingMusic = next;
  return next;
}
let mediaBusy = false;
async function chooseMedia() {
  if (!requireManager()) return;
  if (mediaBusy) return ui.notifications.warn("Загрузка медиа уже идёт.");
  const zip = await foundry.applications.api.DialogV2.prompt({
    window: { title: "Война — загрузка карты и музыки" },
    content: '<p>Выбери ZIP «Война - медиа для сервера». Foundry разложит 17 файлов по своим папкам.</p><input name="archive" type="file" accept=".zip,application/zip" required>',
    ok: { label: "Загрузить", callback: (_event, button) => button.form.elements.archive.files[0] },
    rejectClose: false
  });
  if (!zip || mediaBusy) return;
  mediaBusy = true;
  ui.notifications.info("«Война»: загружаю карту и музыку. Оставь вкладку открытой.");
  try {
    const expected = await get("media.json");
    const picker = foundry.applications.apps.FilePicker.implementation;
    const { uploaded, skipped } = await installMedia(zip,expected,picker);
    await install();
    ui.notifications.info(`Медиа «Войны» готовы: загружено ${uploaded}, уже было ${skipped}.`);
  } catch (error) {
    console.error(ID,error);
    ui.notifications.error(`Не удалось загрузить медиа «Войны»: ${error.message}`);
  } finally {
    mediaBusy = false;
  }
}

Hooks.once("init", () => {
  game.settings.register(ID, "installed", { scope: "world", config: false, type: String, default: "" });
});
Hooks.once("ready", async () => {
  globalThis.ArenaVojna = { install, play, chooseMedia, runEncounter, fetchAssets, buildScene, restoreBackdrop };
  if (!canManage() || game.system.id !== "dnd5e") return;
  const version = game.modules.get(ID).version;
  if (game.settings.get(ID, "installed") === version) return;
  try {
    if (await install()) await game.settings.set(ID, "installed", version);
  } catch (error) {
    console.error(ID,error);
    ui.notifications.error("«Война»: установка остановлена. Подробности в консоли, повтор — ArenaVojna.install().");
  }
});
