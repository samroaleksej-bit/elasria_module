// СОБРАТЬ ГОРОД. Создаёт новую сцену «Безымянный город» из модуля «Арена: Безымянный город»:
// задний фон, дома А, Б, В с крышами, руины, стены, двери, окна, сетка 24x24. Старые сцены не трогает - каждая кнопка даёт новую копию.
(async () => {
  if (!game.user.isGM) return ui.notifications.warn('Макрос запускает ведущий.');
  if (!game.modules.get('arena-gorod')?.active) return ui.notifications.warn('Сначала включи модуль «Арена: Безымянный город».');
  const r = await fetch('modules/arena-gorod/scene.json');
  if (!r.ok) return ui.notifications.error('Не нашёл сцену в модуле - обнови модуль.');
  const data = await r.json(); delete data._id;
  const same = game.scenes.filter(s => s.name.startsWith(data.name)).length;
  if (same) data.name = `${data.name} ${same + 1}`;
  data.flags = { ...(data.flags ?? {}), 'arena-gorod': { scene: true } };
  const scene = await Scene.create(data);
  try { const t = await scene.createThumbnail(); await scene.update({ thumb: t.thumb }); } catch (e) { console.warn(e); }
  await scene.view();
  ui.notifications.info(`Собрал сцену «${scene.name}»: фон, дома, крыши, стены.`);
})();
