const MODULE_ID = "arena-vojna";

export const PANEL_SECTIONS = Object.freeze([
  {
    title: "Арена и укрытия",
    buttons: [
      { id: "zone", label: "Зона / Потолок", hint: "сузить край (+10 фт)", color: "#ff5a3c" },
      { id: "rotate-shields", label: "Повернуть щиты (+45°)", hint: "сдвиг по кольцу", color: "#f5a623" },
      { id: "height", label: "Высота токенов", hint: "выставить по поверхности", color: "#56d39a" },
      { id: "music", label: "Музыка", hint: "выбрать плейлист", color: "#8fb3ff" }
    ]
  },
  {
    title: "Постоянные: Присяга и Залпы",
    buttons: [
      { id: "oath", label: "Присяга: выбрать", hint: "тайно Алые / Лазурные", color: "#9c7af2" },
      { id: "switch-oath", label: "Сменить присягу", hint: "1 раз за бой (токен)", color: "#b397ff" },
      { id: "volley-grid", label: "Залпы: сетка 20×20", hint: "номера для чата → выбор", color: "#e5483b" },
      { id: "resolve-volley", label: "Залпы: разрешить", hint: "Лов СЛ 14 · 3к6 колющ.", color: "#ff7961" }
    ]
  },
  {
    title: "Временные: Подкоп и Знамя",
    buttons: [
      { id: "undermine", label: "Подкоп (d2)", hint: "север или юг окоп", color: "#fb8c42" },
      { id: "undermine-resolve", label: "Подкоп: взорвать", hint: "Тел СЛ 14 · 3к8 + воронки", color: "#ff7043" },
      { id: "banner", label: "Знамя: поставить", hint: "центр +15 фт (+1к6)", color: "#d4af37" },
      { id: "claim", label: "Знамя: схватить", hint: "взять или отобрать", color: "#e6c367" },
      { id: "banner-tick", label: "Знамя: +1 раунд", hint: "2 раунда → 2к8 + лут", color: "#ffe082" }
    ]
  },
  {
    title: "Эпик и сброс",
    buttons: [
      { id: "battle", label: "Генеральное сражение", hint: "≤3 · раскрытие + 2 залпа", color: "#5ea4e8" },
      { id: "reveal-oaths", label: "Раскрыть присяги", hint: "показать всем в чат", color: "#cbb7ff" },
      { id: "reset", label: "Сбросить события", hint: "обнулить все энкаунтеры", color: "#9aa4b8" }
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
  const bannerTxt = ev.banner?.status === "held"
    ? `${ev.banner.holderName} (${ev.banner.streak}/2)`
    : ev.banner?.status === "active"
      ? "на центре"
      : "—";
  const epicTxt = ev.grandBattle ? " • ГЕН. СРАЖЕНИЕ" : "";
  return `Зона: раунд ${zona} • Щиты: ${shieldDeg}° • Знамя: ${bannerTxt}${epicTxt}`;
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
        width: 450,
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
