(async () => {
  if (!game.user.isGM) return;
  const choice = await foundry.applications.api.DialogV2.prompt({
    window: { title: "Война — музыка" },
    content: '<label>Плейлист <select name="playlist"><option value="banner">Знамя</option><option value="mines">Мины</option><option value="shell">Обстрел</option><option value="oath">Присяга</option><option value="battle">Сражение</option><option value="stop">Остановить музыку «Войны»</option></select></label>',
    ok: { label: "Применить", callback: (_event,button) => button.form.elements.playlist.value },
    rejectClose: false
  });
  if (choice) await ArenaVojna.play(choice === "stop" ? null : choice);
})();
