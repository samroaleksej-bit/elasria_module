/*
 * Кадры боя — на каждое действие в чате dnd5e появляется кадр на экране ведущего:
 * портрет действующего, иконка оружия/заклинания, портреты целей и итог броска.
 * Источник — сообщения чата (createChatMessage / updateChatMessage), поэтому работает
 * и для бросков игроков, и с midi-qol (объединённые карточки), и с Dice So Nice.
 */
const MID = "action-splash";
const S = (k) => game.settings.get(MID, k);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const loc = (k) => (k ? game.i18n.localize(k) : "");

/* ================================================================ настройки */

Hooks.once("init", () => {
  const reg = (k, o) => game.settings.register(MID, k, { scope: "world", config: true, ...o });
  reg("audience", { name: "Кому показывать кадры", type: String, default: "gm",
    choices: { gm: "Только ведущему (для стрима)", all: "Всем игрокам", off: "Выключено" } });
  reg("layout", { name: "Вид кадра", type: String, default: "big", choices: { big: "Крупный — в центре, на пол-экрана", compact: "Компактный баннер" } });
  reg("position", { name: "Где на экране (для компактного)", type: String, default: "top", choices: { top: "Сверху", center: "По центру", bottom: "Снизу" } });
  reg("duration", { name: "Сколько секунд держать кадр", type: Number, default: 3.5, range: { min: 1.5, max: 10, step: 0.5 } });
  reg("portrait", { name: "Картинка персонажа", type: String, default: "portrait", choices: { portrait: "Портрет актёра", token: "Изображение токена" } });
  reg("bg", { name: "Фон кадра", type: String, default: "scene", choices: { scene: "Карта текущей сцены (место действия)", sceneFull: "Карта сцены целиком", dark: "Тёмный" } });
  reg("bgZoom", { name: "Приближение карты на фоне", hint: "Чем больше, тем крупнее показано место, где стоят участники.", type: Number, default: 3, range: { min: 1, max: 8, step: 0.5 } });
  reg("waitDice", { name: "Ждать, пока докатятся кубики Dice So Nice", type: Boolean, default: true });
  reg("scale", { name: "Размер кадра", type: Number, default: 1, range: { min: 0.6, max: 1.6, step: 0.1 } });
  for (const [k, n] of [["usage", "атаки и заклинания (объявление)"], ["attack", "броски атаки"], ["damage", "урон и лечение"],
    ["save", "спасброски"], ["check", "проверки и навыки"], ["initiative", "инициатива"], ["death", "спасброски от смерти"]]) {
    reg(`ev-${k}`, { name: `Показывать: ${n}`, type: Boolean, default: true });
  }
  reg("hideMissDamage", { name: "Не показывать урон после промаха", hint: "Если атака не попала ни по одной цели, кадр урона по этой атаке не появляется - на экране остаётся «ПРОМАХ».", type: Boolean, default: true });
  reg("turnCard", { name: "Окно хода: кто ходит и какой раунд", hint: "Во время боя на экране висит окно с портретом того, чей ход, номером раунда и следующим по очереди. Окно можно перетащить мышью; двойной клик прячет его до следующего хода.", type: Boolean, default: true });
  game.settings.register(MID, "turnPos", { scope: "client", config: false, type: Object, default: { x: 24, y: 140 } });
  game.settings.register(MID, "turnScale", { scope: "client", config: true, name: "Окно хода: размер", hint: "Размер окна хода на этом компьютере. Проще менять мышью: потяни за уголок в правом нижнем углу окна.", type: Number, default: 1, range: { min: 0.6, max: 3, step: 0.1 }, onChange: () => Turn.size() });
  reg("npcRolls", { name: "Показывать броски монстров (NPC)", hint: "Если выключено — кадры только для персонажей игроков.", type: Boolean, default: true });
});

/* ================================================================ разбор сообщения */

const seen = new Map(); // messageId → число уже показанных бросков

