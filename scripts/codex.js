/*
 * Кодекс Эластрии — интерактивная вики сеттинга для Foundry VTT (v13–v14).
 * Данные: компендиум «Эластрия — Вики» (страны, истории) + data/gods.json (пантеон).
 * Всё, что добавлено в компендиум, появляется в Кодексе само.
 */
const MID = "elastria-wiki";
const P = `modules/${MID}/`;
const SOCKET = `module.${MID}`;
const ROOT_ID = "ew-codex";
const REVEAL_ID = "ew-reveal";
const SKIP_FOLDERS = ["Пантеон", "Главная", "Служебное"];
const STORY_FOLDER = "Истории";
const TIER = {
  F: { name: "Фундаментальные", one: "Фундаментальный", accent: "#e0b553" },
  M: { name: "Средние", one: "Средний", accent: "#b48cf0" },
  S: { name: "Малые", one: "Малый", accent: "#6fd0bd" }
};

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const SITE = !!globalThis.ELASTRIA_SITE; // режим сайта (GitHub Pages): без Foundry, адреса в #хэше
const isGM = () => !SITE && !!globalThis.game?.user?.isGM;
const plain = (html) => { const d = document.createElement("div"); d.innerHTML = html ?? ""; return (d.textContent || "").replace(/\s+/g, " ").trim(); };
const plural = (n, one, few, many) => { const m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? few : many; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/* ================================================================ данные */

let DB = null;

function linkify(html) {
  return String(html ?? "").replace(/@UUID\[([^\]]+)\]\{([^}]*)\}/g,
    (m, uuid, text) => `<a class="ew-link" data-uuid="${esc(uuid)}">${text}</a>`);
}

function journalArtPath(src, imageOverrides) {
  const replacement = imageOverrides[src] ?? src;
  return replacement.startsWith("assets/") || replacement.startsWith("chronicle/") ? `${P}${replacement}` : replacement;
}

function parseEntry(doc, kind, group, art) {
  const pages = (doc.pages?.contents ?? Array.from(doc.pages ?? []))
    .slice().sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  const raw = pages.map(p => p.text?.content ?? "").join("\n");
  const dom = new DOMParser().parseFromString(`<div id="x">${linkify(raw)}</div>`, "text/html");
  const box = dom.getElementById("x");
  const header = box.querySelector("header");
  let emblem = "", region = "", subtitle = "", title = "", headerCover = "";
  if (header) {
    const hImg = header.querySelector("img");
    const hs = journalArtPath(hImg?.getAttribute("src") ?? "", art.images);
    // svg/png в шапке — герб; фото в шапке — обложка
    // любая картинка в шапке журнала — герб/флаг страны (у историй — обложка, см. ниже)
    if (hs) emblem = hs;
    region = (header.querySelector("div")?.textContent ?? "").replace(/\s+/g, " ").trim();
    subtitle = (header.querySelector("em")?.textContent ?? "").trim();
    title = (header.querySelector("h1")?.textContent ?? "").trim();
    headerCover = journalArtPath(header.querySelector("img[data-ew-cover]")?.getAttribute("data-ew-cover") ?? "", art.images);
    header.remove();
  }
  box.querySelectorAll("footer").forEach(f => f.remove());
  box.querySelectorAll("img[src]").forEach(img => {
    const src = journalArtPath(img.getAttribute("src"), art.images);
    if (src) img.setAttribute("src", src);
    else img.remove();
  });
  // первая «настоящая» картинка — обложка
  const firstImg = Array.from(box.querySelectorAll("img")).find(i => !/\.svg(\?|$)/i.test(i.getAttribute("src") ?? ""));
  let cover = headerCover || (firstImg?.getAttribute("src") ?? "");
  if (kind === "story" && emblem && !/\.svg/i.test(emblem)) { cover = emblem; emblem = ""; }
  if (!cover && emblem && !/\.svg/i.test(emblem)) cover = emblem;
  if (art.covers[doc.id]) cover = journalArtPath(art.covers[doc.id], art.images);
  // пустые абзацы-обёртки
  box.querySelectorAll("p").forEach(p => { if (!p.textContent.trim() && !p.querySelector("img,a")) p.remove(); });
  // заголовки получают якоря
  const toc = [];
  box.querySelectorAll("h2").forEach((h, i) => { h.id = `ew-h-${i}`; toc.push({ id: h.id, text: h.textContent.trim() }); });
  const text = (box.textContent || "").replace(/\s+/g, " ").trim();
  const firstH1 = box.querySelector("h1");
  if (!title && firstH1 && kind === "story") title = firstH1.textContent.trim();
  return {
    id: doc.id, kind, group, name: doc.name, title: title || doc.name,
    region: region.replace(/^Эластрия\s*•\s*/i, ""), subtitle, emblem, cover,
    body: box.innerHTML, toc, text, sort: doc.sort ?? 0,
    adult: kind === "story" && /18\+|до 18|Ворнинг/i.test(text.slice(0, 400))
  };
}

async function loadDB(force = false) {
  if (DB && !force) return DB;
  const [data, art] = await Promise.all([
    fetch(`${P}data/gods.json`).then(res => res.json()),
    fetch(`${P}data/journal-art.json`, { cache: "no-store" }).then(res => res.json())
      .catch(() => ({ images: {}, covers: {} }))
  ]);
  const gods = data.gods;
  const byId = Object.fromEntries(gods.map(g => [g.id, g]));
  const pageToGod = Object.fromEntries(gods.map(g => [g.pageId, g.id]));
  const pack = game.packs.get(data.packId);
  const entries = {};
  if (pack) {
    const docs = await pack.getDocuments();
    const fName = {};
    for (const f of (pack.folders?.contents ?? Array.from(pack.folders ?? []))) fName[f.id] = f.name;
    for (const doc of docs) {
      const fid = doc._source?.folder ?? doc.folder?.id ?? doc.folder ?? null;
      const group = fName[fid] ?? "Страны";
      if (SKIP_FOLDERS.includes(group)) continue;
      const kind = group === STORY_FOLDER ? "story" : "country";
      try { entries[doc.id] = parseEntry(doc, kind, group, art); }
      catch (e) { console.warn("Кодекс Эластрии | не разобрал", doc.name, e); }
    }
  }
  // гербы и обложки из модуля (data/lands.json) перекрывают картинки журналов
  const L = await loadLands();
  for (const e of Object.values(entries)) {
    if (L.emblems?.[e.name]) e.emblem = `${P}${L.emblems[e.name]}`;
    if (L.covers?.[e.name]) e.cover = `${P}${L.covers[e.name]}`;
  }
  const list = Object.values(entries);
  const sortFn = (a, b) => a.sort - b.sort || a.name.localeCompare(b.name, "ru");
  const countries = list.filter(e => e.kind === "country").sort(sortFn);
  const stories = list.filter(e => e.kind === "story").sort(sortFn);
  const groups = [...new Set(countries.map(c => c.group))];
  const domains = [...new Set(gods.flatMap(g => g.dom))].sort((a, b) => a.localeCompare(b, "ru"));
  let epochs = [], universe = "Летопись Эластрии";
  try {
    const src = await (await fetch(`${P}chronicle/data/epochs.js`, { cache: "no-store" })).text();
    const r = new Function(`${src}\n;return { E: typeof EPOCHS !== "undefined" ? EPOCHS : [], U: typeof UNIVERSE_NAME !== "undefined" ? UNIVERSE_NAME : "" };`)();
    epochs = Array.isArray(r.E) ? r.E : [];
    if (r.U) universe = r.U;
  } catch (e) { console.warn("Кодекс Эластрии | летопись не загрузилась", e); }
  let legends = [];
  try {
    const res = await fetch(`${P}chronicle/data/heroes.js`, { cache: "no-store" });
    if (res.ok) { const r = new Function(`${await res.text()}\n;return typeof HEROES !== "undefined" ? HEROES : [];`)(); legends = Array.isArray(r) ? r : []; }
  } catch (e) { console.warn("Кодекс Эластрии | герои не загрузились", e); }
  DB = { ...data, gods, byId, pageToGod, entries, countries, stories, groups, domains, epochs, universe, legends };
  return DB;
}

function routeFromUuid(uuid) {
  const parts = String(uuid).split(".");
  const pi = parts.indexOf("JournalEntryPage");
  if (pi > -1) {
    const gid = DB.pageToGod[parts[pi + 1]];
    if (gid) return { v: "god", id: gid };
  }
  const ji = parts.indexOf("JournalEntry");
  const jid = ji > -1 ? parts[ji + 1] : parts.at(-1);
  if (jid === DB.pantheonId) return { v: "pantheon" };
  if (DB.entries[jid]) return { v: "entry", id: jid };
  return null;
}

/* ================================================================ шаблоны */

const coin = (g, cls = "") =>
  `<span class="ew-coin ${cls}" style="--acc:${TIER[g.tier].accent}"><img src="${P}assets/gods/${g.id}-e.webp" alt=""></span>`;

function godCard(g) {
  return `<button type="button" class="ew-godcard" data-go="god:${g.id}" style="--acc:${TIER[g.tier].accent}">
    ${coin(g)}
    <span class="ew-godcard-n">${esc(g.n)}</span>
    <span class="ew-godcard-t">${esc(g.t)}</span>
    <span class="ew-godcard-d">${g.dom.map(esc).join(" · ")}</span>
  </button>`;
}

const ICON_PATHS = {
  book: "M12 6C9 3.5 5.5 3.5 3 5v14c3-1.5 6-1.5 9 1 3-2.5 6-2.5 9-1V5c-2.5-1.5-6-1.5-9 1Zm0 0v14M6 9h2m8 0h2",
  home: "m3 11 9-8 9 8M5 10v10h5v-6h4v6h5V10",
  lands: "m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2V5Zm6-2v16m6-14v16",
  pantheon: "M12 2v3m0 14v3M2 12h3m14 0h3M12 5l2.1 4.9L19 12l-4.9 2.1L12 19l-2.1-4.9L5 12l4.9-2.1L12 5Z",
  chronicle: "M7 3h12v14H7a2 2 0 1 0 0 4h13M7 3a2 2 0 0 0-2 2v14m4-11h6m-6 4h6",
  stories: "M5 20h14M7 16c6.5 0 11.5-5 12-12-7 .5-12 5.5-12 12Zm0 0-3 3m3-3 7-7",
  search: "M20 20l-4-4m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z",
  back: "m11 5-7 7 7 7m-7-7h16",
  close: "m6 6 12 12M18 6 6 18",
  outward: "M6 18 18 6M8 6h10v10",
  expand: "M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5",
  zoom: "m20 20-4-4m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-7-3v6M8 11h6",
  show: "M3 4h18v13H3zM12 17v4m-4 0h8",
  share: "M12 15V3M8 7l4-4 4 4M5 13v7h14v-7",
  pin: "M19 10c0 5-7 10-7 10S5 15 5 10a7 7 0 0 1 14 0Zm-5 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  ties: "M12 6v5m0 0-6 5m6-5 6 5M14 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM8 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm12 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z"
};

function icon(name) {
  return `<svg class="ew-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${ICON_PATHS[name]}"/></svg>`;
}

