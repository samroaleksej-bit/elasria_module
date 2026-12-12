const cards = {
  "banner": {
    "title": "Знамя",
    "sub": "Центральный бруствер · +15 фт",
    "verdict": "Первый захват: 8 временных хитов",
    "tone": "crit"
  },
  "mines": {
    "title": "Мины",
    "sub": "Скрыты у мостов · срабатывают в конце хода на земле",
    "verdict": "Ловкость СЛ 13 · 2к6 огнём",
    "tone": "fumble"
  },
  "shell": {
    "title": "Обстрел",
    "sub": "Край зоны · удар в начале следующего раунда",
    "verdict": "Ловкость СЛ 13 · 3к6 дробящего",
    "tone": "fumble"
  },
  "oath": {
    "title": "Присяга",
    "sub": "Назови соперника · до конца следующего раунда",
    "verdict": "Первое попадание по нему: +1к6",
    "tone": "magic"
  },
  "battle": {
    "title": "Сражение",
    "sub": "Два строя · столкновение в начале следующего раунда",
    "verdict": "Сила СЛ 14 · 2к6 рубящего и сдвиг",
    "tone": "steel"
  }
};

export function computeShellBounds(edge, arenaCells = 24) {
  const safeSize = arenaCells - 2 * edge;
  if (safeSize <= 0) return null;
  const y2 = arenaCells - edge;
  const y1 = Math.max(edge, y2 - 2);
  const center = arenaCells / 2;
  const x1 = Math.max(edge, center - 5);
  const x2 = Math.min(arenaCells - edge, center + 5);
  return [x1, y1, x2, y2];
}

