// МАКРОС Б. Шоу-арена: вписать таблицы лута в макрос «Рандом лут» (макрос типа «Скрипт», запускать от мастера).
// Что делает: находит таблицы, созданные макросом А, и добавляет их в блок ACTOR_TABLES макроса В.
// Записи других персонажей, которые уже были в макросе В (Ажган, Блейз и т.д.), остаются как есть.
// Для персонажа, у которого появились новые таблицы, запись заменяется целиком. Сам макрос В не удаляется.
(async () => {
  const MACRO_NAME = 'Рандом лут';          // имя макроса В на панели - поменяй, если назвал иначе

  if (!game.user.isGM) return ui.notifications.warn('Макрос Б запускает мастер.');
  const found = game.macros.filter(m => m.name === MACRO_NAME);
  if (!found.length) return ui.notifications.error(`Не найден макрос «${MACRO_NAME}». Создай макрос В с таким именем и запусти Б ещё раз.`, { permanent: true });
  if (found.length > 1) return ui.notifications.error(`Макросов с именем «${MACRO_NAME}» несколько (${found.length}). Оставь один или переименуй лишние.`, { permanent: true });
  const macro = found[0];

  // 1. текущий блок ACTOR_TABLES из макроса В
  const RX = /const ACTOR_TABLES = (\{[\s\S]*?\n\});/;
  const m = macro.command.match(RX);
  if (!m) return ui.notifications.error('В макросе В не найден блок «const ACTOR_TABLES = { ... };» - макрос изменён вручную, править автоматически не буду.', { permanent: true });
  let config;
  try { config = new Function('return ' + m[1])(); }
  catch (e) { console.error(e); return ui.notifications.error('Блок ACTOR_TABLES в макросе В не читается: ' + e.message, { permanent: true }); }

  // 2. таблицы, созданные макросом А
  const fresh = {};
  for (const t of game.tables) {
    const f = t.getFlag('world', 'arenaLoot');
    if (!f?.actor || !f?.category) continue;
    fresh[f.actor] ??= { name: f.name, tables: {} };
    fresh[f.actor].tables[f.category] = t.uuid;
  }
  const actors = Object.keys(fresh);
  if (!actors.length) return ui.notifications.warn('Таблиц от макроса А в мире нет - сначала запусти макрос А.');

  // 3. слить и записать обратно
  const ORDER = ['⚔️ Оружие', '🛡️ Защита', '🧪 Расходники'];
  const report = [];
  for (const a of actors) {
    const tables = {};
    for (const k of [...ORDER, ...Object.keys(fresh[a].tables)]) if (fresh[a].tables[k] && !(k in tables)) tables[k] = fresh[a].tables[k];
    report.push(`${fresh[a].name}: ${Object.keys(tables).length} табл.${a in config ? ' (запись обновлена)' : ' (добавлен)'}`);
    config[a] = { name: fresh[a].name, tables };
  }
  const q = (s) => JSON.stringify(s);
  const body = Object.entries(config).map(([uuid, c]) => {
    const rows = Object.entries(c.tables ?? {}).map(([k, v]) => `      ${q(k)}: ${q(v)}`).join(',\n');
    return `  ${q(uuid)}: {\n    name: ${q(c.name)},\n    tables: {\n${rows}\n    }\n  }`;
  }).join(',\n');
  const block = `const ACTOR_TABLES = {\n${body}\n};`;
  await macro.update({ command: macro.command.replace(RX, () => block) });

  await ChatMessage.create({ whisper: [game.user.id], content:
    `<p><b>Макрос Б: «${MACRO_NAME}» обновлён</b></p><ul>${report.map(x => `<li>${x}</li>`).join('')}</ul><p>Всего персонажей в макросе: ${Object.keys(config).length}</p>` });
  ui.notifications.info(`Макрос «${MACRO_NAME}» обновлён: ${report.length} персонаж(ей). Подробности в чате.`);
})();
