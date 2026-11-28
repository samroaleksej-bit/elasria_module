// ЭНКАУНТЕР «Софит» (постоянный). Каждый третий раунд чат наводит прожектор на одного бойца - выдели его токен и запусти.
// Даёт на 3 раунда: +2 к броскам атаки, +2 к проверкам и спасброскам Харизмы; первая атака по нему с преимуществом (спадает сама после атаки, нужен DAE + midi-qol).
// «Нельзя прятаться и становиться невидимым» макрос не блокирует - это правило на словах. С прошлого бойца софит снимается сам.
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
  const T = canvas.tokens.controlled; if (T.length !== 1) return ui.notifications.warn('Выдели один токен - того, на кого чат навёл софит.');
  for (const t of canvas.tokens.placeables) { const a = t.actor; if (!a || t === T[0]) continue;                     // софит один на арену
    const old = a.effects.filter(e => ['sofit', 'sofit-adv'].includes(e.getFlag('world', 'arenaEnc'))).map(e => e.id);
    if (old.length) await a.deleteEmbeddedDocuments('ActiveEffect', old); }
  await give(T, 'sofit', { name: 'Софит: в тренде', img: 'icons/svg/sun.svg', duration: dur(3),
    changes: [C('system.bonuses.mwak.attack', '+2'), C('system.bonuses.rwak.attack', '+2'), C('system.bonuses.msak.attack', '+2'), C('system.bonuses.rsak.attack', '+2'),
              C('system.abilities.cha.bonuses.check', '+2'), C('system.abilities.cha.bonuses.save', '+2')] });
  await give(T, 'sofit-adv', { name: 'Софит: первая атака по нему с преимуществом', img: 'icons/svg/target.svg', duration: dur(3),
    changes: [C('flags.midi-qol.grants.advantage.attack.all', 1, 0)], flags: { world: { arenaEnc: 'sofit-adv' }, dae: { specialDuration: ['isAttacked'] } } });
  await say(card('Софит', 'Постоянный', [`Прожектор на <b>${T[0].name}</b>. В тренде: <b>+2 к атакам</b> и <b>Харизме</b>.`,
    'Но: нельзя прятаться и становиться невидимым, первая атака по нему с преимуществом.'], 'Улыбнись, тебя видят все. И все хотят тебя ударить.'));
  splash('Софит · ' + T[0].name, 'Постоянный энкаунтер', 'В ТРЕНДЕ', 'crit');
})();
