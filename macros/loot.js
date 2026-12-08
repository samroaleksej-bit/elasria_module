(async () => {
  if (!game.user.isGM) return;
  const scene = canvas.scene;
  if (!scene?.getFlag("world","arenaVojna")) return ui.notifications.warn("Открой арену «Война».");
  const dialog = foundry.applications.api.DialogV2;
  const [token, other] = canvas.tokens.controlled;
  const category = await dialog.prompt({
    window: { title: "Война — Рандом лут" },
    content: '<p>Для выдачи выдели одного бойца. Каждый результат выпадает один раз за матч.</p><label>Действие <select name="category"><option value="">Выбери категорию</option><option>Оружие</option><option>Защита</option><option>Расходники</option><option value="reset">Сбросить таблицы «Войны»</option></select></label>',
    ok: { label: "Выполнить", callback: (_event,button) => button.form.elements.category.value },
    rejectClose: false
  });
  if (!category || canvas.scene?.id !== scene.id) return;
  if (category === "reset") {
    if (await dialog.confirm({
      window: { title: "Сбросить лут «Войны»?" },
      content: "<p>Выданные позиции снова смогут выпасть. Содержимое инвентарей сохраняется.</p>",
      rejectClose: false
    })) await ArenaVojna.resetLoot();
    return;
  }
  if (!token?.actor || other) return ui.notifications.warn("Выдели ровно одного бойца.");
  await ArenaVojna.grant(token.actor, token.document.actorId, category);
})();
