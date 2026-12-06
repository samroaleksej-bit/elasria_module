// Арена: дикая магия. Автоматика чародея дикой магии (правила 2024) поверх dnd5e + midi-qol.
// Работает сама для любого персонажа с подклассом «Чародейство дикой магии» - макросы запускать не нужно.

const MID = 'arena-wild-magic';
const OLD_MACRO = 'Дикая магия';      // прежняя версия автоматики жила макросом на персонаже - модуль её снимает

const isWild = (a) => !!a?.items?.some((i) => i.type === 'subclass' && i.system?.identifier === 'wild-magic-sorcery');
const findTides = (a) => a?.items?.find((i) => i.system?.identifier === 'potok-haosa' || /Волны хаоса|Поток хаоса|Tides of Chaos/i.test(i.name));

// ---------- всплеск ----------
async function surge(actor, why) {
  const speaker = ChatMessage.getSpeaker({ actor });
  const auto = game.settings.get(MID, 'autoD100');
  await ChatMessage.create({ speaker, content: `<p><b style="color:#b0f">ВСПЛЕСК ДИКОЙ МАГИИ!</b> ${why}</p>` + (auto ? '' : '<p>к100 по таблице бросает <b>ведущий</b>.</p>') });
  if (!auto) return;
  try {
    const table = await fromUuid(game.settings.get(MID, 'table'));
    const drawn = await table.roll();
    await table.toMessage(drawn.results, { roll: drawn.roll, messageData: { speaker, flavor: 'Всплески дикой магии' } });
  } catch (e) {
    console.error(`${MID} | таблица всплесков не сработала`, e);
    const r = await new Roll('1d100').evaluate();
    await r.toMessage({ speaker, flavor: 'Всплеск дикой магии: к100 (таблица не открылась, смотри результат вручную)' });
  }
}

// ---------- после каждого применения предмета (хук midi-qol, срабатывает у того, кто применил) ----------
async function onRollComplete(workflow) {
  try {
    const actor = workflow?.actor;
    const item = workflow?.item;
    if (!actor || !item || item.type !== 'spell' || !isWild(actor)) return;
    // только заклинание 1+ уровня, сотворённое ячейкой
    const lvl = Number(workflow.castData?.castLevel ?? item.system.level ?? 0);
    if (!(lvl >= 1)) return;
    const method = item.system.method ?? item.system.preparation?.mode ?? 'spell';
    if (['atwill', 'innate', 'ritual'].includes(method)) return;
    if (workflow.activity?.consumption?.spellSlot === false) return;
    const src = item.system.sourceItem ?? item.system.sourceClass ?? '';
    if (src && typeof src === 'string' && src !== 'sorcerer') return;       // заклинание другого класса
    // раз в ход (вне боя - каждый раз)
    const c = game.combat;
    if (c?.started) {
      const key = `${c.id}-${c.round}-${c.turn}`;
      if (actor.getFlag(MID, 'turn') === key) return;
      await actor.setFlag(MID, 'turn', key);
    }
    // «Волны хаоса» потрачены - всплеск без к20, заряд возвращается
    const tides = findTides(actor);
    if (tides && Number(tides.system.uses?.spent ?? 0) >= 1) {
      await tides.update({ 'system.uses.spent': 0 });
      return surge(actor, '«Волны хаоса» были потрачены - всплеск срабатывает сам, заряд «Волн хаоса» <b>восстановлен</b>.');
    }
    const r = await new Roll('1d20').evaluate();
    await r.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: `Дикая магия: к20 после заклинания (${item.name}). Всплеск на 20.` });
    if (r.total === 20) await surge(actor, 'На к20 выпало 20.');
  } catch (e) {
    console.error(`${MID} | ошибка в автоматике дикой магии`, e);
  }
}

// ---------- настройка персонажей (делает клиент ведущего при входе в мир) ----------
// «Волны хаоса» из компендиума только тратят заряд. Дописываем эффект: преимущество на следующий бросок к20.
async function setupTides(actor) {
  const item = findTides(actor);
  const activity = item?.system.activities?.contents?.[0];
  if (!item || !activity) return false;
  if (item.effects.some((e) => e.getFlag(MID, 'tides'))) return false;      // уже настроено
  const stale = item.effects.filter((e) => e.getFlag('world', 'tidesAdvantage')).map((e) => e.id);   // от макроса-предшественника
  if (stale.length) await item.deleteEmbeddedDocuments('ActiveEffect', stale);
  const [effect] = await item.createEmbeddedDocuments('ActiveEffect', [{
    name: 'Волны хаоса: преимущество',
    img: item.img,
    transfer: false,                      // выдаётся при использовании умения, а не висит постоянно
    duration: { rounds: 1 },
    changes: [{ key: 'flags.midi-qol.advantage.all', mode: CONST.ACTIVE_EFFECT_MODES.CUSTOM, value: '1', priority: 20 }],
    flags: {
      [MID]: { tides: true },
      dae: { specialDuration: ['1Attack', 'isSave', 'isCheck', 'isSkill', 'isInitiative'], stackable: 'noneName' },
    },
  }]);
  const path = `system.activities.${activity.id}`;
  await item.update({ [`${path}.effects`]: [{ _id: effect.id }], [`${path}.target.affects.type`]: 'self' });
  return true;
}

// Старый макрос «Дикая магия» на персонаже дал бы второй бросок к20 - убираем его строку.
async function dropOldMacro(actor) {
  const cur = String(actor.getFlag('midi-qol', 'onUseMacroName') ?? '');
  if (!cur.includes(OLD_MACRO)) return false;
  const rest = cur.split(',').filter((s) => !s.includes(OLD_MACRO)).join(',');
  await actor.setFlag('midi-qol', 'onUseMacroName', rest);
  return true;
}

async function setup() {
  const done = [];
  for (const actor of game.actors) {
    if (!isWild(actor)) continue;
    try {
      const a = await setupTides(actor);
      const b = await dropOldMacro(actor);
      if (a || b) done.push(actor.name);
    } catch (e) { console.error(`${MID} | не удалось настроить ${actor.name}`, e); }
  }
  if (done.length) ui.notifications.info(`Дикая магия настроена: ${done.join(', ')}.`);
}

Hooks.once('init', () => {
  game.settings.register(MID, 'autoD100', {
    name: 'Бросать к100 по таблице автоматически',
    hint: 'Выключено - модуль только объявляет всплеск, а к100 бросает ведущий.',
    scope: 'world', config: true, type: Boolean, default: true,
  });
  game.settings.register(MID, 'table', {
    name: 'Таблица всплесков (UUID)',
    hint: 'По умолчанию - «Всплески дикой магии» из Fifthpendium.',
    scope: 'world', config: true, type: String,
    default: 'Compendium.fifthpendium.tables.RollTable.Eepzgmh2NSn9b0HV',
  });
});

Hooks.once('ready', () => {
  if (!game.modules.get('midi-qol')?.active) return ui.notifications.error('«Арена: дикая магия»: нужен включённый midi-qol.');
  Hooks.on('midi-qol.RollComplete', onRollComplete);
  if (game.users.activeGM?.isSelf) setup();
  game.modules.get(MID).api = { setup, surge };
});
