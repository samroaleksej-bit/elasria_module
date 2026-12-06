// Арена: автоматика заклинаний (dnd5e + midi-qol).
// «Защита от оружия» [Blade Ward], правила 2024: действие, концентрация до 1 минуты,
// каждый, кто атакует заклинателя, вычитает 1к4 из броска атаки.
//
// В заклинании из Fifthpendium эффект уже есть (flags.midi-qol.grants.attack.bonus.all = -1d4), но действие настроено с огрехами:
// в списке эффектов висит ссылка на несуществующий эффект и не указано, что цель - сам заклинатель.
// Модуль делает две вещи:
//   1) клиент ведущего при входе чинит настройку заклинания у всех персонажей;
//   2) после каждого применения проверяет, что эффект реально лёг на заклинателя, и если нет - вешает его сам.

const MID = 'arena-avto';
const KEY = 'flags.midi-qol.grants.attack.bonus.all';
const EFFECT_NAME = 'Защита от оружия';

const isBladeWard = (item) => item?.type === 'spell' && (item.system?.identifier === 'blade-ward' || /Blade Ward|Защита от оружия/i.test(item.name ?? ''));
const hasWard = (actor) => actor.effects.find((e) => !e.disabled && e.changes?.some((c) => c.key === KEY));

// ---------- 1) починка настройки заклинания ----------
async function fixItem(item) {
  const activity = item.system.activities?.contents?.[0];
  if (!activity) return false;
  const update = {};
  const path = `system.activities.${activity.id}`;
  const refs = (activity.toObject().effects ?? []);
  const live = refs.filter((r) => item.effects.has(r._id));
  if (live.length !== refs.length && live.length) update[`${path}.effects`] = live;      // убираем ссылки на несуществующие эффекты
  if (!activity.target?.affects?.type) update[`${path}.target.affects.type`] = 'self';   // цель - сам заклинатель
  if (!Object.keys(update).length) return false;
  await item.update(update);
  return true;
}

async function fixAll() {
  if (!game.user.isGM) return ui.notifications.warn('Чинит ведущий.');
  const done = [];
  for (const actor of game.actors) {
    for (const item of actor.items.filter(isBladeWard)) {
      try { if (await fixItem(item)) done.push(actor.name); }
      catch (e) { console.error(`${MID} | не удалось поправить «${item.name}» у ${actor.name}`, e); }
    }
  }
  if (done.length) ui.notifications.info(`«Защита от оружия» настроена: ${done.join(', ')}.`);
  return done;
}

// ---------- 2) страховка: эффект должен оказаться на заклинателе ----------
async function ensureWard(item) {
  const actor = item.actor;
  if (!actor || hasWard(actor)) return false;
  const src = item.effects.find((e) => e.changes?.some((c) => c.key === KEY));
  const data = src ? src.toObject() : { name: EFFECT_NAME, img: item.img, changes: [{ key: KEY, mode: CONST.ACTIVE_EFFECT_MODES.ADD, value: '-1d4', priority: 20 }] };
  delete data._id;
  Object.assign(data, { origin: item.uuid, transfer: false, disabled: false, duration: { seconds: 60 } });
  const [effect] = await actor.createEmbeddedDocuments('ActiveEffect', [data]);
  // привязываем к концентрации: спала концентрация - спал и эффект
  try {
    const conc = [...(actor.concentration?.effects ?? [])].find((e) => e.getFlag('dnd5e', 'item')?.id === item.id) ?? [...(actor.concentration?.effects ?? [])].pop();
    if (conc?.addDependent) await conc.addDependent(effect);
  } catch (e) { console.warn(`${MID} | эффект не привязан к концентрации`, e); }
  return true;
}

function onUse(activity) {
  const item = activity?.item;
  if (!isBladeWard(item) || !item.actor?.isOwner) return;
  // ждём, пока midi-qol закончит свою работу; если эффекта после этого нет - вешаем сами
  setTimeout(() => ensureWard(item).catch((e) => console.error(`${MID} | не удалось повесить эффект`, e)), 2000);
}

Hooks.once('ready', () => {
  Hooks.on('dnd5e.postUseActivity', onUse);
  if (game.users.activeGM?.isSelf) fixAll();
  game.modules.get(MID).api = { fixAll, ensureWard };
});
