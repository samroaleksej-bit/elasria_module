/* Шоу-арена: ставит в мир макросы и плейлисты из модуля.
   Ничего не перезаписывает: создаёт только то, чего в мире ещё нет (по имени, внутри папки «Шоу-арена»). */
const MID = "arena-show";
const FOLDER = "Шоу-арена";
const base = () => `modules/${MID}`;

async function folder(type) {
  return game.folders.find((f) => f.type === type && f.name === FOLDER && !f.folder)
    ?? Folder.create({ name: FOLDER, type, color: "#e8c46a" });
}

async function installMacros() {
  const list = await (await fetch(`${base()}/macros/index.json`)).json();
  const dir = await folder("Macro");
  const made = [];
  for (const m of list) {
    // «Рандом лут» ищется макросом Б по имени во всём мире, поэтому дубль не создаём нигде
    if (game.macros.find((x) => x.name === m.name && (x.folder?.id === dir.id || m.name === "Рандом лут"))) continue;
    const command = await (await fetch(`${base()}/macros/${m.file}`)).text();
    await Macro.create({ name: m.name, type: "script", command, folder: dir.id, img: "icons/svg/dice-target.svg", flags: { [MID]: { file: m.file } } });
    made.push(m.name);
  }
  return made;
}

async function installPlaylists() {
  const list = await (await fetch(`${base()}/music/index.json`)).json();
  const dir = await folder("Playlist");
  const made = [];
  for (const p of list) {
    if (game.playlists.find((x) => x.name === p.name && x.folder?.id === dir.id)) continue;
    await Playlist.create({
      name: p.name, folder: dir.id, mode: CONST.PLAYLIST_MODES.SHUFFLE, description: "Music: Kevin MacLeod (incompetech.com), CC BY 4.0",
      sounds: p.sounds.map((s) => ({ name: s.name, path: `${base()}/music/${s.file}`, repeat: false, volume: 0.5 }))
    });
    made.push(p.name);
  }
  return made;
}

async function install() {
  if (!game.user.isGM) return ui.notifications.warn("Шоу-арена: ставить может только ведущий.");
  try {
    const macros = await installMacros();
    const lists = await installPlaylists();
    ui.notifications.info(`Шоу-арена: добавлено макросов - ${macros.length}, плейлистов - ${lists.length}. Папка «${FOLDER}».`);
    return { macros, playlists: lists };
  } catch (e) {
    console.error("arena-show", e);
    ui.notifications.error("Шоу-арена: не получилось поставить, подробности в консоли (F12).");
  }
}

Hooks.once("init", () => {
  game.settings.register(MID, "installed", { scope: "world", config: false, type: String, default: "" });
});

Hooks.once("ready", async () => {
  globalThis.ArenaShow = { install };
  if (!game.user.isGM || game.users.activeGM?.id !== game.user.id) return;
  const v = game.modules.get(MID)?.version ?? "";
  if (game.settings.get(MID, "installed") === v) return;
  if (await install()) await game.settings.set(MID, "installed", v);
});
