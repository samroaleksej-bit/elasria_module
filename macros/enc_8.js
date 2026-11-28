// ЭНКАУНТЕР «Прямой эфир» (эпический, когда на арене трое или меньше).
// Первый запуск: гасит декорации (сцена темнеет) и объявляет финал. Каждый следующий запуск - новый раунд: к3 решает, чья рубрика включается снова.
// Вернуть свет: макрос «9_Снять_эффекты_энкаунтеров». Огонь по краю сцены - твой макрос зоны по раундам.
(async () => {
  const KARTINKA = '';                       // путь к картинке карточки на сервере, например 'worlds/arena-nri/enc/kran.webp'; пусто - кадр с текстом
  const BEHOLDER = 'icons/svg/eye.svg';      // портрет Бехолдера для кадра с текстом - впиши путь к своему
  if (!canvas.scene) return ui.notifications.warn('Сначала открой сцену арены.');
  const BEH = { alias: 'Бехолдер' };
  const say = (html) => ChatMessage.create({ speaker: BEH, content: html });
  const card = (title, kind, lines, quote) => `<div style="border:2px solid #7a4bb5;border-radius:8px;padding:8px 10px;background:#1c1426;color:#f1e6c8">
    <div style="font-size:17px;font-weight:bold;color:#ebd796">${title}</div><div style="font-size:11px;color:#b79be0;margin-bottom:6px">${kind} энкаунтер · Студия Бехолдера</div>
    ${lines.map(l => `<p style="margin:2px 0">${l}</p>`).join('')}${quote ? `<p style="margin:6px 0 0;font-style:italic;color:#c9b6ea">«${quote}»</p>` : ''}</div>`;
  // бойцы: выделенные токены, а если ничего не выделено - все участники текущего боя
  const fighters = () => { const sel = canvas.tokens.controlled; if (sel.length) return sel;
    return (game.combat?.combatants ?? []).map(c => c.token?.object).filter(Boolean); };
  const dur = (rounds) => ({ rounds, seconds: rounds * 6, startRound: game.combat?.round ?? null, startTurn: game.combat?.turn ?? null, startTime: game.time.worldTime });
  const C = (key, value, mode = 2) => ({ key, value: String(value), mode, priority: 20 });   // mode: 0 особый (midi), 2 прибавить, 5 заменить
  const give = async (tokens, key, data) => { let n = 0;
    for (const t of tokens) { const a = t.actor; if (!a) continue;
      const old = a.effects.filter(e => e.getFlag('world', 'arenaEnc') === key).map(e => e.id);
      if (old.length) await a.deleteEmbeddedDocuments('ActiveEffect', old);          // тот же эффект не копим, а обновляем
      await a.createEmbeddedDocuments('ActiveEffect', [foundry.utils.mergeObject({ origin: null, disabled: false, flags: { world: { arenaEnc: key } } }, data)]); n++; }
    return n; };
  const total = (res) => { const r = Array.isArray(res) ? res[0] : res; return r?.total ?? null; };
  // кадр на экране как у атак (модуль «Кадры боя»). С картинкой карточки - если вписан путь в KARTINKA и модуль версии 1.2.0+
  const splash = (title, sub, verdict, tone = 'magic') => { try { const AS = globalThis.ActionSplash; if (!AS) return;
    const text = { actor: { name: 'Бехолдер', img: BEHOLDER }, title, sub, verdict, tone, duration: 6 };
    AS.show(KARTINKA ? { ...text, banner: KARTINKA, duration: 8 } : text); } catch (e) { console.warn('Кадр не показан', e); } };
  const WHO = ['Kasoda', 'Макса', 'Бадрика'];
  const dark = canvas.scene.environment?.darknessLevel ?? 0;
  if (dark < 0.5) {
    await canvas.scene.update({ 'environment.darknessLevel': 0.7 }, { animateDarkness: 2000 });
    await canvas.scene.setFlag('world', 'arenaEfir', true);
    await say(card('Прямой эфир', 'Эпический', ['Все декорации гаснут, бой идёт только на <b>центральной сцене</b>.', 'Каждый раунд к3: снова включается рубрика Kasoda, Макса или Бадрика.',
      'Край сцены объят <b>огнём</b> и не прощает ошибок.'], ''));
  }
  const r = await new Roll('1d3').evaluate(); await r.toMessage({ speaker: BEH, flavor: 'Прямой эфир: чья рубрика в этом раунде' });
  await say(`<p><b>Прямой эфир:</b> в этом раунде снова включается рубрика <b style="color:#ff8a70">${WHO[r.total - 1]}</b>.</p>`);
  splash('Прямой эфир', 'Эпический энкаунтер', 'РУБРИКА ' + ['KASODA', 'МАКСА', 'БАДРИКА'][r.total - 1], 'crit');
})();
