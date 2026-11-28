// МАКРОС В. «Рандом лут» - назови макрос именно так, чтобы макрос Б его нашёл (тип «Скрипт»).
// Игрок выделяет токен своего персонажа, запускает макрос, за 30 секунд выбирает категорию и получает случайный предмет.
// Блок ACTOR_TABLES ниже руками править не нужно: новых персонажей в него вписывает макрос Б.
(async () => {

// === CONFIG ===
const ACTOR_TABLES = {
  "Actor.hLYz5h6TRvZ4WRr2": {
    name: "Ажган",
    tables: {
      "⚔️ Оружие":     "RollTable.lchME6KzzqPoZkxs",
      "🛡️ Защита":     "RollTable.bSrq0rFAZR77dUCh",
      "🧪 Расходники": "RollTable.nsO4Y7xOSxGLyaSu"
    }
  },
  "Actor.OqrgIoOtL4q31FoI": {
    name: "Блейз",
    tables: {
      "⚔️ Оружие":     "RollTable.Q6B6WJIAHzyutjpV",
      "🛡️ Защита":     "RollTable.lGA8189676guzgGa",
      "🧪 Расходники": "RollTable.vyfQUIVfQwayK76P"
    }
  },
  "Actor.D4avyMr2vvherD0K": {
    name: "Уайтон",
    tables: {
      "⚔️ Оружие":     "RollTable.kooc3fm50UrFIjOW",
      "🛡️ Защита":     "RollTable.HNok8IRV3Nng2fIp",
      "🧪 Расходники": "RollTable.AzOTwNUNyZDYhMUV"
    }
  },
  "Actor.We4HpRpz17xw5MiM": {
    name: "Мавей",
    tables: {
      "⚔️ Оружие":     "RollTable.iLgbdkt26RbZT407",
      "🛡️ Защита":     "RollTable.5MXat2VqwSXfZMQV",
      "🧪 Расходники": "RollTable.mIMq9OVPuaz3Rbjg"
    }
  },
  "Actor.gUYbHVskIiuJcGXd": {
    name: "Аю",
    tables: {
      "⚔️ Оружие":     "RollTable.kooc3fm50UrFIjOW",
      "🛡️ Защита":     "RollTable.fdRPBKYl7WoodLvE",
      "🧪 Расходники": "RollTable.aGNoWkWziTqaj2oA"
    }
  }
};

const REMOVE_ITEM_FROM_TABLE = true;
const TIMER_SECONDS = 30;

// === Helpers ===
function roll_getActor() {
  return canvas.tokens?.controlled?.[0]?.actor ?? null;
}

function roll_getOwnerIds(a) {
  return game.users
    .filter(u => u.active && a?.testUserPermission?.(u, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER))
    .map(u => u.id);
}

function roll_getGmIds() {
  return game.users
    .filter(u => u.active && (
      u.role === CONST.USER_ROLES.ASSISTANT ||
      u.role === CONST.USER_ROLES.GAMEMASTER
    ))
    .map(u => u.id);
}

async function roll_whisper(toUserIds, html) {
  if (!toUserIds?.length) return;
  return ChatMessage.create({ content: html, whisper: toUserIds });
}

async function roll_resolveItem(result) {
  try {
    if (result.documentUuid) {
      const doc = await fromUuid(result.documentUuid);
      if (doc) return doc;
    }
    if (result.type === 2 && result.documentCollection && result.documentId) {
      const pack = game.packs.get(result.documentCollection);
      if (pack) {
        const doc = await pack.getDocument(result.documentId);
        if (doc) return doc;
      }
    }
    if (result.type === 1 && result.documentCollection && result.documentId) {
      const col = game.collections.get(result.documentCollection);
      if (col) {
        const doc = col.get(result.documentId);
        if (doc) return doc;
      }
    }
    if (result.text) {
      for (const pack of game.packs) {
        if (pack.documentName !== "Item") continue;
        const index = await pack.getIndex();
        const entry = index.find(e => e.name === result.text);
        if (entry) {
          const doc = await pack.getDocument(entry._id);
          if (doc) return doc;
        }
      }
    }
  } catch(e) {
    console.warn("Roll loot | не удалось загрузить результат:", result, e);
  }
  return null;
}

async function roll_drawRandom(table) {
  if (!table?.results?.size) {
    return { ok: false, error: `Таблица "${table.name}" пуста.` };
  }
  const results = [...table.results];
  const randomResult = results[Math.floor(Math.random() * results.length)];
  const itemDoc = await roll_resolveItem(randomResult);
  if (!itemDoc) {
    return { ok: false, error: `Не удалось загрузить "${randomResult.text}". Проверь F12.` };
  }
  return { ok: true, result: randomResult, itemDoc };
}

async function roll_giveAndNotify(a, table, result, itemDoc, category) {
  await a.createEmbeddedDocuments("Item", [itemDoc.toObject()]);

  if (REMOVE_ITEM_FROM_TABLE) {
    await table.deleteEmbeddedDocuments("TableResult", [result.id]);
  }

  await roll_whisper(roll_getOwnerIds(a), `
    <div style="font-size:15px; line-height:1.6;">
      <p>🎲 <b>Лут получен</b></p>
      <p><b>Персонаж:</b> ${a.name}</p>
      <p><b>Категория:</b> ${category}</p>
      <p><b>Выпало:</b> <span style="font-size:18px; color:#f0d080;"><b>${itemDoc.name}</b></span></p>
    </div>
  `);

  await roll_whisper(roll_getGmIds(), `
    <div style="font-size:12px; line-height:1.4;">
      <p><b>[Loot] Рандом выдан</b></p>
      <p>Актёр: ${a.name} (${a.uuid})</p>
      <p>Таблица: ${table.name} (${table.uuid})</p>
      <p>Категория: ${category}</p>
      <p>Предмет: <b>${itemDoc.name}</b></p>
    </div>
  `);

  ui.notifications.info(`🎲 ${a.name} получил: ${itemDoc.name}`);
}

function roll_getTimerColor(remaining) {
  if (remaining > 20) return "#4caf50";
  if (remaining > 10) return "#ff9800";
  return "#f44336";
}

function roll_showCategoryPicker(a, config) {
  const keys = Object.keys(config.tables);

  const categoryStyle = {
    "⚔️ Оружие":     { color: "#e74c3c", bg: "#2a1010", border: "#e74c3c66" },
    "🛡️ Защита":     { color: "#3498db", bg: "#10102a", border: "#3498db66" },
    "🧪 Расходники": { color: "#2ecc71", bg: "#102a10", border: "#2ecc7166" }
  };

  const categoryButtons = keys.map(label => {
    const style = categoryStyle[label] ?? { color: "#c9a84c", bg: "#1a1a10", border: "#c9a84c66" };
    return `
      <button class="roll-cat-btn" data-category="${label}" style="
        display:flex; align-items:center; justify-content:center; gap:10px;
        width:100%; padding:14px 16px; margin-bottom:8px;
        background:${style.bg}; border:2px solid ${style.border};
        border-radius:10px; cursor:pointer; color:${style.color};
        font-size:16px; font-weight:bold; letter-spacing:0.5px;
      "
      onmouseover="this.style.borderColor='${style.color}';"
      onmouseout="this.style.borderColor='${style.border}';"
      >
        ${label}
      </button>
    `;
  }).join("");

  const content = `
    <div style="padding:6px;">
      <div style="
        display:flex; align-items:center; gap:10px;
        background:#0d0d1a; border:1px solid #333;
        border-radius:8px; padding:8px 14px; margin-bottom:16px;
      ">
        <span style="font-size:13px; color:#888;">⏱️ Осталось:</span>
        <span id="roll-timer-text" style="
          font-size:24px; font-weight:bold;
          color:#4caf50; min-width:40px; text-align:center;
        ">${TIMER_SECONDS}</span>
        <div style="flex:1; background:#1a1a1a; border-radius:4px; height:10px; overflow:hidden;">
          <div id="roll-timer-bar" style="
            height:100%; width:100%;
            background:#4caf50;
            transition: width 0.9s linear, background 0.9s linear;
          "></div>
        </div>
      </div>

      <p style="text-align:center; font-size:13px; color:#888; margin-bottom:12px;">
        Выбери категорию — <b style="color:#c9a84c;">${a.name}</b>
      </p>

      <div id="roll-category-buttons">
        ${categoryButtons}
      </div>
    </div>
  `;

  let timerInterval = null;
  let expired = false;
  let picked = false;

  const rollDialog = new Dialog({
    title: `🎲 Рандом лут — ${a.name}`,
    content,
    buttons: {
      cancel: {
        icon: '<i class="fas fa-times"></i>',
        label: "Отмена",
        callback: () => {
          if (timerInterval) clearInterval(timerInterval);
        }
      }
    },
    default: "cancel",
    render: (html) => {
      setTimeout(() => {
        let remaining = TIMER_SECONDS;

        const updateTimer = () => {
          const textEl = html.find("#roll-timer-text");
          const barEl  = html.find("#roll-timer-bar");
          if (!textEl.length) return;

          const color = roll_getTimerColor(remaining);
          const pct   = (remaining / TIMER_SECONDS) * 100;

          textEl.text(remaining);
          textEl.css("color", color);
          barEl.css("width", pct + "%");
          barEl.css("background", color);
        };

        updateTimer();

        timerInterval = setInterval(() => {
          remaining--;
          updateTimer();
          if (remaining <= 0) {
            clearInterval(timerInterval);
            if (!picked) {
              expired = true;
              ui.notifications.warn(`⏱️ ${a.name}: время вышло!`);
              rollDialog.close();
            }
          }
        }, 1000);

        html.find(".roll-cat-btn").click(async function() {
          if (expired || picked) return;
          picked = true;
          if (timerInterval) clearInterval(timerInterval);

          const category = this.dataset.category;

          html.find(".roll-cat-btn").prop("disabled", true).css("opacity", "0.4");
          this.style.opacity = "1";
          this.style.borderColor = "#c9a84c";
          this.innerHTML += ` <span style="color:#c9a84c;">✓</span>`;

          const tableUuid = config.tables[category];
          const table = await fromUuid(tableUuid);
          if (!table) {
            ui.notifications.error(`Таблица не найдена: ${tableUuid}`);
            rollDialog.close();
            return;
          }

          const btnArea = html.find("#roll-category-buttons");
          btnArea.html(`
            <div style="text-align:center; padding:20px; font-size:15px; color:#c9a84c;">
              <div style="font-size:32px; margin-bottom:8px;">🎲</div>
              <div>Бросаем кубик...</div>
            </div>
          `);

          const outcome = await roll_drawRandom(table);

          if (!outcome.ok) {
            ui.notifications.warn(outcome.error);
            rollDialog.close();
            return;
          }

          const img = outcome.itemDoc.img ?? "icons/svg/item-bag.svg";
          btnArea.html(`
            <div style="text-align:center; padding:10px 0;">
              <img src="${img}"
                style="width:72px; height:72px; border-radius:10px;
                       border:2px solid #c9a84c; margin-bottom:12px;
                       display:block; margin-left:auto; margin-right:auto;"
                onerror="this.src='icons/svg/item-bag.svg'"/>
              <div style="font-size:19px; font-weight:bold; color:#000000; margin-bottom:6px;">
                ${outcome.itemDoc.name}
              </div>
              <div style="font-size:12px; color:#888; margin-bottom:16px;">
                ${category}
              </div>
              <button id="roll-confirm-btn" style="
                padding:10px 28px; background:#1a2a1a;
                border:2px solid #2ecc71; border-radius:8px;
                color:#2ecc71; font-size:15px; font-weight:bold;
                cursor:pointer; margin-right:8px;
              ">✅ Забрать</button>
              <button id="roll-decline-btn" style="
                padding:10px 28px; background:#2a1010;
                border:2px solid #e74c3c; border-radius:8px;
                color:#e74c3c; font-size:15px; font-weight:bold;
                cursor:pointer;
              ">❌ Отказаться</button>
            </div>
          `);

          html.find("#roll-confirm-btn").click(async () => {
            await roll_giveAndNotify(a, table, outcome.result, outcome.itemDoc, category);
            rollDialog.close();
          });

          html.find("#roll-decline-btn").click(() => {
            ui.notifications.info(`${a.name} отказался от предмета.`);
            rollDialog.close();
          });
        });

      }, 100);
    },
    close: () => {
      if (timerInterval) clearInterval(timerInterval);
    }
  }, { width: 380, resizable: false });

  rollDialog.render(true);
}

// === MAIN ===
const rollActor = roll_getActor();

if (!rollActor) {
  ui.notifications.warn("Выдели токен своего персонажа, потом запускай макрос.");
} else {
  const rollConfig = ACTOR_TABLES[rollActor.uuid];
  if (!rollConfig) {
    ui.notifications.warn(`Для "${rollActor.name}" таблицы не настроены.`);
  } else {
    roll_showCategoryPicker(rollActor, rollConfig);
  }
}

})();