function entryCard(e, big = false) {
  return `<button type="button" class="ew-card${big ? " ew-card-big" : ""}${e.adult ? " ew-adult" : ""}" data-go="entry:${e.id}">
    <span class="ew-card-img">${e.cover ? `<img src="${esc(e.cover)}" alt="" loading="lazy">` : ""}</span>
    <span class="ew-card-shade"></span>
    <span class="ew-card-arrow" aria-hidden="true">${icon("outward")}</span>
    ${e.emblem ? `<span class="ew-card-emb"><img src="${esc(e.emblem)}" alt=""></span>` : (e.kind === "country" ? `<span class="ew-card-emb ew-mono">${esc(e.title.trim()[0] ?? "✦")}</span>` : "")}
    <span class="ew-card-txt">
      ${e.region ? `<span class="ew-eyebrow">${esc(e.region)}</span>` : ""}
      <span class="ew-card-n">${esc(e.title)}</span>
      ${e.subtitle ? `<span class="ew-card-s">${esc(e.subtitle)}</span>` : ""}
    </span>
    ${e.adult ? `<span class="ew-badge">18+</span>` : ""}
  </button>`;
}

function ringHTML() {
  const n = DB.gods.length;
  return `<div class="ew-ring"><div class="ew-ring-rot">${DB.gods.map((g, i) => {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    return `<button type="button" class="ew-ring-item" data-go="god:${g.id}" data-tip="${esc(g.n)}"
      style="left:${(50 + 46 * Math.cos(a)).toFixed(2)}%;top:${(50 + 46 * Math.sin(a)).toFixed(2)}%">${coin(g, g.tier === "F" ? "ew-coin-f" : "")}</button>`;
  }).join("")}</div>
  <div class="ew-ring-core"><span class="ew-ring-star">✦</span><span class="ew-ring-title">Пантеон</span><span class="ew-ring-sub">${DB.gods.length} ${plural(DB.gods.length, "бог", "бога", "богов")}</span></div></div>`;
}

function viewHome() {
  const c = DB.countries, s = DB.stories;
  return `<section class="ew-hero ew-hero-home">
    <div class="ew-hero-copy">
      <div class="ew-eyebrow">Авторский сеттинг · Подмастерье Мастера</div>
      <h1 class="ew-title-xl">Эластрия</h1>
      <p class="ew-lead">Мир, собранный из четырёх великих душ. Страны, народы, боги и истории — всё в одном кодексе. Имена в тексте кликабельны: от страны к богу, от бога к легенде.</p>
      <div class="ew-hero-stats">
        <button type="button" data-go="list:country"><b>${c.length}</b><span>земель</span></button>
        <button type="button" data-go="pantheon"><b>${DB.gods.length}</b><span>${plural(DB.gods.length, "бог", "бога", "богов")}</span></button>
        <button type="button" data-go="list:story"><b>${s.length}</b><span>историй</span></button>
        ${DB.epochs.length ? `<button type="button" data-go="chronicle"><b>${DB.epochs.length}</b><span>${DB.epochs.length === 1 ? "эпоха" : "эпох"}</span></button>` : ""}
      </div>
    </div>
    ${ringHTML()}
  </section>
  <section class="ew-sec">
    <div class="ew-sec-head"><h2>Земли и народы</h2><button type="button" class="ew-more" data-go="list:country">все земли →</button></div>
    <div class="ew-grid">${c.map(e => entryCard(e)).join("")}</div>
  </section>
  ${DB.epochs.length ? `<section class="ew-sec">
    <div class="ew-sec-head"><h2>Летопись</h2><button type="button" class="ew-more" data-go="chronicle">вся летопись →</button></div>
    <div class="ew-epochs">${DB.epochs.map(epochCard).join("")}</div>
  </section>` : ""}
  ${s.length ? `<section class="ew-sec">
    <div class="ew-sec-head"><h2>Истории Эластрии</h2><button type="button" class="ew-more" data-go="list:story">все истории →</button></div>
    <div class="ew-grid ew-grid-wide">${s.map(e => entryCard(e, true)).join("")}</div>
  </section>` : ""}`;
}

function viewList(kind) {
  const list = kind === "story" ? DB.stories : DB.countries;
  const head = kind === "story"
    ? `<div class="ew-eyebrow">Рассказы Verlierboy</div><h1 class="ew-title-l">Истории Эластрии</h1>`
    : `<div class="ew-eyebrow">Атлас</div><h1 class="ew-title-l">Земли и народы</h1><button type="button" class="ew-btn ew-btn-map" data-go="landmap">${icon("lands")} Карта земель</button>`;
  if (kind === "story") return `<section class="ew-pagehead">${head}</section><div class="ew-grid ew-grid-wide">${list.map(e => entryCard(e, true)).join("")}</div>`;
  return `<section class="ew-pagehead">${head}</section>` + DB.groups.map(gr => {
    const items = list.filter(e => e.group === gr);
    return `<section class="ew-sec">${DB.groups.length > 1 ? `<div class="ew-sec-head"><h2>${esc(gr)}</h2></div>` : ""}
      <div class="ew-grid">${items.map(e => entryCard(e)).join("")}</div></section>`;
  }).join("");
}

function viewPantheon(r) {
  const dom = r.dom ?? "";
  const tiers = ["F", "M", "S"].map(t => {
    const gs = DB.gods.filter(g => g.tier === t && (!dom || g.dom.includes(dom)));
    if (!gs.length) return "";
    return `<section class="ew-sec ew-tier" style="--acc:${TIER[t].accent}">
      <div class="ew-tier-head"><h2>${TIER[t].name}</h2><p>${esc(DB.tierDesc?.[t] ?? "")}</p></div>
      <div class="ew-godgrid">${gs.map(godCard).join("")}</div></section>`;
  }).join("");
  return `<section class="ew-pagehead ew-pagehead-center">
      <div class="ew-eyebrow">Боги Эластрии</div><h1 class="ew-title-l">Пантеон</h1>
      <p class="ew-lead">Ярус решает не сила, а то, что держит бог: сам мир, Искру или веру смертных.</p>
      <button type="button" class="ew-btn ew-btn-map" data-go="ties">${icon("ties")} Карта связей</button>
      <div class="ew-chips">
        <button type="button" class="ew-chip${!dom ? " on" : ""}" data-go="pantheon">Все домены</button>
        ${DB.domains.map(d => `<button type="button" class="ew-chip${d === dom ? " on" : ""}" data-go="pantheon:${esc(d)}">${esc(d)}</button>`).join("")}
      </div>
    </section>
    ${tiers}
    <section class="ew-sec ew-rules">
      <div class="ew-rule"><h3>Правила веры</h3><ul>
        <li>Сила бога растёт от числа верующих и силы их веры. Забытый бог слабеет.</li>
        <li>Малые боги дают полный домен, но сильнее всего там, где их помнят.</li>
        <li>Малые боги ходят по миру и встречаются как NPC.</li>
        <li>Класс опасности персонажа = уровень / 2.</li></ul></div>
      <div class="ew-rule ew-rule-red"><h3>Главная угроза эпохи</h3>
        <p>Общий план злых богов: освободить <a class="ew-link" data-go="god:kishin">Кишина</a> и убить <a class="ew-link" data-go="god:simori">Симори</a>. Тогда в мир вырвутся страх и Плеть одновременно.</p></div>
    </section>`;
}

function viewGod(id) {
  const g = DB.byId[id];
  if (!g) return viewPantheon({});
  const acc = TIER[g.tier].accent;
  const tierGods = DB.gods;
  const i = tierGods.indexOf(g);
  const prev = tierGods[(i - 1 + tierGods.length) % tierGods.length];
  const next = tierGods[(i + 1) % tierGods.length];
  const ties = DB.ties.filter(t => t[0] === id || t[1] === id).map(([a, b, txt]) => {
    const o = DB.byId[a === id ? b : a];
    return o
      ? `<button type="button" class="ew-tie" data-go="god:${o.id}">${coin(o)}<span><b>${esc(o.n)}</b><i>${esc(txt)}</i></span></button>`
      : `<div class="ew-tie">${`<span class="ew-coin ew-coin-blank">✦</span>`}<span><b>Фундаментальные</b><i>${esc(txt)}</i></span></div>`;
  }).join("");
  const facts = [["Сфера", g.sph], ["Домены", g.dom.join(", ")], ["Мировоззрение", g.al], ["Кто молится", g.who], ["Символ", g.sym]];
  const mentions = DB.countries.concat(DB.stories).filter(e => new RegExp(`(^|[^А-Яа-яЁё])${g.n.slice(0, Math.max(3, g.n.length - 1))}`).test(e.text));
  return `<article class="ew-god" style="--acc:${acc}">
    <section class="ew-godhero">
      <img class="ew-godhero-art" src="${P}assets/gods/${g.id}.webp" alt="">
      <div class="ew-godhero-shade"></div>
      <div class="ew-godhero-copy">
        <button type="button" class="ew-coinzoom" data-zoom="${P}assets/gods/${g.id}-e.webp" data-cap="${esc(g.n)} — эмблема" title="Открыть эмблему">${coin(g, "ew-coin-xl")}</button>
        <div>
          <div class="ew-eyebrow">${TIER[g.tier].one} бог · ${esc(g.dom.join(" · "))}</div>
          <h1 class="ew-title-l">${esc(g.n)}</h1>
          <p class="ew-godhero-t">${esc(g.t)}</p>
        </div>
      </div>
      <button type="button" class="ew-zoombtn" data-zoom="${P}assets/gods/${g.id}.webp" data-cap="${esc(g.n)} — ${esc(g.t)}" title="Открыть арт" aria-label="Открыть арт">${icon("expand")}</button>
      ${isGM() ? `<button type="button" class="ew-btn ew-btn-reveal" data-act="reveal" data-id="${g.id}" title="Показать всем игрокам с анимацией">✦ Явление</button>` : ""}
    </section>
    <div class="ew-godbody">
      <div class="ew-godmain">
        <div class="ew-facts">${facts.map(([k, v]) => `<div class="ew-fact"><span>${k}</span><b>${esc(v)}</b></div>`).join("")}</div>
        <div class="ew-prose">${g.txt.map(t => `<p>${esc(t)}</p>`).join("")}</div>
        ${g.death ? `<div class="ew-death"><span>Если умрёт</span><p>${esc(g.death)}</p></div>` : ""}
        ${g.leg ? `<div class="ew-legend"><div class="ew-eyebrow">Легенда</div><h3>${esc(g.leg.h)}</h3>
          ${g.leg.p.map(p => `<p>${esc(p)}</p>`).join("")}${g.leg.c ? `<p class="ew-legend-c">${esc(g.leg.c)}</p>` : ""}</div>` : ""}
      </div>
      <aside class="ew-godside">
        ${ties ? `<div class="ew-side-h">Связи <button type="button" class="ew-side-link" data-go="ties:${g.id}">на карте →</button></div><div class="ew-ties">${ties}</div>` : ""}
        ${mentions.length ? `<div class="ew-side-h">Упоминается</div><div class="ew-mentions">${mentions.map(e => `<button type="button" data-go="entry:${e.id}">${esc(e.title)}</button>`).join("")}</div>` : ""}
      </aside>
    </div>
    <nav class="ew-pager">
      <button type="button" data-go="god:${prev.id}">${coin(prev)}<span>← ${esc(prev.n)}</span></button>
      <button type="button" data-go="pantheon">Весь пантеон</button>
      <button type="button" data-go="god:${next.id}"><span>${esc(next.n)} →</span>${coin(next)}</button>
    </nav>
  </article>`;
}

