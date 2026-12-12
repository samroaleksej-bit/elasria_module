// АРЕНА: ЗОНА СУЖЕНИЯ С ПОТОЛКОМ. Каждый запуск - следующий раунд. После последнего раунда ещё один запуск убирает зону.
// Раунд 1 зона сужается на 20 футов по ширине (по 2 клетки с каждого края), дальше на 10 футов (по 1 клетке с края): 20x20, 18x18, 16x16 ... 2x2, 0. Закрывается на 11-м раунде.
// Потолок опускается вместе с зоной и закрывается одновременно с ней: 120 фт (куб 24x24x24 клетки) -> 100, 90, 80 ... 10, 0 (на столько же, на сколько сужается зона).
// Рисунки зоны макрос создаёт и убирает сам, готовить сцену не нужно. Урон зоны макрос не наносит - только показывает, кто попал.
(async () => {
  const INSET = [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];          // сколько клеток съедено с каждого края после раунда N (0 - зоны нет)
  const CEIL = [120, 100, 90, 80, 70, 60, 50, 40, 30, 20, 10, 0];      // высота потолка в футах после раунда N
  const COLOR = '#ff3b1a';
  const s = canvas.scene; if (!s) return ui.notifications.warn('Сначала открой сцену арены.');
  if (!game.user.isGM) return ui.notifications.warn('Макрос запускает ведущий.');
  if (!s.getFlag('world', 'arenaVojna')) return ui.notifications.warn('Открой сцену «Арена: Война».');
  const D = canvas.dimensions, g = canvas.grid.size, N = Math.round(D.sceneWidth / g), LAST = INSET.length - 1;
  const cur = Number(s.getFlag('world', 'arenaZona') ?? 0), next = cur >= LAST ? 0 : cur + 1;
  const old = s.drawings.filter(d => (d.flags?.tagger?.tags ?? []).some(t => String(t).startsWith('zona')));
  if (old.length) await s.deleteEmbeddedDocuments('Drawing', old.map(d => d.id));
  // Край сужения скрывает только вышедшие из игры маркеры энкаунтеров.
  if (next) {
    const inset = INSET[next], safeEdge = N - inset;
    const updates = [], remove = [];
    for (const d of s.drawings) {
      if (!d.flags?.world?.arenaVojnaEventMarker && !d.flags?.world?.arenaVojnaVolleyGrid) continue;
      if (d.shape?.type !== "r") continue;
      const x1 = Math.max(inset, (d.x-D.sceneX)/g);
      const y1 = Math.max(inset, (d.y-D.sceneY)/g);
      const x2 = Math.min(safeEdge, (d.x-D.sceneX+d.shape.width)/g);
      const y2 = Math.min(safeEdge, (d.y-D.sceneY+d.shape.height)/g);
      if (x2<=x1 || y2<=y1) { remove.push(d.id); continue; }
      const x = D.sceneX+x1*g, y = D.sceneY+y1*g;
      const width = (x2-x1)*g, height = (y2-y1)*g;
      if (x !== d.x || y !== d.y || width !== d.shape.width || height !== d.shape.height) {
        updates.push({ _id: d.id, x, y, "shape.width": width, "shape.height": height });
      }
    }
    if (remove.length) await s.deleteEmbeddedDocuments("Drawing", remove);
    if (updates.length) await s.updateEmbeddedDocuments("Drawing", updates);
  }
  await s.setFlag('world', 'arenaZona', next);
  if (!next) { await ChatMessage.create({ speaker: { alias: 'Бехолдер' }, content: '<p><b>Зона убрана.</b> Арена и потолок снова целые.</p>' }); return ui.notifications.info('Зона убрана.'); }
  const a = INSET[next], side = N - 2 * a, ceil = CEIL[next];
  const base = { author: game.user.id, elevation: 200, sort: 999999, rotation: 0, bezierFactor: 0, hidden: false, locked: true, interface: false, texture: null };
  const rect = (x1, y1, x2, y2) => ({ ...base, x: D.sceneX + x1 * g, y: D.sceneY + y1 * g, shape: { type: 'r', width: (x2 - x1) * g, height: (y2 - y1) * g, radius: null, points: [] },
    fillType: 1, fillColor: COLOR, fillAlpha: 0.4, strokeWidth: 4, strokeColor: COLOR, strokeAlpha: 1, text: '', flags: { tagger: { tags: ['zona'] } } });
  const R = side > 0 ? [rect(0, 0, N, a), rect(0, N - a, N, N), rect(0, a, a, N - a), rect(N - a, a, N, N - a)] : [rect(0, 0, N, N)];
  const label = side > 0 ? `РАУНД ${next} · ОСТАЛОСЬ ${side}x${side} КЛЕТОК · ПОТОЛОК ${ceil} ФТ` : `РАУНД ${next} · ЗОНА ЗАКРЫЛАСЬ`;
  R.push({ ...base, x: D.sceneX, y: D.sceneY - 1.6 * g, shape: { type: 'r', width: N * g, height: 1.2 * g, radius: null, points: [] }, fillType: 1, fillColor: '#1c1426', fillAlpha: 0.85,
    strokeWidth: 4, strokeColor: COLOR, strokeAlpha: 1, text: label, fontFamily: 'Signika', fontSize: Math.round(g * 0.62), textColor: '#ffd9a0', textAlpha: 1, flags: { tagger: { tags: ['zona', 'zona-potolok'] } } });
  await s.createEmbeddedDocuments('Drawing', R);
  // кто попал: стоит за границей зоны или выше потолка
  const hit = [];
  for (const t of canvas.tokens.placeables) { if (!t.actor) continue;
    const x = (t.center.x - D.sceneX) / g, y = (t.center.y - D.sceneY) / g, e = Number(t.document.elevation ?? 0);
    const out = side <= 0 || x < a || y < a || x > N - a || y > N - a, high = e > ceil;
    if (out || high) hit.push(`${t.name} (${out ? 'в зоне' : 'выше потолка, высота ' + e + ' фт'})`); }
  const drop = CEIL[next - 1] - ceil, cells = INSET[next] - INSET[next - 1], eat = 2 * cells * (D.distance ?? 5);
  await ChatMessage.create({ speaker: { alias: 'Бехолдер' }, content: `<div style="border:2px solid ${COLOR};border-radius:8px;padding:8px 10px;background:#1c1426;color:#f1e6c8">
    <div style="font-size:17px;font-weight:bold;color:#ffb199">Зона: раунд ${next}</div>
    <p style="margin:2px 0">Зона сузилась на <b>${eat} футов</b> (по ${cells} кл. с каждого края)${side > 0 ? `, осталось <b>${side}x${side}</b> клеток` : ' - <b>арены больше нет</b>'}.</p>
    <p style="margin:2px 0">Потолок опустился на <b>${drop} футов</b>${ceil > 0 ? `, теперь <b>${ceil} футов</b>` : ' и <b>закрылся</b>'}.</p>
    <p style="margin:6px 0 0">${hit.length ? '<b>Попали:</b> ' + hit.join(', ') : 'Никто не попал.'}</p></div>` });
  ui.notifications.info(side > 0 ? `Раунд ${next}: осталось ${side}x${side}, потолок ${ceil} фт.` : `Раунд ${next}: зона закрылась.`);
  if (next > 0 && s.getFlag('arena-vojna', 'autoRotateOnZone') !== false) {
    const hasShields = s.tiles.some(t => Number.isInteger(t.getFlag('arena-vojna', 'movingShield')));
    if (hasShields) await globalThis.ArenaVojna?.rotateShields?.(1);
  }
})();
