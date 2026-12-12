const MODULE_ID = "arena-vojna";
export const GRID_MARKER_KEY = "arenaVojnaVolleyGrid";
export const GRID_STATE_KEY = "arenaVojnaVolleyState";

/**
 * Check whether a point (x, y) in grid coordinates lies inside a polygon.
 * @param {Array<[number, number]>} poly
 * @param {number} x
 * @param {number} y
 * @returns {boolean}
 */
export function pointInPolygon(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j];
    const [bx, by] = poly[i];
    if ((ay > y) !== (by > y) && x < ax + ((bx - ax) * (y - ay)) / (by - ay)) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Classify a moat/trench polygon as "north" or "south" by its average Y coordinate.
 * @param {Array<[number, number]>} poly
 * @param {number} [centerY=12]
 * @returns {"north"|"south"}
 */
export function classifyTrenchSide(poly, centerY = 12) {
  if (!Array.isArray(poly) || !poly.length) return "north";
  const avgY = poly.reduce((acc, [, y]) => acc + y, 0) / poly.length;
  return avgY < centerY ? "north" : "south";
}

/**
 * Divide the currently safe arena area into numbered 20x20 ft (4x4 cell) squares.
 * Remainder strips at the edge (< 2 cells) are merged into the previous square.
 * @param {number} [edge=0]
 * @param {number} [arenaCells=24]
 * @param {number} [squareCells=4]
 * @returns {Array<{num: number, x: number, y: number, w: number, h: number}>}
 */
export function buildVolleyGrid(edge = 0, arenaCells = 24, squareCells = 4) {
  const safeStart = Math.max(0, edge);
  const safeEnd = Math.min(arenaCells, arenaCells - edge);
  const safeSpan = safeEnd - safeStart;
  if (safeSpan <= 0) return [];

  const splitAxis = () => {
    const slices = [];
    let pos = safeStart;
    while (pos < safeEnd) {
      let len = Math.min(squareCells, safeEnd - pos);
      const rem = safeEnd - (pos + len);
      if (rem > 0 && rem < 2) len += rem;
      slices.push([pos, len]);
      pos += len;
    }
    return slices;
  };

  const cols = splitAxis();
  const rows = splitAxis();
  const squares = [];
  let num = 1;

  for (const [y, h] of rows) {
    for (const [x, w] of cols) {
      squares.push({ num, x, y, w, h });
      num += 1;
    }
  }
  return squares;
}

/**
 * Parse a comma/space separated list of square numbers entered by the GM.
 * @param {string} raw
 * @param {number} maxNum
 * @returns {number[]}
 */
export function parseSelectedSquareNumbers(raw, maxNum) {
  const tokens = String(raw ?? "")
    .split(/[\s,;]+/)
    .map((s) => Number.parseInt(s.trim(), 10))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= maxNum);
  return [...new Set(tokens)];
}

/**
 * Evaluate how a volley square affects a token:
 * - Secret Oath protects against own army's volley, UNLESS token holds the Banner.
 * - Intact trenches (-5 ft, not ruined by Podkop) grant cover.
 * @param {object} token
 * @param {{faction: "crimson"|"azure", square: {x: number, y: number, w: number, h: number, num: number}}} volley
 * @param {object} context
 * @returns {{inside: boolean, hit: boolean, immuneByOath: boolean, inIntactTrench: boolean, isBannerHolder: boolean}}
 */
export function evaluateVolleyTarget(token, volley, context = {}) {
  const { square, faction } = volley;
  const cx = token.cellX;
  const cy = token.cellY;
  const inside = cx >= square.x && cx < square.x + square.w && cy >= square.y && cy < square.y + square.h;
  if (!inside) {
    return { inside: false, hit: false, immuneByOath: false, inIntactTrench: false, isBannerHolder: false };
  }

  const { oaths = {}, bannerHolderId = null, terrain = [], ruinedTrenches = [], centerY = 12 } = context;
  const isBannerHolder = Boolean(bannerHolderId && token.id === bannerHolderId);
  const oathFaction = oaths[token.id]?.faction ?? null;
  const immuneByOath = Boolean(oathFaction && oathFaction === faction && !isBannerHolder);

  const trench = terrain.find((plot) => plot.height < 0 && pointInPolygon(plot.polygon, cx + 0.5, cy + 0.5));
  const inIntactTrench = Boolean(
    trench &&
    Number(token.elevation ?? 0) <= 0 &&
    !ruinedTrenches.includes(classifyTrenchSide(trench.polygon, centerY))
  );

  return {
    inside: true,
    hit: !immuneByOath,
    immuneByOath,
    inIntactTrench,
    isBannerHolder
  };
}

