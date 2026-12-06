/* Арена: Безымянный город. При первом входе ведущего ставит в мир сцену, макросы и плейлисты из модуля.
   Создаёт то, чего в мире ещё нет, и обновляет свои макросы до версии модуля; сцену и плейлисты не трогает. Повторить вручную: ArenaGorod.install() */
const MID = "arena-gorod";
const FOLDER = "Город";
const base = () => `modules/${MID}`;
const get = async (p, text = false) => { const r = await fetch(`${base()}/${p}`); if (!r.ok) throw new Error(`${p}: ${r.status}`); return text ? r.text() : r.json(); };
const folder = async (type) => game.folders.find((f) => f.type === type && f.name === FOLDER && !f.folder) ?? Folder.create({ name: FOLDER, type, color: "#7a4bb5" });

async function installScene() {
  if (game.scenes.find((s) => s.getFlag(MID, "scene"))) return 0;
  const data = await get("scene.json");
  data.flags = { ...(data.flags ?? {}), [MID]: { scene: true } };
  const scene = await Scene.create(data);
  try { const t = await scene.createThumbnail(); await scene.update({ thumb: t.thumb }); } catch (e) { console.warn(MID, "миниатюра сцены не создана", e); }
  return 1;
}

async function installMacros() {
  const list = await get("macros/index.json"); const dir = await folder("Macro"); let n = 0;
  for (const m of list) {
    const command = await get(`macros/${m.file}`, true), old = game.macros.find((x) => x.getFlag(MID, "file") === m.file);
    if (old) { if (old.command !== command) { await old.update({ command }); n++; } continue; }      // свой макрос из прошлой версии обновляем
    await Macro.create({ name: m.name, type: "script", command, folder: dir.id, img: m.img, flags: { [MID]: { file: m.file } } }); n++;
  }
  return n;
}

async function installPlaylists() {
  const list = await get("playlists.json"); const dir = await folder("Playlist"); let n = 0;
  for (const p of list) {
    if (game.playlists.find((x) => x.getFlag("world", "arenaGorod") === p.slug)) continue;      // по этому флагу макросы энкаунтеров находят свой плейлист
    await Playlist.create({ name: p.name, folder: dir.id, mode: CONST.PLAYLIST_MODES.SEQUENTIAL, fade: 1500, description: "Музыка: авторы Pixabay, Pixabay Content License",
      flags: { world: { arenaGorod: p.slug } }, sounds: p.tracks.map((t) => ({ name: t.name, path: t.path, repeat: false, volume: 0.5, fade: 1500 })) }); n++;
  }
  return n;
}

// Тайлы города прячем прозрачностью, а не «скрыто»: скрытый тайл ведущий видит полупрозрачным, и он попадает на стрим.
// Сцены, собранные прошлыми версиями, переводим на новый способ: всё, что было скрыто, становится видимым с прозрачностью 0.
async function fixHiddenTiles() {
  const TAGS = ["ogon", "ruiny", "dom", "krysha"]; let n = 0;
  for (const scene of game.scenes) {
    const upd = scene.tiles.filter((t) => t.hidden && (t.flags?.tagger?.tags ?? []).some((x) => TAGS.includes(x) || x.startsWith("vnutri-")))
      .map((t) => ({ _id: t.id, hidden: false, alpha: 0 }));
    if (upd.length) { await scene.updateEmbeddedDocuments("Tile", upd); n += upd.length; }
  }
  if (n) ui.notifications.info(`Безымянный город: скрытые тайлы переведены на прозрачность - ${n}.`);
  return n;
}

async function install() {
  if (!game.user.isGM) return ui.notifications.warn("Город: ставить может только ведущий.");
  try {
    const s = await installScene(), m = await installMacros(), p = await installPlaylists();
    ui.notifications.info(`Безымянный город: сцен - ${s}, макросов - ${m}, плейлистов - ${p}. Папки «${FOLDER}».`);
    return { scenes: s, macros: m, playlists: p };
  } catch (e) {
    console.error(MID, e);
    ui.notifications.error("Город: не получилось поставить, подробности в консоли (F12).");
  }
}

Hooks.once("init", () => { game.settings.register(MID, "installed", { scope: "world", config: false, type: String, default: "" }); });
Hooks.once("ready", async () => {
  globalThis.ArenaGorod = { install, fixHiddenTiles };
  if (!game.user.isGM || game.users.activeGM?.id !== game.user.id) return;
  const v = game.modules.get(MID)?.version ?? "";
  try { await fixHiddenTiles(); } catch (e) { console.error(MID, "тайлы не переведены на прозрачность", e); }
  if (game.settings.get(MID, "installed") === v) return;
  if (await install()) await game.settings.set(MID, "installed", v);
});