function viewEntry(id) {
  const e = DB.entries[id];
  if (!e) return viewHome();
  const linked = [...new Set([...e.body.matchAll(/data-uuid="([^"]+)"/g)].map(m => m[1]))]
    .map(u => routeFromUuid(u)).filter(Boolean);
  const gods = [...new Set(linked.filter(r => r.v === "god").map(r => r.id))].map(i => DB.byId[i]);
  const places = [...new Set(linked.filter(r => r.v === "entry" && r.id !== id).map(r => r.id))].map(i => DB.entries[i]);
  const list = e.kind === "story" ? DB.stories : DB.countries;
  const i = list.indexOf(e);
  const prev = list[(i - 1 + list.length) % list.length], next = list[(i + 1) % list.length];
  const readingPanelOpen = matchMedia("(min-width: 1101px)").matches ? " open" : "";
  return `<article class="ew-entry ew-entry-${e.kind}">
    <nav class="ew-entry-path" aria-label="Путь к статье">
      <button type="button" data-go="list:${e.kind}">${e.kind === "story" ? "Истории" : "Земли и народы"}</button>
      <span aria-hidden="true">/</span><span aria-current="page">${esc(e.title)}</span>
    </nav>
    <section class="ew-entryhero">
      ${e.cover ? `<img class="ew-entryhero-bg" src="${esc(e.cover)}" alt="">` : ""}
      <div class="ew-entryhero-shade"></div>
      ${e.cover ? `<button type="button" class="ew-zoombtn" data-zoom="${esc(e.cover)}" data-cap="${esc(e.title)}" title="Открыть арт" aria-label="Открыть арт">${icon("expand")}</button>` : ""}
      <div class="ew-entryhero-copy">
        ${e.emblem ? `<button type="button" class="ew-entry-emb" data-zoom="${esc(e.emblem)}" data-cap="${esc(e.title)} — герб" title="Открыть герб"><img src="${esc(e.emblem)}" alt=""></button>` : (e.kind === "country" ? `<span class="ew-entry-emb ew-mono">${esc(e.title.trim()[0] ?? "✦")}</span>` : "")}
        <div class="ew-eyebrow">${esc(e.kind === "story" ? "Истории Эластрии" : (e.region || e.group))}</div>
        <h1 class="ew-title-l">${esc(e.title)}</h1>
        ${e.subtitle ? `<p class="ew-entryhero-s">${esc(e.subtitle)}</p>` : ""}
        ${e.adult ? `<span class="ew-badge">18+</span>` : ""}
      </div>
    </section>
    <div class="ew-entrybody">
      <aside class="ew-toc">
        ${e.toc.length > 1 ? `<details class="ew-contents"${readingPanelOpen}>
          <summary>Содержание</summary>
          <div class="ew-contents-links">${e.toc.map(t => `<button type="button" data-anchor="${t.id}">${esc(t.text)}</button>`).join("")}</div>
        </details>` : ""}
        ${gods.length || places.length ? `<details class="ew-contents ew-related"${readingPanelOpen}>
          <summary>Связанные статьи</summary>
          ${gods.length ? `<div class="ew-toc-gods">${gods.map(g => `<button type="button" data-go="god:${g.id}" aria-label="${esc(g.n)}" data-tip="${esc(g.n)}">${coin(g)}</button>`).join("")}</div>` : ""}
          ${places.length ? `<div class="ew-contents-links">${places.map(p => `<button type="button" data-go="entry:${p.id}">${esc(p.title)}</button>`).join("")}</div>` : ""}
        </details>` : ""}
        ${e.kind === "country" ? `<button type="button" class="ew-tocmap" data-go="landmap:${e.id}">${icon("pin")} На карте земель</button>` : ""}
      </aside>
      <div class="ew-article">${e.body}</div>
    </div>
    ${list.length > 1 ? `<nav class="ew-pager">
      <button type="button" data-go="entry:${prev.id}"><span>← ${esc(prev.title)}</span></button>
      <button type="button" data-go="list:${e.kind}">${e.kind === "story" ? "Все истории" : "Все земли"}</button>
      <button type="button" data-go="entry:${next.id}"><span>${esc(next.title)} →</span></button>
    </nav>` : ""}
  </article>`;
}

function viewSearch(q, { compact = false } = {}) {
  const s = q.trim().toLowerCase();
  if (s.length < 2) return compact
    ? `<p class="ew-search-status">Введите хотя бы два символа.</p>`
    : `<section class="ew-pagehead"><h1 class="ew-title-l">Поиск</h1><p class="ew-lead">Введите хотя бы два символа.</p></section>`;
  const snip = (t) => { const i = t.toLowerCase().indexOf(s); if (i < 0) return ""; const a = Math.max(0, i - 70);
    return (a ? "…" : "") + esc(t.slice(a, i)) + `<mark>${esc(t.slice(i, i + s.length))}</mark>` + esc(t.slice(i + s.length, i + s.length + 110)) + "…"; };
  const gods = DB.gods.filter(g => [g.n, g.t, g.sph, g.who, g.sym, ...g.txt, g.leg?.p?.join(" ") ?? ""].join(" ").toLowerCase().includes(s));
  const ents = DB.countries.concat(DB.stories).filter(e => (e.title + " " + e.text).toLowerCase().includes(s));
  const epText = (ep) => [ep.title, ep.subtitle, ep.tagline, ep.description, ...(ep.keyEvents ?? []).map((x) => { const e = evNorm(x); return `${e.title} ${e.text}`; }),
    ...(ep.chronicle ?? []).flatMap(c => [c.title, ...paras(c.text), c.character?.name, ...paras(c.character?.bio)]),
    ...(ep.heroes ?? []).flatMap(h => [h.name, ...paras(h.bio)]), ...(ep.characters ?? []).flatMap(c => [c.name, c.description])].filter(Boolean).join(" ").replace(/\s+/g, " ");
  const eps = DB.epochs.filter(ep => epText(ep).toLowerCase().includes(s));
  const count = gods.length + ents.length + eps.length;
  const status = count ? `Найдено: ${count}` : "Ничего не найдено";
  if (compact) {
    const rank = (title) => {
      const name = title.toLowerCase();
      return name === s ? 0 : name.startsWith(s) ? 1 : name.includes(s) ? 2 : 3;
    };
    const matches = [
      ...ents.map(e => ({ title: e.title, kind: e.kind === "story" ? "История" : "Земля", go: `entry:${e.id}`, detail: snip(e.text) || esc(e.subtitle) })),
      ...gods.map(g => ({ title: g.n, kind: "Пантеон", go: `god:${g.id}`, detail: esc(g.t) })),
      ...eps.map(ep => ({ title: ep.title, kind: "Летопись", go: `epoch:${ep.id}`, detail: snip(epText(ep)) || esc(ep.tagline) }))
    ].sort((a, b) => rank(a.title) - rank(b.title) || a.title.localeCompare(b.title, "ru"));
    return `<p class="ew-search-status">${status}</p><div class="ew-results">${matches.map(m => `<button type="button" class="ew-result" data-go="${esc(m.go)}">
      <b>${esc(m.title)} <small>${m.kind}</small></b>${m.detail ? `<span>${m.detail}</span>` : ""}
    </button>`).join("")}</div>`;
  }
  return `<section class="ew-pagehead"><div class="ew-eyebrow">Поиск</div><h1 class="ew-title-l">«${esc(q)}»</h1><p class="ew-lead">${status}</p></section>
    ${eps.length ? `<section class="ew-sec"><div class="ew-sec-head"><h2>Летопись</h2></div><div class="ew-results">${eps.map(ep =>
      `<button type="button" class="ew-result" data-go="epoch:${esc(ep.id)}"><b>${esc(ep.title)} <small>${esc(ep.years ?? "")}</small></b><span>${snip(epText(ep)) || esc(ep.tagline ?? "")}</span></button>`).join("")}</div></section>` : ""}
    ${gods.length ? `<section class="ew-sec"><div class="ew-sec-head"><h2>Боги</h2></div><div class="ew-godgrid">${gods.map(godCard).join("")}</div></section>` : ""}
    ${ents.length ? `<section class="ew-sec"><div class="ew-sec-head"><h2>Земли и истории</h2></div><div class="ew-results">${ents.map(e =>
      `<button type="button" class="ew-result" data-go="entry:${e.id}"><b>${esc(e.title)}</b><span>${snip(e.text) || esc(e.subtitle)}</span></button>`).join("")}</div></section>` : ""}`;
}

/* ================================================================ карты связей (пантеон и земли) */

const HOSTILE = /против|враж|убить|смерть|метит|презира|соперни|не прощает|подделыва|откроет клетку|удар в спину|тюремщ|конкурент|территори/i;
const tieKind = (txt) => HOSTILE.test(txt) ? "foe" : "ally";
const KINDS = {
  ally: { label: "Союзы и дружба", color: "#e0b553" },
  foe: { label: "Вражда и конфликты", color: "#e0605a" },
  kin: { label: "Родство и общие корни", color: "#b48cf0" },
  neutral: { label: "Договоры и история", color: "#6fd0bd" }
};

/** Пантеон: узлы по кольцам ярусов */
function godGraph() {
  const rings = { F: 175, M: 315, S: 455 };
  const nodes = [{ id: "_core", core: true, x: 500, y: 500, name: "Фундаментальные", label: "Ярус", sub: "", html: `<span>✦</span><b>Фундаментальные</b>` }];
  for (const t of ["F", "M", "S"]) {
    const gs = DB.gods.filter(g => g.tier === t);
    const off = t === "F" ? -90 : t === "M" ? -90 + 180 / gs.length : -90 + 90 / gs.length;
    gs.forEach((g, i) => {
      const a = (off + (360 / gs.length) * i) * Math.PI / 180;
      nodes.push({ id: g.id, x: 500 + rings[t] * Math.cos(a), y: 500 + rings[t] * Math.sin(a), cls: `ew-node-${t}`, acc: TIER[g.tier].accent,
        name: g.n, label: `${TIER[g.tier].one} бог`, sub: g.t, coin: coin(g), coinL: coin(g, "ew-coin-l"), go: { v: "god", id: g.id } });
    });
  }
  const edges = DB.ties.map(([a, b, txt, k]) => ({ a, b: b ?? "_core", txt, kind: KINDS[k] ? k : tieKind(txt) }));
  return { key: "ties", title: "Карта связей", eyebrow: "Пантеон", rings: Object.values(rings).map((r, i) => ({ r, color: Object.values(TIER)[i].accent })),
    legend: ["F", "M", "S"].map(t => ({ label: TIER[t].name, color: TIER[t].accent })), kinds: ["ally", "foe", "kin"], nodes, edges,
    lead: "Наведи на бога — подсветятся его связи. Кликни — закрепить и прочитать. Двойной клик — открыть страницу бога.",
    hint: `Главная угроза эпохи: злые боги хотят освободить ${godLinkInline("kishin", "Кишина")} и убить ${godLinkInline("simori", "Симори")}.`,
    openLabel: "Открыть страницу бога →" };
}

let LANDS = null;
async function loadLands() {
  if (LANDS) return LANDS;
  try { LANDS = await (await fetch(`${P}data/lands.json`, { cache: "no-store" })).json(); } catch (e) { LANDS = { links: [], order: [], patrons: {} }; }
  return LANDS;
}

const landCoin = (e, cls = "") => e.emblem
  ? `<span class="ew-coin ew-landcoin ${cls}"><img src="${esc(e.emblem)}" alt=""></span>`
  : `<span class="ew-coin ew-landcoin ew-mono ${cls}">${esc(e.title.trim()[0] ?? "✦")}</span>`;

/** Земли: по кругу, центральная земля в середине */
function landGraph() {
  const L = LANDS ?? { links: [], order: [], patrons: {} };
  const byName = (n) => DB.countries.find(c => c.name === n || c.title === n);
  const center = byName(L.center);
  const ordered = [...(L.order ?? []).map(byName).filter(Boolean), ...DB.countries.filter(c => !(L.order ?? []).includes(c.name))]
    .filter((c, i, arr) => c !== center && arr.indexOf(c) === i);
  const nodes = [];
  const R = 410;
  ordered.forEach((c, i) => {
    const a = (-90 + (360 / ordered.length) * i) * Math.PI / 180;
    nodes.push({ id: c.id, x: 500 + R * Math.cos(a), y: 500 + R * Math.sin(a) });
  });
  if (center) nodes.push({ id: center.id, x: 500, y: 500, cls: "ew-node-center" });
  for (const n of nodes) {
    const c = DB.entries[n.id];
    const patron = DB.byId[L.patrons?.[c.name]];
    const sealed = !c.text || c.text.length < 200;
    Object.assign(n, { name: c.title, label: c.region || c.group, sub: c.subtitle, coin: landCoin(c), coinL: landCoin(c, "ew-coin-l"),
      cls: `${n.cls ?? ""} ew-node-land${sealed ? " ew-node-sealed" : ""}`, acc: "#e0b553", go: { v: "entry", id: c.id },
      extra: patron ? `<div class="ew-side-h">Покровитель</div><button type="button" class="ew-tie" data-go="god:${patron.id}">${coin(patron)}<span><b>${esc(patron.n)}</b><i>${esc(patron.t)}</i></span></button>` : "" });
  }
  const edges = (L.links ?? []).map(l => ({ a: byName(l.a)?.id, b: byName(l.b)?.id, txt: l.txt, kind: KINDS[l.kind] ? l.kind : "neutral" })).filter(e => e.a && e.b);
  return { key: "landmap", title: "Карта земель", eyebrow: "Атлас", rings: [{ r: R, color: "#e0b553" }], legend: [], kinds: ["ally", "foe", "kin", "neutral"], nodes, edges,
    lead: "Союзы, войны и родство народов Эластрии. Наведи на землю — подсветятся её связи. Двойной клик — открыть страницу земли.",
    hint: "Связи берутся из файла data/lands.json — туда можно дописывать новые.", openLabel: "Открыть страницу земли →" };
}

function graphView(G, sel) {
  const N = Object.fromEntries(G.nodes.map(n => [n.id, n]));
  const curve = (A, B) => { const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, cx = mx * 0.62 + 190, cy = my * 0.62 + 190;
    return `M${A.x.toFixed(1)},${A.y.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${B.x.toFixed(1)},${B.y.toFixed(1)}`; };
  const edges = G.edges.map((e, i) => N[e.a] && N[e.b] ? `<path class="ew-edge ew-edge-${e.kind}" data-i="${i}" data-a="${e.a}" data-b="${e.b}" d="${curve(N[e.a], N[e.b])}"/>` : "").join("");
  const hits = G.edges.map((e, i) => N[e.a] && N[e.b] ? `<path class="ew-edge-hit" data-i="${i}" d="${curve(N[e.a], N[e.b])}"/>` : "").join("");
  const nodes = G.nodes.map(n => n.core
    ? `<div class="ew-graph-core" data-node="${n.id}">${n.html}</div>`
    : `<button type="button" class="ew-node ${n.cls ?? ""}" data-node="${n.id}" style="left:${n.x / 10}%;top:${n.y / 10}%;--acc:${n.acc}">${n.coin}<span class="ew-node-n">${esc(n.name)}</span></button>`).join("");
  const deg = (id) => G.edges.filter(e => e.a === id || e.b === id).length;
  const top = G.nodes.filter(n => !n.core).map(n => [n, deg(n.id)]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 8);
  return `<section class="ew-pagehead ew-pagehead-center">
      <div class="ew-eyebrow">${esc(G.eyebrow)}</div><h1 class="ew-title-l">${esc(G.title)}</h1>
      <p class="ew-lead">${esc(G.lead)}</p>
      <div class="ew-chips ew-ties-filter">
        <button type="button" class="ew-chip on" data-tf="all">Все связи · ${G.edges.length}</button>
        ${G.kinds.map(k => `<button type="button" class="ew-chip" data-tf="${k}"><i class="ew-dot" style="background:${KINDS[k].color}"></i>${KINDS[k].label}</button>`).join("")}
      </div>
    </section>
    <section class="ew-sec ew-tiesmap" data-graph="${G.key}">
      <div class="ew-graph">
        <svg viewBox="0 0 1000 1000" class="ew-graph-svg">
          ${G.rings.map(r => `<circle cx="500" cy="500" r="${r.r}" class="ew-ring-line" style="stroke:${r.color}"/>`).join("")}
          <g class="ew-edges">${edges}</g><g class="ew-hits">${hits}</g>
        </svg>
        ${nodes}
        ${G.legend.length ? `<div class="ew-graph-legend">${G.legend.map(l => `<span style="--acc:${l.color}"><i></i>${esc(l.label)}</span>`).join("")}</div>` : ""}
      </div>
      <aside class="ew-tiespanel">
        <div class="ew-tp-empty">
          <div class="ew-side-h">Больше всего связей</div>
          ${top.map(([n, d]) => `<button type="button" class="ew-tp-top" data-pick="${n.id}">${n.coin}<b>${esc(n.name)}</b><span>${d}</span></button>`).join("")}
          <p class="ew-tp-hint">${G.hint}</p>
        </div>
        <div class="ew-tp-body"></div>
      </aside>
    </section>`;
}

function godLinkInline(id, text) { return DB.byId[id] ? `<a class="ew-link" data-go="god:${id}">${esc(text ?? DB.byId[id].n)}</a>` : esc(text); }

const GRAPHS = { ties: godGraph, landmap: landGraph };
let curGraph = null;

function viewTies(route) { curGraph = GRAPHS[route.v](); return graphView(curGraph, route.sel); }

function initTies(view, sel = null) {
  const G = curGraph; if (!G) return;
  const N = Object.fromEntries(G.nodes.map(n => [n.id, n]));
  const graph = view.querySelector(".ew-graph");
  const panel = view.querySelector(".ew-tiespanel");
  const body = panel.querySelector(".ew-tp-body");
  let pinned = null, filter = "all";
  const visible = (e) => filter === "all" || e.kind === filter;
  const apply = (id) => {
    graph.classList.toggle("ew-focus", !!id);
    const linked = new Set(id ? [id] : []);
    graph.querySelectorAll(".ew-edge").forEach(el => {
      const e = G.edges[+el.dataset.i];
      const on = id && (e.a === id || e.b === id) && visible(e);
      el.classList.toggle("on", !!on);
      if (on) { linked.add(e.a); linked.add(e.b); }
    });
    graph.querySelectorAll("[data-node]").forEach(n => { n.classList.toggle("on", linked.has(n.dataset.node)); n.classList.toggle("sel", n.dataset.node === pinned); });
  };
  const show = (id) => {
    if (!id) { panel.classList.remove("has"); body.innerHTML = ""; return; }
    const n = N[id];
    const list = G.edges.filter(e => (e.a === id || e.b === id) && visible(e));
    body.innerHTML = `<div class="ew-tp-head" style="--acc:${n.acc ?? "#e0b553"}">${n.core ? `<span class="ew-coin ew-coin-blank ew-coin-l">✦</span>` : n.coinL}
        <div><div class="ew-eyebrow">${esc(n.label ?? "")}</div><h3>${esc(n.name)}</h3>${n.sub ? `<p>${esc(n.sub)}</p>` : ""}</div></div>
      ${n.extra ?? ""}
      <div class="ew-side-h">Связи · ${list.length}</div>
      ${list.length ? list.map(e => { const o = N[e.a === id ? e.b : e.a];
        return `<button type="button" class="ew-tie ew-tie-k" style="--k:${KINDS[e.kind].color}" data-pick="${o.id}">${o.core ? `<span class="ew-coin ew-coin-blank">✦</span>` : o.coin}<span><b>${esc(o.name)}</b><em>${esc(KINDS[e.kind].label)}</em><i>${esc(e.txt)}</i></span></button>`; }).join("")
        : `<p class="ew-tp-hint">Связей этого типа нет.</p>`}
      ${n.go ? `<button type="button" class="ew-btn ew-tp-open" data-go="${n.go.v}:${n.go.id}">${esc(G.openLabel)}</button>` : ""}
      <button type="button" class="ew-tp-reset" data-tp="reset">✕ сбросить</button>`;
    panel.classList.add("has");
    bindImages(body);
  };
  const pick = (id) => { pinned = pinned === id ? null : id; apply(pinned); show(pinned); };
  graph.addEventListener("mouseover", (ev) => {
    const n = ev.target.closest("[data-node]"); if (n && !pinned) apply(n.dataset.node);
    const h = ev.target.closest(".ew-edge-hit");
    if (h) { const e = G.edges[+h.dataset.i]; if (!visible(e)) return; graph.querySelector(`.ew-edge[data-i="${h.dataset.i}"]`)?.classList.add("hov"); showTip(ev, N[e.a]?.name, N[e.b]?.name, e); }
  });
  graph.addEventListener("mouseout", (ev) => {
    const n = ev.target.closest("[data-node]"); if (n && !pinned) apply(null);
    const h = ev.target.closest(".ew-edge-hit");
    if (h) { graph.querySelector(`.ew-edge[data-i="${h.dataset.i}"]`)?.classList.remove("hov"); hideTip(); }
  });
  graph.addEventListener("mousemove", (ev) => { if (ev.target.closest(".ew-edge-hit")) moveTip(ev); });
  graph.addEventListener("click", (ev) => {
    ev.stopPropagation(); ev.preventDefault();
    const n = ev.target.closest("[data-node]"); if (n) return pick(n.dataset.node);
    const h = ev.target.closest(".ew-edge-hit");
    if (h) { pinned = null; return pick(G.edges[+h.dataset.i].a); }
    pinned = null; apply(null); show(null);
  });
  graph.addEventListener("dblclick", (ev) => { const n = ev.target.closest("[data-node]"); const g = N[n?.dataset.node]?.go; if (g) { hideTip(); go(g); } });
  panel.addEventListener("click", (ev) => {
    const p = ev.target.closest("[data-pick]");
    if (p) { ev.preventDefault(); ev.stopPropagation(); pinned = null; return pick(p.dataset.pick); }
    if (ev.target.closest("[data-tp=reset]")) { ev.stopPropagation(); pinned = null; apply(null); show(null); }
  });
  view.querySelector(".ew-ties-filter").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-tf]"); if (!b) return;
    ev.stopPropagation();
    filter = b.dataset.tf;
    view.querySelectorAll("[data-tf]").forEach(x => x.classList.toggle("on", x === b));
    graph.querySelectorAll(".ew-edge").forEach(el => el.classList.toggle("ew-hidden", !visible(G.edges[+el.dataset.i])));
    apply(pinned); if (pinned) show(pinned);
  });
  if (sel && N[sel]) pick(sel);
}

