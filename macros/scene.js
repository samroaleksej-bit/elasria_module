(async () => {
  if (!game.user.isGM || (game.users.activeGM && game.users.activeGM.id !== game.user.id)) {
    return ui.notifications.warn("Сцену собирает активный ведущий.");
  }
  if (!game.modules.get("arena-vojna")?.active) return ui.notifications.warn("Включи модуль «Арена: Война».");
  if (globalThis.arenaVojnaBuildingScene) return ui.notifications.warn("Сцена уже собирается.");
  globalThis.arenaVojnaBuildingScene = true;
  try {
    const response = await fetch("modules/arena-vojna/scene.json");
    if (!response.ok) throw new Error("Шаблон сцены не загрузился из модуля «Война».");
    const data = await response.json();
    const picker = foundry.applications.apps.FilePicker.implementation;
    const folderName = "arena-vojna/assets";
    const listing = await picker.browse("data",folderName).catch(() => null);
    const names = new Set((listing?.files ?? []).map(path => decodeURIComponent(path.split("/").at(-1))));
    if (!names.has("pole-boya.webp") || !names.has("loot.webp")) {
      return ui.notifications.warn("Сначала запусти макрос «Докачать ассеты Войны».");
    }
    delete data._id;
    const name = data.name;
    const used = new Set(game.scenes.map(scene => scene.name));
    for (let n=2; used.has(data.name); n++) data.name = `${name} ${n}`;
    const folder = game.folders.find(f => f.type === "Scene" && f.name === "Война" && !f.folder)
      ?? await Folder.create({ name:"Война", type:"Scene", color:"#9a623d" });
    data.folder = folder.id;
    const scene = await Scene.create(data);
    try {
      const thumbnail = await scene.createThumbnail();
      if (thumbnail?.thumb) await scene.update({ thumb:thumbnail.thumb });
    } catch (error) {
      console.warn("Война: миниатюра сцены",error);
    }
    await scene.view();
    ui.notifications.info(`Сцена «${scene.name}» собрана.`);
  } catch (error) {
    console.error("Война: сборка сцены",error);
    ui.notifications.error(`Не удалось собрать сцену «Война»: ${error.message}`);
  } finally {
    globalThis.arenaVojnaBuildingScene = false;
  }
})();
