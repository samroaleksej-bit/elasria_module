import { installMedia } from "./war-media.js";

const ID = "arena-vojna";
const NAME = "Война";
const musicSlugs = ["banner", "mines", "shell", "oath", "battle"];
let pendingInstall;
let pendingMusic = Promise.resolve();
let lootBusy = false;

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
function html(value) {
  return String(value).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
}

async function installScene() {
  if (game.scenes.find(scene => scene.getFlag("world", "arenaVojna"))) return 0;
  const data = await get("scene.json");
  const dir = await folder("Scene");
  data.folder = dir.id;
  await Scene.create(data);
  return 1;
}
async function installMacros() {
  const list = await get("macros/index.json");
  const dir = await folder("Macro");
  let changes = 0;
  for (const { id, name } of list) {
    const command = await get(`macros/${id}.js`, true);
    const existing = find("macro", id, game.macros);
    if (existing) {
      if (existing.command === command) continue;
      await existing.update({ command });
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
async function installLoot() {
  const { items, fighters } = await get("loot.json");
  const revision = "official-dnd5e-5.1.10";
  const documents = new Map();
  // Resolve the full catalogue before changing any tables.
  for (const [key, entry] of Object.entries(items)) {
    const item = await fromUuid(entry.uuid);
    if (item?.documentName !== "Item") {
      throw new Error(`Официальный предмет «${entry.name}» не найден: ${entry.uuid}`);
    }
    documents.set(key, item);
  }
  const dir = await folder("RollTable");
  let tables = 0;
  for (const fighter of fighters) {
    for (const [category, keys] of Object.entries(fighter.tables)) {
      const key = `${fighter.id}:${category}`;
      const existing = find("lootTable", key, game.tables);
      if (existing?.getFlag(ID, "lootRevision") === revision) continue;
      const results = keys.map((id,index) => {
        const { name,img,uuid } = documents.get(id);
        return { type: "document", name, img, documentUuid: uuid, weight: 1,
          range: [index+1,index+1], drawn: false };
      });
      const fields = { formula: `1d${results.length}`, replacement: false, displayRoll: false, results,
        flags: { [ID]: { lootTable: key, actorId: fighter.id, category, lootRevision: revision } } };
      if (existing) await existing.update(fields);
      else await RollTable.create({ ...fields, name: `Война | ${fighter.name} | ${category}`, folder: dir.id });
      tables++;
    }
  }
  return { tables };
}

function install() {
  if (!requireManager()) return;
  if (game.system.id !== "dnd5e") return ui.notifications.warn("«Война» рассчитана на dnd5e.");
  return pendingInstall ??= (async () => {
    const scenes = await installScene();
    const macros = await installMacros();
    const playlists = await installPlaylists();
    const { tables } = await installLoot();
    ui.notifications.info(`Война: создано сцен ${scenes}, обновлено макросов ${macros}, плейлистов ${playlists}, таблиц лута ${tables}.`);
    return { scenes,macros,playlists,tables };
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
async function grant(actor, actorId, category) {
  if (!requireManager()) return;
  if (lootBusy) return ui.notifications.warn("Дождись завершения предыдущей выдачи.");
  lootBusy = true;
  try {
    const table = find("lootTable", `${actorId}:${category}`, game.tables);
    if (!table) return ui.notifications.warn("Для этого бойца и категории нет таблицы «Войны».");
    const available = [...table.results].filter(result => !result.drawn);
    if (!available.length) return ui.notifications.warn("В этой категории всё уже разобрано.");
    const result = available[Math.floor(Math.random()*available.length)];
    const item = await fromUuid(result.documentUuid);
    if (item?.documentName !== "Item") return ui.notifications.warn("Исходный предмет недоступен.");
    const data = item.toObject();
    delete data._id;
    delete data.folder;
    await table.updateEmbeddedDocuments("TableResult", [{ _id: result.id, drawn: true }]);
    try {
      await actor.createEmbeddedDocuments("Item", [data]);
    } catch (error) {
      await table.updateEmbeddedDocuments("TableResult", [{ _id: result.id, drawn: false }]);
      throw error;
    }
    const recipients = game.users.filter(user => user.active &&
      (user.isGM || actor.testUserPermission(user, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER))).map(user => user.id);
    await ChatMessage.create({ whisper: recipients,
      content: `<p><b>[Loot] Рандом выдан</b></p><p>Актёр: ${html(actor.name)} (${html(actor.uuid)})</p><p>Категория: ${html(category)}</p><p>Предмет: <b>${html(item.name)}</b></p>` });
    ui.notifications.info(`${actor.name} получает «${item.name}».`);
  } finally {
    lootBusy = false;
  }
}
async function resetLoot() {
  if (!requireManager()) return;
  if (lootBusy) return ui.notifications.warn("Дождись завершения выдачи.");
  lootBusy = true;
  try {
    let count = 0;
    for (const table of game.tables.filter(entry => entry.getFlag(ID, "lootTable"))) {
      const drawn = table.results.filter(result => result.drawn).map(result => ({ _id:result.id, drawn:false }));
      if (drawn.length) await table.updateEmbeddedDocuments("TableResult", drawn);
      count += drawn.length;
    }
    ui.notifications.info(`Лут «Войны» сброшен: свободно ещё ${count} позиций.`);
  } finally {
    lootBusy = false;
  }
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
  globalThis.ArenaVojna = { install,play,grant,resetLoot,chooseMedia };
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
