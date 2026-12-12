const MODULE_ID = "arena-vojna";
export const SHIELD_BASE_ANGLES = Object.freeze([25, 115, 205, 295]);
export const SHIELD_RADIUS_CELLS = 5.0;
export const SHIELD_STEP_DEG = 45;
export const SHIELD_HALF_LEN_CELLS = 1.05;

/**
 * Compute target tile and wall geometry for one rotating shield at a discrete step.
 * @param {number} index Shield index (0..3)
 * @param {number} step Rotation step (0..7)
 * @param {object} dims
 * @returns {{centerCellX: number, centerCellY: number, x: number, y: number, rotation: number, wallCoords: number[]}}
 */
export function computeShieldTransform(index, step, dims) {
  const { sceneX, sceneY, gridSize, centerCells = 12, tileWidth = 210, tileHeight = 130 } = dims;
  const base = SHIELD_BASE_ANGLES[index] ?? 0;
  const deg = (base + step * SHIELD_STEP_DEG) % 360;
  const rad = (deg * Math.PI) / 180;
  const centerCellX = centerCells + Math.cos(rad) * SHIELD_RADIUS_CELLS;
  const centerCellY = centerCells + Math.sin(rad) * SHIELD_RADIUS_CELLS;

  const px = sceneX + centerCellX * gridSize;
  const py = sceneY + centerCellY * gridSize;
  const rotation = (deg + 90) % 360;
  const trad = (rotation * Math.PI) / 180;
  const dx = Math.cos(trad) * SHIELD_HALF_LEN_CELLS * gridSize;
  const dy = Math.sin(trad) * SHIELD_HALF_LEN_CELLS * gridSize;

  return {
    centerCellX,
    centerCellY,
    x: Math.round(px - tileWidth / 2),
    y: Math.round(py - tileHeight / 2),
    rotation: Math.round(rotation * 100) / 100,
    wallCoords: [
      Math.round(px - dx),
      Math.round(py - dy),
      Math.round(px + dx),
      Math.round(py + dy)
    ]
  };
}

/**
 * Compute radial push updates for tokens caught inside newly rotated shield positions.
 * @param {Array<object>} tokens
 * @param {Array<{centerCellX: number, centerCellY: number}>} shields
 * @param {object} dims
 * @returns {Array<{_id: string, name: string, x: number, y: number}>}
 */
export function computeShieldDisplacements(tokens, shields, dims) {
  const { sceneX, sceneY, gridSize, centerCells = 12, arenaCells = 24 } = dims;
  const updates = [];

  for (const token of tokens) {
    const elev = Number(token.elevation ?? 0);
    if (token.hidden || elev < -5 || elev > 10) continue;

    const w = (token.widthCells ?? 1) * gridSize;
    const h = (token.heightCells ?? 1) * gridSize;
    const tcx = (token.x + w / 2 - sceneX) / gridSize;
    const tcy = (token.y + h / 2 - sceneY) / gridSize;

    const hit = shields.find((sh) => Math.hypot(tcx - sh.centerCellX, tcy - sh.centerCellY) < 1.05);
    if (!hit) continue;

    const distFromCenter = Math.hypot(tcx - centerCells, tcy - centerCells);
    const angle = Math.atan2(tcy - centerCells, tcx - centerCells);
    // Push outward toward combat ring edge, or inward if already outside shield ring.
    const pushDir = distFromCenter >= SHIELD_RADIUS_CELLS ? 1 : -1;
    const targetDist = Math.max(3.4, Math.min(arenaCells / 2 - 1.5, distFromCenter + pushDir * 1.15));
    const newCellX = Math.max(1.0, Math.min(arenaCells - 1.0, centerCells + Math.cos(angle) * targetDist));
    const newCellY = Math.max(1.0, Math.min(arenaCells - 1.0, centerCells + Math.sin(angle) * targetDist));

    updates.push({
      _id: token.id,
      name: token.name,
      x: Math.round(sceneX + newCellX * gridSize - w / 2),
      y: Math.round(sceneY + newCellY * gridSize - h / 2)
    });
  }

  return updates;
}

/**
 * Rotate all moving siege shields on the active War Arena scene by `steps * 45°`.
 * @param {number} [steps=1]
 */