let tipEl = null;
function showTip(ev, a, b, e) {
  tipEl?.remove();
  tipEl = document.createElement("div");
  tipEl.className = "ew-tip";
  tipEl.style.setProperty("--k", KINDS[e.kind].color);
  tipEl.innerHTML = `<b>${esc(a ?? "?")} ⟷ ${esc(b ?? "?")}</b><em>${esc(KINDS[e.kind].label)}</em><span>${esc(e.txt)}</span>`;
  document.getElementById(ROOT_ID)?.appendChild(tipEl);
  moveTip(ev);
}
function moveTip(ev) { if (tipEl) { tipEl.style.left = `${ev.clientX + 16}px`; tipEl.style.top = `${ev.clientY + 16}px`; } }
function hideTip() { tipEl?.remove(); tipEl = null; }

/* ================================================================ летопись */

const CP = (p) => !p ? "" : (/^(https?:|data:|modules\/|worlds\/|systems\/|\/)/.test(p) ? p : encodeURI(`${P}chronicle/${p}`));
const paras = (arr) => (Array.isArray(arr) ? arr : String(arr ?? "").trim().split(/\n\s*\n/)).map(t => String(t).trim()).filter(Boolean);
const yearOf = (t) => { const m = String(t).match(/^\s*(\d{1,5})\s*г\.?\s*э\.?/i); return m ? +m[1] : null; };
/** Событие эпохи: строка «807 г.э. — …» или объект { year, title, text, image } */
const evNorm = (x) => typeof x === "string"
  ? { year: yearOf(x), title: yearOf(x) != null ? x.replace(/^\s*\d+\s*г\.?\s*э\.?\s*[—–-]?\s*/i, "") : x, text: "", image: "" }
  : { year: x?.year ?? yearOf(x?.title ?? ""), title: x?.title ?? "", text: x?.text ?? "", image: x?.image ?? "", fracture: x?.fracture === true };