// Итог последней атаки: по «ходу» (группе сообщений) и по паре «кто + чем». Нужен, чтобы не показывать урон после промаха.
const lastAttack = new Map();
const attackKeys = (ev) => [`g:${ev.group}`, `a:${ev.actorKey}|${ev.item?.name ?? ""}`];
function noteAttack(ev, miss) {
  const rec = { miss, t: Date.now() };
  for (const k of attackKeys(ev)) { lastAttack.delete(k); lastAttack.set(k, rec); }
  while (lastAttack.size > 200) lastAttack.delete(lastAttack.keys().next().value);
}
function missedAttack(ev) {
  const now = Date.now();
  return attackKeys(ev).some(k => { const r = lastAttack.get(k); return !!r && r.miss && now - r.t < 60000; });
}

function wantsDisplay(message) {
  const a = S("audience");
  if (a === "off") return false;
  if (a === "gm" && !game.user.isGM) return false;
  if (a === "all" && !message.visible) return false;
  return true;
}

function portraitOf(actor, tokenDoc) {
  const tok = tokenDoc?.texture?.src ?? actor?.prototypeToken?.texture?.src;
  return S("portrait") === "token" ? (tok || actor?.img) : (actor?.img && !actor.img.includes("mystery-man") ? actor.img : tok || actor?.img);
}

function actorOf(message) {
  const sp = message.speaker ?? {};
  const scene = game.scenes.get(sp.scene);
  const tokenDoc = sp.token ? scene?.tokens.get(sp.token) : null;
  const actor = tokenDoc?.actor ?? game.actors.get(sp.actor) ?? null;
  return { actor, tokenDoc, name: tokenDoc?.name ?? actor?.name ?? sp.alias ?? "" };
}

function targetsOf(message) {
  const out = [];
  const add = (doc) => {
    const actor = doc?.actor ?? doc;
    if (!actor) return;
    const td = doc.documentName === "Token" ? doc : doc.document?.documentName === "Token" ? doc.document : (actor.isToken ? actor.token ?? null : null);
    const key = actor.uuid ?? doc.uuid;
    const rec = { uuid: key, tokenUuid: td?.uuid ?? null, name: td?.name ?? doc.name ?? actor.name, pos: tokenPos(td), img: portraitOf(actor, td),
      ac: actor.system?.attributes?.ac?.value, hidden: td?.hidden ?? doc.hidden };
    const i = out.findIndex(t => t.uuid === key || (rec.tokenUuid && t.tokenUuid === rec.tokenUuid));
    if (i < 0) out.push(rec); else if (!out[i].tokenUuid && rec.tokenUuid) out[i] = rec;   // запись с токеном точнее: имя и место на карте
  };
  for (const t of message.flags?.dnd5e?.targets ?? []) {
    const d = t.uuid ? fromUuidSync(t.uuid) : null;
    if (d) add(d); else if (!out.some(x => x.name === t.name)) out.push({ uuid: t.uuid, name: t.name, img: t.img, ac: t.ac });
  }
  const midi = message.flags?.["midi-qol"];
  for (const u of midi?.targetUuids ?? midi?.targets ?? []) { const d = typeof u === "string" ? fromUuidSync(u) : null; if (d) add(d); }
  if (!out.length) for (const t of message.author?.targets ?? []) add(t.document ?? t);
  return out.slice(0, 5);
}

function tokenPos(td) {
  if (!td || td.parent?.id !== canvas.scene?.id) return null;
  const g = canvas.scene.grid.size;
  return { x: td.x + (td.width * g) / 2, y: td.y + (td.height * g) / 2 };
}

/** Фон кадра: карта сцены, сфокусированная на участниках. */
function backdrop(ev) {
  const mode = S("bg");
  const src = canvas.scene?.background?.src;
  if (mode === "dark" || !src) return null;
  if (mode === "sceneFull") return { src, size: "cover", pos: "center" };
  const pts = [ev.actorPos, ...ev.targets.map(t => t.pos)].filter(Boolean);
  if (!pts.length) return { src, size: "cover", pos: "center" };
  const d = canvas.dimensions;
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length, cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const px = Math.clamp(((cx - d.sceneX) / d.sceneWidth) * 100, 0, 100), py = Math.clamp(((cy - d.sceneY) / d.sceneHeight) * 100, 0, 100);
  return { src, size: `${Math.round(S("bgZoom") * 100)}% auto`, pos: `${px.toFixed(1)}% ${py.toFixed(1)}%` };
}

