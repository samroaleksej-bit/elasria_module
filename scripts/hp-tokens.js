/* Образы по здоровью: меняет картинку токена, когда у существа падают или растут хиты.
   Ступени: ранен (75% и ниже), тяжело ранен (50% и ниже), при смерти (25% и ниже), повержен (0).
   Картинки берутся из настройки актёра (кнопка с сердцем на панели токена) или по имени файла рядом с обычной картинкой:
   hero.webp -> hero_75.webp, hero_50.webp, hero_25.webp, hero_0.webp; либо папка героя с файлами 100, 75, 50, 25, 0 (токену ставится 100).
   Круглые токены можно держать в подпапке token (герой/token/100.webp ...), а большие арты - в папке героя: в оповещении покажется большой арт.
   Расширения могут отличаться: у анимированного токена 100.webm раненые арты могут быть 75.webp, 50.webp и так далее.
   Чего нет - пропускается, берётся ближайшая более здоровая ступень.
   Оповещения на весь экран у всех игроков: упал до 50% и ниже, до 25% и ниже, до нуля (минута молчания), поднялся обратно, вылечен до 100%.
   Срабатывают только при переходе порога, порог 75% не объявляется. */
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

const EXTS = [".webp", ".png", ".jpg", ".jpeg", ".webm"];
const isVideo = (p) => /\.(webm|mp4|m4v|ogv)(\?.*)?$/i.test(p ?? "");

/* где искать файл ступени: сначала то же расширение, что у обычной картинки, потом остальные (у анимированного токена 100.webm раненые арты могут быть webp) */
export function candidates(base, stage) {
  const m = /^(.*?)(\.[a-z0-9]+)(\?.*)?$/i.exec(base ?? "");
  if (!m) return [];
  const stem = /(^|\/)100$/.test(m[1]) ? `${m[1].slice(0, -3)}${stage}` : `${m[1]}_${stage}`;      // папка героя: 100.png -> 50.png; иначе hero.png -> hero_50.png
  return [m[2], ...EXTS.filter((e) => e !== m[2].toLowerCase())].map((e) => stem + e);
}
export const named = (base, stage) => candidates(base, stage)[0] ?? null;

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
    if (byName) for (const p of candidates(base, st)) if (await has(p)) return p;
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

/* ---------- оповещения о порогах ---------- */
export const rank = (pct) => (pct <= 0 ? 0 : pct <= 25 ? 1 : pct <= 50 ? 2 : 3);       // 0 повержен, 1 при смерти, 2 ниже половины, 3 выше половины

/* state: { lvl, low } - последний объявленный уровень и «падал ли до 50% с прошлого полного здоровья». Возвращает новое состояние и что объявить */
export function step(state, pct) {
  const st = { lvl: 3, low: false, ...(state ?? {}) }, now = rank(pct);
  let msg = null;
  if (now !== st.lvl) msg = now === 0 ? "zero" : now < st.lvl ? (now === 1 ? "down25" : "down50") : now === 3 ? "up50" : now === 2 ? "up25" : "up0";
  let low = st.low || now <= 2;
  if (pct >= 100 && low) { msg = "full"; low = false; }
  return { state: { lvl: now, low }, msg };
}

const TEXT = {
  down50: { line: "Меньше 50% здоровья", tone: "warn", duration: 5 },
  down25: { line: "Меньше 25% здоровья", tone: "danger", duration: 5 },
  zero: { line: "Минута молчания. Последние слова", tone: "dead", duration: 10 },
  up0: { line: "Снова на ногах", tone: "heal", duration: 5 },
  up25: { line: "Вновь больше 25% здоровья", tone: "heal", duration: 5 },
  up50: { line: "Вновь больше 50% здоровья", tone: "heal", duration: 5 },
  full: { line: "Снова полное здоровье", tone: "full", duration: 5 }
};

const queue = []; let busy = false;
function show(ev) { queue.push(ev); if (!busy) next(); }
function next() {
  const ev = queue.shift(); if (!ev) { busy = false; return; }
  busy = true;
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const veil = document.createElement("div");
  veil.className = `hpt-veil hpt-${ev.tone}`;
  veil.innerHTML = `<div class="hpt-card">${!ev.img ? "" : isVideo(ev.img) ? `<video class="hpt-art" src="${esc(ev.img)}" autoplay loop muted playsinline></video>` : `<img class="hpt-art" src="${esc(ev.img)}" alt="">`}<div class="hpt-text"><div class="hpt-name">${esc(ev.name)}</div><div class="hpt-line">${esc(ev.line)}</div></div></div>`;
  veil.addEventListener("click", () => close());
  document.body.appendChild(veil);
  let done = false;
  const close = () => { if (done) return; done = true; veil.classList.add("hpt-out"); setTimeout(() => { veil.remove(); next(); }, 450); };
  setTimeout(close, (Number(ev.duration) || 5) * 1000);
}

/* арт для оповещения: если токен лежит в подпапке token (…/герой/token/50.webp), берём большой арт той же ступени из папки героя (…/герой/50.webp, для 100 - сначала 100.webm) */
export async function artFor(path) {
  const m = /^(.*)\/token\/(\d+)\.[a-z0-9]+(\?.*)?$/i.exec(path ?? "");
  if (!m) return path;
  for (const e of (m[2] === "100" ? [".webm", ...EXTS] : EXTS)) { const p = `${m[1]}/${m[2]}${e}`; if (await has(p)) return p; }
  return path;
}

async function announce(actor, hp, token) {
  const mode = game.settings.get(MID, "announce"); 
  const { state, msg } = step(actor.getFlag(MID, "state"), hp.pct);
  const old = actor.getFlag(MID, "state");
  if (!old || old.lvl !== state.lvl || old.low !== state.low) await actor.update({ [`flags.${MID}.state`]: state });
  if (!msg || mode === "off" || (mode === "players" && !actor.hasPlayerOwner)) return;
  const base = token?.getFlag(MID, "base") ?? token?.texture?.src ?? actor.img;
  const img = (await artFor(await pick(actor, base, stageOf(hp.pct)))) || actor.img;
  const ev = { name: token?.name ?? actor.name, img, ...TEXT[msg], key: msg };
  game.socket.emit(`module.${MID}`, ev);
  show(ev);
}

export async function refresh(actor) {
  if (!game.settings.get(MID, "enabled") || !actor) return;
  const tokens = actor.isToken ? [actor.token] : actor.getActiveTokens(false, true);
  for (const t of tokens) { try { await apply(t); } catch (e) { console.error(MID, e); } }
  const hp = hpOf(actor);
  if (hp && tokens.length) { try { await announce(actor, hp, tokens[0]); } catch (e) { console.error(MID, e); } }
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
    hint: "Рядом с обычной картинкой токена ищутся файлы с окончаниями _75, _50, _25, _0: hero.webp -> hero_50.webp. Или папка героя с файлами 100, 75, 50, 25, 0. Настройка актёра важнее.", scope: "world", config: true, type: Boolean, default: true });
  game.settings.register(MID, "announce", { name: "Оповещения о порогах здоровья", hint: "Кадр на весь экран у всех: 50%, 25%, 0 и обратно, полное здоровье. Только при переходе порога.", scope: "world", config: true, type: String,
    choices: { players: "Только персонажи игроков", all: "Все существа", off: "Выключены" }, default: "players" });
});

Hooks.once("ready", () => {
  globalThis.HpTokens = { refresh, config, stageOf, hpOf, show };
  game.socket.on(`module.${MID}`, (ev) => { if (ev?.line) show(ev); });
});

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
