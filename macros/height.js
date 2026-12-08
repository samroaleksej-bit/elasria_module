// Выдели токены, которые переместились на поверхность, и запусти макрос.
(async () => {
  if (!game.user.isGM) return;
  const scene = canvas.scene;
  const terrain = scene?.getFlag("world", "arenaVojnaTerrain");
  if (!Array.isArray(terrain)) return ui.notifications.warn("Открой сцену «Арена: Война».");
  const tokens = canvas.tokens.controlled;
  if (!tokens.length) return ui.notifications.warn("Выдели токены, которые стоят на поверхности.");

  function contains(polygon, x, y) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [ax, ay] = polygon[j];
      const [bx, by] = polygon[i];
      if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) {
        inside = !inside;
      }
    }
    return inside;
  }

  const { sceneX, sceneY } = canvas.dimensions;
  const cell = canvas.grid.size;
  const surfaces = scene.getFlag("arena-vojna", "scene")
    ? scene.tiles.filter(tile => !tile.hidden && Number.isFinite(tile.getFlag("world", "arenaVojnaSurface")))
    : null;
  const changes = tokens.map(token => {
    if (surfaces) {
      const surface = surfaces.find(tile => {
        const dx = token.center.x - tile.x - tile.width / 2;
        const dy = token.center.y - tile.y - tile.height / 2;
        const angle = (tile.rotation ?? 0) * Math.PI / 180;
        const x = dx * Math.cos(angle) + dy * Math.sin(angle);
        const y = -dx * Math.sin(angle) + dy * Math.cos(angle);
        const u = x / tile.width + 0.5;
        const v = y / tile.height + 0.5;
        const shape = tile.getFlag("world", "arenaVojnaSurfaceShape") ?? [[0, 0, 1, 1]];
        return shape.some(([left, top, width, height]) =>
          u >= left && u < left + width && v >= top && v < top + height);
      });
      return { _id: token.document.id, elevation: surface?.elevation ?? 0 };
    }
    const x = (token.center.x - sceneX) / cell;
    const y = (token.center.y - sceneY) / cell;
    const plot = terrain.find(({ polygon }) => contains(polygon, x, y));
    return { _id: token.document.id, elevation: plot?.height ?? 0 };
  }).filter(({ elevation }, index) => {
    const token = tokens[index];
    return token.document.elevation !== elevation;
  });
  if (changes.length) await scene.updateEmbeddedDocuments("Token", changes);
  ui.notifications.info("Высота выделенных токенов выставлена по поверхности.");
})();
