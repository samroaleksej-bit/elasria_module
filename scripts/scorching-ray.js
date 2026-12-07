const SPELL = "scorching-ray";
const queues = new Map();
const isRay = item => item?.type === "spell" && item.system.identifier === SPELL;

export async function fixScorchingRay(item) {
  if (!isRay(item)) return;
  const attack = item.system.activities.contents.find(activity => activity.type === "attack");
  if (!attack || attack.attack.type.classification === "spell") return;
  await item.update({[`system.activities.${attack.id}.attack.type.classification`]: "spell"});
}

async function askForRay(queue) {
  const action = await foundry.applications.api.DialogV2.wait({
    window: { title: "Палящий луч" },
    content: `<p>Луч ${queue.total - queue.left + 1} из ${queue.total}. Выбери одну цель.</p>`,
    buttons: [{ action: "shoot", label: "Выпустить луч", default: true }, { action: "stop", label: "Закончить" }],
    modal: false, rejectClose: false
  });
  if (action !== "shoot") return queues.delete(queue.key);
  if (game.user.targets.size !== 1) {
    ui.notifications.warn("Выбери ровно одну цель для этого луча.");
    return askForRay(queue);
  }
  const result = await queue.attack.use({ consume: false, scaling: false }, { configure: false }, {});
  if (!result && queues.get(queue.key) === queue) queues.delete(queue.key);
}

async function onComplete(workflow) {
  const { actor, activity, item } = workflow ?? {};
  if (!actor?.isOwner || !isRay(item)) return;
  const key = actor.uuid;
  if (activity?.type === "attack") {
    if (!workflow.attackRoll) return;
    // DAE usually consumes this effect itself. Remove a remaining copy before rolling the next ray.
    const effects = actor.effects.filter(effect => !effect.disabled &&
      (effect.getFlag("arena-wild-magic", "tides") || effect.getFlag("world", "tidesAdvantage")));
    if (effects.length) await actor.deleteEmbeddedDocuments("ActiveEffect", effects.map(effect => effect.id));
    const queue = queues.get(key);
    if (!queue || queue.attack.id !== activity.id || queue.itemId !== item.id) return;
    if (--queue.left === 0) return queues.delete(key);
    return askForRay(queue);
  }
  if (activity?.type !== "utility" || activity.consumption?.spellSlot !== true || queues.has(key)) return;
  if (activity.midiProperties?.triggeredActivityId && activity.midiProperties.triggeredActivityId !== "none") return;
  const attack = actor.items.get(item.id)?.system.activities.contents.find(entry => entry.type === "attack");
  if (!attack) return;
  const circle = Number(workflow.castData?.castLevel) || 2 + Number(item.flags?.dnd5e?.scaling ?? 0);
  const total = Math.max(3, circle + 1);
  const queue = { key, attack, itemId: item.id, left: total, total };
  queues.set(key, queue);
  return askForRay(queue);
}

export function registerScorchingRay() {
  Hooks.on("midi-qol.RollComplete", workflow => {
    void onComplete(workflow).catch(error => {
      queues.delete(workflow?.actor?.uuid);
      console.error("arena-avto | Палящий луч", error);
    });
  });
}
