// МАКРОС А. Шоу-арена: создать таблицы лута для персонажей (макрос типа «Скрипт», запускать от мастера).
// Что делает: в папке таблиц «Лут Арены» создаёт по три таблицы на персонажа (оружие, защита, расходники)
// и наполняет их предметами из компендиума Fifthpendium. Таблицу от своего прошлого запуска не дублирует, а приводит к списку ниже (чужие таблицы не трогает).
// После него запусти макрос Б - он впишет новые таблицы в макрос «Рандом лут».
//
// Состав таблиц - предложение, правь списки ниже: одна строка = один предмет, слева его id в компендиуме.
(async () => {
  const PACK = 'fifthpendium.items';
  const FOLDER = 'Лут Арены';
  const W = '⚔️ Оружие', D = '🛡️ Защита', C = '🧪 Расходники';

  // По три предмета в каждой категории. Зелье лечения - всегда большое.
  const CHARS = [
    { actor: 'Actor.Apq0Xk7sOfFwpTsd', name: 'Бадрик', tables: {            // паладин возмездия: цеп, щит, тяжёлый доспех
      [W]: ['dmgJavelinOfLigh',   // Метательное копьё молнии
            'dmgMaceOfSmiting',   // Булава кары
            'dmgWeaponOfWarni'],  // Оружие предупреждения
      [D]: ['dmgSentinelShiel',   // Щит часового
            'dmgCloakOfProtec',   // Плащ защиты
            'dmgPeriaptOfWoun'],  // Медальон затягивающихся ран
      [C]: ['dmgGreaterPotion',   // Зелье лечения (большое)
            'dmgPotionOfHeroi',   // Зелье героизма
            'dmgPotionOfFireB'],  // Зелье огненного дыхания
    } },
    { actor: 'Actor.PBsP28plCfmIZEvi', name: 'Макс', tables: {              // бард танца: без доспеха, безоружные удары, кинжалы
      [W]: ['dmgDaggerOfVenom',   // Кинжал яда
            'dmgWandOfMagicMi',   // Волшебная палочка снарядов
            'dmgCircletOfBlas'],  // Обруч сжигания
      [D]: ['dmgBracersOfDefe',   // Наручи защиты
            'dmgCloakOfProtec',   // Плащ защиты
            'dmgWingedBoots00'],  // Крылатые сапоги
      [C]: ['dmgGreaterPotion',   // Зелье лечения (большое)
            'dmgPotionOfPugil',   // Зелье кулачного боя
            'dmgPotionOfInvis'],  // Зелье невидимости
    } },
    { actor: 'Actor.kSjd6tYCgybohAc0', name: 'Джамиль', tables: {           // паладин гениев 3 / колдун 2: длинный меч, топор, щит
      [W]: ['dmgWeaponOfWarni',   // Оружие предупреждения
            'dmgViciousWeapon',   // Жестокое оружие
            'dmgJavelinOfLigh'],  // Метательное копьё молнии
      [D]: ['dmgSentinelShiel',   // Щит часового
            'dmgRingOfProtect',   // Кольцо защиты
            'dmgGlovesOfMissi'],  // Перчатки ловли снарядов
      [C]: ['dmgGreaterPotion',   // Зелье лечения (большое)
            'dmgPotionOfHeroi',   // Зелье героизма
            'dmgElementalGem0'],  // Камень элементаля
    } },
  ];

  if (!game.user.isGM) return ui.notifications.warn('Макрос А запускает мастер.');
  const pack = game.packs.get(PACK);
  if (!pack) return ui.notifications.error(`Не найден компендиум ${PACK} - включён ли модуль Fifthpendium?`, { permanent: true });
  const index = await pack.getIndex({ fields: ['img'] });

  let folder = game.folders.find(f => f.type === 'RollTable' && f.name === FOLDER);
  if (!folder) folder = await Folder.create({ name: FOLDER, type: 'RollTable' });

  // в Foundry v13 результат таблицы ссылается на документ через documentUuid; в старых версиях - через collection + id
  const TR = CONFIG.TableResult.documentClass;
  const modern = !!TR?.schema?.fields?.documentUuid;
  const made = [], skipped = [], missing = [];

  for (const ch of CHARS) {
    if (!(await fromUuid(ch.actor))) missing.push(`персонаж ${ch.name} (${ch.actor}) не найден в мире`);
    for (const [category, ids] of Object.entries(ch.tables)) {
      const name = `Лут | ${ch.name} | ${category}`;
      const exists = game.tables.find(t => t.getFlag('world', 'arenaLoot')?.actor === ch.actor && t.getFlag('world', 'arenaLoot')?.category === category);
      const results = [];
      for (const id of ids) {
        const e = index.get(id);
        if (!e) { missing.push(`${name}: нет предмета ${id}`); continue; }
        const n = results.length + 1;
        const base = { weight: 1, range: [n, n], drawn: false, img: e.img ?? 'icons/svg/item-bag.svg' };
        results.push(modern
          ? { ...base, type: 'document', name: e.name, documentUuid: `Compendium.${PACK}.Item.${id}` }
          : { ...base, type: 2, text: e.name, documentCollection: PACK, documentId: id });
      }
      if (!results.length) { missing.push(`${name}: ни одного предмета, таблица не создана`); continue; }
      if (exists) {      // таблица от прошлого запуска этого макроса: приводим её состав к списку выше
        await exists.deleteEmbeddedDocuments('TableResult', exists.results.map(r => r.id));
        await exists.createEmbeddedDocuments('TableResult', results);
        await exists.update({ formula: `1d${results.length}` });
        skipped.push(`${name} (${results.length})`); continue;
      }
      await RollTable.create({
        name, folder: folder.id, formula: `1d${results.length}`, replacement: true, displayRoll: false, results,
        description: `Лут шоу-арены: ${ch.name}, ${category}`,
        flags: { world: { arenaLoot: { actor: ch.actor, name: ch.name, category } } },
      });
      made.push(`${name} (${results.length})`);
    }
  }

  const li = (a) => a.length ? '<ul>' + a.map(x => `<li>${x}</li>`).join('') + '</ul>' : '<p>-</p>';
  await ChatMessage.create({ whisper: [game.user.id], content:
    `<p><b>Макрос А: таблицы лута</b></p><p>Создано: ${made.length}</p>${li(made)}<p>Уже были, состав обновлён: ${skipped.length}</p>${li(skipped)}<p>Проблемы: ${missing.length}</p>${li(missing)}` });
  ui.notifications.info(`Таблицы лута: создано ${made.length}, обновлено ${skipped.length}, проблем ${missing.length}. Подробности в чате. Теперь запусти макрос Б.`);
})();
