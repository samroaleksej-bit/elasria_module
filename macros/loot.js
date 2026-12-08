(async () => {
  if (!game.user.isGM || (game.users.activeGM && game.users.activeGM.id !== game.user.id)) {
    return ui.notifications.warn("Таблицы создаёт активный ведущий.");
  }
  if (game.system.id !== "dnd5e") return ui.notifications.warn("Таблицы «Войны» рассчитаны на dnd5e.");
  if (globalThis.arenaVojnaBuildingTables) return ui.notifications.warn("Таблицы уже создаются.");
  globalThis.arenaVojnaBuildingTables = true;
  const ID = "arena-vojna";
  const REV = "fifthpendium-dmg2024-v1";
  const CATEGORY = { Оружие:"⚔️ Оружие", Защита:"🛡️ Защита", Расходники:"🧪 Расходники" };
  try {
    if (!game.packs.get("fifthpendium.items")) throw new Error("Включи Fifthpendium D&D 2024 с паком «Снаряжение».");
    const response = await fetch("modules/arena-vojna/loot.json");
    if (!response.ok) throw new Error(`Таблицы не загрузились (HTTP ${response.status}).`);
    const { items, fighters } = await response.json();
    const documents = new Map();
    for (const [key,entry] of Object.entries(items)) {
      const doc = await fromUuid(entry.uuid);
      if (doc?.documentName !== "Item") throw new Error(`В Fifthpendium отсутствует «${entry.name}» (${entry.uuid}).`);
      documents.set(key,doc);
    }

    const folderName = "Лут Арены · Война";
    const dir = game.folders.find(f => f.type === "RollTable" && f.name === folderName && !f.folder)
      ?? await Folder.create({ name:folderName, type:"RollTable" });
    let made = 0, updated = 0;
    for (const fighter of fighters) {
      for (const [category,keys] of Object.entries(fighter.tables)) {
        const label = CATEGORY[category];
        const key = `${fighter.id}:${category}`;
        const marked = game.tables.find(table => table.getFlag(ID,"lootTable") === key);
        const metadata = { actor:`Actor.${fighter.id}`, name:fighter.name, category:label, arena:"vojna" };
        const name = `Война | ${fighter.name} | ${label}`;
        if (marked?.getFlag(ID,"lootRevision") === REV) {
          const old = marked.getFlag("world","arenaLoot");
          if (old?.arena === "vojna" && old.actor === metadata.actor && old.category === metadata.category && marked.folder?.id === dir.id) continue;
          await marked.update({ name, folder:dir.id, "flags.world.arenaLoot":metadata });
          updated++;
          continue;
        }
        const results = keys.map((id,index) => {
          const { img,uuid } = documents.get(id);
          const name = items[id].name;
          return { type:"document", name,img,documentUuid:uuid,weight:1,range:[index+1,index+1],drawn:false };
        });
        const data = { name, folder:dir.id, formula:`1d${results.length}`, replacement:false, displayRoll:false, results,
          flags:{ [ID]:{ lootTable:key, actorId:fighter.id,category,lootRevision:REV }, world:{ arenaLoot:metadata } } };
        if (marked) {
          await marked.update(data);
          updated++;
        } else {
          await RollTable.create(data);
          made++;
        }
      }
    }
    ui.notifications.info(`Лут «Войны»: создано ${made}, обновлено ${updated}. Таблицы в папке «${folderName}».`);
  } catch (error) {
    console.error("Война: таблицы лута",error);
    ui.notifications.error(`Не удалось создать таблицы: ${error.message}`);
  } finally {
    globalThis.arenaVojnaBuildingTables = false;
  }
})();
