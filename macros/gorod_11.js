// ГОРОД, СБРОС. Возвращает город в исходный вид: тушит пожары, восстанавливает рухнувшие дома и их стены, отпирает и закрывает двери,
// снимает Комендантский час, патрули и распродажу. Высоту токенов, «сбит с ног» и нанесённый урон не трогает. Зону убирает макрос зоны.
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
  for (const k of ['arenaFire', 'arenaRuins', 'arenaCurfew', 'arenaPatrol', 'arenaAlleys', 'arenaSale']) await sc.unsetFlag('world', k);
  const tiles = sc.tiles.filter(d => (d.flags?.tagger?.tags ?? []).some(x => ['dom', 'krysha', 'ruiny'].includes(x)));
  if (tiles.length) await sc.updateEmbeddedDocuments('Tile', tiles.map(d => ({ _id: d.id, hidden: false, alpha: (d.flags.tagger.tags ?? []).includes('ruiny') ? 0 : 1, 'texture.tint': '#ffffff' })));
  for (const k of Object.keys(HOUSES)) { await ogon(k, false); const inn = tagged(sc.tiles, 'vnutri-' + k); if (inn.length) await sc.updateEmbeddedDocuments('Tile', inn.map(d => ({ _id: d.id, hidden: false, alpha: 1 }))); }     // огонь убрать, мебель вернуть
  const ws = sc.walls.filter(w => (w.flags?.tagger?.tags ?? []).some(x => ['stena', 'dver', 'okno'].includes(x)));
  if (ws.length) await sc.updateEmbeddedDocuments('Wall', ws.map(w => ({ _id: w.id, move: 20, door: (w.flags.tagger.tags ?? []).includes('stena') ? 0 : 1, ds: 0 })));
  await music('-');                                  // глушит всю городскую музыку
  ui.notifications.info('Город сброшен: пожары потушены, дома и двери на месте, музыка выключена.');
})();