export async function runEncounter(op) {
  if (!game.user.isGM) return;
  const scene = canvas.scene;
  const warn = message => ui.notifications.warn(message);
  if (!scene?.getFlag("world", "arenaVojna")) return warn("Открой сцену «Арена: Война».");
  const dialog = foundry.applications.api.DialogV2;
  const stateKey = "arenaVojnaEvents";
  const markerKey = "arenaVojnaEventMarker";
  const insetByRound = [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const banner = [12, 12];
  const mineCells = [[12, 8], [8, 12], [15, 11], [11, 15], [14, 8]];
  const fallbackSouth = [8, 19, 16, 21];
  const lines = [
    { id: "north", name: "Северный строй", bounds: [2,8,12,10], push: "на восток", color: "#dc8261" },
    { id: "south", name: "Южный строй", bounds: [12,14,22,16], push: "на запад", color: "#81acd8" }
  ];
  const cleanState = () => ({ banner: "idle", mines: null, shell: null, oath: null, battle: null });
  const getState = () => ({ ...cleanState(), ...scene.getFlag("world", stateKey) });
  if (op === "reset" && !await dialog.confirm({
    window: { title: "Сбросить энкаунтеры?" },
    content: "<p>Все пять энкаунтеров станут доступны заново.</p>",
    rejectClose: false
  })) return;
  if (canvas.scene?.id !== scene.id) return warn("Сцена изменилась. Запусти макрос на нужной сцене.");

  const lock = `arena-vojna-events:${scene.id}`;
  const locks = globalThis.arenaVojnaEventLocks ??= new Set();
  if (locks.has(lock)) return warn("Дождись завершения предыдущего действия.");
  locks.add(lock);
  try {
    const old = getState();
    const state = structuredClone(old);
    const stage = Number(scene.getFlag("world", "arenaZona") ?? 0);
    const edge = insetByRound[stage] ?? 0;
    const onField = (x, y) => x >= edge && y >= edge && x < 24-edge && y < 24-edge;
    const combat = game.combat;
    const round = combat?.scene?.id === scene.id ? Number(combat.round) : 0;
    const { sceneX, sceneY } = canvas.dimensions;
    const grid = canvas.grid.size;
    const cell = token => [
      Math.floor((token.center.x - sceneX) / grid),
      Math.floor((token.center.y - sceneY) / grid)
    ];
    const occupied = (token, x, y) => {
      const [cx, cy] = cell(token);
      return x === cx && y === cy;
    };
    const elevation = token => Number(token.document.elevation ?? 0);
    const tokenName = token => String(token.name).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
    const inside = ([x1,y1,x2,y2],x,y) => x>=x1 && y>=y1 && x<x2 && y<y2;
    const clip = ([x1,y1,x2,y2]) => {
      const box = [Math.max(edge,x1), Math.max(edge,y1), Math.min(24-edge,x2), Math.min(24-edge,y2)];
      return box[2]>box[0] && box[3]>box[1] ? box : null;
    };
    const inOath = oath => oath && !oath.spent && (oath.combatId == null ||
      (combat?.id === oath.combatId && round >= oath.round && round <= oath.round + 1));
    const opponent = fighter => {
      const [target, other] = game.user.targets;
      return target?.actor && !other && target.document.id !== fighter.document.id &&
        !target.document.hidden && onField(...cell(target)) ? target : null;
    };
    const selected = () => {
      const tokens = canvas.tokens.controlled;
      return tokens.length === 1 && tokens[0].actor ? tokens[0] : null;
    };

    let message;
    switch (op) {
      case "banner":
        if (state.banner !== "idle") return warn("Знамя уже запускалось в этом матче.");
        if (!onField(...banner)) return warn("Знамя уже за границей безопасной зоны.");
        state.banner = "active";
        message = "<b>Знамя.</b> Боец в 5 футах на высоте +15 может потратить действие и получить 8 временных хитов. Знамя забирает только первый.";
        break;
      case "claim": {
        if (state.banner !== "active" || !onField(...banner)) return warn("Знамя недоступно.");
        const token = selected();
        if (!token) return warn("Выдели одного бойца.");
        const [x,y] = cell(token);
        const distance = Math.max(Math.abs(x-banner[0]), Math.abs(y-banner[1]));
        if (distance > 1 || elevation(token) !== 15 || !onField(x,y)) return warn("Боец должен быть на высоте +15 в пределах 5 футов от знамени и в безопасной зоне.");
        state.banner = "taken";
        message = `<b>Знамя захвачено.</b> ${tokenName(token)} получает 8 временных хитов. Ведущий выдаёт их вручную.`;
        break;
      }
      case "mines":
        if (state.mines !== null) return warn("Мины уже запускались в этом матче.");
        state.mines = mineCells.filter(([x,y]) => onField(x,y));
        if (!state.mines.length) return warn("Все клетки минного поля уже за границей зоны.");
        message = `<b>Мины.</b> В кольце у мостов скрытно заложены мины (видны только ведущему): ${state.mines.length}. Если боец закончит ход на одной из них на высоте 0 или его туда столкнёт, клетка сработает один раз. Спасбросок Ловкости СЛ 13, 2к6 урона огнём, при успехе половина.`;
        break;
      case "detonate": {
        const token = selected();
        if (!token) return warn("Выдели одного бойца, который закончил ход на мине.");
        const mines = state.mines ?? [];
        const i = mines.findIndex(([x,y]) => onField(x,y) && occupied(token,x,y));
        if (i < 0 || elevation(token) !== 0) return warn("Под бойцом нет активной мины на высоте 0.");
        mines.splice(i,1);
        state.mines = mines;
        message = `<b>Мина сработала.</b> ${tokenName(token)}: Ловкость СЛ 13, 2к6 урона огнём, при успехе половина.`;
        break;
      }
      case "shell": {
        if (state.shell !== null) return warn("Обстрел уже запускался в этом матче.");
        const bounds = computeShellBounds(edge, 24);
        if (!bounds) return warn("Безопасная зона уже закрылась.");
        state.shell = { spent: false, bounds };
        message = `<b>Обстрел.</b> Полоса у южного края зоны подсвечена. В начале следующего раунда нажми «Разрешить обстрел». Бойцы на любой высоте: Ловкость СЛ 13, 3к6 дробящего урона, при успехе половина.`;
        break;
      }
      case "resolve": {
        if (!state.shell || state.shell.spent) return warn("Ожидающего обстрела нет.");
        const box = clip(state.shell.bounds ?? fallbackSouth);
        const hit = box
          ? canvas.tokens.placeables.filter(token => {
              const [x,y] = cell(token);
              return token.actor && !token.document.hidden && onField(x,y) && inside(box,x,y);
            })
          : [];
        state.shell.spent = true;
        const names = hit.map(tokenName).join(", ");
        message = names
          ? `<b>Обстрел.</b> Под ударом: ${names}. Ловкость СЛ 13, 3к6 дробящего урона, при успехе половина.`
          : "<b>Обстрел.</b> В подсвеченной полосе никого не осталось.";
        break;
      }
      case "oath":
        if (state.oath) return warn("Присяга уже запускалась в этом матче.");
        state.oath = { combatId: round ? combat.id : null, round, pledges: {} };
        message = `<b>Присяга.</b> Каждый боец может назвать одного соперника. До конца следующего раунда первое попадание атакой по нему наносит дополнительно 1к6 урона типа атаки. Один раз на бойца.`;
        break;
      case "closeOath":
        if (!state.oath || state.oath.spent) return warn("Активной присяги нет.");
        state.oath.spent = true;
        message = "<b>Присяга завершена.</b>";
        break;
      case "swear":
      case "fulfill": {
        const oath = state.oath;
        if (!inOath(oath)) return warn("Присяга ещё не объявлена или уже закончилась.");
        const fighter = selected();
        if (!fighter || fighter.document.hidden || !onField(...cell(fighter))) {
          return warn("Выдели одного бойца в безопасной зоне.");
        }
        const target = opponent(fighter);
        if (!target) return warn("Отметь ровно одного другого бойца целью.");
        const id = fighter.document.id;
        const pledge = oath.pledges[id];
        if (op === "swear") {
          if (pledge) return warn("Этот боец уже назвал соперника.");
          oath.pledges[id] = { target: target.document.id, spent: false };
          message = `<b>Присяга.</b> ${tokenName(fighter)} называет соперником бойца ${tokenName(target)}.`;
        } else {
          if (!pledge || pledge.spent || pledge.target !== target.document.id) {
            return warn("Для этой цели нет неисполненной присяги бойца.");
          }
          pledge.spent = true;
          message = `<b>Присяга исполнена.</b> ${tokenName(fighter)} добавляет 1к6 урона типа атаки по бойцу ${tokenName(target)}. Ведущий применяет бонус вручную.`;
        }
        break;
      }
      case "battle":
        if (state.battle) return warn("Сражение уже запускалось в этом матче.");
        if (!lines.some(line => clip(line.bounds))) return warn("Оба строя уже за границей зоны.");
        state.battle = { spent: false };
        message = `<b>Сражение.</b> Два призрачных строя готовы пройти по отмеченным полосам. В начале следующего раунда нажми «Разрешить сражение». Выше +5 футов и ниже −5 футов строй не достанет.`;
        break;
      case "clash": {
        const battle = state.battle;
        if (!battle || battle.spent) return warn("Ожидающего сражения нет.");
        const entries = [];
        for (const line of lines) {
          const box = clip(line.bounds);
          if (!box) continue;
          const affected = canvas.tokens.placeables.filter(token => token.actor && !token.document.hidden &&
            elevation(token)>=-5 && elevation(token)<=5 && inside(box,...cell(token)));
          if (affected.length) entries.push(`${line.name}: ${affected.map(tokenName).join(", ")}. При провале сдвиг на 5 футов ${line.push}, если клетка доступна и в зоне.`);
        }
        battle.spent = true;
        message = entries.length
          ? `<b>Столкновение.</b> Сила СЛ 14, 2к6 рубящего урона, при успехе половина и без сдвига.<br>${entries.join("<br>")}`
          : "<b>Столкновение.</b> В полосах ни одного бойца в пределах высоты строя.";
        break;
      }
      case "reset":
        Object.assign(state, cleanState());
        message = "<b>Энкаунтеры «Войны» сброшены.</b>";
        break;
      default:
        return;
    }

    function drawing(key,x,y,w,h,color,text) {
      return {
        author: game.user.id, elevation: 0, sort: 0, rotation: 0, bezierFactor: 0, hidden: false,
        locked: true, interface: false, texture: null,
        x: sceneX+x*grid, y: sceneY+y*grid,
        shape: { type: "r", width: w*grid, height: h*grid, radius: null, points: [] },
        fillType: 1, fillColor: color, fillAlpha: .34, strokeColor: color, strokeWidth: 3, strokeAlpha: .95,
        fontFamily: "Signika", fontSize: Math.round(grid*.34), textColor: "#fff4dc", textAlpha: 1, text,
        flags: { world: { [markerKey]: key } }
      };
    }
    function markers(value) {
      const docs = [];
      if (value.banner === "active" && onField(...banner)) docs.push({ ...drawing("banner",...banner,1,1,"#c4a260","⚑"), elevation: 15 });
      for (const [x,y] of value.mines ?? []) {
        if (onField(x,y)) docs.push({ ...drawing(`mine:${x}:${y}`,x,y,1,1,"#fab048","✦"), hidden: true });
      }
      const addStrip = (key,bounds,color,label) => {
        const box = clip(bounds);
        if (!box) return;
        const [x1,y1,x2,y2] = box;
        docs.push(drawing(key,x1,y1,x2-x1,y2-y1,color,label));
      };
      if (value.shell && !value.shell.spent) addStrip("shell", value.shell.bounds ?? fallbackSouth, "#fb6556", "ОБСТРЕЛ");
      if (value.battle && !value.battle.spent) {
        for (const line of lines) addStrip("battle:"+line.id,line.bounds,line.color,line.name.toUpperCase());
      }
      return docs;
    }
    async function paint(value) {
      const existing = scene.drawings.filter(doc => doc.flags?.world?.[markerKey]);
      if (existing.length) await scene.deleteEmbeddedDocuments("Drawing", existing.map(doc => doc.id));
      const docs = markers(value);
      if (docs.length) await scene.createEmbeddedDocuments("Drawing", docs);
    }
    try {
      await paint(state);
      await scene.setFlag("world", stateKey, state);
    } catch (error) {
      await paint(old);
      throw error;
    }
    const card = cards[op];
    if (card) {
      try {
        if (typeof globalThis.ActionSplash?.show === "function") {
          await globalThis.ActionSplash.show({
            actor: { name: "Бехолдер", img: "icons/svg/eye.svg" },
            ...card, duration: 8
          });
        } else {
          ui.notifications.info(`${card.title} · ${card.sub} · ${card.verdict}`);
        }
      } catch (error) {
        console.warn("Война: не удалось показать кадр", error);
        ui.notifications.info(`${card.title} · ${card.sub} · ${card.verdict}`);
      }
    }
    await ChatMessage.create({ speaker: { alias: "Бехолдер" }, content: `<p>${message}</p>` });
    try {
      if (["banner", "mines", "shell", "oath", "battle"].includes(op)) await globalThis.ArenaVojna?.play(op);
      if (op === "reset") await globalThis.ArenaVojna?.play(null);
    } catch (error) {
      console.warn("Война: музыка не переключилась", error);
      ui.notifications.warn("Энкаунтер применён. Музыку можно переключить отдельным макросом.");
    }
  } finally {
    locks.delete(lock);
  }
}
