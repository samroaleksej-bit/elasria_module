(async () => {
  if (!game.user.isGM || (game.users.activeGM && game.users.activeGM.id !== game.user.id)) {
    return ui.notifications.warn("Таблицы создаёт активный ведущий.");
  }
  if (game.system.id !== "dnd5e") return ui.notifications.warn("Таблицы «Войны» рассчитаны на dnd5e.");
  if (globalThis.arenaVojnaBuildingTables) return ui.notifications.warn("Таблицы уже создаются.");
  globalThis.arenaVojnaBuildingTables = true;
  const ID = "arena-vojna";
  const REV = "official-dnd5e-5.1.10";
  const CATEGORY = { Оружие:"⚔️ Оружие", Защита:"🛡️ Защита", Расходники:"🧪 Расходники" };
  const { items,fighters } = {
  "items": {
    "javelin": {
      "uuid": "Compendium.dnd5e.equipment24.Item.dmgJavelinOfLigh",
      "name": "Метательное копьё молнии"
    },
    "missile": {
      "uuid": "Compendium.dnd5e.equipment24.Item.dmgWandOfMagicMi",
      "name": "Палочка волшебных снарядов"
    },
    "web": {
      "uuid": "Compendium.dnd5e.equipment24.Item.dmgWandOfWeb0000",
      "name": "Палочка паутины"
    },
    "circlet": {
      "uuid": "Compendium.dnd5e.equipment24.Item.dmgCircletOfBlas",
      "name": "Обруч сжигания"
    },
    "gauntlets": {
      "uuid": "Compendium.dnd5e.equipment24.Item.dmgGauntletsOfOg",
      "name": "Рукавицы силы огра"
    },
    "rapier": {
      "uuid": "Compendium.dnd5e.items.Item.S7AhpCPDBGUBbg7b",
      "name": "Рапира +1"
    },
    "shortsword": {
      "uuid": "Compendium.dnd5e.items.Item.sl6yiYSlqkHiVVSN",
      "name": "Короткий меч +1"
    },
    "brooch": {
      "uuid": "Compendium.dnd5e.equipment24.Item.dmgBroochOfShiel",
      "name": "Брошь защиты"
    },
    "gloves": {
      "uuid": "Compendium.dnd5e.equipment24.Item.dmgGlovesOfMissi",
      "name": "Перчатки ловли снарядов"
    },
    "periapt": {
      "uuid": "Compendium.dnd5e.equipment24.Item.dmgPeriaptOfWoun",
      "name": "Медальон затягивающихся ран"
    },
    "boots": {
      "uuid": "Compendium.dnd5e.equipment24.Item.dmgBootsOfStridi",
      "name": "Сапоги ходьбы и прыжков"
    },
    "jumping": {
      "uuid": "Compendium.dnd5e.equipment24.Item.dmgRingOfJumping",
      "name": "Кольцо прыжков"
    },
    "heal": {
      "uuid": "Compendium.dnd5e.equipment24.Item.dmgGreaterPotion",
      "name": "Зелье улучшенного исцеления"
    },
    "climb": {
      "uuid": "Compendium.dnd5e.equipment24.Item.dmgPotionOfClimb",
      "name": "Зелье лазания"
    },
    "growth": {
      "uuid": "Compendium.dnd5e.equipment24.Item.dmgPotionOfGrowt",
      "name": "Зелье увеличения"
    },
    "resistance": {
      "uuid": "Compendium.dnd5e.equipment24.Item.dmgPotionOfResis",
      "name": "Зелье сопротивления"
    },
    "oil": {
      "uuid": "Compendium.dnd5e.equipment24.Item.dmgOilOfSlipperi",
      "name": "Масло ускользания"
    }
  },
  "fighters": [
    {
      "id": "gUYbHVskIiuJcGXd",
      "name": "Аю-Ларр",
      "tables": {
        "Оружие": [
          "javelin",
          "missile",
          "web"
        ],
        "Защита": [
          "brooch",
          "gloves",
          "jumping"
        ],
        "Расходники": [
          "heal",
          "resistance",
          "climb"
        ]
      }
    },
    {
      "id": "hLYz5h6TRvZ4WRr2",
      "name": "Ажган",
      "tables": {
        "Оружие": [
          "circlet",
          "missile",
          "web"
        ],
        "Защита": [
          "brooch",
          "periapt",
          "gloves"
        ],
        "Расходники": [
          "heal",
          "oil",
          "resistance"
        ]
      }
    },
    {
      "id": "OqrgIoOtL4q31FoI",
      "name": "Катаклизм",
      "tables": {
        "Оружие": [
          "shortsword",
          "javelin",
          "gauntlets"
        ],
        "Защита": [
          "gloves",
          "periapt",
          "jumping"
        ],
        "Расходники": [
          "heal",
          "growth",
          "resistance"
        ]
      }
    },
    {
      "id": "D4avyMr2vvherD0K",
      "name": "Сателла",
      "tables": {
        "Оружие": [
          "rapier",
          "circlet",
          "missile"
        ],
        "Защита": [
          "boots",
          "brooch",
          "periapt"
        ],
        "Расходники": [
          "heal",
          "climb",
          "oil"
        ]
      }
    },
    {
      "id": "NiZ9dp44jmAwue7s",
      "name": "Уайтон",
      "tables": {
        "Оружие": [
          "rapier",
          "javelin",
          "missile"
        ],
        "Защита": [
          "gloves",
          "brooch",
          "boots"
        ],
        "Расходники": [
          "heal",
          "climb",
          "resistance"
        ]
      }
    }
  ]
};
  try {
    const documents = new Map();
    for (const [key,entry] of Object.entries(items)) {
      const doc = await fromUuid(entry.uuid);
      if (doc?.documentName !== "Item") throw new Error(`В системном компендиуме отсутствует «${entry.name}» (${entry.uuid}).`);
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
          const { name,img,uuid } = documents.get(id);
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