function itemOf(message) {
  try {
    const act = message.getAssociatedActivity?.();
    const item = act?.item ?? message.getAssociatedItem?.();
    if (item) return { item, activity: act };
  } catch (e) { /* старые сообщения */ }
  const f = message.flags?.dnd5e ?? {};
  const uuid = f.item?.uuid ?? f.use?.itemUuid ?? message.flags?.["midi-qol"]?.itemUuid;
  const item = uuid ? fromUuidSync(uuid) : null;
  return { item, activity: null };
}

const VERB = { weapon: "атакует", spell: "сотворяет", consumable: "использует", feat: "применяет", tool: "использует", equipment: "использует" };
const abilityLabel = (id) => loc(CONFIG.DND5E.abilities?.[id]?.label) || id || "";
const skillLabel = (id) => loc(CONFIG.DND5E.skills?.[id]?.label) || id || "";

/** Разобрать один бросок (или объявление без бросков) в «кадр». */
function buildEvent(message, roll, kindHint) {
  const f = message.flags?.dnd5e ?? {};
  const rf = f.roll ?? {};
  const { actor, tokenDoc, name } = actorOf(message);
  if (!actor && !name) return null;
  if (!S("npcRolls") && actor && !actor.hasPlayerOwner) return null;
  const { item, activity } = itemOf(message);
  const targets = targetsOf(message);
  const D20 = CONFIG.Dice.D20Roll, DMG = CONFIG.Dice.DamageRoll;

  let kind = kindHint ?? rf.type;
  if (message.flags?.core?.initiativeRoll) kind = "initiative";
  if (!kind && roll) kind = (DMG && roll instanceof DMG) ? "damage" : (D20 && roll instanceof D20) ? (item ? "attack" : "check") : "roll";
  if (!kind && !roll) kind = f.messageType === "usage" || item ? "usage" : null;
  if (!kind) return null;
  if (["ability", "skill", "tool", "check"].includes(kind)) kind = kind === "check" ? "check" : kind;

  const ev = { id: message.id, group: f.originatingMessage ?? message.id, kind, actorKey: tokenDoc?.uuid ?? actor?.uuid ?? name, actor: { name, img: portraitOf(actor, tokenDoc) }, actorPos: tokenPos(tokenDoc),
    item: item ? { name: item.name, img: item.img } : null, targets, title: "", sub: "", total: null, verdict: null, tone: "neutral" };
  const blind = message.blind && !game.user.isGM;
  const d20 = roll?.dice?.[0]?.total;
  if (roll && !blind) ev.total = roll.total;
  if (roll && !blind && D20 && roll instanceof D20 && d20 != null) ev.die = d20;   // что выпало на самом кубике

  switch (kind) {
    case "usage": {
      if (!S("ev-usage") || !item) return null;
      ev.title = `${VERB[item.type] ?? "использует"} · ${item.name}`;
      ev.sub = activity?.name && activity.name !== item.name ? activity.name : (item.type === "spell" ? (item.system.level ? `${item.system.level} круг` : "заговор") : "");
      ev.tone = item.type === "spell" ? "magic" : "steel";
      break;
    }
    case "attack": {
      ev.title = `Атака · ${item?.name ?? "оружие"}`;
      ev.tone = "steel";
      const known = targets.filter(t => t.ac != null);
      const mq = message.flags?.["midi-qol"];
      const mhit = mq && mq.isHit !== undefined && Array.isArray(mq.hitTargetUuids) ? new Set(mq.hitTargetUuids) : null;
      let miss = null;                                   // null - исход неизвестен (нет целей или бросок скрыт)
      if (roll?.isCritical) { ev.verdict = "КРИТ!"; ev.tone = "crit"; miss = false; for (const t of targets) t.mark = "hit"; }
      else if (roll?.isFumble) { ev.verdict = "КРИТИЧЕСКИЙ ПРОМАХ"; ev.tone = "fumble"; miss = true; for (const t of targets) t.mark = "miss"; }
      else if (ev.total != null && (known.length || (mhit && targets.length))) {
        const byMidi = !!mhit && targets.some(t => t.tokenUuid);
        if (byMidi) known.splice(0, known.length, ...targets);
        for (const t of known) t.mark = (byMidi ? mhit.has(t.tokenUuid) : ev.total >= t.ac) ? "hit" : "miss";
        const hits = known.filter(t => t.mark === "hit").length;
        miss = hits === 0;
        if (miss) { ev.verdict = "ПРОМАХ"; ev.tone = "miss"; }
        else if (hits === known.length) { ev.verdict = "ПОПАДАНИЕ"; ev.tone = "hit"; }
        else { ev.verdict = `ПОПАЛ ПО ${hits} ИЗ ${known.length}`; ev.tone = "hit"; }
        if (game.user.isGM && targets.length === 1 && targets[0].ac != null) ev.sub = `КД ${targets[0].ac}`;
      }
      noteAttack(ev, miss === true);                   // исход неизвестен - считаем, что не промах, и стираем старую запись
      if (!S("ev-attack")) return null;
      break;
    }
    case "damage": case "healing": {
      if (!S("ev-damage")) return null;
      const heal = kind === "healing" || (roll?.options?.type && ["healing", "temphp"].includes(roll.options.type));
      if (!heal && S("hideMissDamage") && missedAttack(ev)) return null;   // атака промахнулась - урон не показываем
      const types = [...new Set((message.rolls ?? [roll]).map(r => r?.options?.type).filter(Boolean))]
        .map(t => loc(CONFIG.DND5E.damageTypes?.[t]?.label ?? CONFIG.DND5E.healingTypes?.[t]?.label) || t);
      ev.title = heal ? `Лечение · ${item?.name ?? ""}` : `Урон · ${item?.name ?? ""}`;
      ev.sub = types.join(", ");
      ev.tone = heal ? "heal" : roll?.isCritical ? "crit" : "damage";
      if (roll?.isCritical) ev.verdict = "КРИТИЧЕСКИЙ УРОН";
      break;
    }
    case "save": {
      if (!S("ev-save")) return null;
      const ab = rf.ability ?? rf.abilityId ?? roll?.options?.ability ?? "";
      ev.title = `Спасбросок ${abilityLabel(ab)}`.trim();
      ev.targets = []; // спасбросок — дело самого персонажа
      const dc = roll?.options?.target ?? rf.dc;
      if (d20 === 20) { ev.verdict = "НАТУРАЛЬНАЯ 20"; ev.tone = "crit"; }
      else if (d20 === 1) { ev.verdict = "НАТУРАЛЬНАЯ 1"; ev.tone = "fumble"; }
      if (dc != null && ev.total != null) { const ok = ev.total >= dc; ev.verdict = ok ? "УСПЕХ" : "ПРОВАЛ"; ev.tone = ok ? "hit" : "fail"; if (game.user.isGM) ev.sub = `Сл ${dc}`; }
      break;
    }
    case "ability": case "skill": case "tool": case "check": case "concentration": {
      if (!S(kind === "concentration" ? "ev-save" : "ev-check")) return null;
      ev.targets = [];
      if (kind === "concentration") ev.title = "Концентрация";
      else if (kind === "skill") ev.title = `Проверка · ${skillLabel(rf.skill ?? rf.skillId ?? roll?.options?.skill)}`;
      else if (kind === "tool") ev.title = `Инструмент · ${item?.name ?? loc(CONFIG.DND5E.tools?.[rf.tool ?? rf.toolId]?.label) ?? ""}`;
      else ev.title = `Проверка ${abilityLabel(rf.ability ?? rf.abilityId ?? roll?.options?.ability)}`.trim();
      const dc = roll?.options?.target;
      if (d20 === 20) { ev.verdict = "НАТУРАЛЬНАЯ 20"; ev.tone = "crit"; }
      else if (d20 === 1) { ev.verdict = "НАТУРАЛЬНАЯ 1"; ev.tone = "fumble"; }
      if (dc != null && ev.total != null) { const ok = ev.total >= dc; ev.verdict = ok ? "УСПЕХ" : "ПРОВАЛ"; ev.tone = ok ? "hit" : "fail"; }
      break;
    }
    case "initiative": {
      if (!S("ev-initiative")) return null;
      ev.title = "Инициатива"; ev.targets = []; ev.tone = "steel";
      break;
    }
    case "death": {
      if (!S("ev-death")) return null;
      ev.title = "Спасбросок от смерти"; ev.targets = [];
      if (d20 === 20) { ev.verdict = "ВСТАЁТ НА НОГИ!"; ev.tone = "crit"; }
      else if (d20 === 1) { ev.verdict = "ДВА ПРОВАЛА"; ev.tone = "fumble"; }
      else if (ev.total != null) { const ok = ev.total >= 10; ev.verdict = ok ? "УСПЕХ" : "ПРОВАЛ"; ev.tone = ok ? "hit" : "fail"; }
      break;
    }
    default: {
      if (!roll || !S("ev-check")) return null;
      ev.title = message.flavor ? String(message.flavor).replace(/<[^>]+>/g, "").slice(0, 60) : "Бросок";
      ev.targets = [];
    }
  }
  return ev;
}

