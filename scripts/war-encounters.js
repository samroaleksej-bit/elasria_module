import { GRID_MARKER_KEY, GRID_STATE_KEY, classifyTrenchSide, pointInPolygon, runVolleyGrid, resolveVolleys } from "./war-grid.js";

const MODULE_ID = "arena-vojna";
const STATE_KEY = "arenaVojnaEvents";
const MARKER_KEY = "arenaVojnaEventMarker";
const INSET_BY_ROUND = [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

const CARDS = {
  banner: {
    banner: "modules/arena-vojna/assets/cards/banner.webp",
    title: "Знамя",
    sub: "Временный энкаунтер · +1d6 к урону, залп бьёт и по тебе",
    verdict: "2 раунда подряд: хил 2d8 + 1 предмет",
    tone: "crit"
  },
  undermine: {
    banner: "modules/arena-vojna/assets/cards/undermine.webp",
    title: "Подкоп",
    sub: "d2 — северный или южный окоп",
    verdict: "Телосложение СЛ 14 · 3d8 громом · воронки без укрытия",
    tone: "fumble"
  },
  volleys: {
    banner: "modules/arena-vojna/assets/cards/volleys.webp",
    title: "Залпы",
    sub: "Постоянный · квадрат 20×20 от чата",
    verdict: "Ловкость СЛ 14 · 3d6 колющего",
    tone: "fumble"
  },
  oath: {
    banner: "modules/arena-vojna/assets/cards/oath.webp",
    title: "Присяга",
    sub: "Постоянный · Алые или Лазурные",
    verdict: "Залп своей армии тебя не задевает",
    tone: "magic"
  },
  battle: {
    banner: "modules/arena-vojna/assets/cards/battle.webp",
    title: "Генеральное сражение",
    sub: "Эпический · ≤3 на арене · Присяги раскрываются",
    verdict: "Залпы обеих армий · края 2d8 · +10 фт к центру",
    tone: "steel"
  }
};

function cleanState() {
  return {
    oaths: {},
    oathsRevealed: false,
    undermine: null,
    ruinedTrenches: [],
    banner: { status: "idle", holderId: null, holderName: null, streak: 0 },
    grandBattle: false
  };
}

function showCard(key) {
  const card = CARDS[key];
  if (!card) return;
  try {
    if (typeof globalThis.ActionSplash?.show === "function") {
      globalThis.ActionSplash.show({ banner: card.banner, duration: 8 });
    } else {
      ui.notifications.info(`${card.title} · ${card.sub} · ${card.verdict}`);
    }
  } catch (err) {
    console.warn("Война: не удалось показать кадр", err);
  }
}

export async function runEncounter(op) {
  if (!game.user?.isGM) return;
  const scene = canvas.scene;
  const warn = (msg) => ui.notifications.warn(msg);
  if (!scene?.getFlag("world", "arenaVojna")) return warn("Открой сцену «Арена: Война».");

  // Delegate volley grid & resolution cleanly
  if (op === "shell" || op === "volley-grid") return runVolleyGrid();
  if (op === "resolve" || op === "resolve-volley") return resolveVolleys();

  const DialogV2 = foundry.applications.api.DialogV2;
  if (op === "reset") {
    const ok = await DialogV2.confirm({
      window: { title: "Сбросить энкаунтеры «Войны»?" },
      content: "<p>Будут сброшены присяги, знамя, подкопы, воронки, залпы и режим генерального сражения.</p>",
      rejectClose: false
    });
    if (!ok) return;
  }

  const lock = `arena-vojna-events:${scene.id}`;
  const locks = (globalThis.arenaVojnaEventLocks ??= new Set());
  if (locks.has(lock)) return warn("Дождись завершения предыдущего действия.");
  locks.add(lock);

  try {
    const old = { ...cleanState(), ...scene.getFlag("world", STATE_KEY) };
    const state = structuredClone(old);
    const stage = Number(scene.getFlag("world", "arenaZona") ?? 0);
    const edge = INSET_BY_ROUND[stage] ?? 0;
    const { sceneX, sceneY, sceneWidth } = canvas.dimensions;
    const grid = canvas.grid.size;
    const arenaCells = Math.round(sceneWidth / grid);
    const onField = (x, y) => x >= edge && y >= edge && x < arenaCells - edge && y < arenaCells - edge;
    const terrain = scene.getFlag("world", "arenaVojnaTerrain") ?? [];
    const bannerCell = [Math.floor(arenaCells / 2), Math.floor(arenaCells / 2)];
    const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));

    const cell = (token) => [
      Math.floor((token.center.x - sceneX) / grid),
      Math.floor((token.center.y - sceneY) / grid)
    ];
    const elevation = (token) => Number(token.document.elevation ?? 0);
    const selected = () => {
      const tokens = canvas.tokens.controlled;
      return tokens.length === 1 && tokens[0].actor ? tokens[0] : null;
    };

    const trenchPolys = (side) =>
      terrain.filter((p) => p.height < 0 && classifyTrenchSide(p.polygon, arenaCells / 2) === side);

    let publicMsg = null;
    let whisperMsg = null;
    let cardKey = null;
    let musicSlug = null;

    switch (op) {
      case "oath":
      case "swear": {
        const token = selected();
        if (!token) return warn("Выдели одного бойца для тайной присяги.");
        const picked = await DialogV2.wait({
          window: { title: `Тайная присяга: ${token.name}` },
          content: "<p>Выбери армию, которой тайно присягает боец. Залп этой армии не будет его задевать.</p>",
          buttons: [
            { action: "crimson", label: "Алые", default: true, callback: () => "crimson" },
            { action: "azure", label: "Лазурные", callback: () => "azure" }
          ],
          rejectClose: false
        });
        if (!picked) return;
        state.oaths[token.document.id] = { name: token.name, faction: picked, switched: false };
        cardKey = "oath";
        musicSlug = "oath";
        whisperMsg = `<b>Тайная присяга:</b> ${esc(token.name)} выбрал(а) армию <b>${picked === "crimson" ? "Алые" : "Лазурные"}</b>.`;
        break;
      }

      case "switch-oath":
      case "close-oath": {
        const token = selected();
        if (!token) return warn("Выдели одного бойца для смены присяги.");
        const rec = state.oaths[token.document.id];
        if (!rec) return warn("У этого бойца ещё нет присяги. Сначала выбери «Присяга: выбрать».");
        if (rec.switched) return warn(`${token.name} уже менял(а) присягу в этом бою.`);
        const nextFaction = rec.faction === "crimson" ? "azure" : "crimson";
        rec.faction = nextFaction;
        rec.switched = true;
        rec.name = token.name;
        const label = nextFaction === "crimson" ? "Алые" : "Лазурные";
        if (state.oathsRevealed) {
          publicMsg = `<b>Смена присяги!</b> ${esc(token.name)} бонусным действием переходит на сторону: <b>${label}</b>.`;
        } else {
          whisperMsg = `<b>Смена присяги (тайно):</b> ${esc(token.name)} сменил(а) армию на <b>${label}</b> (раз за бой использован).`;
        }
        break;
      }

      case "reveal-oaths":
      case "clash": {
        state.oathsRevealed = true;
        const entries = Object.values(state.oaths);
        publicMsg = entries.length
          ? `<b>Присяги раскрыты!</b><br>${entries.map((e) => `${esc(e.name)} — <b>${e.faction === "crimson" ? "Алые" : "Лазурные"}</b>`).join("<br>")}`
          : "<b>Присяги раскрыты!</b> Никто не закрепил присягу заранее.";
        break;
      }

      case "mines":
      case "undermine": {
        if (state.undermine?.active) return warn("Подкоп уже объявлен на этот раунд. Сначала взорви его.");
        const side = Math.random() < 0.5 ? "north" : "south";
        state.undermine = { side, active: true };
        cardKey = "undermine";
        musicSlug = "mines";
        const sideRu = side === "north" ? "Северный окоп (верхние рвы)" : "Южный окоп (нижние рвы)";
        publicMsg = `<b>Подкоп (d2)!</b> Сапёры заложили заряды под <b>${sideRu}</b>. В конце раунда: Телосложение СЛ 14 или 3к8 урона громом; окоп станет воронками без укрытия.`;
        break;
      }

      case "detonate":
      case "undermine-resolve": {
        if (!state.undermine?.active) return warn("Нет активного подкопа. Сначала объяви «Подкоп (d2)».");
        const side = state.undermine.side;
        const polys = trenchPolys(side);
        const victims = canvas.tokens.placeables.filter((token) => {
          if (!token.actor || token.document.hidden) return false;
          const [cx, cy] = cell(token);
          if (!onField(cx, cy) || elevation(token) > 0) return false;
          return polys.some((p) => pointInPolygon(p.polygon, cx + 0.5, cy + 0.5));
        });
        state.undermine.active = false;
        if (!state.ruinedTrenches.includes(side)) state.ruinedTrenches.push(side);
        const sideRu = side === "north" ? "Северный окоп" : "Южный окоп";
        const names = victims.map((t) => esc(t.name)).join(", ");
        publicMsg = names
          ? `<b>Взрыв подкопа (${sideRu})!</b> Под ударом: ${names}. Телосложение СЛ 14 или 3к8 громом. Окоп превратился в воронки (трудная местность, без укрытия).`
          : `<b>Взрыв подкопа (${sideRu})!</b> Внутри никого нет. Окоп превратился в воронки (трудная местность, без укрытия).`;
        break;
      }

      case "banner": {
        if (state.banner.status === "active") return warn("Знамя уже выставлено в центре.");
        if (!onField(...bannerCell)) return warn("Центр уже за границей безопасной зоны.");
        state.banner = { status: "active", holderId: null, holderName: null, streak: 0 };
        cardKey = "banner";
        musicSlug = "banner";
        publicMsg = `<b>Знамя поднято!</b> Центр [+15 фт]. Схватить — действие (+1к6 к урону, но залп бьёт и по тебе). 2 раунда подряд — хил 2к8 + 1 предмет. Отобрать — Атлетика против Атлетики/Акробатики.`;
        break;
      }

      case "claim": {
        if (state.banner.status === "idle") return warn("Сначала выставь Знамя кнопкой «Знамя: поставить».");
        const token = selected();
        if (!token) return warn("Выдели бойца, который хватает или отбирает знамя.");
        const [x, y] = cell(token);
        if (!onField(x, y)) return warn("Боец вне безопасной зоны.");

        if (state.banner.status === "active") {
          const dist = Math.max(Math.abs(x - bannerCell[0]), Math.abs(y - bannerCell[1]));
          if (dist > 1 || elevation(token) < 15) {
            return warn("Чтобы схватить знамя с земли, нужно быть на +15 фт в пределах 5 футов от центра.");
          }
          state.banner = { status: "held", holderId: token.document.id, holderName: token.name, streak: 0 };
          publicMsg = `<b>Знамя захвачено!</b> ${esc(token.name)} получает <b>+1к6 к урону</b>, но теперь <b>залпы любой армии бьют по нему</b>! Удержи 2 раунда подряд ради хила 2к8 + 1 предмета.`;
        } else {
          if (state.banner.holderId === token.document.id) {
            return warn(`${token.name} уже держит знамя.`);
          }
          const prevName = state.banner.holderName || "прежнего держателя";
          state.banner = { status: "held", holderId: token.document.id, holderName: token.name, streak: 0 };
          publicMsg = `<b>Знамя отобрано!</b> ${esc(token.name)} вырывает знамя у ${esc(prevName)} (Атлетика vs Атлетика/Акробатика) и начинает отсчёт удержания заново!`;
        }
        break;
      }

      case "banner-tick":
      case "fulfill": {
        if (state.banner.status !== "held") return warn("Сейчас никто не держит Знамя.");
        state.banner.streak = Number(state.banner.streak ?? 0) + 1;
        const holder = esc(state.banner.holderName || "Держатель");
        if (state.banner.streak >= 2) {
          state.banner = { status: "idle", holderId: null, holderName: null, streak: 0 };
          publicMsg = `<b>Триумф Знамени!</b> ${holder} удерживает знамя <b>2 раунда подряд</b> — получает <b>хил 2к8 + 1 предмет лута</b>! Знамя снова можно будет поднять позже.`;
        } else {
          publicMsg = `<b>Знамя удержано 1 раунд из 2:</b> ${holder} держится под обстрелом! Ещё один раунд до награды.`;
        }
        break;
      }

      case "battle":
      case "events": {
        state.grandBattle = true;
        state.oathsRevealed = true;
        cardKey = "battle";
        musicSlug = "battle";
        const entries = Object.values(state.oaths);
        const oathText = entries.length
          ? `<br><b>Присяги раскрываются:</b> ${entries.map((e) => `${esc(e.name)} (${e.faction === "crimson" ? "Алые" : "Лазурные"})`).join(", ")}.`
          : "";
        publicMsg = `<b>ГЕНЕРАЛЬНОЕ СРАЖЕНИЕ!</b> Залпы обеих армий каждый раунд! Края — свалка: 2к8 в конце хода, кольцо +10 фт к центру за раунд.${oathText}`;
        break;
      }

      case "reset": {
        Object.assign(state, cleanState());
        const gridDrawings = scene.drawings.filter((d) => d.flags?.world?.[GRID_MARKER_KEY]);
        if (gridDrawings.length) await scene.deleteEmbeddedDocuments("Drawing", gridDrawings.map((d) => d.id));
        await scene.unsetFlag(MODULE_ID, GRID_STATE_KEY);
        publicMsg = "<b>Энкаунтеры «Войны» сброшены.</b>";
        break;
      }

      default:
        return;
    }

    function polyDrawing(key, poly, color, fillAlpha, text) {
      const xs = poly.map(([px]) => px);
      const ys = poly.map(([, py]) => py);
      const minX = Math.min(...xs);
      const minY = Math.min(...ys);
      const maxX = Math.max(...xs);
      const maxY = Math.max(...ys);
      return {
        author: game.user.id,
        elevation: 180,
        sort: 999900,
        rotation: 0,
        bezierFactor: 0,
        hidden: false,
        locked: true,
        interface: false,
        texture: null,
        x: sceneX + minX * grid,
        y: sceneY + minY * grid,
        shape: {
          type: "p",
          width: (maxX - minX) * grid,
          height: (maxY - minY) * grid,
          radius: null,
          points: poly.flatMap(([px, py]) => [(px - minX) * grid, (py - minY) * grid])
        },
        fillType: 1,
        fillColor: color,
        fillAlpha,
        strokeColor: color,
        strokeWidth: 4,
        strokeAlpha: 0.95,
        fontFamily: "Signika",
        fontSize: Math.round(grid * 0.34),
        textColor: "#fff4dc",
        textAlpha: 1,
        text,
        flags: { world: { [MARKER_KEY]: key } }
      };
    }

    function buildMarkers(value) {
      const docs = [];
      if (value.banner?.status === "active" && onField(...bannerCell)) {
        docs.push({
          author: game.user.id,
          elevation: 180,
          sort: 999905,
          rotation: 0,
          bezierFactor: 0,
          hidden: false,
          locked: true,
          interface: false,
          texture: null,
          x: sceneX + bannerCell[0] * grid,
          y: sceneY + bannerCell[1] * grid,
          shape: { type: "r", width: grid, height: grid, radius: null, points: [] },
          fillType: 1,
          fillColor: "#d4af37",
          fillAlpha: 0.38,
          strokeColor: "#fff0b3",
          strokeWidth: 3,
          strokeAlpha: 0.95,
          fontFamily: "Signika",
          fontSize: Math.round(grid * 0.45),
          textColor: "#fff4dc",
          textAlpha: 1,
          text: "⚑",
          flags: { world: { [MARKER_KEY]: "banner" } }
        });
      }

      if (value.undermine?.active) {
        trenchPolys(value.undermine.side).forEach((p, idx) => {
          docs.push(polyDrawing(`undermine:${value.undermine.side}:${idx}`, p.polygon, "#ff7b29", 0.32, "ПОДКОП"));
        });
      }

      for (const side of value.ruinedTrenches ?? []) {
        trenchPolys(side).forEach((p, idx) => {
          docs.push(polyDrawing(`ruined:${side}:${idx}`, p.polygon, "#4d231d", 0.42, "ВОРОНКИ"));
        });
      }
      return docs;
    }

    async function paint(value) {
      const existing = scene.drawings.filter((doc) => doc.flags?.world?.[MARKER_KEY]);
      if (existing.length) await scene.deleteEmbeddedDocuments("Drawing", existing.map((doc) => doc.id));
      const docs = buildMarkers(value);
      if (docs.length) await scene.createEmbeddedDocuments("Drawing", docs);
    }

    try {
      await paint(state);
      await scene.setFlag("world", STATE_KEY, state);
    } catch (err) {
      await paint(old);
      throw err;
    }

    if (cardKey) showCard(cardKey);
    if (publicMsg) {
      await ChatMessage.create({ speaker: { alias: "Бехолдер" }, content: `<p>${publicMsg}</p>` });
    }
    if (whisperMsg) {
      const gmIds = ChatMessage.getWhisperRecipients("GM").map((u) => u.id);
      await ChatMessage.create({ speaker: { alias: "Тайная присяга" }, whisper: gmIds, content: `<p>${whisperMsg}</p>` });
      ui.notifications.info("Тайная присяга обновлена (видно только GM в чате).");
    }

    try {
      if (musicSlug) await globalThis.ArenaVojna?.play?.(musicSlug);
      if (op === "reset") await globalThis.ArenaVojna?.play?.(null);
    } catch (err) {
      console.warn("Война: музыка не переключилась", err);
    }
  } finally {
    locks.delete(lock);
  }
}