/** Автоссылки на богов и земли в тексте летописи (первое упоминание на страницу) */
function autoLinker() {
  const used = new Set();
  const T = [];
  for (const g of DB.gods) T.push({ key: "god:" + g.id, re: new RegExp(`(?<![А-Яа-яЁё])${g.n.replace(/[аяь]$/, "")}[а-яё]{0,3}(?![А-Яа-яЁё])`) });
  for (const e of DB.countries) {
    const base = e.name.replace(/[аяиь]$/, "");
    if (base.length >= 5) T.push({ key: "entry:" + e.id, re: new RegExp(`(?<![А-Яа-яЁё])${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[а-яё]{0,3}(?![А-Яа-яЁё])`) });
  }
  return (text) => {
    let out = esc(text);
    for (const t of T) {
      if (used.has(t.key)) continue;
      const m = out.match(t.re);
      if (!m) continue;
      out = out.slice(0, m.index) + `<a class="ew-link" data-go="${t.key}">${m[0]}</a>` + out.slice(m.index + m[0].length);
      used.add(t.key);
    }
    return out;
  };
}

function portrait(c, cls = "") {
  const a = CP(c.image), b = CP(c.altImage);
  return `<div class="ew-portrait ${cls}">
    ${a ? `<img class="ew-z" src="${esc(a)}" alt="${esc(c.name)}" data-a="${esc(a)}" ${b ? `data-b="${esc(b)}"` : ""}>` : `<span class="ew-portrait-ph">⚔</span>`}
    ${b ? `<button type="button" class="ew-swap" data-act="swap" title="Сменить облик">⇄ ${esc(c.altLabel || "Сменить облик")}</button>` : ""}
  </div>`;
}

function epochCard(ep) {
  return `<button type="button" class="ew-epochcard" data-go="epoch:${esc(ep.id)}" style="--ep:${esc(ep.color || "#e0b553")}">
    <span class="ew-epochcard-bg">${ep.backgroundImage ? `<img src="${esc(CP(ep.backgroundImage))}" alt="" loading="lazy">` : ""}</span>
    <span class="ew-epochcard-shade"></span>
    <span class="ew-epochcard-txt">
      <span class="ew-epoch-years">${esc(ep.years ?? "")}</span>
      <span class="ew-epochcard-n">${esc(ep.title)}</span>
      ${ep.subtitle ? `<span class="ew-epochcard-s">${esc(ep.subtitle)}</span>` : ""}
      ${ep.tagline ? `<span class="ew-epochcard-t">«${esc(ep.tagline)}»</span>` : ""}
    </span>
  </button>`;
}

function viewChronicle() {
  const eps = DB.epochs;
  if (!eps.length) return `<section class="ew-pagehead"><h1 class="ew-title-l">Летопись</h1><p class="ew-lead">Эпохи пока не добавлены. Файл: chronicle/data/epochs.js</p></section>`;
  const events = eps.flatMap(ep => (ep.keyEvents ?? []).map((x, k) => { const e = evNorm(x); return { ep, t: e.title, y: e.year, k }; }));
  return `<section class="ew-pagehead ew-pagehead-center">
      <div class="ew-eyebrow">${esc(DB.universe)}</div><h1 class="ew-title-l">Летопись</h1>
      <p class="ew-lead">Эпохи Эластрии от падения Вестарии до наших дней. Каждая эпоха — хроника, герои, лица и музыка.</p>
      ${chronSub("chronicle")}
    </section>
    <section class="ew-sec"><div class="ew-epochs">${eps.map(epochCard).join("")}</div></section>
    ${events.length ? `<section class="ew-sec"><div class="ew-sec-head"><h2>Ключевые события</h2></div>
      <ol class="ew-timeline">${events.map(({ ep, t, y, k }) => `<li class="ew-tl-go" data-go="epoch:${esc(ep.id)}@ew-ev-${k}" title="Открыть событие" style="--ep:${esc(ep.color || "#e0b553")}">
        <span class="ew-tl-year">${y ?? "✦"}</span><span class="ew-tl-dot"></span>
        <span class="ew-tl-body"><b>${esc(t)}</b>
        <button type="button" class="ew-tl-ep" data-go="epoch:${esc(ep.id)}@ew-ev-${k}">${esc(ep.title)}</button></span></li>`).join("")}</ol></section>` : ""}`;
}

function renderEventArt(event) {
  if (!event.image) return `<div class="ew-evcard-art"><div class="ew-evcard-ph"><span>${event.year ?? "✦"}</span></div></div>`;
  const src = esc(CP(event.image));
  const image = `<img class="ew-z" src="${src}" alt="${esc(event.title)}" loading="lazy">`;
  if (!event.fracture) return `<div class="ew-evcard-art">${image}</div>`;
  return `<div class="ew-evcard-art ew-evcard-art--fracture">${image}
    <span class="ew-fracture" aria-hidden="true">
      <span class="ew-fracture-pane ew-fracture-pane--left"><img src="${src}" alt="" loading="lazy"></span>
      <span class="ew-fracture-pane ew-fracture-pane--right"><img src="${src}" alt="" loading="lazy"></span>
    </span>
  </div>`;
}

function viewEpoch(id) {
  const eps = DB.epochs;
  const ep = eps.find(e => e.id === id);
  if (!ep) return viewChronicle();
  const L = autoLinker();
  const i = eps.indexOf(ep);
  const bg = CP(ep.backgroundImage);
  const music = CP(ep.music);
  const chron = (ep.chronicle ?? []).map((ch, k) => `
    <li class="ew-ch${ch.isEpilogue ? " ew-ch-epi" : ""}">
      <div class="ew-ch-mark"><span>${esc(ch.part ?? "")}</span><i>${ch.isEpilogue ? "✦" : "◆"}</i></div>
      <div class="ew-ch-body">
        <h3>${esc(ch.title ?? "")}</h3>
        <div class="ew-ch-text">${paras(ch.text).map(t => `<p>${L(t)}</p>`).join("")}</div>
        ${ch.character ? `<div class="ew-chchar${k % 2 ? " ew-chchar-l" : ""}">
          ${portrait(ch.character)}
          <div class="ew-chchar-info"><div class="ew-eyebrow">${esc(ch.character.role ?? "")}</div>
            <div class="ew-chchar-n">${esc(ch.character.name)}</div>
            ${paras(ch.character.bio).map(t => `<p>${L(t)}</p>`).join("")}</div>
        </div>` : ""}
      </div>
    </li>`).join("");
  const heroes = (ep.heroes ?? []).map((h, k) => `
    <div class="ew-hero-row${k % 2 ? " ew-hero-row-r" : ""}" id="${esc(pid(h.name))}">
      ${portrait(h, "ew-portrait-lg")}
      <div class="ew-hero-row-txt"><div class="ew-eyebrow">${esc(h.role ?? "")}</div><h3>${esc(h.name)}</h3>
        ${paras(h.bio).map(t => `<p>${L(t)}</p>`).join("")}
        ${legendOf(h.name) ? `<button type="button" class="ew-tl-ep" data-go="hero:${esc(legendOf(h.name).id)}">✦ личная история →</button>` : ""}</div>
    </div>`).join("");
  const chars = (ep.characters ?? []).map(c => `
    <div class="ew-person" id="${esc(pid(c.name))}">${portrait(c)}
      <div class="ew-person-txt"><b>${esc(c.name)}</b><span class="ew-eyebrow">${esc(c.role ?? "")}</span>
      ${c.description ? `<p>${L(c.description)}</p>` : ""}
      ${legendOf(c.name) ? `<button type="button" class="ew-tl-ep" data-go="hero:${esc(legendOf(c.name).id)}">✦ личная история →</button>` : ""}
      ${DB.gods.find(g => g.n === c.name) ? `<button type="button" class="ew-tl-ep" data-go="god:${DB.gods.find(g => g.n === c.name).id}">✦ в пантеоне →</button>` : ""}</div></div>`).join("");
  const gallery = (ep.gallery ?? []).map(g => `
    <figure class="ew-gal"><img class="ew-z" src="${esc(CP(g.image))}" alt="${esc(g.caption ?? "")}" loading="lazy"><figcaption>${esc(g.caption ?? "")}</figcaption></figure>`).join("");
  const evs = (ep.keyEvents ?? []).map(evNorm);
  const events = evs.map((e, k) => `<li class="ew-tl-go" data-anchor="ew-ev-${k}" title="К событию"><span class="ew-tl-year">${e.year ?? "✦"}</span><span class="ew-tl-dot"></span><span class="ew-tl-body"><b>${esc(e.title)}</b></span></li>`).join("");
  const evCards = evs.map((e, k) => !(e.text || e.image) ? `
    <article class="ew-evmini" id="ew-ev-${k}"><span class="ew-evmini-y">${e.year ?? "✦"}</span><h3>${esc(e.title)}</h3></article>` : `
    <article class="ew-evcard${k % 2 ? " ew-evcard-r" : ""}" id="ew-ev-${k}">
      ${renderEventArt(e)}
      <div class="ew-evcard-txt">
        <span class="ew-epoch-years">${e.year != null ? `${e.year} г.э.` : ""}</span>
        <h3>${esc(e.title)}</h3>
        ${paras(e.text).map(t => `<p>${L(t)}</p>`).join("")}
      </div>
    </article>`).join("");
  return `<article class="ew-epoch" data-epoch="${esc(ep.id)}" style="--ep:${esc(ep.color || "#e0b553")}">
    <section class="ew-epochhero">
      ${bg ? `<img class="ew-epochhero-bg" src="${esc(bg)}" alt="">` : ""}
      <div class="ew-epochhero-shade"></div>
      <div class="ew-epochhero-copy">
        <span class="ew-epoch-years">${esc(ep.years ?? "")}</span>
        <h1 class="ew-title-xl ew-epoch-title">${esc(ep.title)}</h1>
        ${ep.subtitle ? `<div class="ew-epochhero-s">${esc(ep.subtitle)}</div>` : ""}
        ${ep.tagline ? `<p class="ew-epochhero-t">«${esc(ep.tagline)}»</p>` : ""}
      </div>
      ${bg ? `<button type="button" class="ew-zoombtn" data-zoom="${esc(bg)}" data-cap="${esc(ep.title)}" title="Открыть арт" aria-label="Открыть арт">${icon("expand")}</button>` : ""}
      ${music ? `<div class="ew-music" data-src="${esc(music)}">
        <button type="button" class="ew-music-btn" data-act="music" title="Музыка эпохи">▶</button>
        <div class="ew-music-info"><span class="ew-eyebrow">${esc(ep.musicTitle || "Музыка эпохи")}</span><span class="ew-music-bar"><i></i></span></div>
        <input type="range" class="ew-music-vol" min="0" max="1" step="0.05" value="0.5" title="Громкость">
        ${isGM() ? `<button type="button" class="ew-btn ew-music-all" data-act="musicAll" title="Включить музыку у всех игроков">♫ Всем</button>` : ""}
      </div>` : ""}
    </section>
    <div class="ew-epochbody">
      <div class="ew-epochlore">
        <div class="ew-eyebrow">Предыстория</div>
        <div class="ew-prose ew-prose-serif">${paras(ep.description).map(t => `<p>${L(t)}</p>`).join("")}</div>
      </div>
      ${events ? `<aside class="ew-epochside"><div class="ew-side-h">Ключевые события</div><ol class="ew-timeline ew-timeline-sm">${events}</ol></aside>` : ""}
    </div>
    ${evCards ? `<section class="ew-sec"><div class="ew-sec-head"><h2>События эпохи</h2></div><div class="ew-evcards">${evCards}</div></section>` : ""}
    ${chron ? `<section class="ew-sec"><div class="ew-sec-head"><h2>Хроника</h2></div><ol class="ew-chron">${chron}</ol></section>` : ""}
    ${heroes ? `<section class="ew-sec"><div class="ew-sec-head"><h2>Герои эпохи</h2></div><div class="ew-heroes">${heroes}</div></section>` : ""}
    ${chars ? `<section class="ew-sec"><div class="ew-sec-head"><h2>Действующие лица</h2></div><div class="ew-people">${chars}</div></section>` : ""}
    ${gallery ? `<section class="ew-sec"><div class="ew-sec-head"><h2>Галерея</h2></div><div class="ew-gallery">${gallery}</div></section>` : ""}
    ${eps.length > 1 ? `<nav class="ew-pager">
      <button type="button" data-go="epoch:${esc(eps[(i - 1 + eps.length) % eps.length].id)}"><span>← ${esc(eps[(i - 1 + eps.length) % eps.length].title)}</span></button>
      <button type="button" data-go="chronicle">Вся летопись</button>
      <button type="button" data-go="epoch:${esc(eps[(i + 1) % eps.length].id)}"><span>${esc(eps[(i + 1) % eps.length].title)} →</span></button>
    </nav>` : `<nav class="ew-pager"><span></span><button type="button" data-go="chronicle">Вся летопись</button><span></span></nav>`}
  </article>`;
}

