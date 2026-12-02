// ГОРОД: ДОКАЧАТЬ АССЕТЫ. Находит в каталоге FA Nexus бесплатные уличные ассеты - статуи, фонтаны, колодцы, телеги, вывески, лотки, скамьи, заборы,
// клумбы, флаги, жаровни - и скачивает их на сервер в fa-nexus-assets/ (туда же, куда кладёт сам FA Nexus). После этого их можно расставить по городу.
// Запускать от ведущего. Каталог берётся из браузера: если FA Nexus в этом браузере ещё не открывали, открой его окно один раз и дай списку загрузиться.
// Платные (премиум) ассеты макрос не трогает - только считает, сколько их нашлось. Ничего не удаляет и не перезаписывает.
(async () => {
  if (!game.user.isGM) return ui.notifications.warn('Макрос запускает ведущий.');
  const ROOT = 'fa-nexus-assets/', BASE = 'https://r2-public.forgotten-adventures.net/assets/free_assets/', DBN = 'fa-nexus-cloud-v1';
  // что ищем: название группы, шаблон по имени файла, сколько штук взять, самый большой размер в клетках
  const WANT = [['Статуи', /statue|monument|sculpture/i, 14, 4], ['Фонтаны и колодцы', /fountain|(^|_)well(_|$)/i, 8, 5], ['Телеги', /cart|wagon|wheelbarrow/i, 8, 5],
    ['Фонари', /lamp_post|street_lamp|lantern|lamppost/i, 8, 2], ['Вывески и столбы', /sign(post|_)|notice_board|bulletin/i, 8, 3], ['Лотки и навесы', /market|stall|awning|canopy|tent/i, 10, 5],
    ['Скамьи', /bench/i, 6, 3], ['Заборы', /fence/i, 8, 4], ['Клумбы и горшки', /planter|flower_?pot|flowerbed|potted/i, 8, 3], ['Флаги', /banner|flag(_|$)|pennant/i, 6, 3],
    ['Жаровни и костры', /brazier|campfire|bonfire/i, 5, 3], ['Мешки и тюки', /sack|hay_?bale|haystack/i, 6, 3], ['Обломки', /rubble|debris|ruin/i, 8, 5]];
  const SKIP = /obelisk|token|portrait/i;
  const FP = foundry.applications.apps.FilePicker.implementation;
  const mkdirs = async (dir) => { let cur = ''; for (const p of dir.split('/')) { cur = cur ? cur + '/' + p : p; try { await FP.browse('data', cur); } catch (e) { try { await FP.createDirectory('data', cur); } catch (e2) {} } } };
  // ---- каталог FA Nexus из IndexedDB браузера
  try { const dbs = await indexedDB.databases?.(); if (dbs && !dbs.some(d => d.name === DBN)) return ui.notifications.warn('В этом браузере нет каталога FA Nexus. Открой окно FA Nexus, дождись списка ассетов и запусти макрос ещё раз.', { permanent: true }); } catch (e) {}
  const db = await new Promise((ok, no) => { const r = indexedDB.open(DBN); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  if (!db.objectStoreNames.contains('items_assets')) { db.close(); return ui.notifications.warn('Каталог FA Nexus пуст. Открой окно FA Nexus, дождись списка ассетов и запусти макрос ещё раз.', { permanent: true }); }
  const items = await new Promise((ok, no) => { const r = db.transaction('items_assets', 'readonly').objectStore('items_assets').getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  db.close();
  if (!items.length) return ui.notifications.warn('Каталог FA Nexus пуст. Открой окно FA Nexus, дождись списка ассетов и запусти макрос ещё раз.', { permanent: true });
  // ---- отбор
  const plan = []; const report = [];
  for (const [name, re, max, size] of WANT) {
    const all = items.filter(i => re.test(i.filename ?? '') && !SKIP.test(i.file_path ?? '') && /\.(webp|png|jpg)$/i.test(i.filename ?? '') && (i.grid_width ?? 1) <= size && (i.grid_height ?? 1) <= size);
    const free = all.filter(i => i.tier === 'free').sort((a, b) => (/Core_Settlements/.test(b.file_path) - /Core_Settlements/.test(a.file_path)) || a.file_path.localeCompare(b.file_path));
    const step = Math.max(1, Math.floor(free.length / max)); const pick = free.filter((_, k) => k % step === 0).slice(0, max);   // берём равномерно, чтобы были разные, а не один и тот же в десяти цветах
    plan.push(...pick.map(i => ({ group: name, path: i.file_path })));
    report.push({ name, free: free.length, premium: all.length - free.length, pick: pick.length });
  }
  if (!plan.length) return ui.notifications.warn('Бесплатных уличных ассетов в каталоге не нашлось.', { permanent: true });
  const go = await foundry.applications.api.DialogV2.confirm({ window: { title: 'Докачать ассеты FA' }, rejectClose: false,
    content: `<p>Нашёл в каталоге и скачаю на сервер <b>${plan.length}</b> бесплатных ассетов:</p><ul>${report.filter(r => r.pick).map(r => `<li>${r.name}: ${r.pick}</li>`).join('')}</ul><p>Уже скачанные пропущу. Качать?</p>` });
  if (!go) return;
  // ---- скачивание
  let got = 0, had = 0; const bad = []; const done = [];
  for (const [n, it] of plan.entries()) {
    const local = ROOT + it.path, url = encodeURI(local).replace(/!/g, '%21');
    try {
      const head = await fetch(url, { method: 'HEAD', cache: 'no-store' }).catch(() => null);
      if (head?.ok) { had++; done.push(it); continue; }
      const res = await fetch(BASE + it.path.split('/').map(encodeURIComponent).join('/'));
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const blob = await res.blob(); const dir = local.split('/').slice(0, -1).join('/');
      await mkdirs(dir);
      await FP.upload('data', dir, new File([blob], local.split('/').pop(), { type: blob.type }), {}, { notify: false });
      got++; done.push(it);
    } catch (e) { console.warn('не скачался', it.path, e); bad.push(it.path); }
    if (n % 10 === 9) ui.notifications.info(`Ассеты FA: ${n + 1} из ${plan.length}…`);
  }
  const by = {}; for (const it of done) (by[it.group] ??= []).push(it.path.split('/').pop().replace(/\.[a-z]+$/i, ''));
  const prem = report.reduce((s, r) => s + r.premium, 0);
  await ChatMessage.create({ whisper: [game.user.id], content: `<p><b>Ассеты FA докачаны.</b> Новых: ${got}, уже были: ${had}${bad.length ? `, не скачались: ${bad.length}` : ''}.</p>
    ${Object.entries(by).map(([k, v]) => `<p><b>${k}</b> (${v.length}): <span style="font-size:11px">${v.join(', ')}</span></p>`).join('')}
    ${prem ? `<p>Ещё ${prem} подходящих ассетов - платные, их макрос не качает: поставь нужные через окно FA Nexus.</p>` : ''}` });
  ui.notifications.info(`Ассеты FA: новых ${got}, уже были ${had}${bad.length ? ', ошибок ' + bad.length : ''}. Список - в чате.`);
})();
