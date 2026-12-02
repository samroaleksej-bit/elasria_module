// Арена: лут. Карточка «герой получил предмет» и блокировка выпавшего предмета в таблице.
// Макрос «Рандом лут» зовёт game.modules.get('arena-loot').api.taken({...}); дальше всё делает модуль.

const MID = 'arena-loot';
const CHANNEL = `module.${MID}`;

const RARITY = {
  common:    { label: 'Обычный',       color: '#b9bec6' },
  uncommon:  { label: 'Необычный',     color: '#4fd66a' },
  rare:      { label: 'Редкий',        color: '#4f9bff' },
  veryRare:  { label: 'Очень редкий',  color: '#b96bff' },
  legendary: { label: 'Легендарный',   color: '#ff9a2e' },
  artifact:  { label: 'Артефакт',      color: '#ff5a4f' },
};
const DEFAULT_RARITY = { label: 'Предмет', color: '#e3c26a' };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- карточка ----------
const queue = [];
let busy = false;

function canSee(p) {
  const mode = game.settings.get(MID, 'show');
  if (game.user.isGM) return true;
  if (mode === 'all') return true;
  if (mode === 'owner') return game.user.id === p.userId || !!fromUuidSync(p.actorUuid)?.isOwner;
  return false;
}

const recent = new Map();   // защита от двойной карточки: и от макроса, и из чата
function show(p) {
  const key = `${p.actorUuid}|${p.itemName}`;
  if (Date.now() - (recent.get(key) ?? 0) < 5000) return;
  recent.set(key, Date.now());
  queue.push(p);
  if (!busy) next();
}

function next() {
  const p = queue.shift();
  if (!p) { busy = false; return; }
  busy = true;
  const r = RARITY[p.rarity] ?? DEFAULT_RARITY;
  const seconds = Math.max(3, Number(game.settings.get(MID, 'seconds')) || 8);

  const root = document.createElement('div');
  root.className = 'al-overlay';
  root.style.setProperty('--al-color', r.color);
  root.innerHTML = `
    <div class="al-card">
      <div class="al-face al-back"><div class="al-back-mark">ЛУТ</div></div>
      <div class="al-face al-front">
        <div class="al-top">${esc(p.category || 'Лут')}</div>
        <div class="al-img"><img src="${esc(p.itemImg || 'icons/svg/item-bag.svg')}" alt=""></div>
        <div class="al-name">${esc(p.itemName)}</div>
        <div class="al-rarity">${esc(r.label)}</div>
        <div class="al-hero">
          ${p.actorImg ? `<img src="${esc(p.actorImg)}" alt="">` : ''}
          <span>получает <b>${esc(p.actorName)}</b></span>
        </div>
      </div>
    </div>`;
  root.querySelector('.al-img img').addEventListener('error', (e) => { e.target.src = 'icons/svg/item-bag.svg'; }, { once: true });
  document.body.appendChild(root);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    root.classList.add('al-out');
    setTimeout(() => { root.remove(); next(); }, 450);
  };
  root.querySelector('.al-card').addEventListener('click', close);
  setTimeout(close, seconds * 1000);
}

// ---------- блокировка ----------
async function lock(p) {
  // блокирует один клиент - активный мастер: у игрока прав на таблицу нет
  if (!game.users.activeGM?.isSelf) return;
  const table = await fromUuid(p.tableUuid);
  if (!table?.results?.get(p.resultId)) return;
  await table.updateEmbeddedDocuments('TableResult', [{ _id: p.resultId, drawn: true }]);
}

function onMessage(p) {
  if (p?.type !== 'taken') return;
  lock(p).catch((e) => console.error(`${MID} | не удалось заблокировать предмет`, e));
  if (canSee(p)) show(p);
}

// ---------- API для макросов ----------
function taken({ actor, table, result, item, category }) {
  const p = {
    type: 'taken',
    userId: game.user.id,
    actorUuid: actor.uuid,
    actorName: actor.name,
    actorImg: actor.img,
    tableUuid: table?.uuid ?? null,
    resultId: result?.id ?? null,
    itemName: item.name,
    itemImg: item.img,
    rarity: item.system?.rarity || '',
    category: category || '',
  };
  if (!game.users.activeGM) ui.notifications.warn('Мастера нет в сети: предмет выдан, но в таблице не заблокирован.');
  game.socket.emit(CHANNEL, p);   // остальным клиентам
  onMessage(p);                   // себе: emit отправителю не возвращается
}

// Снять блокировку со всех предметов в таблицах лута (мастер). Таблицы лута - те, что создал макрос А.
async function reset() {
  if (!game.user.isGM) return ui.notifications.warn('Сбрасывает лут мастер.');
  let n = 0;
  for (const t of game.tables) {
    if (!t.getFlag('world', 'arenaLoot')) continue;
    const upd = t.results.filter((r) => r.drawn).map((r) => ({ _id: r.id, drawn: false }));
    if (upd.length) { await t.updateEmbeddedDocuments('TableResult', upd); n += upd.length; }
  }
  ui.notifications.info(`Лут сброшен: разблокировано предметов - ${n}.`);
  return n;
}

Hooks.once('init', () => {
  game.settings.register(MID, 'show', {
    name: 'Кто видит карточку лута',
    hint: 'Мастер видит её всегда.',
    scope: 'world', config: true, type: String, default: 'gm',
    choices: { gm: 'Только мастер', owner: 'Мастер и игрок, который получил предмет', all: 'Все' },
  });
  game.settings.register(MID, 'seconds', {
    name: 'Сколько секунд висит карточка',
    hint: 'Закрыть раньше - щелчок по карточке.',
    scope: 'world', config: true, type: Number, default: 8,
  });
});

// Старый макрос «Рандом лут» про модуль не знает, но шепчет мастеру служебное сообщение «[Loot] Рандом выдан».
// По нему и показываем карточку - макрос в мире менять не нужно.
function onChat(msg) {
  const html = msg.content ?? '';
  if (!html.includes('[Loot] Рандом выдан')) return;
  const actorUuid = html.match(/Актёр:[^(<]*\((Actor\.[A-Za-z0-9.]+)\)/)?.[1];
  const itemName = html.match(/Предмет:\s*<b>([\s\S]*?)<\/b>/)?.[1]?.trim();
  if (!actorUuid || !itemName) return;
  const el = document.createElement('textarea'); el.innerHTML = itemName;
  const name = el.value;
  const actor = fromUuidSync(actorUuid);
  const item = actor?.items?.filter((i) => i.name === name).pop();
  const p = {
    type: 'taken', userId: msg.author?.id ?? null,
    actorUuid, actorName: actor?.name ?? '', actorImg: actor?.img ?? '',
    itemName: name, itemImg: item?.img ?? '', rarity: item?.system?.rarity || '',
    category: html.match(/Категория:\s*([^<]+)/)?.[1]?.trim() ?? '',
  };
  if (canSee(p)) show(p);
}

Hooks.once('ready', () => {
  Hooks.on('createChatMessage', onChat);
  game.socket.on(CHANNEL, onMessage);
  game.modules.get(MID).api = { taken, show, reset };
});