export async function rotateShields(steps = 1) {
  if (!game.user?.isGM) return;
  const scene = canvas.scene;
  if (!scene?.getFlag("world", "arenaVojna")) {
    return ui.notifications.warn("Открой сцену «Арена: Война».");
  }

  const shieldTiles = scene.tiles.filter((tile) => Number.isInteger(tile.getFlag(MODULE_ID, "movingShield")));
  const shieldWalls = scene.walls.filter((wall) => Number.isInteger(wall.getFlag(MODULE_ID, "movingShieldWall")));
  if (!shieldTiles.length) {
    return ui.notifications.warn("На этой сцене нет вращающихся щитов. Пересобери сцену «Войны».");
  }

  const currentStep = Number(scene.getFlag(MODULE_ID, "shieldStep") ?? 0);
  const nextStep = ((currentStep + steps) % 8 + 8) % 8;

  const { sceneX, sceneY, sceneWidth } = canvas.dimensions;
  const gridSize = canvas.grid.size;
  const arenaCells = Math.round(sceneWidth / gridSize);
  const centerCells = arenaCells / 2;

  const transforms = new Map();
  const tileUpdates = [];
  for (const tile of shieldTiles) {
    const idx = tile.getFlag(MODULE_ID, "movingShield");
    const tf = computeShieldTransform(idx, nextStep, {
      sceneX,
      sceneY,
      gridSize,
      centerCells,
      tileWidth: tile.width,
      tileHeight: tile.height
    });
    transforms.set(idx, tf);
    tileUpdates.push({
      _id: tile.id,
      x: tf.x,
      y: tf.y,
      rotation: tf.rotation
    });
  }

  const wallUpdates = [];
  for (const wall of shieldWalls) {
    const idx = wall.getFlag(MODULE_ID, "movingShieldWall");
    const tf = transforms.get(idx);
    if (!tf) continue;
    wallUpdates.push({
      _id: wall.id,
      c: tf.wallCoords
    });
  }

  const tokenModels = canvas.tokens.placeables
    .filter((token) => token.actor)
    .map((token) => ({
      id: token.document.id,
      name: token.name,
      x: token.document.x,
      y: token.document.y,
      widthCells: token.document.width,
      heightCells: token.document.height,
      elevation: token.document.elevation,
      hidden: token.document.hidden
    }));

  const tokenMoves = computeShieldDisplacements(tokenModels, [...transforms.values()], {
    sceneX,
    sceneY,
    gridSize,
    centerCells,
    arenaCells
  });

  if (tileUpdates.length) await scene.updateEmbeddedDocuments("Tile", tileUpdates);
  if (wallUpdates.length) await scene.updateEmbeddedDocuments("Wall", wallUpdates);
  if (tokenMoves.length) {
    await scene.updateEmbeddedDocuments(
      "Token",
      tokenMoves.map(({ _id, x, y }) => ({ _id, x, y }))
    );
  }
  await scene.setFlag(MODULE_ID, "shieldStep", nextStep);

  const deg = nextStep * SHIELD_STEP_DEG;
  const pushedText = tokenMoves.length
    ? ` Сдвинуты с пути щитов: ${tokenMoves.map((t) => t.name).join(", ")}.`
    : "";

  // Warn GM if any pushed token landed on an active hidden mine at elevation 0.
  const activeMines = scene.getFlag("world", "arenaVojnaEvents")?.mines ?? [];
  const mineHits = [];
  if (activeMines.length && tokenMoves.length) {
    for (const moved of tokenMoves) {
      const tok = canvas.tokens.get(moved._id);
      const elev = Number(tok?.document?.elevation ?? 0);
      if (elev !== 0) continue;
      const cx = Math.floor((moved.x + (tok?.document?.width ?? 1) * gridSize / 2 - sceneX) / gridSize);
      const cy = Math.floor((moved.y + (tok?.document?.height ?? 1) * gridSize / 2 - sceneY) / gridSize);
      if (activeMines.some(([mx, my]) => mx === cx && my === cy)) {
        mineHits.push(`${moved.name} ([${cx}, ${cy}])`);
      }
    }
  }
  const mineAlert = mineHits.length
    ? `<br><b>⚠ Наезд на скрытую мину:</b> ${mineHits.join(", ")} — проверь подрыв!`
    : "";

  if (typeof globalThis.ActionSplash?.show === "function") {
    try {
      await globalThis.ActionSplash.show({
        actor: { name: "Бехолдер", img: "icons/svg/eye.svg" },
        title: "Шестерни арены",
        sub: `Сдвиг щитов на +45° (фаза ${deg}°)` ,
        verdict: "Укрытия сменили угол",
        tone: "steel",
        duration: 6
      });
    } catch (error) {
      console.warn(MODULE_ID, "ActionSplash", error);
    }
  }

  await ChatMessage.create({
    speaker: { alias: "Бехолдер" },
    content: `<p><b>Шестерни провернулись (${deg}°).</b> Все четыре осадных щита сдвинулись по кольцу на 45°.${pushedText}${mineAlert}</p>`
  });
  ui.notifications.info(`Щиты повернуты на +45° (фаза ${deg}°).`);
}
