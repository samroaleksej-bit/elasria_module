// Шоу-арена блогеров: докачать недостающие бесплатные ассеты FA Nexus для ОТКРЫТОЙ сцены.
// Запускать от мастера: создать макрос типа «Скрипт», вставить этот текст, открыть сцену «Шоу-арена блогеров», выполнить.
// Что делает: смотрит картинки тайлов сцены в папке fa-nexus-assets/, каждую отсутствующую скачивает
// с публичного хранилища Forgotten Adventures (бесплатная часть библиотеки) и кладёт на сервер по тому же пути.
// Ничего не удаляет и не перезаписывает: существующие файлы пропускает.
(async () => {
  const ROOT = 'fa-nexus-assets/';
  const BASE = 'https://r2-public.forgotten-adventures.net/assets/free_assets/';
  const FP = foundry.applications.apps.FilePicker.implementation;
  const scene = canvas.scene;
  if (!scene) return ui.notifications.warn('Сначала открой сцену.');

  const paths = [...new Set(scene.tiles.map(t => t.texture?.src).filter(s => typeof s === 'string' && s.startsWith(ROOT)))];
  const known = new Map(); // папка -> Set файлов
  const listDir = async (dir) => {
    if (known.has(dir)) return known.get(dir);
    let files = null;
    try { const r = await FP.browse('data', dir); files = new Set(r.files.map(f => decodeURIComponent(f))); } catch (e) { files = null; }
    known.set(dir, files);
    return files;
  };
  const ensureDir = async (dir) => {
    const parts = dir.split('/'); let cur = '';
    for (const p of parts) {
      cur = cur ? cur + '/' + p : p;
      if (known.get(cur)) continue;
      const have = await listDir(cur);
      if (have) continue;
      try { await FP.createDirectory('data', cur); } catch (e) { /* уже есть */ }
      known.set(cur, new Set());
    }
  };

  let ok = 0, skip = 0; const failed = [];
  ui.notifications.info(`Шоу-арена блогеров: проверяю ${paths.length} файлов…`);
  for (const [i, src] of paths.entries()) {
    const dir = src.split('/').slice(0, -1).join('/');
    const name = src.split('/').pop();
    const have = await listDir(dir);
    if (have && have.has(src)) { skip++; continue; }
    try {
      const rel = src.slice(ROOT.length);
      const url = BASE + rel.split('/').map(encodeURIComponent).join('/');
      const res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const blob = await res.blob();
      await ensureDir(dir);
      await FP.upload('data', dir, new File([blob], name, { type: blob.type }), {}, { notify: false });
      ok++;
      if (ok % 10 === 0) ui.notifications.info(`Скачано ${ok}, осталось примерно ${paths.length - i - 1}`);
    } catch (e) {
      failed.push(src + '  (' + e.message + ')');
    }
  }
  console.log('Шоу-арена блогеров: скачано', ok, 'уже было', skip, 'не удалось', failed.length, failed);
  if (failed.length) ui.notifications.warn(`Скачано ${ok}, уже было ${skip}, не удалось ${failed.length}. Список в консоли (F12).`, { permanent: true });
  else ui.notifications.info(`Готово: скачано ${ok}, уже было ${skip}. Перезагружаю сцену.`);
  await canvas.draw();
})();
