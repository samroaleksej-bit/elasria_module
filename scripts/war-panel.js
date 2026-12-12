const MODULE_ID = "arena-vojna";

export const PANEL_SECTIONS = Object.freeze([
  {
    title: "Арена и укрытия",
    buttons: [
      { id: "zone", label: "Зона / Потолок", hint: "сузить край и потолок", color: "#ff5a3c" },
      { id: "rotate-shields", label: "Повернуть щиты (+45°)", hint: "сдвиг по кольцу", color: "#f5a623" },
      { id: "height", label: "Высота токенов", hint: "выставить по поверхности", color: "#56d39a" },
      { id: "music", label: "Музыка", hint: "выбрать плейлист", color: "#8fb3ff" }
    ]
  },
  {
    title: "Энкаунтеры",
    buttons: [
      { id: "banner", label: "Знамя (+15 фт)", hint: "выставить в центре", color: "#d4af37" },
      { id: "claim", label: "Захватить знамя", hint: "выделенный +8 тХП", color: "#e6c367" },
      { id: "mines", label: "Мины (по полю)", hint: "5 точек на земле", color: "#fb8c42" },
      { id: "detonate", label: "Сработала мина", hint: "подорвать под токеном", color: "#ff7043" },
      { id: "shell", label: "Обстрел (предупр.)", hint: "подсветить полосу", color: "#e05347" },
      { id: "resolve", label: "Разрешить обстрел", hint: "проверить попадания", color: "#ff7961" },
      { id: "oath", label: "Присяга", hint: "объявить +1к6 по цели", color: "#9c7af2" },
      { id: "swear", label: "Закрепить соперника", hint: "выделенный → цель", color: "#b397ff" },
      { id: "fulfill", label: "Подтвердить присягу", hint: "первое попадание +1к6", color: "#cbb7ff" },
      { id: "close-oath", label: "Завершить присягу", hint: "закрыть без трекера", color: "#8e7cc3" },
      { id: "battle", label: "Сражение (строи)", hint: "показать два строя", color: "#5ea4e8" },
      { id: "clash", label: "Разрешить сражение", hint: "урон и сдвиг строёв", color: "#82c4ff" }
    ]
  },
  {
    title: "Сброс",
    buttons: [
      { id: "reset", label: "Сбросить события", hint: "обнулить все 5 энкаунтеров", color: "#9aa4b8" }
    ]
  }
]);

let panelInstance = null;

function readLiveStatus() {
  const scene = canvas?.scene;
  if (!scene?.getFlag("world", "arenaVojna")) {
    return "Открой сцену «Арена: Война»";
  }
  const zona = Number(scene.getFlag("world", "arenaZona") ?? 0);
  const shieldDeg = Number(scene.getFlag(MODULE_ID, "shieldStep") ?? 0) * 45;
  const ev = scene.getFlag("world", "arenaVojnaEvents") ?? {};
  const minesLeft = Array.isArray(ev.mines) ? ev.mines.length : "—";
  return `Зона: раунд ${zona} • Щиты: ${shieldDeg}° • Мин активно: ${minesLeft}`;
}

function getPanelClass() {
  const ApplicationV2 = foundry?.applications?.api?.ApplicationV2;
  if (!ApplicationV2) return null;

  return class ArenaVojnaPanel extends ApplicationV2 {
    static DEFAULT_OPTIONS = foundry.utils.mergeObject(super.DEFAULT_OPTIONS, {
      id: "arena-vojna-gm-panel",
      tag: "div",
      classes: ["arena-vojna-gm-panel"],
      window: {
        title: "Война — Пульт мастера",
        icon: "fa-solid fa-sliders",
        minimizable: true,
        resizable: true
      },
      position: {
        width: 440,
        height: "auto"
      }
    });

    constructor(onAction, options = {}) {
      super(options);
      this.onAction = onAction;
    }

    async _renderHTML() {
      const root = document.createElement("div");
      root.style.cssText = "display:flex;flex-direction:column;gap:10px;padding:10px;";

      const status = document.createElement("div");
      status.textContent = readLiveStatus();
      status.style.cssText =
        "font-size:12px;font-weight:600;padding:6px 8px;border-radius:6px;" +
        "background:rgba(0,0,0,0.22);border:1px solid rgba(255,255,255,0.14);";
      root.appendChild(status);

      const autoWrap = document.createElement("label");
      autoWrap.style.cssText =
        "display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;user-select:none;";
      const autoBox = document.createElement("input");
      autoBox.type = "checkbox";
      const scene = canvas?.scene;
      autoBox.checked = scene ? scene.getFlag(MODULE_ID, "autoRotateOnZone") !== false : true;
      autoBox.addEventListener("change", async () => {
        if (canvas?.scene?.getFlag("world", "arenaVojna")) {
          await canvas.scene.setFlag(MODULE_ID, "autoRotateOnZone", autoBox.checked);
        }
      });
      const autoLabel = document.createElement("span");
      autoLabel.textContent = "Автоповорот щитов (+45°) при сужении зоны";
      autoWrap.append(autoBox, autoLabel);
      root.appendChild(autoWrap);

      for (const section of PANEL_SECTIONS) {
        const block = document.createElement("div");
        block.style.cssText = "display:flex;flex-direction:column;gap:5px;";

        const heading = document.createElement("div");
        heading.textContent = section.title;
        heading.style.cssText =
          "font-size:11px;text-transform:uppercase;letter-spacing:0.06em;opacity:0.75;font-weight:700;";
        block.appendChild(heading);

        const grid = document.createElement("div");
        grid.style.cssText = "display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;";

        for (const btn of section.buttons) {
          const el = document.createElement("button");
          el.type = "button";
          el.style.cssText =
            `display:flex;flex-direction:column;align-items:flex-start;gap:1px;padding:6px 8px;` +
            `border-left:4px solid ${btn.color};text-align:left;cursor:pointer;line-height:1.2;`;

          const title = document.createElement("span");
          title.textContent = btn.label;
          title.style.cssText = "font-weight:700;font-size:12px;";

          const hint = document.createElement("span");
          hint.textContent = btn.hint;
          hint.style.cssText = "font-size:11px;opacity:0.75;";

          el.append(title, hint);
          el.addEventListener("click", async (event) => {
            event.preventDefault();
            await this.onAction(btn.id);
            if (this.rendered) this.render();
          });
          grid.appendChild(el);
        }

        block.appendChild(grid);
        root.appendChild(block);
      }

      return root;
    }

    _replaceHTML(result, content) {
      content.replaceChildren(result);
    }
  };
}

/**
 * Open or focus the standalone GM-only floating control panel window.
 * @param {(actionId: string) => Promise<void>} onAction
 */
export async function openControlPanel(onAction) {
  if (!game.user?.isGM) return;

  if (!panelInstance) {
    const PanelClass = getPanelClass();
    if (!PanelClass) {
      return ui.notifications.warn("ApplicationV2 недоступен в этой версии Foundry.");
    }
    panelInstance = new PanelClass(onAction);
  } else {
    panelInstance.onAction = onAction;
  }

  return panelInstance.render({ force: true });
}

/**
 * Refresh the GM control panel status bar if currently open.
 */
export function refreshControlPanel() {
  if (panelInstance?.rendered) {
    panelInstance.render();
  }
}