function showVolleyBanner(summary) {
  if (typeof globalThis.ActionSplash?.show === "function") {
    globalThis.ActionSplash.show({
      actor: { name: "Бехолдер", img: "icons/svg/eye.svg" },
      title: "Залпы",
      sub: summary || "Постоянный · квадрат 20×20 от чата",
      verdict: "Ловкость СЛ 14 · 3d6 колющего",
      tone: "fumble",
      duration: 8
    }).catch((err) => console.warn(MODULE_ID, "ActionSplash", err));
  }
}

/**
 * Show numbered 20x20 ft (4x4 cell) voting squares across the safe zone,
 * let the GM enter winning number(s) from chat, and leave only the chosen square(s).
 */
export async function runVolleyGrid() {
  if (!game.user?.isGM) return;
  const scene = canvas.scene;
  if (!scene?.getFlag("world", "arenaVojna")) {
    return ui.notifications.warn("Открой сцену «Арена: Война».");
  }

  const insetByRound = [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const stage = Number(scene.getFlag("world", "arenaZona") ?? 0);
  const edge = insetByRound[stage] ?? 0;
  const { sceneX, sceneY, sceneWidth } = canvas.dimensions;
  const grid = canvas.grid.size;
  const arenaCells = Math.round(sceneWidth / grid);

  const squares = buildVolleyGrid(edge, arenaCells, 4);
  if (!squares.length) return ui.notifications.warn("Безопасная зона уже закрылась.");

  async function clearGridDrawings() {
    const old = scene.drawings.filter((d) => d.flags?.world?.[GRID_MARKER_KEY]);
    if (old.length) await scene.deleteEmbeddedDocuments("Drawing", old.map((d) => d.id));
  }

  function makeSquareDrawing(sq, { active = false, faction = "crimson" } = {}) {
    const palette = {
      crimson: { color: "#e5483b", label: "ЗАЛП АЛЫХ" },
      azure: { color: "#4d94e6", label: "ЗАЛП ЛАЗУРНЫХ" },
      grid: { color: "#f5b841", label: "" }
    };
    const style = active ? palette[faction] ?? palette.crimson : palette.grid;
    const text = active ? `${style.label} · №${sq.num}` : String(sq.num);

    return {
      author: game.user.id,
      elevation: 190,
      sort: 999920 + sq.num,
      rotation: 0,
      bezierFactor: 0,
      hidden: false,
      locked: true,
      interface: false,
      texture: null,
      x: sceneX + sq.x * grid,
      y: sceneY + sq.y * grid,
      shape: { type: "r", width: sq.w * grid, height: sq.h * grid, radius: null, points: [] },
      fillType: 1,
      fillColor: style.color,
      fillAlpha: active ? 0.28 : 0.14,
      strokeColor: style.color,
      strokeWidth: active ? 5 : 3,
      strokeAlpha: 0.95,
      fontFamily: "Signika",
      fontSize: Math.round(grid * (active ? 0.44 : 0.85)),
      textColor: "#fff4dc",
      textAlpha: 1,
      text,
      flags: { world: { [GRID_MARKER_KEY]: active ? `target:${faction}:${sq.num}` : `grid:${sq.num}` } }
    };
  }

  const existing = scene.drawings.filter((d) => d.flags?.world?.[GRID_MARKER_KEY]);
  const hasGrid = existing.some((d) => String(d.flags?.world?.[GRID_MARKER_KEY]).startsWith("grid:"));
  if (!hasGrid) {
    await clearGridDrawings();
    await scene.createEmbeddedDocuments("Drawing", squares.map((sq) => makeSquareDrawing(sq)));
    await scene.setFlag(MODULE_ID, GRID_STATE_KEY, { mode: "voting", squares });
  }

  const evState = scene.getFlag("world", "arenaVojnaEvents") ?? {};
  const grandBattle = Boolean(evState.grandBattle);
  const lastFaction = scene.getFlag(MODULE_ID, "lastVolleyFaction");
  const combatRound = game.combat?.scene?.id === scene.id ? Number(game.combat.round ?? 0) : 0;
  let defaultMode = "crimson";
  if (grandBattle) {
    defaultMode = "both";
  } else if (combatRound > 0) {
    defaultMode = combatRound % 2 === 1 ? "crimson" : "azure";
  } else if (lastFaction === "crimson") {
    defaultMode = "azure";
  }

  const DialogV2 = foundry.applications.api.DialogV2;
  const result = await DialogV2.wait({
    window: {
      title: "Залпы — сетка 20×20 (4×4 кл.)",
      icon: "fa-solid fa-table-cells"
    },
    position: { width: 420 },
    content: `
      <form style="display:flex;flex-direction:column;gap:8px;">
        <div style="font-size:12px;opacity:0.85;">
          На карте показаны квадраты <b>1–${squares.length}</b> (20×20 фт). Для режима обеих армий введи два номера (первый — Алым, второй — Лазурным).
        </div>
        <div class="form-group">
          <label>Чей залп</label>
          <select name="mode">
            <option value="crimson" ${defaultMode === "crimson" ? "selected" : ""}>Алые (нечётный раунд)</option>
            <option value="azure" ${defaultMode === "azure" ? "selected" : ""}>Лазурные (чётный раунд)</option>
            <option value="both" ${defaultMode === "both" ? "selected" : ""}>Обе армии (Генеральное сражение)</option>
          </select>
        </div>
        <div class="form-group">
          <label>Номер(а) квадрата из чата</label>
          <input type="text" name="numbers" placeholder="Например: 14 или 14, 21" autofocus />
        </div>
      </form>
    `,
    buttons: [
      {
        action: "pick",
        icon: "fa-solid fa-crosshairs",
        label: "Оставить квадрат",
        default: true,
        callback: (_event, button) => {
          const data = new FormDataExtended(button.form).object;
          return { action: "pick", mode: data.mode, numbers: data.numbers };
        }
      },
      {
        action: "reshow",
        icon: "fa-solid fa-table-cells",
        label: "Обновить сетку",
        callback: () => ({ action: "reshow" })
      },
      {
        action: "clear",
        icon: "fa-solid fa-eraser",
        label: "Убрать сетку",
        callback: () => ({ action: "clear" })
      }
    ],
    rejectClose: false
  });

  if (!result || canvas.scene?.id !== scene.id) return;

  if (result.action === "clear") {
    await clearGridDrawings();
    await scene.unsetFlag(MODULE_ID, GRID_STATE_KEY);
    return ui.notifications.info("Сетка 20×20 убрана с карты.");
  }

  if (result.action === "reshow") {
    await clearGridDrawings();
    await scene.createEmbeddedDocuments("Drawing", squares.map((sq) => makeSquareDrawing(sq)));
    await scene.setFlag(MODULE_ID, GRID_STATE_KEY, { mode: "voting", squares });
    return runVolleyGrid();
  }

  const pickedNums = parseSelectedSquareNumbers(result.numbers, squares.length);
  if (!pickedNums.length) {
    ui.notifications.warn(`Введи число от 1 до ${squares.length}.`);
    return runVolleyGrid();
  }

  const volleys = [];
  if (result.mode === "both") {
    const first = squares.find((s) => s.num === pickedNums[0]);
    const second = squares.find((s) => s.num === (pickedNums[1] ?? pickedNums[0]));
    if (first) volleys.push({ faction: "crimson", square: first });
    if (second) volleys.push({ faction: "azure", square: second });
  } else {
    const faction = result.mode === "azure" ? "azure" : "crimson";
    for (const num of pickedNums) {
      const sq = squares.find((s) => s.num === num);
      if (sq) volleys.push({ faction, square: sq });
    }
    await scene.setFlag(MODULE_ID, "lastVolleyFaction", faction);
  }

  await clearGridDrawings();
  await scene.createEmbeddedDocuments(
    "Drawing",
    volleys.map((v) => makeSquareDrawing(v.square, { active: true, faction: v.faction }))
  );
  await scene.setFlag(MODULE_ID, GRID_STATE_KEY, { mode: "locked", volleys });

  const summary = volleys
    .map((v) => `${v.faction === "crimson" ? "Алые" : "Лазурные"}: №${v.square.num}`)
    .join(" · ");
  showVolleyBanner(summary);
  await globalThis.ArenaVojna?.play?.("shell").catch?.(() => {});
  await ChatMessage.create({
    speaker: { alias: "Бехолдер" },
    content: `<p><b>Залпы наведены (${summary}).</b> В конце раунда: Ловкость СЛ 14 или 3к6 колющего. Окоп или обломки — укрытие.</p>`
  });
  ui.notifications.info(`На карте оставлен залп: ${summary}.`);
}

/**
 * Resolve currently locked 20x20 volley squares at the end of the round,
 * respecting secret Oaths (whispered to GM), Banner holder vulnerability, and intact trenches.
 */
export async function resolveVolleys() {
  if (!game.user?.isGM) return;
  const scene = canvas.scene;
  if (!scene?.getFlag("world", "arenaVojna")) {
    return ui.notifications.warn("Открой сцену «Арена: Война».");
  }

  const gridState = scene.getFlag(MODULE_ID, GRID_STATE_KEY);
  const volleys = gridState?.mode === "locked" ? (gridState.volleys ?? []) : [];
  if (!volleys.length) {
    return ui.notifications.warn("Сначала выбери квадрат(ы) через «Сетка 20×20 (Залпы)».");
  }

  const insetByRound = [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const stage = Number(scene.getFlag("world", "arenaZona") ?? 0);
  const edge = insetByRound[stage] ?? 0;
  const { sceneX, sceneY, sceneWidth } = canvas.dimensions;
  const grid = canvas.grid.size;
  const arenaCells = Math.round(sceneWidth / grid);
  const onField = (x, y) => x >= edge && y >= edge && x < arenaCells - edge && y < arenaCells - edge;

  const ev = scene.getFlag("world", "arenaVojnaEvents") ?? {};
  const terrain = scene.getFlag("world", "arenaVojnaTerrain") ?? [];
  const context = {
    oaths: ev.oaths ?? {},
    bannerHolderId: ev.banner?.status === "held" ? ev.banner.holderId : null,
    terrain,
    ruinedTrenches: ev.ruinedTrenches ?? [],
    centerY: arenaCells / 2
  };

  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  const publicLines = [];
  const gmSecretImmune = [];

  for (const volley of volleys) {
    const label = volley.faction === "crimson" ? "Алые" : "Лазурные";
    const hits = [];

    for (const token of canvas.tokens.placeables) {
      if (!token.actor || token.document.hidden) continue;
      const cellX = Math.floor((token.center.x - sceneX) / grid);
      const cellY = Math.floor((token.center.y - sceneY) / grid);
      if (!onField(cellX, cellY)) continue;

      const res = evaluateVolleyTarget(
        { id: token.document.id, name: token.name, cellX, cellY, elevation: token.document.elevation },
        volley,
        context
      );
      if (!res.inside) continue;

      if (res.immuneByOath) {
        gmSecretImmune.push(`${esc(token.name)} (${label})`);
      } else {
        const notes = [];
        if (res.inIntactTrench) notes.push("в окопе — укрытие");
        if (res.isBannerHolder) notes.push("Знамя — залп бьёт!");
        hits.push(notes.length ? `${esc(token.name)} (${notes.join(", ")})` : esc(token.name));
      }
    }

    publicLines.push(
      hits.length
        ? `<b>${label} (№${volley.square.num}):</b> ${hits.join(", ")}.`
        : `<b>${label} (№${volley.square.num}):</b> никто не задет.`
    );
  }

  const old = scene.drawings.filter((d) => d.flags?.world?.[GRID_MARKER_KEY]);
  if (old.length) await scene.deleteEmbeddedDocuments("Drawing", old.map((d) => d.id));
  await scene.unsetFlag(MODULE_ID, GRID_STATE_KEY);

  await ChatMessage.create({
    speaker: { alias: "Бехолдер" },
    content: `<p><b>Залп! Ловкость СЛ 14 или 3к6 колющего урона.</b><br>${publicLines.join("<br>")}</p>`
  });

  if (gmSecretImmune.length && !ev.oathsRevealed) {
    const gmIds = ChatMessage.getWhisperRecipients("GM").map((u) => u.id);
    await ChatMessage.create({
      speaker: { alias: "Тайная присяга" },
      whisper: gmIds,
      content: `<p><i>Под прикрытием своей армии (не задеты залпом):</i> ${gmSecretImmune.join(", ")}.</p>`
    });
  } else if (gmSecretImmune.length && ev.oathsRevealed) {
    await ChatMessage.create({
      speaker: { alias: "Бехолдер" },
      content: `<p><i>Залп своей армии не задел:</i> ${gmSecretImmune.join(", ")}.</p>`
    });
  }
}
