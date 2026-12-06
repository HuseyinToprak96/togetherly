# Togetherly Sync (Chrome / Edge eklentisi)

Netflix, Disney+, Max ve Prime Video DRM nedeniyle siteye gömülemez. Bu eklenti, herkesin **kendi hesabıyla** açtığı sekmedeki oynatmayı Togetherly odasıyla senkronlar: biri durdurur/oynatır/ileri sarar, herkeste aynısı olur.

Eklenti yalnızca sayfadaki `<video>` öğesinin oynat/durdur/konum bilgisini aktarır; şifre, çerez veya video verisi okumaz.

## Kurulum (1 dakika)

1. `chrome://extensions` (Edge: `edge://extensions`) aç.
2. **Geliştirici modu**nu aç.
3. **Paketlenmemiş öğe yükle** → bu `extension` klasörünü seç.

## Kullanım

1. Togetherly odasına Netflix (vb.) linkini ekle.
2. Oyuncu kartındaki **"Netflix'te aç"** ile içeriği yeni sekmede aç. Togetherly sekmesi açık kalsın.
3. Kartta "✓ Togetherly eklentisi bağlı" yazar; artık Netflix sekmesindeki kontroller odayla senkron.

## Nasıl çalışır

- `app-bridge.js` — Togetherly sayfasında çalışır, `window.postMessage` ile web uygulamasıyla konuşur.
- `content.js` — Yayın sitesinde `<video>` olaylarını dinler, gelen komutları uygular.
- `netflix-main.js` — Netflix'te ileri sarma için Netflix'in kendi oynatıcı API'sini kullanır (doğrudan `currentTime` değiştirmek Netflix'te hata verir).
- `background.js` — Togetherly sekmeleri ile yayın sekmeleri arasında mesajları aktarır.

Togetherly'yi kendi alan adınızda yayınlıyorsanız, `manifest.json` içindeki `app-bridge.js` eşleşmelerine (`matches`) alan adınızı ekleyin (localhost, `*.onrender.com` ve `*.azurewebsites.net` hazır).