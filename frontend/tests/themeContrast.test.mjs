import assert from 'node:assert/strict'
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'

const chromeCandidates = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean)
let chrome
for (const candidate of chromeCandidates) {
  try { await access(candidate); chrome = candidate; break } catch { /* Try the next browser. */ }
}

test('day and night themes keep representative text readable on its actual surface', { skip: !chrome && 'Chrome is not installed' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'togetherly-theme-test-'))
  try {
    const styles = ['App.css', 'components/GameInfo.css', 'components/TeamQuizTable.css', 'components/DrawGuessTable.css',
      'components/TeamPistiTable.css', 'components/BatakTable.css', 'components/TeamLudoTable.css', 'components/WordChainTable.css',
      'components/AdminControlRoom.css', 'modernAppearance.css', 'themeText.css']
      .map((file) => `<link rel="stylesheet" href="${new URL(`../src/${file}`, import.meta.url)}">`).join('')
    const html = `<!doctype html><meta charset="UTF-8">${styles}
      <div class="conversation-room-panel"><div class="chat-message"><div><button class="chat-sender-name">Name</button><p>Message</p></div></div></div>
      <button class="call-button room-community-toggle"><span class="room-chat-count">0</span></button>
      <button class="call-button room-chat-toggle"><span class="room-chat-count">1</span></button>
      <div class="notification-widget"><button class="notification-bell has-unread"><span class="notification-count">99+</span></button></div>
      <div class="notification-widget flag-notification"><button class="notification-bell has-unread"><span class="notification-count">9</span></button></div>
      <nav class="lobby-tabs"><button class="lobby-tab"><span class="lobby-tab-count">2</span></button><button class="lobby-tab active"><span class="lobby-tab-count">1 oda · 2 kişi</span></button></nav>
      <div class="direct-message-dialog"><header class="direct-message-heading"><button class="direct-room-card-gift-button"><span>🎟️</span><span>Oda kartı</span></button></header></div>
      <div class="message-action-icons"><button aria-label="Cevapla">↩</button><button aria-label="Düzenle">✎</button><button class="danger" aria-label="Herkesten sil">×</button></div>
      <div class="direct-room-card-options"><button>🎟️ 24 saatlik kartı gönder</button></div>
      <div class="room-card-gift-options"><button>🎟️ Kalıcı kartı gönder</button></div>
      <div class="teamquiz-game"><h2>Quiz</h2><div class="teamquiz-question"><div class="teamquiz-question-meta">Category</div><h3>Question</h3><button class="teamquiz-option correct" disabled>Answer</button></div></div>
      <div class="drawguess-game"><h2>Draw</h2><div class="drawguess-turn"><strong>Player</strong></div></div>
      <div class="pisti-game"><h2>Pisti</h2><div class="pisti-arena"><div class="pisti-player"><strong>Player</strong></div></div></div>
      <div class="batak-game"><h2>Batak</h2><div class="batak-arena"><div class="batak-player"><strong>Player</strong></div></div></div>
      <div class="teamludo-game"><h2>Ludo</h2></div><div class="wordchain-game"><h2>Words</h2><div class="wordchain-prompt"><strong>Word</strong></div></div>
      <details class="game-info"><summary>Help</summary></details><div class="admin-control-room"><div class="admin-control-room-dialog"><strong>Admin</strong></div></div>
      <div class="player-stage song-mode"><div class="song-mode-overlay"><div class="song-mode-content"><span class="song-mode-label">ŞARKI DİNLE</span><h2>Şarkı</h2><div class="song-mode-progress"><input type="range" min="0" max="200" value="100"></div></div></div></div>
      <pre id="result"></pre><script>
        const samples = [
          ['.chat-message p', '.conversation-room-panel'], ['.chat-sender-name', '.conversation-room-panel'],
          ['.room-community-toggle .room-chat-count', '.room-community-toggle .room-chat-count'],
          ['.room-chat-toggle > .room-chat-count', '.room-chat-toggle > .room-chat-count'],
          ['.notification-widget:not(.flag-notification) .notification-count', '.notification-widget:not(.flag-notification) .notification-count'],
          ['.flag-notification .notification-count', '.flag-notification .notification-count'],
          ['.lobby-tab:not(.active) .lobby-tab-count', '.lobby-tab:not(.active) .lobby-tab-count'],
          ['.lobby-tab.active .lobby-tab-count', '.lobby-tab.active .lobby-tab-count'],
          ['.direct-room-card-gift-button', '.direct-room-card-gift-button'],
          ['.message-action-icons button[aria-label="Cevapla"]', '.message-action-icons'],
          ['.message-action-icons button[aria-label="Düzenle"]', '.message-action-icons'],
          ['.message-action-icons button.danger', '.message-action-icons'],
          ['.direct-room-card-options button', '.direct-room-card-options button'],
          ['.room-card-gift-options button', '.room-card-gift-options button'],
          ['.teamquiz-game h2', '.teamquiz-game'], ['.teamquiz-question h3', '.teamquiz-question'], ['.teamquiz-question-meta', '.teamquiz-question'],
          ['.teamquiz-option', '.teamquiz-option'], ['.drawguess-game h2', '.drawguess-game'],
          ['.drawguess-turn strong', '.drawguess-turn'], ['.pisti-game h2', '.pisti-game'],
          ['.pisti-player strong', '.pisti-player'], ['.batak-game h2', '.batak-game'],
          ['.batak-player strong', '.batak-player'], ['.teamludo-game h2', '.teamludo-game'],
          ['.wordchain-game h2', '.wordchain-game'], ['.wordchain-prompt strong', '.wordchain-prompt'],
          ['.game-info summary', '.game-info summary'], ['.admin-control-room-dialog strong', '.admin-control-room-dialog'],
          ['.song-mode-content h2', '.player-stage.song-mode'], ['.song-mode-label', '.player-stage.song-mode']
        ];
        const rgba = value => {
          const channels = (value.match(/[\\d.]+/g) || []).map(Number);
          if (value.startsWith('color(srgb ')) return [...channels.slice(0, 3).map(x => x * 255), channels[3] ?? 1];
          return channels;
        };
        const backgrounds = element => {
          if (!element) return [[255, 255, 255]];
          const style = getComputedStyle(element);
          const behind = () => backgrounds(element.parentElement);
          const gradients = style.backgroundImage.match(/rgba?\\([^)]+\\)/g) || [];
          const layers = gradients.length ? gradients.map(rgba) : [rgba(style.backgroundColor)];
          return layers.flatMap(layer => {
            const alpha = layer[3] ?? 1;
            if (alpha >= 1) return [layer.slice(0, 3)];
            return behind().map(base => base.map((value, i) => layer[i] * alpha + value * (1 - alpha)));
          });
        };
        const luminance = value => value.map(x => { x /= 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4 })
          .reduce((sum, channel, index) => sum + channel * [.2126, .7152, .0722][index], 0);
        const checks = [], sliders = [];
        for (const mode of ['day', 'night']) for (const appearance of ['classic', 'modern']) for (const season of ['spring', 'summer', 'autumn', 'winter']) {
          document.documentElement.dataset.appTheme = mode;
          document.documentElement.dataset.appearance = appearance;
          document.documentElement.dataset.season = season;
          const slider = getComputedStyle(document.querySelector('.song-mode-progress input'));
          sliders.push({ mode, appearance, season, padding: slider.padding, border: slider.borderWidth, background: slider.backgroundColor });
          for (const [text, surface] of samples) {
            const element = document.querySelector(text);
            const fg = rgba(getComputedStyle(element).color).slice(0, 3);
            const a = luminance(fg);
            const ratios = backgrounds(document.querySelector(surface)).map(bg => {
              const b = luminance(bg);
              return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
            });
            checks.push({ mode, appearance, season, text, ratio: Math.min(...ratios), opacity: getComputedStyle(element).opacity, background: getComputedStyle(element).backgroundColor });
          }
        }
        document.querySelector('#result').textContent = btoa(JSON.stringify({ checks, sliders }));
      </script>`
    const file = join(dir, 'contrast.html')
    await writeFile(file, html)
    const result = spawnSync(chrome, ['--headless', '--disable-gpu', '--disable-dev-shm-usage', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
      `--user-data-dir=${join(dir, 'profile')}`, '--dump-dom', pathToFileURL(file).href], { encoding: 'utf8', timeout: 30000 })
    assert.equal(result.status, 0, result.stderr)
    const encoded = result.stdout.match(/<pre id="result">([^<]+)<\/pre>/)?.[1]
    assert.ok(encoded, 'browser did not return contrast measurements')
    const { checks, sliders } = JSON.parse(Buffer.from(encoded, 'base64').toString())
    const failures = checks.filter((check) => check.ratio < 4.5 || Number(check.opacity) < 1)
    assert.deepEqual(failures, [], JSON.stringify(failures, null, 2))
    assert.deepEqual(sliders.filter((slider) => slider.padding !== '0px' || slider.border !== '0px' || slider.background !== 'rgba(0, 0, 0, 0)'), [])
    for (const selector of ['.notification-widget:not(.flag-notification) .notification-count', '.flag-notification .notification-count']) {
      for (const appearance of ['classic', 'modern']) for (const season of ['spring', 'summer', 'autumn', 'winter']) {
        const colors = checks.filter((check) => check.text === selector && check.appearance === appearance && check.season === season)
        assert.notEqual(colors.find((check) => check.mode === 'day').background, colors.find((check) => check.mode === 'night').background)
      }
    }
    for (const appearance of ['classic', 'modern']) for (const season of ['spring', 'summer', 'autumn', 'winter']) {
      const colors = checks.filter((check) => check.mode === 'day' && check.appearance === appearance && check.season === season)
      const notification = colors.find((check) => check.text === '.notification-widget:not(.flag-notification) .notification-count')
      for (const selector of ['.lobby-tab:not(.active) .lobby-tab-count', '.lobby-tab.active .lobby-tab-count'])
        assert.equal(colors.find((check) => check.text === selector).background, notification.background)
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
