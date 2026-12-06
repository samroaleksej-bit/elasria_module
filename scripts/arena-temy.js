// Арена: темы героев. При входе ведущего ставит в мир плейлист «Темы героев» из файлов модуля.
// Плейлист в режиме «звуковая панель»: каждый трек включается отдельно, сам на следующий не переходит.
// Если плейлист уже есть - добавляет только недостающие треки, громкость и порядок не трогает. Повторить вручную: ArenaTemy.install()

const MID = 'arena-temy';
const NAME = 'Темы героев';
const CREDIT = 'Music: Kevin MacLeod (incompetech.com), CC BY 4.0';

async function install() {
  if (!game.user.isGM) return ui.notifications.warn('Темы героев: ставить может только ведущий.');
  try {
    const r = await fetch(`modules/${MID}/tracks.json`);
    if (!r.ok) throw new Error(`tracks.json: ${r.status}`);
    const sounds = (await r.json()).map((t) => ({ name: t.name, path: `modules/${MID}/music/${t.file}`, repeat: true, volume: 0.5, fade: 1500 }));
    let pl = game.playlists.find((p) => p.getFlag(MID, 'playlist'));
    if (!pl) {
      pl = await Playlist.create({ name: NAME, mode: CONST.PLAYLIST_MODES.DISABLED, fade: 1500, description: CREDIT, flags: { [MID]: { playlist: true } }, sounds });
      ui.notifications.info(`Темы героев: плейлист «${NAME}» создан, треков - ${sounds.length}.`);
      return sounds.length;
    }
    const have = new Set(pl.sounds.map((s) => s.path));
    const add = sounds.filter((s) => !have.has(s.path));
    if (add.length) { await pl.createEmbeddedDocuments('PlaylistSound', add); ui.notifications.info(`Темы героев: добавлено треков - ${add.length}.`); }
    return add.length;
  } catch (e) {
    console.error(MID, e);
    ui.notifications.error('Темы героев: не получилось поставить плейлист, подробности в консоли (F12).');
  }
}

Hooks.once('init', () => { game.settings.register(MID, 'installed', { scope: 'world', config: false, type: String, default: '' }); });
Hooks.once('ready', async () => {
  globalThis.ArenaTemy = { install };
  if (!game.users.activeGM?.isSelf) return;
  const v = game.modules.get(MID)?.version ?? '';
  if (game.settings.get(MID, 'installed') === v) return;
  if ((await install()) !== undefined) await game.settings.set(MID, 'installed', v);
});