/* ================================================================ Dice So Nice */

const DICE_MAX = 3500;   // дольше не ждём, даже если кубики не отчитались
const HOLD = 1400;       // столько кадр броска гарантированно висит, прежде чем его сменит следующий кадр того же действия
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const diceDone = new Map();   // messageId → когда докатился последний бросок
const diceWait = new Map();   // messageId → кто ждёт
Hooks.on("diceSoNiceRollComplete", (id) => {
  diceDone.delete(id); diceDone.set(id, Date.now());
  if (diceDone.size > 100) diceDone.delete(diceDone.keys().next().value);
  for (const r of diceWait.get(id) ?? []) r();
  diceWait.delete(id);
});
const usesDice = (message) => !!(S("waitDice") && game.modules.get("dice-so-nice")?.active && message.rolls?.length);
const diceLanded = (message, since) => (diceDone.get(message.id) ?? 0) >= since || Date.now() - since >= DICE_MAX;
function afterDice(message, since) {
  if (!usesDice(message) || diceLanded(message, since)) return Promise.resolve();
  return new Promise(res => {
    const l = diceWait.get(message.id) ?? []; l.push(res); diceWait.set(message.id, l);
    setTimeout(res, Math.max(0, DICE_MAX - (Date.now() - since)));
  });
}