/* ================================================================ известные герои */

const pid = (name) => "ew-p-" + String(name ?? "").replace(/[^\p{L}\p{N}]+/gu, "-");
const legendOf = (name) => (DB.legends ?? []).find(h => h.name === name);
function chronSub(cur) {
  const n = heroList().length;
  return `<nav class="ew-chronsub"><button type="button" data-go="chronicle" class="${cur === "chronicle" ? "on" : ""}">Эпохи <small>${DB.epochs.length}</small></button>${n ? `<button type="button" data-go="heroes" class="${cur === "heroes" ? "on" : ""}">Известные герои <small>${n}</small></button>` : ""}</nav>`;
}
/** Все герои: с личной историей (heroes.js) и герои эпох */
function heroList() {
  const out = [], seen = new Set();
  for (const h of DB.legends ?? []) {
    const ep = DB.epochs.find(e => e.id === h.epoch);
    out.push({ ...h, ep, story: true }); seen.add(h.name);
  }
  for (const ep of DB.epochs) for (const h of [...(ep.heroes ?? []), ...(ep.characters ?? [])]) {
    if (seen.has(h.name) || DB.gods.some(g => g.n === h.name)) continue;
    seen.add(h.name);
    out.push({ name: h.name, role: h.role, image: h.image, ep, bio: h.bio ?? h.description, story: false });
  }
  return out;
}
function viewHeroes() {
  const list = heroList();
  const card = (h) => `<button type="button" class="ew-herocard${h.story ? " has-story" : ""}" data-go="${h.story ? `hero:${esc(h.id)}` : `epoch:${esc(h.ep?.id ?? "")}@${esc(pid(h.name))}`}" style="--ep:${esc(h.color || h.ep?.color || "#e0b553")}">
      <span class="ew-herocard-img">${CP(h.image) ? `<img src="${esc(CP(h.image))}" alt="" loading="lazy">` : `<span class="ew-portrait-ph">⚔</span>`}</span>
      <span class="ew-herocard-txt">
        ${h.ep ? `<span class="ew-epoch-years">${esc(h.ep.title)}</span>` : ""}
        <b>${esc(h.name)}</b>
        ${h.title ? `<i>${esc(h.title)}</i>` : ""}
        <span class="ew-eyebrow">${esc(h.role ?? "")}</span>
        ${h.story ? `<em>✦ личная история · ${h.parts?.length ?? 0} ${(h.parts?.length ?? 0) === 1 ? "часть" : "части"}</em>` : ""}
      </span></button>`;
  const withStory = list.filter(h => h.story), rest = list.filter(h => !h.story);
  return `<section class="ew-pagehead ew-pagehead-center">
      <div class="ew-eyebrow">${esc(DB.universe)}</div><h1 class="ew-title-l">Известные герои</h1>
      <p class="ew-lead">Те, чьи имена пережили свои эпохи. У некоторых — личная история в иллюстрациях.</p>
      ${chronSub("heroes")}
    </section>
    ${withStory.length ? `<section class="ew-sec"><div class="ew-sec-head"><h2>Личные истории</h2></div><div class="ew-herocards big">${withStory.map(card).join("")}</div></section>` : ""}
    ${rest.length ? `<section class="ew-sec"><div class="ew-sec-head"><h2>Герои эпох</h2></div><div class="ew-herocards">${rest.map(card).join("")}</div></section>` : ""}`;
}
function heroText(t, L) {
  const html = L(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  return /^\s*—/.test(t) ? `<p class="ew-line">${html}</p>` : `<p>${html}</p>`;
}
function viewHero(id) {
  const h = (DB.legends ?? []).find(x => x.id === id);
  if (!h) return viewHeroes();
  const ep = DB.epochs.find(e => e.id === h.epoch);
  const L = autoLinker();
  const all = DB.legends, i = all.indexOf(h);
  const parts = (h.parts ?? []).map((p, k) => `
    <section class="ew-hpart${p.wide ? " ew-hpart-solo ew-hpart-wide" : p.image ? (k % 2 ? " ew-hpart-r" : "") : " ew-hpart-solo"}">
      ${p.image ? `<figure class="ew-hpart-art"><img class="ew-z" src="${esc(CP(p.image))}" alt="${esc(p.title ?? "")}" loading="lazy"></figure>` : ""}
      <div class="ew-hpart-txt">
        <div class="ew-eyebrow">${esc(h.name)}</div>
        <h2>${esc(p.title ?? "")}</h2>
        <div class="ew-prose ew-prose-serif">${paras(p.text).map(t => heroText(t, L)).join("")}</div>
      </div>
    </section>`).join("");
  return `<article class="ew-heropage" style="--ep:${esc(h.color || ep?.color || "#e0b553")}">
    <section class="ew-herohead">
      ${portrait(h, "ew-portrait-lg")}
      <div class="ew-herohead-txt">
        ${ep ? `<button type="button" class="ew-tl-ep" data-go="epoch:${esc(ep.id)}">${esc(ep.title)} · ${esc(ep.years ?? "")}</button>` : ""}
        <h1 class="ew-title-xl">${esc(h.name)}</h1>
        ${h.title ? `<div class="ew-epochhero-s">${esc(h.title)}</div>` : ""}
        ${h.role ? `<div class="ew-eyebrow">${esc(h.role)}</div>` : ""}
        ${h.tagline ? `<p class="ew-epochhero-t">«${esc(h.tagline)}»</p>` : ""}
      </div>
    </section>
    ${parts}
    <nav class="ew-pager">
      ${all.length > 1 ? `<button type="button" data-go="hero:${esc(all[(i - 1 + all.length) % all.length].id)}"><span>← ${esc(all[(i - 1 + all.length) % all.length].name)}</span></button>` : "<span></span>"}
      <button type="button" data-go="heroes">Все герои</button>
      ${all.length > 1 ? `<button type="button" data-go="hero:${esc(all[(i + 1) % all.length].id)}"><span>${esc(all[(i + 1) % all.length].name)} →</span></button>` : "<span></span>"}
    </nav>
  </article>`;
}

/* ================================================================ музыка эпохи */

const music = { audio: null, src: "" };
function playMusic(src, vol = null) {
  if (!src) return;
  if (!music.audio || music.src !== src) { stopMusic(); music.audio = new Audio(src); music.audio.loop = true; music.src = src; music.audio.volume = 0.5;
    music.audio.addEventListener("timeupdate", syncMusicUI); }
  if (vol != null) music.audio.volume = vol;
  music.audio.play().catch(() => ui.notifications?.warn("Кодекс: браузер не дал включить звук — кликни по странице и нажми ▶"));
  syncMusicUI();
}
function stopMusic() { if (music.audio) { music.audio.pause(); music.audio = null; music.src = ""; } syncMusicUI(); }
function syncMusicUI() {
  const box = document.querySelector(`#${ROOT_ID} .ew-music`);
  if (!box) return;
  const on = music.audio && !music.audio.paused && music.src === box.dataset.src;
  const btn = box.querySelector(".ew-music-btn");
  btn.textContent = on ? "❚❚" : "▶";
  box.classList.toggle("on", !!on);
  const a = music.audio;
  if (a && a.duration) box.querySelector(".ew-music-bar i").style.width = `${(a.currentTime / a.duration) * 100}%`;
}

/* ================================================================ лайтбокс */

const LB_ID = "ew-lightbox";
function openLightbox(src, caption = "", { remote = false } = {}) {
  if (!src) return;
  document.getElementById(LB_ID)?.remove();
  const lb = document.createElement("div");
  lb.id = LB_ID;
  lb.innerHTML = `<div class="ew-lb-back"></div>
    <div class="ew-lb-stage"><img src="${esc(src)}" alt=""></div>
    ${caption ? `<div class="ew-lb-cap">${esc(caption)}</div>` : ""}
    <div class="ew-lb-tools">
      ${isGM() && !remote ? `<button type="button" data-lb="share" title="Показать всем игрокам">${icon("share")} Всем</button>` : ""}
      <button type="button" data-lb="zoom" title="Увеличить (или клик по картинке)" aria-label="Масштаб изображения" aria-pressed="false">${icon("zoom")}</button>
      <button type="button" data-lb="close" title="Закрыть (Esc)" aria-label="Закрыть изображение">${icon("close")}</button>
    </div>`;
  const stage = lb.querySelector(".ew-lb-stage"), img = stage.querySelector("img");
  const zoom = (ev) => {
    const z = !lb.classList.contains("ew-lb-zoom");
    lb.classList.toggle("ew-lb-zoom", z);
    lb.querySelector('[data-lb="zoom"]').setAttribute("aria-pressed", String(z));
    if (z && ev) { const r = img.getBoundingClientRect(); img.style.transformOrigin = `${((ev.clientX - r.left) / r.width) * 100}% ${((ev.clientY - r.top) / r.height) * 100}%`; }
  };
  img.addEventListener("click", (ev) => { ev.stopPropagation(); zoom(ev); });
  stage.addEventListener("mousemove", (ev) => {
    if (!lb.classList.contains("ew-lb-zoom")) return;
    const r = stage.getBoundingClientRect();
    img.style.transformOrigin = `${((ev.clientX - r.left) / r.width) * 100}% ${((ev.clientY - r.top) / r.height) * 100}%`;
  });
  stage.addEventListener("wheel", (ev) => { ev.preventDefault(); const z = ev.deltaY < 0; if (z !== lb.classList.contains("ew-lb-zoom")) zoom(ev); }, { passive: false });
  lb.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-lb]");
    if (b?.dataset.lb === "zoom") return zoom(null);
    if (b?.dataset.lb === "share") { emit({ action: "image", src, caption }); return ui.notifications?.info("Кодекс: картинка показана игрокам."); }
    if (!b || b.dataset.lb === "close") if (!ev.target.closest(".ew-lb-stage img")) closeLightbox();
  });
  document.body.appendChild(lb);
  requestAnimationFrame(() => lb.classList.add("ew-in"));
}
function closeLightbox() {
  const lb = document.getElementById(LB_ID);
  if (!lb) return false;
  lb.classList.remove("ew-in");
  setTimeout(() => lb.remove(), 250);
  return true;
}

