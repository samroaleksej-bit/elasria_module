// ЭНКАУНТЕР «Кран камеры» (постоянный), конец раунда. Кран едет к случайной декорации (к3).
// Перед запуском ВЫДЕЛИ токены тех, кто оказался под краном: каждому спасбросок Ловкости СЛ 13, при провале 2к8 дробящего и сбит с ног.
// Никого под краном нет - запускай без выделения, макрос только бросит к3. Кран и тех, кто на нём едет, двигаешь сам.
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
  const WHERE = ['библиотеке Kasoda', 'лесу Макса', 'таверне Бадрика'];
  const r = await new Roll('1d3').evaluate(); await r.toMessage({ speaker: BEH, flavor: 'Кран камеры: куда едет' });
  const out = [`Кран едет к <b>${WHERE[r.total - 1]}</b>. Кто на нём - едет с ним.`];
  for (const t of canvas.tokens.controlled) { const a = t.actor; if (!a) continue; let res;
    try { res = await a.rollSavingThrow({ ability: 'dex', target: 13 }, {}, { data: { speaker: ChatMessage.getSpeaker({ token: t.document }), flavor: 'Кран камеры: спасбросок Ловкости СЛ 13' } }); }
    catch (e) { console.error(e); out.push(`${t.name}: спасбросок не прошёл автоматически - брось вручную.`); continue; }
    const v = total(res); if (v === null) { out.push(`${t.name}: бросок отменён.`); continue; }
    if (v >= 13) { out.push(`${t.name}: успевает отскочить (${v}).`); continue; }
    const d = await new Roll('2d8').evaluate(); await d.toMessage({ speaker: BEH, flavor: `Кран камеры: урон по ${t.name}` });
    try { await a.applyDamage([{ value: d.total, type: 'bludgeoning' }]); } catch (e) { await a.applyDamage(d.total); }
    await a.toggleStatusEffect('prone', { active: true });
    out.push(`${t.name}: под колёсами (${v}) - <b>${d.total}</b> дробящего и <b>сбит с ног</b>.`); }
  await say(card('Кран камеры', 'Постоянный', out, 'Лучший ракурс - сверху. Худший - снизу.'));
  splash('Кран камеры', 'Постоянный энкаунтер', 'ЕДЕТ К ' + ['KASODA', 'МАКСУ', 'БАДРИКУ'][r.total - 1], 'steel');
})();