/* ================================================================ хуки чата */

const chains = new Map();   // messageId → очередь кадров этого сообщения, чтобы атака и урон шли строго по порядку

async function handle(message, isUpdate = false) {
  if (!wantsDisplay(message)) return;
  const rolls = message.rolls ?? [];
  const already = seen.get(message.id);
  if (!isUpdate && already !== undefined) return;
  if (isUpdate && (already ?? 0) >= rolls.length) return;
  seen.set(message.id, rolls.length);
  if (seen.size > 300) seen.delete(seen.keys().next().value);

  const jobs = [];   // { make: () => кадр или null, roll: это бросок кубиков }
  if (!rolls.length) jobs.push({ make: () => buildEvent(message, null), roll: false });
  else {
    const fresh = rolls.slice(isUpdate ? (already ?? 0) : 0);
    // урон из нескольких бросков (разные типы) — один кадр с суммой
    const dmgCls = CONFIG.Dice.DamageRoll;
    const dmg = fresh.filter(r => dmgCls && r instanceof dmgCls), other = fresh.filter(r => !(dmgCls && r instanceof dmgCls));
    if (!isUpdate && message.flags?.dnd5e?.messageType === "usage") jobs.push({ make: () => buildEvent(message, null, "usage"), roll: false });
    for (const r of other) jobs.push({ make: () => buildEvent(message, r), roll: true });
    if (dmg.length) jobs.push({ roll: true, make: () => {
      const e = buildEvent(message, dmg[0], message.flags?.dnd5e?.roll?.type === "healing" ? "healing" : "damage");
      if (e && !(message.blind && !game.user.isGM)) e.total = dmg.reduce((s, r) => s + (r.total ?? 0), 0);
      return e;
    } });
  }
  const since = Date.now();
  const run = async () => {
    for (const j of jobs) {
      let ev = j.make();
      if (!ev) continue;
      if (j.roll && usesDice(message) && !diceLanded(message, since)) {
        // пока кубики летят - кадр без итога; докатились - показываем, что выпало
        Splash.push({ ...ev, pending: true, total: null, die: null, verdict: null, sub: "", tone: ev.kind === "damage" ? "damage" : ev.kind === "healing" ? "heal" : "steel",
          targets: ev.targets.map(t => ({ ...t, mark: null })) });
        await afterDice(message, since);
        ev = j.make() ?? ev;   // к этому времени midi успевает дописать, попал или нет
      }
      Splash.push(ev);
      if (j.roll) await sleep(HOLD);
    }
  };
  const prev = chains.get(message.id) ?? Promise.resolve();
  const p = prev.then(run, run);
  chains.set(message.id, p);
  p.finally(() => { if (chains.get(message.id) === p) chains.delete(message.id); });
  return p;
}