/* ================================================================ окно */

const state = { route: { v: "home" }, history: [], present: false };

function routeKey(r) { return JSON.stringify(r); }
function routeStr(r) {
  switch (r?.v) {
    case "god": case "entry": case "hero": return `${r.v}:${r.id}`;
    case "epoch": return `epoch:${r.id}${r.at ? "@" + r.at : ""}`;
    case "list": return `list:${r.kind}`;
    case "pantheon": return r.dom ? `pantheon:${r.dom}` : "pantheon";
    case "ties": case "landmap": return r.sel ? `${r.v}:${r.sel}` : r.v;
    case "chronicle": case "heroes": return r.v;
    default: return "";
  }
}

function parseGo(go) {
  const [v, ...rest] = String(go).split(":");
  const arg = rest.join(":");
  if (v === "god") return { v, id: arg };
  if (v === "entry") return { v, id: arg };
  if (v === "list") return { v, kind: arg || "country" };
  if (v === "pantheon") return arg ? { v, dom: arg } : { v };
  if (v === "chronicle") return { v };
  if (v === "ties" || v === "landmap") return arg ? { v, sel: arg } : { v };
  if (v === "epoch") { const [id, at] = arg.split("@"); return at ? { v, id, at } : { v, id }; }
  if (v === "heroes") return { v };
  if (v === "hero") return { v, id: arg };
  return { v: "home" };
}

function render(route) {
  switch (route.v) {
    case "pantheon": return viewPantheon(route);
    case "god": return viewGod(route.id);
    case "entry": return viewEntry(route.id);
    case "list": return viewList(route.kind);
    case "search": return viewSearch(route.q ?? "");
    case "chronicle": return viewChronicle();
    case "ties": case "landmap": return viewTies(route);
    case "epoch": return viewEpoch(route.id);
    case "heroes": return viewHeroes();
    case "hero": return viewHero(route.id);
    default: return viewHome();
  }
}

function shellHTML() {
  return `<div class="ew-backdrop"></div>
  <div class="ew-shell">
    <header class="ew-top">
      <button type="button" class="ew-iconbtn ew-back" data-act="back" title="Назад" aria-label="Назад">${icon("back")}</button>
      <button type="button" class="ew-brand" data-go="home"><span class="ew-brand-mark">${icon("book")}</span><span>Кодекс Эластрии</span></button>
      <nav class="ew-tabs" aria-label="Разделы Кодекса">
        <button type="button" data-tab="home" data-go="home">${icon("home")} Главная</button>
        <button type="button" data-tab="list-country" data-go="list:country">${icon("lands")} Земли</button>
        <button type="button" data-tab="pantheon" data-go="pantheon">${icon("pantheon")} Пантеон</button>
        <button type="button" data-tab="chronicle" data-go="chronicle">${icon("chronicle")} Летопись</button>
        <button type="button" data-tab="list-story" data-go="list:story">${icon("stories")} Истории</button>
      </nav>
      <button type="button" class="ew-search" data-act="search" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K" aria-label="Поиск по Кодексу">
        ${icon("search")}<span class="ew-search-label">Поиск по Кодексу</span><kbd aria-hidden="true">${/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘ K" : "Ctrl K"}</kbd>
      </button>
      ${isGM() ? `<button type="button" class="ew-btn ew-present" data-act="present" title="Режим показа: экраны игроков переключаются вслед за вами">${icon("show")} Показ</button>
      <button type="button" class="ew-iconbtn" data-act="share" title="Показать эту страницу всем игрокам" aria-label="Показать страницу игрокам">${icon("share")}</button>` : `<span class="ew-follow" hidden>Мастер ведёт показ</span>`}
      <button type="button" class="ew-iconbtn ew-close" data-act="close" title="Закрыть (Esc)" aria-label="Закрыть Кодекс">${icon("close")}</button>
    </header>
    <main class="ew-main"><div class="ew-view"></div></main>
    <dialog class="ew-search-dialog" aria-labelledby="ew-search-title">
      <div class="ew-search-head">
        <label class="ew-search-field">${icon("search")}<input type="search" aria-label="Запрос по Кодексу" placeholder="Земли, боги, истории…" autocomplete="off"></label>
        <button type="button" class="ew-iconbtn" data-act="close-search" aria-label="Закрыть поиск">${icon("close")}</button>
      </div>
      <h2 id="ew-search-title" class="ew-search-sr">Поиск по Кодексу</h2>
      <div class="ew-search-results">${viewSearch("", { compact: true })}</div>
    </dialog>
  </div>`;
}

function bindImages(scope) {
  scope.querySelectorAll("img").forEach(img => {
    if (img._ewBound) return;
    img._ewBound = true;
    img.addEventListener("error", () => img.classList.add("ew-broken"), { once: true });
  });
}

async function open(route = null, { fromSocket = false } = {}) {
  await loadDB();
  let root = document.getElementById(ROOT_ID);
  if (!root) {
    root = document.createElement("div");
    root.id = ROOT_ID;
    if (SITE) root.classList.add("ew-site");
    root.innerHTML = shellHTML();
    document.body.appendChild(root);
    root.addEventListener("click", onClick);
    const dialog = root.querySelector(".ew-search-dialog");
    const input = dialog.querySelector("input");
    const results = dialog.querySelector(".ew-search-results");
    let t;
    const updateSearch = () => {
      clearTimeout(t);
      results.innerHTML = viewSearch(input.value.trim(), { compact: true });
      results.scrollTop = 0;
      bindImages(results);
    };
    input.addEventListener("input", () => {
      clearTimeout(t);
      t = setTimeout(updateSearch, 160);
    });
    input.addEventListener("keydown", ev => {
      ev.stopPropagation();
      if (ev.key !== "Enter" && ev.key !== "ArrowDown") return;
      ev.preventDefault();
      updateSearch();
      const first = results.querySelector("[data-go]");
      if (ev.key === "Enter") first?.click();
      else first?.focus();
    });
    dialog.addEventListener("click", ev => {
      if (ev.target !== dialog) return;
      const area = dialog.getBoundingClientRect();
      if (ev.clientX < area.left || ev.clientX > area.right || ev.clientY < area.top || ev.clientY > area.bottom) dialog.close();
    });
    root.addEventListener("input", (ev) => { if (ev.target.matches(".ew-music-vol") && music.audio) music.audio.volume = +ev.target.value; });
    requestAnimationFrame(() => root.classList.add("ew-in"));
    syncPresentBtn();
  }
  if (fromSocket) root.querySelector(".ew-follow")?.removeAttribute("hidden");
  await go(route ?? state.route, { replace: true, silent: fromSocket });
}

function close() {
  const root = document.getElementById(ROOT_ID);
  if (!root || SITE) return;
  root.querySelector(".ew-search-dialog")?.close();
  root.classList.remove("ew-in");
  root.classList.add("ew-out");
  if (!music.remote) stopMusic();
  setTimeout(() => root.remove(), 380);
  if (isGM() && state.present) emit({ action: "close" });
}

