// ГОРОД, «Пожар», КОНЕЦ раунда. Для каждого горящего дома: к6, на 6 огонь перекидывается на соседний дом. Дом, горящий второй раунд, рушится:
// всем внутри Ловкость СЛ 14 или 4к6 дробящего. Рухнувший дом, крыша, мебель и огонь прячутся, на месте дома показываются обломки, стены и двери перестают мешать.
(async () => {
  const KARTINKA = '';                       // путь к картинке карточки на сервере, например 'worlds/arena-nri/enc/strazha.webp'; пусто - кадр с текстом
  const BEHOLDER = 'icons/svg/eye.svg';      // портрет Бехолдера для кадра с текстом - впиши путь к своему
  if (!canvas.scene) return ui.notifications.warn('Сначала открой сцену арены.');
  const BEH = { alias: 'Бехолдер' };
  const say = (html) => ChatMessage.create({ speaker: BEH, content: html });
  const card = (title, kind, lines, quote) => `<div style="border:2px solid #7a4bb5;border-radius:8px;padding:8px 10px;background:#1c1426;color:#f1e6c8">
    <div style="font-size:17px;font-weight:bold;color:#ebd796">${title}</div><div style="font-size:11px;color:#b79be0;margin-bottom:6px">${kind} энкаунтер · Безымянный город</div>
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
  // ---- город: геометрия в клетках от левого верхнего угла карты
  const PLOSHAD_OPASNA = true;                 // центральная площадь с фонтаном считается частью любой улицы патруля; false - площадь безопасна
  const KRYSHA = 20;                           // высота крыш в футах: кто на этой высоте и выше - не в доме и не на улице
  const D = canvas.dimensions, g = canvas.grid.size, sc = canvas.scene;
  const cell = (t) => ({ x: (t.center.x - D.sceneX) / g, y: (t.center.y - D.sceneY) / g, e: Number(t.document.elevation ?? 0) });
  const HOUSES = { a: { name: 'Дом А', has: p => p.x < 6 && p.y < 6, near: ['b', 'g'] }, b: { name: 'Дом Б', has: p => p.x >= 16 && p.x < 22.5 && p.y < 5.5, near: ['a', 'v'] },
                   v: { name: 'Дом В', has: p => p.x >= 17.5 && p.y >= 19, near: ['b', 'g'] },
                   g: { name: 'Дом Г', has: p => p.x < 6 && p.y >= 18, near: ['a', 'v'] } };
  const houseOf = (t) => { const p = cell(t); if (p.e >= KRYSHA) return null; return Object.keys(HOUSES).find(k => HOUSES[k].has(p)) ?? null; };
  const mid = p => p.x >= 9 && p.x < 15 && p.y >= 9 && p.y < 15;
  const STREETS = [{ k: 'A', name: 'улица A (северная)', has: p => p.x >= 9 && p.x < 15 && p.y < 9 }, { k: 'B', name: 'улица B (восточная)', has: p => p.y >= 9 && p.y < 15 && p.x >= 15 },
                   { k: 'C', name: 'улица C (южная)', has: p => p.x >= 9 && p.x < 15 && p.y >= 15 }, { k: 'D', name: 'улица D (западная)', has: p => p.y >= 9 && p.y < 15 && p.x < 9 }];
  const ALLEYS = ['северо-западный', 'северо-восточный', 'юго-восточный', 'юго-западный'];
  const onStreet = (t, i) => { const p = cell(t); if (p.e >= KRYSHA || houseOf(t)) return false; return STREETS[i].has(p) || (PLOSHAD_OPASNA && mid(p)); };
  const tagged = (coll, tag) => coll.filter(d => (d.flags?.tagger?.tags ?? []).includes(tag));
  const spk = (t) => ChatMessage.getSpeaker({ token: t.document });
  const save = async (t, ability, dc, flavor) => { try { return total(await t.actor.rollSavingThrow({ ability, target: dc }, {}, { data: { speaker: spk(t), flavor } })); }
    catch (e) { console.error(e); ui.notifications.error(`${t.name}: спасбросок не прошёл автоматически - брось вручную.`); return null; } };
  const hurt = async (t, formula, type, flavor) => { const r = await new Roll(formula).evaluate(); await r.toMessage({ speaker: BEH, flavor });
    try { await t.actor.applyDamage([{ value: r.total, type }]); } catch (e) { await t.actor.applyDamage(r.total); } return r.total; };
  const flag = (k) => sc.getFlag('world', k);
  // огонь на доме: показывает или прячет костры и свет пожара (тайлы и свет с меткой ogon-<дом>)
  const ogon = async (k, on) => { const tl = tagged(sc.tiles, 'ogon-' + k), ls = tagged(sc.lights, 'ogon-' + k);
    if (tl.length) await sc.updateEmbeddedDocuments('Tile', tl.map(d => ({ _id: d.id, hidden: false, alpha: on ? 1 : 0 })));   // прячем прозрачностью: скрытый тайл ведущий видит полупрозрачным, и он попадает на стрим
    if (ls.length) await sc.updateEmbeddedDocuments('AmbientLight', ls.map(d => ({ _id: d.id, hidden: !on }))); };
  // музыка энкаунтера: включает свой плейлист города и глушит остальные городские. Плейлистов нет (не запускал макрос 0) - молча пропускает
  const music = async (slug) => { try { const all = game.playlists.filter(p => p.getFlag('world', 'arenaGorod'));
      for (const p of all) if (p.playing && p.getFlag('world', 'arenaGorod') !== slug) await p.stopAll();
      const pl = all.find(p => p.getFlag('world', 'arenaGorod') === slug); if (pl && !pl.playing) await pl.playAll(); } catch (e) { console.warn('Музыка не включилась', e); } };
  const fire = { ...(flag('arenaFire') ?? {}) }, gone = [...(flag('arenaRuins') ?? [])]; if (!Object.keys(fire).length) return ui.notifications.warn('Сейчас ничего не горит.');
  const out = [];
  for (const k of Object.keys(fire)) { const H = HOUSES[k]; fire[k] += 1;
    if (fire[k] >= 2) {                                                                     // дом рушится
      out.push(`<b style="color:#ff8a70">${H.name} рушится!</b>`);
      for (const t of canvas.tokens.placeables.filter(t => t.actor && houseOf(t) === k)) { const v = await save(t, 'dex', 14, `Пожар: ${H.name} рушится, Ловкость СЛ 14`);
        if (v === null) { out.push(`${t.name}: бросок не сделан - реши вручную.`); continue; }
        if (v >= 14) { out.push(`${t.name}: выскочил из-под балок (${v}).`); continue; }
        const d = await hurt(t, '4d6', 'bludgeoning', `Пожар: обломки по ${t.name}`); out.push(`${t.name}: под завалом (${v}) - <b>${d}</b> урона.`); }
      await ogon(k, false);
      const hide = [...tagged(sc.tiles, 'dom-' + k), ...tagged(sc.tiles, 'krysha-' + k), ...tagged(sc.tiles, 'vnutri-' + k)].map(d => ({ _id: d.id, hidden: false, alpha: 0, 'texture.tint': '#ffffff' }));
      const show = tagged(sc.tiles, 'ruiny-' + k).map(d => ({ _id: d.id, hidden: false, alpha: 1 }));
      if (hide.length + show.length) await sc.updateEmbeddedDocuments('Tile', [...hide, ...show]);
      const ws = tagged(sc.walls, 'dom-' + k); if (ws.length) await sc.updateEmbeddedDocuments('Wall', ws.map(w => ({ _id: w.id, move: 0, door: 0, ds: 0 })));
      delete fire[k]; gone.push(k); continue; }
    const r = await new Roll('1d6').evaluate(); await r.toMessage({ speaker: BEH, flavor: `Пожар: перекинется ли огонь с «${H.name}» (на 6)` });
    const near = H.near.filter(n => !(n in fire) && !gone.includes(n));
    if (r.total === 6 && near.length) { const n = near[Math.floor(Math.random() * near.length)]; fire[n] = 0;
      const tl = [...tagged(sc.tiles, 'dom-' + n), ...tagged(sc.tiles, 'krysha-' + n)]; if (tl.length) await sc.updateEmbeddedDocuments('Tile', tl.map(d => ({ _id: d.id, 'texture.tint': '#ff7a3a' }))); await ogon(n, true);
      out.push(`${H.name} горит (к6: ${r.total}) - огонь <b>перекинулся на ${HOUSES[n].name}</b>!`); }
    else out.push(`${H.name} горит (к6: ${r.total}) - огонь не перекинулся. Рухнет в конце следующего раунда.`); }
  await sc.setFlag('world', 'arenaRuins', gone);
  await sc.unsetFlag('world', 'arenaFire'); if (Object.keys(fire).length) await sc.setFlag('world', 'arenaFire', fire);
  await say(card('Пожар', 'Временный', out, ''));
})();
