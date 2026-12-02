// АРТЫ ГЕРОЕВ. Ставит героям из модуля «Арена: Безымянный город» (папка assets/geroi):
//   токен - круглый с обводкой (token/100.webp), дальше «Образы по здоровью» сами меняют его на 75, 50, 25 и 0 и показывают оповещения с большим артом;
//   портрет на листе - анимированный (portret.webp).
// В окне для каждого героя выбираешь актёра (если имя совпало - он уже подставлен). «Не ставить» - пропустить.
// Меняется портрет актёра, прототип токена и его токены на всех сценах. Нужны модули «Безымянный город» 1.3.0 и «Образы по здоровью» 1.3.0.
(async () => {
  if (!game.user.isGM) return ui.notifications.warn('Макрос запускает ведущий.');
  const DIR = 'modules/arena-gorod/assets/geroi/';
  const HEROES = [['azhgan', 'Ажган'], ['duelyant', 'Дуэлянт'], ['kataklizm', 'Катаклизм'], ['koshka-dama', 'Кошка дама'], ['moroznik', 'Морозник']];
  if (!game.modules.get('arena-gorod')?.active) ui.notifications.warn('Модуль «Арена: Безымянный город» не включён - картинки не найдутся.');
  const actors = game.actors.filter(a => a.type === 'character').sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  if (!actors.length) return ui.notifications.warn('В мире нет персонажей.');
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const norm = (s) => s.toLowerCase().replace(/ё/g, 'е');
  const rows = HEROES.map(([slug, name]) => {
    const hit = actors.find(a => norm(a.name) === norm(name)) ?? actors.find(a => norm(a.name).includes(norm(name)));
    return `<div class="form-group" style="align-items:center"><label style="flex:0 0 190px;display:flex;align-items:center;gap:8px"><img src="${DIR}${slug}/token/100.webp" style="height:56px;border:0">${name}</label>
      <div class="form-fields"><select name="${slug}"><option value="">Не ставить</option>${actors.map(a => `<option value="${a.id}"${a === hit ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div></div>`;
  }).join('');
  const pick = await foundry.applications.api.DialogV2.wait({ window: { title: 'Арты героев: кому какой' }, position: { width: 520 }, rejectClose: false,
    content: `<p>Выбери актёра для каждого героя. Поставятся круглый токен и анимированный портрет.</p>${rows}`,
    buttons: [{ action: 'ok', label: 'Поставить', icon: 'fa-solid fa-check', default: true,
      callback: (ev, button) => Object.fromEntries(HEROES.map(([slug]) => [slug, button.form.elements[slug]?.value ?? ''])) }, { action: 'no', label: 'Отмена' }] });
  if (!pick || pick === 'no') return;
  const done = [];
  for (const [slug, name] of HEROES) {
    const actor = game.actors.get(pick[slug]); if (!actor) continue;
    const src = `${DIR}${slug}/token/100.webp`;
    const up = { 'texture.src': src, 'texture.scaleX': 1, 'texture.scaleY': 1, 'ring.enabled': false };       // обводка уже нарисована на токене, кольцо Foundry не нужно
    await actor.update({ img: `${DIR}${slug}/portret.webp`, prototypeToken: foundry.utils.expandObject(up), 'flags.dnd5e.showTokenPortrait': false });   // лист показывает портрет, а не токен
    let n = 0;
    for (const scene of game.scenes) {
      const ups = scene.tokens.filter(t => t.actorId === actor.id).map(t => ({ _id: t.id, ...up, 'flags.hp-tokens.-=base': null }));
      if (ups.length) { await scene.updateEmbeddedDocuments('Token', ups); n += ups.length; }
    }
    try { await globalThis.HpTokens?.refresh(actor); } catch (e) { console.warn(e); }     // сразу подставить ступень по текущим хитам
    done.push(`${name} -> ${actor.name}${n ? ` (токенов на сценах: ${n})` : ''}`);
  }
  if (!done.length) return ui.notifications.info('Никому ничего не поставил.');
  await ChatMessage.create({ whisper: [game.user.id], content: `<p><b>Арты героев поставлены:</b></p><ul>${done.map(d => `<li>${esc(d)}</li>`).join('')}</ul>` });
  ui.notifications.info(`Арты поставлены: ${done.length}.`);
})();
