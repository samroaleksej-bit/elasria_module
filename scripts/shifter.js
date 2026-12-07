const MODULE = "arena-avto";
const FEATURE = "wildhunt-shifting";
const ENTER = "arenaShiftEnter1";
const LEAVE = "arenaShiftLeave1";
const isFeature = item => item?.system?.identifier === FEATURE;
const activeForm = actor => actor.effects.find(effect => !effect.disabled && !effect.isSuppressed &&
  effect.getFlag?.(MODULE, FEATURE) && !effect.duration?.expired);

export async function setupShifter(actor) {
  if (!actor.items.some(item => item.type === "race" && /шифтер|shifter/i.test(item.name))) return;
  if (actor.items.some(isFeature)) return;
  const old = actor.effects.find(effect => effect.name === "Переворот" && effect.description?.includes("Дикая охота"));
  if (!old) return;
  const activity = (id, name, targets) => ({
    _id: id, type: "utility", name, activation: { type: "bonus" },
    target: { affects: { type: "self" }, prompt: false },
    consumption: { targets }, roll: { prompt: false }
  });
  await actor.createEmbeddedDocuments("Item", [{
    name: "Переворот (Дикая охота)", type: "feat", img: old.img,
    system: {
      identifier: FEATURE, description: { value: old.description },
      uses: { max: "@prof", spent: 0, recovery: [{ period: "lr", type: "recoverAll" }] },
      activities: {
        [ENTER]: activity(ENTER, "Принять звериный облик", [{ type: "itemUses", value: "1" }]),
        [LEAVE]: activity(LEAVE, "Вернуться в обычный облик", [])
      }
    }
  }]);
}

async function onUse(activity) {
  const item = activity?.item;
  const actor = item?.actor;
  if (!isFeature(item) || !actor?.isOwner) return;
  const existing = activeForm(actor);
  if (activity.id === LEAVE) return existing?.delete();
  if (activity.id !== ENTER || existing) return;
  const mode = CONST.ACTIVE_EFFECT_MODES.CUSTOM;
  await actor.createEmbeddedDocuments("ActiveEffect", [{
    name: "Переворот: Дикая охота", img: item.img, origin: item.uuid, transfer: false,
    duration: game.combat?.started ? { rounds: 10 } : { seconds: 60 },
    changes: [
      { key: "flags.midi-qol.advantage.check.wis", mode, value: "1" },
      { key: "flags.midi-qol.advantage.skill.wis", mode, value: "1" },
      { key: "flags.midi-qol.grants.noAdvantage.attack.all", mode,
        value: "tokenUuid && targetUuid && !checkIncapacitated(targetUuid) && computeDistance(tokenUuid, targetUuid) >= 0 && computeDistance(tokenUuid, targetUuid) <= 30" }
    ],
    flags: { [MODULE]: { [FEATURE]: true } }
  }]);
  const hp = Number(actor.system.attributes.hp.temp) || 0;
  const grant = 2 * Number(actor.system.attributes.prof);
  if (grant > hp) await actor.update({ "system.attributes.hp.temp": grant });
}

export function registerShifter() {
  Hooks.on("dnd5e.preUseActivity", activity => {
    const item = activity?.item;
    if (!isFeature(item) || activity.id !== ENTER || !activeForm(item.actor)) return;
    ui.notifications.warn("Сателла уже в зверином облике.");
    return false;
  });
  Hooks.on("dnd5e.postUseActivity", activity => {
    void onUse(activity).catch(error => console.error(MODULE, "| Переворот", error));
  });
}
