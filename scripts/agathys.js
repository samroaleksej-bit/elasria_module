const MODULE_ID = "arena-avto";
const SPELL_ID = "armor-of-agathys";
const isAgathys = item => item?.type === "spell" && item.system?.identifier === SPELL_ID;
const meleeTypes = new Set(["mwak", "msak"]);
const checkedAttacks = new WeakSet();

export async function fixAgathysDamage(item) {
  if (!isAgathys(item)) return false;
  const update = {};
  for (const activity of item.system.activities.contents) {
    if (activity.type !== "damage") continue;
    const path = `system.activities.${activity.id}`;
    const fields = {
      "range.override": true,
      "range.units": "any",
      "target.override": true,
      "target.prompt": true,
      "target.affects.type": "creature",
      "target.affects.count": "1",
      "consumption.spellSlot": false
    };
    for (const [key, value] of Object.entries(fields)) {
      if (foundry.utils.getProperty(activity, key) !== value) update[`${path}.${key}`] = value;
    }
  }
  if (!Object.keys(update).length) return false;
  await item.update(update);
  return true;
}

function armorEffect(actor) {
  return actor?.effects?.find(effect => !effect.disabled && !effect.isSuppressed &&
    (effect.getFlag(MODULE_ID, SPELL_ID) || /^(Доспех Агатиса|Armor of Agathys)(\b|$|\s)/i.test(effect.name)));
}

async function recordCast(workflow) {
  const { actor, item, activity } = workflow;
  if (!actor?.isOwner || !isAgathys(item) || activity?.type !== "heal") return;
  const effect = armorEffect(actor);
  if (!effect) return;
  const circle = Number(workflow.castData?.castLevel) ||
    (Number(item.system.level) + Number(item.flags?.dnd5e?.scaling ?? 0));
  if (Number.isInteger(circle) && circle >= 1) {
    await effect.setFlag(MODULE_ID, SPELL_ID, { circle });
  }
}

async function retaliate(workflow) {
  if (!workflow?.attackRoll || checkedAttacks.has(workflow) || !workflow.token?.actor) return;
  const attackType = workflow.activity?.actionType ?? workflow.item?.system?.actionType;
  if (!meleeTypes.has(attackType) && workflow.activity?.attack?.type?.value !== "melee") return;
  checkedAttacks.add(workflow);
  for (const target of workflow.hitTargets ?? []) {
    const defender = target.actor;
    const effect = armorEffect(defender);
    const cast = effect?.getFlag(MODULE_ID, SPELL_ID);
    if (!cast || Number(defender.system.attributes.hp.temp) <= 0) continue;
    const roll = await new Roll(String(5 * cast.circle)).evaluate();
    new MidiQOL.DamageOnlyWorkflow(defender, target, roll.total, "cold", [workflow.token], roll,
      { flavor: "Доспех Агатиса - ответный урон холодом" });
  }
}

async function expireArmor(actor, changes) {
  if (!game.users.activeGM?.isSelf) return;
  const temp = foundry.utils.getProperty(changes, "system.attributes.hp.temp");
  if (temp == null || Number(temp) > 0) return;
  const effect = armorEffect(actor);
  if (effect) await effect.delete();
}

export function registerAgathys() {
  const logError = error => console.error(MODULE_ID, "| Доспех Агатиса", error);
  Hooks.on("midi-qol.RollComplete", workflow => { void recordCast(workflow).catch(logError); });
  Hooks.on("midi-qol.AttackRollComplete", workflow => { void retaliate(workflow).catch(logError); });
  Hooks.on("updateActor", (actor, changes) => { void expireArmor(actor, changes).catch(logError); });
}