Hooks.on("createChatMessage", (m) => handle(m).catch(console.error));
Hooks.on("updateChatMessage", (m, ch) => { if (ch.rolls || ch.flags) handle(m, true).catch(console.error); });

/* ================================================================ показ */

const Splash = {
  queue: [], cur: null, timer: null,
  push(ev) {
    // тот же «ход» (объявление → атака → урон) обновляет текущий кадр, а не ставит новый в очередь
    if (this.cur && this.cur.group === ev.group) return this.show(ev, true);
    const same = this.queue.findIndex(q => q.group === ev.group);
    if (same >= 0) { this.queue[same] = ev; return; }
    this.queue.push(ev);
    if (!this.cur) this.next();
  },
  next() {
    const ev = this.queue.shift();
    if (!ev) { this.cur = null; return this.hide(); }
    this.show(ev, false);
  },
  root() {
    let el = document.getElementById("as-splash");
    if (!el) {
      el = document.createElement("div"); el.id = "as-splash"; document.body.appendChild(el); el.addEventListener("click", () => this.skip());
      const veil = document.createElement("div"); veil.id = "as-veil"; document.body.appendChild(veil);
    }
    el.dataset.layout = S("layout");
    el.dataset.pos = S("layout") === "big" ? "center" : S("position");
    el.style.setProperty("--as-scale", S("scale"));
    return el;
  },
  show(ev, merge) {
    const el = this.root();
    this.cur = ev;
    const card = document.createElement("div");
    card.className = `as-card as-${ev.tone}${merge ? " as-merge" : ""}${ev.banner ? " as-bannercard" : ""}`;
    card.innerHTML = render(ev);
    const old = el.querySelector(".as-card");
    if (old) { old.classList.add("as-out"); setTimeout(() => old.remove(), 260); }
    el.appendChild(card);
    document.getElementById("as-veil")?.classList.toggle("on", S("layout") === "big");
    requestAnimationFrame(() => card.classList.add("as-in"));
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.next(), (Number(ev.duration) > 0 ? Number(ev.duration) : S("duration")) * 1000);
  },
  hide() {
    document.getElementById("as-veil")?.classList.remove("on");
    const c = document.querySelector("#as-splash .as-card");
    if (c) { c.classList.add("as-out"); setTimeout(() => c.remove(), 300); }
  },
  skip() { clearTimeout(this.timer); this.next(); }
};

