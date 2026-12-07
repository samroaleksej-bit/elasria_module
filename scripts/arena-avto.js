// Арена: автоматика заклинаний (dnd5e + midi-qol).
// «Защита от оружия» [Blade Ward], правила 2024: действие, концентрация до 1 минуты,
// каждый, кто атакует заклинателя, вычитает 1к4 из броска атаки.
//
// В заклинании из Fifthpendium эффект уже есть (flags.midi-qol.grants.attack.bonus.all = -1d4), но действие настроено с огрехами:
// в списке эффектов висит ссылка на несуществующий эффект и не указано, что цель - сам заклинатель.
// Модуль делает две вещи:
//   1) клиент ведущего при входе чинит настройку заклинания у всех персонажей;
//   2) после каждого применения проверяет, что эффект реально лёг на заклинателя, и если нет - вешает его сам.

import { fixAgathysDamage, registerAgathys } from './agathys.js';
import { fixScorchingRay, registerScorchingRay } from './scorching-ray.js';
import { registerShifter, setupShifter } from './shifter.js';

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

// ---------- 3) показать штраф: midi-qol вычитает 1к4 молча, прямо в проверке попадания ----------
// После атаки по цели под «Защитой от оружия» пишем в чат, сколько выпало на 1к4 и чем кончилось.
async function onAttackComplete(workflow) {
  try {
    if (!workflow?.attackRoll || workflow.isFumble) return;
    const lines = [];
    for (const hd of Object.values(workflow.hitDisplayData ?? {})) {
      const bonus = Number(hd?.attackBonus) || 0;
      const token = hd?.target, target = token?.actor;
      if (!bonus || !target || !hasWard(target)) continue;
      const total = Number(workflow.attackTotal ?? workflow.attackRoll.total);
      const ac = Number(hd.ac) + bonus;                                     // midi хранит КД уже со сдвигом на штраф
      const hit = [...(workflow.hitTargets ?? [])].some((t) => (t.document?.uuid ?? t.uuid) === hd.uuid);
      lines.push(`<p><b>Защита от оружия</b> (${token.name}): бросок атаки <b>${total}</b>, штраф <b>${bonus}</b> (1к4) = <b>${total + bonus}</b> против КД ${ac} - <b>${hit ? 'попадание' : 'промах'}</b>.</p>`);
    }
    if (lines.length) await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: workflow.actor }), content: lines.join('') });
  } catch (e) { console.error(`${MID} | не удалось показать штраф «Защиты от оружия»`, e); }
}

// =====================================================================================
// «Вспышка чаропламени» [Spellfire Flare], FR: Heroes of Faerun, правила 2024:
// действие, 60 футов, дальнобойная атака заклинанием, 2к10 излучением.
// Ячейка выше 1-го круга - по одной дополнительной вспышке за каждый круг, на каждую свой бросок атаки, цели можно менять.
//   1) клиент ведущего при входе дописывает заглушку заклинания (тип атаки, название, значок);
//   2) после вспышки, сотворённой ячейкой 2+ круга, модуль по очереди предлагает выпустить остальные.
const isFlare = (item) => item?.type === 'spell' && (item.system?.identifier === 'spellfire-flare' || /чаропламен|волшебного огня|Spellfire Flare/i.test(item.name ?? '')) && !/Storm|Буря/i.test(item.name ?? '');
const FLARE_IMG = 'modules/fifthpendium/assets/icons/old/1/skill%2053.webp';

async function fixFlare(item) {
  const activity = item.system.activities?.contents?.find((a) => a.type === 'attack');
  if (!activity) return false;
  const update = {};
  const path = `system.activities.${activity.id}`;
  if (activity.attack?.type?.value !== 'ranged') update[`${path}.attack.type.value`] = 'ranged';
  if (activity.attack?.type?.classification !== 'spell') update[`${path}.attack.type.classification`] = 'spell';
  if (item.system.identifier !== 'spellfire-flare') update['system.identifier'] = 'spellfire-flare';
  if (/\(прописать\)/i.test(item.name)) update.name = 'Вспышка чаропламени [Spellfire Flare]';
  if (/icons\/svg\/items\/spell\.svg$/.test(item.img ?? '')) update.img = FLARE_IMG;
  if (!Object.keys(update).length) return false;
  await item.update(update);
  return true;
}

const flareBusy = new Set();      // пока модуль сам выпускает дополнительные вспышки, новые очереди не заводим

async function onFlareComplete(workflow) {
  try {
    const item = workflow?.item, actor = workflow?.actor;
    if (!actor || !isFlare(item) || flareBusy.has(actor.id)) return;
    const level = Number(workflow.castData?.castLevel) || (Number(item.system.level ?? 1) + Number(item.flags?.dnd5e?.scaling ?? 0));
    const extra = level - 1;
    if (!(extra >= 1)) return;
    const own = actor.items.get(item.id) ?? item;
    const activity = own.system.activities?.get(workflow.activity?.id) ?? own.system.activities?.contents?.find((a) => a.type === 'attack');
    if (!activity) return;
    flareBusy.add(actor.id);
    try {
      for (let i = 1; i <= extra; i++) {
        const go = await foundry.applications.api.DialogV2.wait({
          window: { title: 'Вспышка чаропламени' },
          content: `<p>Вспышка <b>${i + 1}</b> из <b>${extra + 1}</b>. Выбери цель (можно ту же) и жми «Огонь».</p>`,
          buttons: [{ action: 'fire', label: 'Огонь', default: true }, { action: 'stop', label: 'Хватит' }],
          rejectClose: false, modal: false,
        });
        if (go !== 'fire') break;
        // ячейка уже потрачена первой вспышкой - дополнительные её не тратят
        await activity.use({ consume: false, scaling: false, concentration: { begin: false } }, { configure: false }, {});
      }
    } finally { flareBusy.delete(actor.id); }
  } catch (e) { console.error(`${MID} | ошибка в «Вспышке чаропламени»`, e); }
}

async function fixFlares() {
  const done = [];
  for (const actor of game.actors) {
    for (const item of actor.items.filter(isFlare)) {
      try { if (await fixFlare(item)) done.push(actor.name); }
      catch (e) { console.error(`${MID} | не удалось поправить «${item.name}» у ${actor.name}`, e); }
    }
  }
  if (done.length) ui.notifications.info(`«Вспышка чаропламени» настроена: ${done.join(', ')}.`);
  return done;
}

Hooks.once('ready', () => {
  registerAgathys();
  registerScorchingRay();
  registerShifter();
  Hooks.on('dnd5e.postUseActivity', onUse);
  Hooks.on('midi-qol.RollComplete', onFlareComplete);
  Hooks.on('midi-qol.AttackRollComplete', onAttackComplete);
  if (game.users.activeGM?.isSelf) {
    fixAll();
    fixFlares();
    for (const actor of game.actors) {
      setupShifter(actor).catch(error => console.error(MID, '| Переворот', error));
      for (const item of actor.items) {
        fixAgathysDamage(item).catch(error => console.error(MID, '| Цель «Доспеха Агатиса»', error));
        fixScorchingRay(item).catch(error => console.error(MID, '| Палящий луч', error));
      }
    }
  }
  game.modules.get(MID).api = { fixAll, ensureWard, fixFlares };
});