async function go(route, { replace = false, silent = false, focusHeading = false } = {}) {
  const root = document.getElementById(ROOT_ID);
  if (!root) return open(route);
  if (!replace && routeKey(route) !== routeKey(state.route)) state.history.push(state.route);
  state.route = route;
  const main = root.querySelector(".ew-main");
  const view = root.querySelector(".ew-view");
  view.classList.add("ew-swap");
  if (route.v === "landmap") await loadLands();
  hideTip();
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) await sleep(140);
  if (state.route !== route || !root.isConnected) return;
  if (route.v !== "epoch" && music.audio && !music.remote) stopMusic();
  view.innerHTML = render(route);
  if (route.v === "ties" || route.v === "landmap") initTies(view, route.sel);
  syncMusicUI();
  bindImages(view);
  main.scrollTop = 0;
  view.classList.remove("ew-swap");
  if (route.at) scrollToAnchor(route.at, main);
  const tab = route.v === "list" ? `list-${route.kind}` : (route.v === "epoch" || route.v === "heroes" || route.v === "hero" ? "chronicle" : (route.v === "god" || route.v === "ties") ? "pantheon" : route.v === "landmap" ? "list-country" : (route.v === "entry" ? `list-${DB.entries[route.id]?.kind ?? "country"}` : route.v));
  root.querySelectorAll(".ew-tabs button").forEach(b => {
    const active = b.dataset.tab === tab;
    b.classList.toggle("on", active);
    if (active) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  if (focusHeading) {
    const heading = view.querySelector("h1");
    heading?.setAttribute("tabindex", "-1");
    heading?.focus({ preventScroll: true });
  }
  root.querySelector(".ew-back").disabled = !state.history.length;
  if (!silent && isGM() && state.present) emit({ action: "route", route });
  if (SITE && route.v !== "search") {
    const h = routeStr(route), cur = decodeURIComponent(location.hash.slice(1));
    if (h !== cur) history[replace ? "replaceState" : "pushState"](null, "", h ? `#${h}` : location.pathname);
    document.title = (root.querySelector(".ew-view h1")?.textContent?.trim() || "Кодекс") + " · Эластрия";
  }
}

function scrollToAnchor(id, main, smooth = false) {
  const t = document.getElementById(id);
  if (!t || !main) return;
  const go = () => {
    const top = main.scrollTop + t.getBoundingClientRect().top - main.getBoundingClientRect().top - 24;
    main.scrollTo({ top, behavior: smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto" });
  };
  go(); if (!smooth) setTimeout(go, 350);
  t.classList.remove("ew-flash"); void t.offsetWidth; t.classList.add("ew-flash");
  setTimeout(() => t.classList.remove("ew-flash"), 2200);
}

function back() { const r = state.history.pop(); if (r) go(r, { replace: true }); }

function syncPresentBtn() {
  const b = document.querySelector(`#${ROOT_ID} .ew-present`);
  if (b) b.classList.toggle("on", state.present);
}

async function onClick(ev) {
  const zb = ev.target.closest("[data-zoom]");
  if (zb) { ev.preventDefault(); return openLightbox(zb.dataset.zoom, zb.dataset.cap ?? ""); }
  const el = ev.target.closest("[data-go],[data-act],[data-anchor],a.ew-link");
  const zi = ev.target.closest("img.ew-z, .ew-article img, .ew-legend img");
  if (zi && !zi.closest("[data-go],[data-act],a")) {
    ev.preventDefault();
    const cap = zi.closest("figure")?.querySelector("figcaption")?.textContent ?? zi.getAttribute("alt") ?? "";
    return openLightbox(zi.currentSrc || zi.src, cap.trim());
  }
  if (!el) return;
  ev.preventDefault();
  if (el.dataset.anchor) {
    const contents = el.closest(".ew-contents");
    if (contents && matchMedia("(max-width: 1100px)").matches) contents.open = false;
    scrollToAnchor(el.dataset.anchor, document.querySelector(`#${ROOT_ID} .ew-main`), true);
    if (contents) {
      const heading = document.getElementById(el.dataset.anchor);
      heading?.setAttribute("tabindex", "-1");
      heading?.focus({ preventScroll: true });
    }
    return;
  }
  if (el.dataset.go) {
    const dialog = el.closest(".ew-search-dialog");
    if (dialog) {
      dialog.close();
      return go(parseGo(el.dataset.go), { focusHeading: true });
    }
    return go(parseGo(el.dataset.go));
  }
  if (el.matches("a.ew-link") && el.dataset.uuid) {
    const r = routeFromUuid(el.dataset.uuid);
    if (r) return go(r);
    const doc = await fromUuid(el.dataset.uuid).catch(() => null);
    return doc?.sheet?.render(true);
  }
  switch (el.dataset.act) {
    case "search": {
      const dialog = document.querySelector(`#${ROOT_ID} .ew-search-dialog`);
      if (!dialog || dialog.open) return;
      dialog.showModal();
      dialog.querySelector("input").focus();
      return;
    }
    case "close-search": return el.closest("dialog")?.close();
    case "close": return close();
    case "back": return SITE ? history.back() : back();
    case "present":
      state.present = !state.present; syncPresentBtn();
      ui.notifications?.info(state.present ? "Кодекс: режим показа включён, игроки видят то же, что и вы." : "Кодекс: режим показа выключен.");
      if (state.present) emit({ action: "route", route: state.route });
      return;
    case "share": emit({ action: "route", route: state.route }); return ui.notifications?.info("Кодекс: страница показана игрокам.");
    case "reveal": return api.reveal(el.dataset.id);
    case "swap": {
      const img = el.closest(".ew-portrait")?.querySelector("img");
      if (!img?.dataset.b) return;
      img.classList.add("ew-swapping");
      setTimeout(() => { img.src = img.getAttribute("src") === img.dataset.a ? img.dataset.b : img.dataset.a; img.classList.remove("ew-swapping"); }, 220);
      return;
    }
    case "music": {
      const box = el.closest(".ew-music");
      if (music.audio && !music.audio.paused && music.src === box.dataset.src) { music.audio.pause(); return syncMusicUI(); }
      return playMusic(box.dataset.src, +box.querySelector(".ew-music-vol").value);
    }
    case "musicAll": {
      const box = el.closest(".ew-music");
      const playing = music.audio && !music.audio.paused && music.src === box.dataset.src;
      emit({ action: "music", src: box.dataset.src, play: !playing });
      if (playing) music.audio.pause(); else playMusic(box.dataset.src, +box.querySelector(".ew-music-vol").value);
      syncMusicUI();
      return ui.notifications?.info(playing ? "Кодекс: музыка остановлена у всех." : "Кодекс: музыка эпохи играет у всех.");
    }
  }
}

/* ================================================================ явление бога */

function sparks(box, n, color) {
  for (let i = 0; i < n; i++) {
    const s = document.createElement("i");
    s.className = "ew-spark";
    s.style.left = `${Math.random() * 100}%`;
    s.style.setProperty("--dx", `${(Math.random() * 160 - 80).toFixed(0)}px`);
    s.style.setProperty("--sz", `${(2 + Math.random() * 4).toFixed(1)}px`);
    s.style.animationDuration = `${(5 + Math.random() * 7).toFixed(1)}s`;
    s.style.animationDelay = `${(-Math.random() * 10).toFixed(1)}s`;
    s.style.background = color;
    box.appendChild(s);
  }
}

async function showReveal(id) {
  await loadDB();
  const g = DB.byId[id];
  if (!g) return;
  hideReveal(true);
  const acc = TIER[g.tier].accent;
  const el = document.createElement("div");
  el.id = REVEAL_ID;
  el.style.setProperty("--acc", acc);
  el.innerHTML = `<div class="ew-r-back"></div><div class="ew-r-sparks"></div>
    <div class="ew-r-stage">
      <div class="ew-r-halo"></div>
      <div class="ew-r-coin"><img src="${P}assets/gods/${g.id}-e.webp" alt=""></div>
      <div class="ew-r-card">
        <img src="${P}assets/gods/${g.id}.webp" alt="">
        <div class="ew-r-shine"></div>
      </div>
      <div class="ew-r-cap"><span class="ew-r-tier">✦ ${TIER[g.tier].one} бог · ${esc(g.dom.join(" · "))} ✦</span></div>
    </div>
    ${isGM() ? `<button type="button" class="ew-r-close" title="Закрыть у всех (Esc)">✕</button>` : ""}`;
  sparks(el.querySelector(".ew-r-sparks"), 46, acc);
  el.querySelector(".ew-r-close")?.addEventListener("click", () => api.hideReveal());
  el.addEventListener("click", (ev) => { if (isGM() && !ev.target.closest(".ew-r-close")) { api.hideReveal(); open({ v: "god", id }); } });
  document.body.appendChild(el);
}

function hideReveal(immediate = false) {
  const el = document.getElementById(REVEAL_ID);
  if (!el) return;
  if (immediate) return el.remove();
  el.classList.add("ew-r-out");
  setTimeout(() => el.remove(), 650);
}

/* ================================================================ API и хуки */

function emit(payload) { globalThis.game?.socket?.emit(SOCKET, payload); }

const api = {
  open: (route) => open(typeof route === "string" ? parseGo(route) : route),
  close,
  /** Открыть бога: api.god("sirius") */
  god: (id) => open({ v: "god", id }),
  /** Открыть страну/историю по названию: api.entry("Авангардия") */
  async entry(name) { await loadDB(); const e = Object.values(DB.entries).find(x => x.name.toLowerCase().includes(String(name).toLowerCase()) || x.title.toLowerCase().includes(String(name).toLowerCase())); return e ? open({ v: "entry", id: e.id }) : ui.notifications?.warn(`Кодекс: «${name}» не найдено`); },
  /** Показать страницу всем игрокам (только мастер). */
  async show(route) { if (!isGM()) return; const r = typeof route === "string" ? parseGo(route) : route; await open(r); emit({ action: "route", route: r }); },
  /** Явление бога всем игрокам с анимацией. */
  reveal(id) { if (!isGM()) return; emit({ action: "reveal", id }); showReveal(id); },
  hideReveal() { if (isGM()) emit({ action: "hideReveal" }); hideReveal(); },
  /** Режим показа: игроки следуют за мастером. */
  present(on = true) { state.present = !!on; syncPresentBtn(); if (on) emit({ action: "route", route: state.route }); },
  /** Перечитать компендиум после правок. */
  reload: async () => { LANDS = null; await loadDB(true); if (document.getElementById(ROOT_ID)) go(state.route, { replace: true }); },
  /** Открыть эпоху летописи: api.epoch("war-of-zephrit") */
  epoch: (id) => open(id ? { v: "epoch", id } : { v: "chronicle" }),
  /** Показать картинку всем: api.image("путь", "подпись") */
  image(src, caption = "") { openLightbox(src, caption); if (isGM()) emit({ action: "image", src, caption }); },
  get db() { return DB; }
};

globalThis.ElastriaCodex = api;

Hooks.once("init", () => {
  game.keybindings?.register(MID, "open", {
    name: "Открыть Кодекс Эластрии",
    editable: [{ key: "KeyE" }],
    onDown: () => { document.getElementById(ROOT_ID) ? close() : open(); return true; }
  });
});

Hooks.once("ready", () => {
  const mod = game.modules.get(MID);
  if (mod) mod.api = api;
  game.socket.on(SOCKET, (d) => {
    if (!d || isGM()) return;
    if (d.action === "route") open(d.route, { fromSocket: true });
    else if (d.action === "close") close();
    else if (d.action === "reveal") showReveal(d.id);
    else if (d.action === "hideReveal") hideReveal();
    else if (d.action === "image") openLightbox(d.src, d.caption, { remote: true });
    else if (d.action === "music") { if (d.play) { playMusic(d.src); music.remote = true; } else { stopMusic(); music.remote = false; } }
  });
  document.addEventListener("keydown", (ev) => {
    const root = document.getElementById(ROOT_ID);
    if (root && (ev.ctrlKey || ev.metaKey) && !ev.altKey && ev.key.toLowerCase() === "k") {
      if (document.getElementById("ew-lightbox") || document.getElementById(REVEAL_ID)) return;
      ev.preventDefault();
      ev.stopPropagation();
      const dialog = root.querySelector(".ew-search-dialog");
      if (dialog.open) dialog.querySelector("input").focus();
      else root.querySelector(".ew-search").click();
      return;
    }
    if (ev.key !== "Escape") return;
    if (closeLightbox()) { ev.stopPropagation(); return; }
    if (document.getElementById(REVEAL_ID)) { ev.stopPropagation(); return isGM() ? api.hideReveal() : null; }
    const search = root?.querySelector(".ew-search-dialog[open]");
    if (search) {
      ev.preventDefault();
      ev.stopPropagation();
      search.close();
      return;
    }
    if (root) { ev.stopPropagation(); close(); }
  }, true);
  // правки компендиума → Кодекс перечитывает данные
  for (const h of ["updateJournalEntry", "createJournalEntry", "deleteJournalEntry", "updateJournalEntryPage", "createJournalEntryPage"]) {
    Hooks.on(h, (doc) => { if ((doc.pack ?? doc.parent?.pack) === `${MID}.wiki`) DB = null; });
  }
});

// Кнопка в боковой панели журналов
Hooks.on("renderJournalDirectory", (app, html) => {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root || root.querySelector(".ew-dir-btn")) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "ew-dir-btn";
  btn.innerHTML = `<span>✦</span> Кодекс Эластрии`;
  btn.addEventListener("click", () => open());
  (root.querySelector(".header-actions") ?? root.querySelector(".directory-header") ?? root).append(btn);
});

// Ссылки на журналы вики из обычных журналов открываются в Кодексе (с зажатым Alt — как обычно)
document.addEventListener("click", async (ev) => {
  const a = ev.target.closest?.("a.content-link[data-uuid], a.elastria-link[data-uuid]");
  if (!a || ev.altKey || a.closest(`#${ROOT_ID}`)) return;
  if (!String(a.dataset.uuid).includes(`Compendium.${MID}.`)) return;
  await loadDB();
  const r = routeFromUuid(a.dataset.uuid);
  if (!r && !a.classList.contains("elastria-link")) return;
  ev.preventDefault(); ev.stopPropagation();
  open(r ?? { v: "home" });
}, true);

// Сайт: навигация браузера (назад/вперёд, ссылки с #хэшем)
if (SITE) {
  globalThis.addEventListener("popstate", () => {
    const r = parseGo(decodeURIComponent(location.hash.slice(1)) || "home");
    if (routeKey(r) !== routeKey(state.route)) go(r, { replace: true });
  });
}