function render(ev) {
  // кадр-картинка: показываем готовое изображение целиком (например, карточку энкаунтера)
  if (ev.banner) return `<img class="as-banner" src="${esc(ev.banner)}" alt="${esc(ev.title ?? "")}">`;
  if (!ev.actor) ev.actor = { name: "", img: null };
  const face = (p, cls = "") => `<div class="as-face ${cls}"><div class="as-ring">${p.img ? `<img src="${esc(p.img)}" alt="">` : "<span>?</span>"}</div><b>${esc(p.name)}</b></div>`;
  const tg = ev.targets.length ? `<div class="as-vs">⚔</div><div class="as-targets">${ev.targets.map(t =>
    face(t, t.mark ? `as-t-${t.mark}` : "")).join("")}</div>` : "";
  const bg = backdrop(ev);
  return `${bg ? `<div class="as-bg" style="background-image:url('${esc(bg.src)}');background-size:${bg.size};background-position:${bg.pos}"></div><div class="as-bgshade"></div>` : ""}<div class="as-glow"></div>
    ${face(ev.actor, "as-actor")}
    <div class="as-mid">
      ${ev.item?.img ? `<img class="as-icon" src="${esc(ev.item.img)}" alt="">` : ""}
      <div class="as-title${String(ev.title ?? "").length > 22 ? " as-long" : ""}">${esc(ev.title)}</div>
      ${ev.sub ? `<div class="as-sub">${esc(ev.sub)}</div>` : ""}
      ${ev.pending ? `<div class="as-result"><span class="as-rolling">🎲</span></div>`
        : ev.total != null || ev.verdict ? `<div class="as-result">${ev.total != null ? `<span class="as-totalrow">${ev.die != null ? `<span class="as-die" title="Выпало на кубике">🎲 ${ev.die}</span>` : ""}<span class="as-total">${ev.total}</span></span>` : ""}${ev.verdict ? `<span class="as-verdict">${esc(ev.verdict)}</span>` : ""}</div>` : ""}
    </div>
    ${tg}`;
}

/* ================================================================ окно хода */

