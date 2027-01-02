# GatherMates Sync (Chrome / Edge eklentisi)

Netflix, Disney+, Max ve Prime Video DRM nedeniyle siteye gömülemez. Bu eklenti, herkesin **kendi hesabıyla** açtığı sekmedeki oynatmayı GatherMates odasıyla senkronlar: biri durdurur/oynatır/ileri sarar, herkeste aynısı olur.

Eklenti yalnızca sayfadaki `<video>` öğesinin oynat/durdur/konum bilgisini aktarır; şifre, çerez veya video verisi okumaz.

## Kurulum (1 dakika)

1. `chrome://extensions` (Edge: `edge://extensions`) aç.
2. **Geliştirici modu**nu aç.
3. **Paketlenmemiş öğe yükle** → bu `extension` klasörünü seç.

Eklentiyi daha önce yüklediysen güncel dosyaları aldıktan sonra eklentiler sayfasından yeniden yükle.

## Kullanım

1. GatherMates odasına Netflix (vb.) linkini ekle.
2. Oyuncu kartındaki **"Netflix'te aç"** ile içeriği yeni sekmede aç. GatherMates sekmesi açık kalsın.
3. Kartta "✓ GatherMates eklentisi bağlı" yazar; artık Netflix sekmesindeki kontroller odayla senkron.

## Nasıl çalışır

- `app-bridge.js` — GatherMates sayfasında çalışır, `window.postMessage` ile web uygulamasıyla konuşur.
- `content.js` — Yayın sitesinde `<video>` olaylarını dinler, gelen komutları uygular.
- `netflix-main.js` — Netflix'te ileri sarma için Netflix'in kendi oynatıcı API'sini kullanır (doğrudan `currentTime` değiştirmek Netflix'te hata verir).
- `background.js` — GatherMates sekmeleri ile yayın sekmeleri arasında mesajları aktarır.

Eklenti `mimoa.io`, `www.mimoa.io`, `gathermates.com`, `www.gathermates.com`, localhost, `*.onrender.com` ve `*.azurewebsites.net` adreslerinde çalışacak şekilde yapılandırılmıştır. Başka bir alan adı kullanıyorsanız `manifest.json` içindeki `app-bridge.js` eşleşmelerine (`matches`) onu da ekleyin.