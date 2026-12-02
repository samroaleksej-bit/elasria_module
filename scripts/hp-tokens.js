/* Образы по здоровью: меняет картинку токена, когда у существа падают или растут хиты.
   Ступени: ранен (75% и ниже), тяжело ранен (50% и ниже), при смерти (25% и ниже), повержен (0).
   Картинки берутся из настройки актёра (кнопка с сердцем на панели токена) или по имени файла рядом с обычной картинкой:
   hero.webp -> hero_75.webp, hero_50.webp, hero_25.webp, hero_0.webp. Чего нет - пропускается, берётся ближайшая более здоровая ступень. */
const MID = "hp-tokens";
const STAGES = [75, 50, 25, 0];
const LABEL = { 75: "Ранен (75% и ниже)", 50: "Тяжело ранен (50% и ниже)", 25: "При смерти (25% и ниже)", 0: "Повержен (0 хитов)" };
const exists = new Map();

export function hpOf(actor) {
  const s = actor?.system ?? {};
  const hp = s.attributes?.hp ?? s.hp ?? s.health ?? s.attributes?.health;
  if (!hp || typeof hp !== "object") return null;
  const value = Number(hp.value), max = Number(hp.effectiveMax ?? (Number(hp.max ?? 0) + Number(hp.tempmax ?? 0)));
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return null;
  return { value, max, pct: (value / max) * 100 };
}

export function stageOf(pct) {
  if (pct <= 0) return 0;
  if (pct <= 25) return 25;
  if (pct <= 50) return 50;
  if (pct <= 75) return 75;
  return null;                                                  // здоров - обычная картинка
}

/* какие ступени пробовать: нужную, а если её картинки нет - более здоровые по очереди */
export function chain(stage) {
  if (stage === null) return [];
  return STAGES.slice(0, STAGES.indexOf(stage) + 1).reverse();
}

export function named(base, stage) {
  const m = /^(.*?)(\.[a-z0-9]+)(\?.*)?$/i.exec(base ?? "");
  return m ? `${m[1]}_${stage}${m[2]}` : null;
}

async function has(path) {
  if (!path) return false;
  if (exists.has(path)) return exists.get(path);
  let ok = false;
  try { ok = await (foundry.canvas?.srcExists ?? globalThis.srcExists)(path); } catch (e) { ok = false; }
  exists.set(path, ok);
  return ok;
}

export async function pick(actor, base, stage) {
  const own = actor.getFlag(MID, "images") ?? {};
  const byName = game.settings.get(MID, "byName");
  for (const st of chain(stage)) {
    if (own[st]) return own[st];
    if (byName) { const p = named(base, st); if (await has(p)) return p; }
  }
  return base;
}

async function apply(token) {
  const actor = token?.actor; if (!actor) return;
  const hp = hpOf(actor); if (!hp) return;
  const cur = token.texture?.src, saved = token.getFlag(MID, "base");
  const base = saved ?? cur;
  const want = await pick(actor, base, stageOf(hp.pct));
  if (!want || want === cur) return;
  const up = { "texture.src": want };
  if (token.ring?.enabled) up["ring.subject.texture"] = want;
  if (want === base) up[`flags.${MID}.-=base`] = null;           // вернулись к обычной картинке - метку убираем
  else if (!saved) up[`flags.${MID}.base`] = base;               // запоминаем обычную картинку перед первой сменой
  await token.update(up);
}

export async function refresh(actor) {
  if (!game.settings.get(MID, "enabled") || !actor) return;
  const tokens = actor.isToken ? [actor.token] : actor.getActiveTokens(false, true);
  for (const t of tokens) { try { await apply(t); } catch (e) { console.error(MID, e); } }
}

export async function config(actor) {
  if (!actor) return ui.notifications.warn("Образы по здоровью: у токена нет актёра.");
  const own = actor.getFlag(MID, "images") ?? {};
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const rows = STAGES.map((st) => `<div class="form-group"><label>${LABEL[st]}</label><div class="form-fields"><file-picker name="s${st}" type="image" value="${esc(own[st])}"></file-picker></div></div>`).join("");
  const res = await foundry.applications.api.DialogV2.wait({
    window: { title: `Образы по здоровью: ${actor.name}` }, position: { width: 520 }, rejectClose: false,
    content: `<p>Картинка токена для каждой ступени. Пустое поле - ступень пропускается (или берётся файл с окончанием _75, _50, _25, _0 рядом с обычной картинкой).</p>${rows}`,
    buttons: [
      { action: "save", label: "Сохранить", icon: "fa-solid fa-floppy-disk", default: true,
        callback: (ev, button) => Object.fromEntries(STAGES.map((st) => [st, button.form.elements[`s${st}`]?.value ?? ""])) },
      { action: "clear", label: "Очистить", icon: "fa-solid fa-eraser" }
    ]
  });
  if (!res) return;
  if (res === "clear") await actor.unsetFlag(MID, "images");
  else await actor.update({ [`flags.${MID}.images`]: res });
  await refresh(actor);
}

const isBoss = () => game.user.isGM && game.users.activeGM?.id === game.user.id;      // картинки меняет один клиент - активный ведущий

Hooks.once("init", () => {
  game.settings.register(MID, "enabled", { name: "Менять токены по здоровью", hint: "Выключи, чтобы модуль ничего не трогал.", scope: "world", config: true, type: Boolean, default: true });
  game.settings.register(MID, "byName", { name: "Искать картинки по имени файла",
    hint: "Рядом с обычной картинкой токена ищутся файлы с окончаниями _75, _50, _25, _0: hero.webp -> hero_50.webp. Настройка актёра важнее.", scope: "world", config: true, type: Boolean, default: true });
});

Hooks.once("ready", () => { globalThis.HpTokens = { refresh, config, stageOf, hpOf }; });

Hooks.on("updateActor", (actor, changes) => { if (isBoss() && changes?.system) refresh(actor); });
Hooks.on("createToken", (token) => { if (isBoss() && game.settings.get(MID, "enabled")) apply(token).catch((e) => console.error(MID, e)); });

Hooks.on("renderTokenHUD", (hud, html) => {
  if (!game.user.isGM) return;
  const root = html instanceof HTMLElement ? html : html?.[0]; const col = root?.querySelector(".col.right"); if (!col) return;
  const b = document.createElement("button");
  b.type = "button"; b.className = "control-icon"; b.dataset.tooltip = "Образы по здоровью"; b.innerHTML = '<i class="fa-solid fa-heart-crack"></i>';
  b.addEventListener("click", (ev) => { ev.preventDefault(); config(hud.object?.actor ?? hud.document?.actor); });
  col.appendChild(b);
});