const Turn = {
  el: null, drag: null,
  wants() { const a = S("audience"); return S("turnCard") && a !== "off" && !(a === "gm" && !game.user.isGM); },
  place(x, y) {
    const w = this.el.offsetWidth || 300, h = this.el.offsetHeight || 96;
    const nx = Math.round(Math.min(Math.max(0, x), Math.max(0, window.innerWidth - w)));
    const ny = Math.round(Math.min(Math.max(0, y), Math.max(0, window.innerHeight - h)));
    this.el.style.left = nx + "px"; this.el.style.top = ny + "px";
    return { x: nx, y: ny };
  },
  size(v) {
    const s = Math.min(3, Math.max(0.6, Number(v ?? S("turnScale")) || 1));
    this.el?.style.setProperty("--as-turn-scale", s);
    return s;
  },
  root() {
    if (this.el) return this.el;
    const el = this.el = document.createElement("div");
    el.id = "as-turn";
    document.body.appendChild(el);
    this.size();
    const pos = S("turnPos") ?? {};
    this.place(Number(pos.x) || 24, Number(pos.y) || 140);
    // перетаскивание: тянем за любое место окна, положение запоминается на этом компьютере
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const r = el.getBoundingClientRect();
      // уголок справа снизу меняет размер, всё остальное окно - перетаскивает
      if (e.target?.closest?.(".as-turn-grip")) this.drag = { resize: true, x0: e.clientX, w0: el.offsetWidth || 300, s0: this.size(), scale: null };
      else this.drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, pos: null };
      el.setPointerCapture?.(e.pointerId); el.classList.add("as-dragging"); e.preventDefault();
    });
    el.addEventListener("pointermove", (e) => {
      if (!this.drag) return;
      if (this.drag.resize) this.drag.scale = this.size(this.drag.s0 * (this.drag.w0 + e.clientX - this.drag.x0) / this.drag.w0);
      else this.drag.pos = this.place(e.clientX - this.drag.dx, e.clientY - this.drag.dy);
    });
    const drop = (e) => {
      if (!this.drag) return;
      const pos = this.drag.pos, scale = this.drag.scale; this.drag = null;
      if (scale) game.settings.set(MID, "turnScale", Math.round(scale * 100) / 100);
      el.releasePointerCapture?.(e.pointerId); el.classList.remove("as-dragging");
      if (pos) game.settings.set(MID, "turnPos", pos);
    };
    el.addEventListener("pointerup", drop); el.addEventListener("pointercancel", drop);
    el.addEventListener("dblclick", (e) => { if (!e.target?.closest?.(".as-turn-grip")) this.hide(); });
    return el;
  },
  who(c) {
    if (!c) return null;
    if (c.hidden && !game.user.isGM) return { name: "???", img: null };
    return { name: c.name ?? c.token?.name ?? c.actor?.name ?? "", img: portraitOf(c.actor, c.token) ?? c.img };
  },
  update(pop) {
    const combat = game.combat;
    if (!this.wants() || !combat?.started || !combat.combatant) return this.hide();
    const el = this.root();
    const cur = this.who(combat.combatant);
    const order = combat.turns ?? [];
    let next = null;
    for (let i = 1; i < order.length; i++) { const c = order[(combat.turn + i) % order.length]; if (c && !c.isDefeated) { next = this.who(c); break; } }
    el.innerHTML = `<div class="as-turn-ring">${cur.img ? `<img src="${esc(cur.img)}" alt="">` : "<span>?</span>"}</div>
      <div class="as-turn-text"><div class="as-turn-round">Раунд ${Number(combat.round) || 1}</div><div class="as-turn-name">${esc(cur.name)}</div>
      <div class="as-turn-next">${next && next.name !== cur.name ? `следующий: ${esc(next.name)}` : "ходит"}</div></div><i class="as-turn-grip" title="Потяни, чтобы изменить размер"></i>`;
    el.classList.add("as-on");
    if (pop) { el.classList.remove("as-pop"); void el.offsetWidth; el.classList.add("as-pop"); }
  },
  hide() { this.el?.classList.remove("as-on", "as-pop"); }
};

Hooks.on("updateCombat", (combat, changed) => {
  if (combat.id !== game.combat?.id) return;
  if ("turn" in changed || "round" in changed || "active" in changed) Turn.update(true);
});
Hooks.on("deleteCombat", () => Turn.update(false));
Hooks.on("updateCombatant", () => Turn.update(false));
Hooks.on("deleteCombatant", () => Turn.update(false));
Hooks.once("ready", () => Turn.update(false));

/* ================================================================ API */

globalThis.ActionSplash = {
  /** Показать кадр вручную: ActionSplash.show({ actor:{name,img}, title:"...", verdict:"...", tone:"crit", duration: 6 })
   *  Кадр-картинка целиком: ActionSplash.show({ banner: "worlds/мир/карточка.webp", duration: 8 }). Кадр виден только на том клиенте, где вызван. */
  show: (ev) => Splash.push({ id: foundry.utils.randomID(), group: foundry.utils.randomID(), targets: [], tone: "neutral", ...ev }),
  skip: () => Splash.skip(),
  /** Перерисовать окно хода (например, после смены настроек) */
  turn: () => Turn.update(true),
  /** Проверка вида кадров */
  demo() {
    const a = canvas.tokens?.controlled[0]?.actor ?? game.user.character ?? game.actors.contents[0];
    const t = [...game.user.targets][0]?.actor;
    const w = a?.items.find(i => i.type === "weapon");
    this.show({ actor: { name: a?.name ?? "Герой", img: a?.img }, item: w ? { name: w.name, img: w.img } : null,
      targets: t ? [{ name: t.name, img: t.img }] : [], title: `Атака · ${w?.name ?? "меч"}`, total: 18, verdict: "ПОПАДАНИЕ", tone: "hit" });
  }
};
