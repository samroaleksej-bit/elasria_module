// ГОРОД: ЗАДНИЙ ФОН. Рисует вокруг карты продолжение города - мостовую, уходящие улицы, крыши соседних домов, дворы - и ставит его на ОТКРЫТУЮ сцену.
// Запускать от ведущего на сцене «Безымянный город». Берёт бесплатные текстуры из библиотеки FA Nexus (недостающие докачивает в fa-nexus-assets/),
// собирает одну картинку, сохраняет в worlds/<мир>/assets/arena-gorod/okruga.webp и кладёт тайлом под карту, в поля вокруг неё.
// Повторный запуск заменяет свой же прошлый фон (тайл с меткой okruga). Больше ничего не трогает.
(async () => {
  if (!game.user.isGM) return ui.notifications.warn('Макрос запускает ведущий.');
  const scene = canvas.scene; if (!scene) return ui.notifications.warn('Сначала открой сцену города.');
  const D = canvas.dimensions, g = canvas.grid.size, PAD = Math.round(Math.min(D.sceneX, D.sceneY));
  if (PAD < g * 2) return ui.notifications.warn('У сцены нет полей вокруг карты. Поставь в настройках сцены отступ (Padding) 0.25 и запусти ещё раз.');
  const ROOT = 'fa-nexus-assets/', BASE = 'https://r2-public.forgotten-adventures.net/assets/free_assets/';
  const DIR = 'worlds/' + game.world.id + '/assets/arena-gorod';
  const FP = foundry.applications.apps.FilePicker.implementation;
  const mkdirs = async (dir) => { let cur = ''; for (const p of dir.split('/')) { cur = cur ? cur + '/' + p : p; try { await FP.browse('data', cur); } catch (e) { try { await FP.createDirectory('data', cur); } catch (e2) {} } } };
  const loadTexture = async (rel) => {
    const local = ROOT + rel;
    let res = await fetch(encodeURI(local).replace(/!/g, '%21'), { cache: 'no-store' }).catch(() => null);
    if (!res || !res.ok) {
      res = await fetch(BASE + rel.split('/').map(encodeURIComponent).join('/'));
      if (!res.ok) throw new Error('не скачалась текстура ' + rel + ' (HTTP ' + res.status + ')');
      const blob = await res.blob(); const dir = local.split('/').slice(0, -1).join('/');
      await mkdirs(dir);
      try { await FP.upload('data', dir, new File([blob], local.split('/').pop(), { type: blob.type }), {}, { notify: false }); } catch (e) {}
      return createImageBitmap(blob);
    }
    return createImageBitmap(await res.blob());
  };
  ui.notifications.info('Город: рисую задний фон…');
  let cv;
  try { cv = await drawOkruga(loadTexture, D.sceneWidth, D.sceneHeight, PAD, g); }
  catch (e) { console.error(e); return ui.notifications.error('Задний фон: ' + e.message, { permanent: true }); }
  await mkdirs(DIR);
  const blob = await new Promise((ok) => cv.toBlob(ok, 'image/webp', 0.86));
  await FP.upload('data', DIR, new File([blob], 'okruga.webp', { type: 'image/webp' }), {}, { notify: false });
  const old = scene.tiles.filter(t => (t.flags?.tagger?.tags ?? []).includes('okruga'));
  if (old.length) await scene.deleteEmbeddedDocuments('Tile', old.map(t => t.id));
  await scene.createEmbeddedDocuments('Tile', [{ texture: { src: DIR + '/okruga.webp?v=' + Date.now() }, x: D.sceneX - PAD, y: D.sceneY - PAD, width: cv.width, height: cv.height,
    elevation: 0, sort: -100000, locked: true, flags: { tagger: { tags: ['okruga'] } } }]);
  ui.notifications.info('Готово: задний фон вокруг города поставлен.');

  // ---- рисунок: кольцо шириной PAD вокруг карты SW x SH, середина прозрачная
  async function drawOkruga(load, SW, SH, P, cell) {
    const W = SW + 2 * P, H = SH + 2 * P, K = cell / 256;
    const [stone, road, wood, dirt, leaf] = await Promise.all(['!Core_Settlements/Textures/Stone_Floors/Rock_Tiles_A_01.jpg', '!Core_Settlements/Textures/Stone_Floors/Rock_Tiles_B_01.jpg',
      '!Core_Settlements/Textures/Wooden_Floors/Wooden_Flooring_C_Light.jpg', 'Woodlands/!Wilderness/Textures/Dirt/Dirt_C_01.jpg', 'Woodlands/!Wilderness/Textures/Forest/Clover_A_01.jpg'].map(load));
    const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    const pat = (img, k = K) => { const p = x.createPattern(img, 'repeat'); p.setTransform(new DOMMatrix().scale(k, k)); return p; };
    let seed = 20; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const C = (v) => P + v * cell;                                   // клетка карты -> пиксель рисунка
    const n = Math.round(SW / cell), m = Math.round(SH / cell), pc = P / cell;
    // мостовая
    x.fillStyle = pat(stone); x.fillRect(0, 0, W, H); x.fillStyle = 'rgba(10,10,14,0.18)'; x.fillRect(0, 0, W, H);
    // улицы уходят за край карты: по 6 клеток в середине каждой стороны
    x.fillStyle = pat(road); const sx = C(n / 2 - 3), sy = C(m / 2 - 3), sw = 6 * cell;
    x.fillRect(sx, 0, sw, P); x.fillRect(sx, P + SH, sw, P); x.fillRect(0, sy, P, sw); x.fillRect(P + SW, sy, P, sw);
    x.fillStyle = 'rgba(10,10,14,0.30)'; x.fillRect(sx, 0, sw, P); x.fillRect(sx, P + SH, sw, P); x.fillRect(0, sy, P, sw); x.fillRect(P + SW, sy, P, sw);
    x.strokeStyle = 'rgba(0,0,0,0.5)'; x.lineWidth = 6;
    for (const [a, b, cc, dd] of [[sx, 0, sx, P], [sx + sw, 0, sx + sw, P], [sx, P + SH, sx, H], [sx + sw, P + SH, sx + sw, H], [0, sy, P, sy], [0, sy + sw, P, sy + sw], [P + SW, sy, W, sy], [P + SW, sy + sw, W, sy + sw]]) { x.beginPath(); x.moveTo(a, b); x.lineTo(cc, dd); x.stroke(); }
    // дворы: земля и зелень пятнами
    const blob = (img, cx, cy, r, dark) => { x.save(); x.beginPath(); for (let i = 0; i <= 14; i++) { const a = i / 14 * 6.2832, rr = r * (0.75 + 0.35 * rnd()); const px = cx + rr * Math.cos(a), py = cy + rr * Math.sin(a); i ? x.lineTo(px, py) : x.moveTo(px, py); }
      x.closePath(); x.filter = 'blur(6px)'; x.fillStyle = pat(img); x.fill(); x.fillStyle = `rgba(0,0,0,${dark})`; x.fill(); x.restore(); };
    // крыши соседних домов: список прямоугольников в клетках (от левого верхнего угла карты), цвет, направление конька
    const T = ['#8c3b2c', '#4b4250', '#6f5a38', '#7a3327', '#3f4a52', '#84603a'];
    const roofs = []; const add = (a, b, w, h) => roofs.push([a, b, w, h, T[Math.floor(rnd() * T.length)], w >= h]);
    const q = pc - 0.6;                                                // глубина квартала за стеной
    const blocks = [[-pc + 0.5, -pc + 0.5, n / 2 - 3.6 + pc - 0.5, q - 0.5], [n / 2 + 3.6, -pc + 0.5, n / 2 - 3.6 + pc - 0.5, q - 0.5],
      [-pc + 0.5, m + 0.6, n / 2 - 3.6 + pc - 0.5, q - 0.5], [n / 2 + 3.6, m + 0.6, n / 2 - 3.6 + pc - 0.5, q - 0.5],
      [-pc + 0.5, pc * 0 + 0.4, q - 0.5, m / 2 - 3.9], [-pc + 0.5, m / 2 + 3.5, q - 0.5, m / 2 - 3.9], [n + 0.6, 0.4, q - 0.5, m / 2 - 3.9], [n + 0.6, m / 2 + 3.5, q - 0.5, m / 2 - 3.9]];
    for (const [bx, by, bw, bh] of blocks) {                           // квартал режется на дома с проулками
      const horiz = bw >= bh; let pos = 0; const len = horiz ? bw : bh, dep = horiz ? bh : bw;
      while (pos < len - 2.2) { const l = Math.min(len - pos, 3.2 + rnd() * 3.4), d = dep * (0.72 + rnd() * 0.28), off = (dep - d) * rnd();
        if (rnd() < 0.2) { blob(rnd() < 0.5 ? leaf : dirt, C(horiz ? bx + pos + l / 2 : bx + dep / 2), C(horiz ? by + dep / 2 : by + pos + l / 2), cell * Math.min(l, dep) * 0.42, 0.35); }
        else horiz ? add(bx + pos, by + off, l - 0.5, d) : add(bx + off, by + pos, d, l - 0.5);
        pos += l; } }
    for (const [a, b, w, h, tint, hz] of roofs) {
      const X = C(a), Y = C(b), Wd = w * cell, Hd = h * cell;
      x.save(); x.shadowColor = 'rgba(0,0,0,0.75)'; x.shadowBlur = 34; x.shadowOffsetX = 14; x.shadowOffsetY = 18; x.fillStyle = '#15131a'; x.fillRect(X, Y, Wd, Hd); x.restore();
      x.save(); x.beginPath(); x.rect(X, Y, Wd, Hd); x.clip();
      x.translate(X + Wd / 2, Y + Hd / 2); if (!hz) x.rotate(Math.PI / 2); const rw = hz ? Wd : Hd, rh = hz ? Hd : Wd;
      x.fillStyle = pat(wood, K * 0.8); x.fillRect(-rw / 2, -rh / 2, rw, rh);
      x.globalCompositeOperation = 'color'; x.fillStyle = tint; x.fillRect(-rw / 2, -rh / 2, rw, rh);
      x.globalCompositeOperation = 'multiply'; x.globalAlpha = 0.45; x.fillStyle = tint; x.fillRect(-rw / 2, -rh / 2, rw, rh); x.globalAlpha = 1;
      x.globalCompositeOperation = 'source-over';
      const gr = x.createLinearGradient(0, -rh / 2, 0, rh / 2); gr.addColorStop(0, 'rgba(0,0,0,0.10)'); gr.addColorStop(0.49, 'rgba(255,240,200,0.14)'); gr.addColorStop(0.51, 'rgba(0,0,0,0.12)'); gr.addColorStop(1, 'rgba(0,0,0,0.30)');
      x.fillStyle = gr; x.fillRect(-rw / 2, -rh / 2, rw, rh);
      x.strokeStyle = 'rgba(15,12,12,0.9)'; x.lineWidth = 7; x.beginPath(); x.moveTo(-rw / 2, 0); x.lineTo(rw / 2, 0); x.stroke();      // конёк
      x.restore();
      x.strokeStyle = '#141114'; x.lineWidth = 8; x.strokeRect(X, Y, Wd, Hd);
      if (Wd > 3 * cell && Hd > 2 * cell) { const cx2 = X + Wd * (0.25 + 0.5 * rnd()), cy2 = Y + Hd * (0.25 + 0.5 * rnd()); x.fillStyle = '#1b181b'; x.fillRect(cx2 - 22, cy2 - 22, 44, 44); x.fillStyle = '#5a534e'; x.fillRect(cx2 - 14, cy2 - 14, 28, 28); x.fillStyle = '#0c0b0c'; x.fillRect(cx2 - 7, cy2 - 7, 14, 14); }   // труба
    }
    // затемнение к краю и стена вокруг арены
    x.fillStyle = 'rgba(6,6,10,0.10)'; x.fillRect(0, 0, W, H);
    for (const [gx0, gy0, gx1, gy1, rx, ry, rw2, rh2] of [[0, 0, 0, P, 0, 0, W, P], [0, H, 0, H - P, 0, H - P, W, P], [0, 0, P, 0, 0, 0, P, H], [W, 0, W - P, 0, W - P, 0, P, H]]) {
      const gr = x.createLinearGradient(gx0, gy0, gx1, gy1); gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(0.45, 'rgba(0,0,0,0.18)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(rx, ry, rw2, rh2); }
    x.strokeStyle = '#17151a'; x.lineWidth = 44; x.strokeRect(P - 22, P - 22, SW + 44, SH + 44);
    x.strokeStyle = '#5b554d'; x.lineWidth = 8; x.strokeRect(P - 34, P - 34, SW + 68, SH + 68);
    x.strokeStyle = 'rgba(216,182,90,0.55)'; x.lineWidth = 4; x.strokeRect(P - 6, P - 6, SW + 12, SH + 12);
    x.clearRect(P, P, SW, SH);                                         // середина прозрачная: там сама карта
    return c;
  }
})();
