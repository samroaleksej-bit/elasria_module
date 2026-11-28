// Шоу-арена блогеров: зона сужения. Каждый запуск включает следующий раунд, после четвёртого - убирает зону.
// Раунд 1 - 20 футов от края (остаётся 16x16), дальше по 10 футов: 12x12, 8x8, 4x4.
(async () => {
  const s = canvas.scene; if (!s) return ui.notifications.warn('Сначала открой сцену арены.');
  const z = (n) => s.drawings.filter(d => (d.flags?.tagger?.tags ?? []).includes('zona-' + n));
  if (!z(1).length) return ui.notifications.warn('На сцене нет рисунков зоны - сначала выполни макрос пола.');
  let cur = 0; for (let n = 1; n <= 4; n++) if (z(n).some(d => d.fillAlpha > 0)) cur = n;
  const next = cur >= 4 ? 0 : cur + 1; const ups = [];
  for (let n = 1; n <= 4; n++) for (const d of z(n)) ups.push({ _id: d.id, fillAlpha: n <= next ? 0.4 : 0, strokeAlpha: n <= next ? 1 : 0.02 });
  await s.updateEmbeddedDocuments('Drawing', ups);
  const left = [24, 16, 12, 8, 4][next];
  ui.notifications.info(next ? `Раунд ${next}: зона включена, осталось ${left}x${left} клеток.` : 'Зона убрана.');
})();