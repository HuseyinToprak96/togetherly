# GatherMates frontend

React 19 + TypeScript + Vite.

```powershell
npm install
npm run dev     # http://localhost:5173 (API: http://localhost:5287 proxy)
npm run build   # ../backend/WatchTogether.Api/wwwroot içine derler
npm run lint
```

- `src/components/` — `Lobby`, `Room`, `Player` (senkron motoru), `CallPanel`, `Chat`, `Queue`, `CountdownOverlay`
- `src/lib/players.ts` — YouTube, Spotify, SoundCloud, Vimeo, Twitch, HTML5 ve eklenti (Netflix vb.) oynatıcılarını ortak bir arayüze saran adaptörler
- `src/lib/useRoom.ts` — SignalR bağlantısı ve oda durumu
- `src/lib/useCall.ts` — WebRTC mesh ses/görüntü ("perfect negotiation")
- `src/lib/extension.ts` — GatherMates Sync eklentisiyle `postMessage` köprüsü
- `src/components/YouTubeSearch.tsx` — YouTube araması ve bulunan videoları odaya ekleme

Ortam değişkenleri: `VITE_API_URL` (API farklı bir adresteyse), `VITE_API_PROXY` (dev proxy hedefi).

### Mobil web / PWA

- Üst çubuktaki **Uygulama ve tam ekran** düğmesi, destekleyen tarayıcılarda kullanıcı dokunuşuyla tam ekranı açar/kapatır. Desteklenmeyen veya reddedilen istekler için ana ekrana ekleme yönergesi gösterilir.
- HTTPS üzerinden Android'de **Uygulamayı yükle / Ana ekrana ekle**, iPhone/iPad'de Safari **Paylaş → Ana Ekrana Ekle** kullanılır. Ana ekrandaki MIMO simgesi tarayıcı çubukları olmadan açılır; desteklenirse tam ekran, aksi halde standalone görünümü kullanılır. İşletim sisteminin durum/gezinti çubuklarını gizleme kararı platforma aittir.
- Mevcut bildirim service worker'ı paylaşılır; ayrı worker, çevrimdışı uygulama önbelleği veya API/hesap verisi önbelleği eklenmez. Canlı odalar internet gerektirir. Native Capacitor uygulamasında PWA denetimleri/worker kaydı çalışmaz.
- Uygulama dinamik ekran yüksekliğini (`dvh`) ve çentik güvenli alanlarını kullanır. Sayfa yerine kök içerik alanı kayar; uzun listeler/sohbetler kaydırılabilir kalır. Yatay sayfa taşması ve dış kaydırma zinciri engellenir.
- Mobilde Odalar / Mesajlar / Profilim menüsü ekranın altına tam genişlikte sabittir; iPhone ana ekran çizgisi ve yatay kullanım çentik boşlukları menünün iç dolgusunda korunur. Masaüstündeki yüzen menü görünümü değişmez.
- Web/PWA simgesi `public/favicon.svg` içindeki MIMO oynat/sohbet işaretidir; ana ekran için 180/192/512px PNG sürümleri kullanılır. iOS önceden eklenen simgeyi önbellekte tutarsa ana ekran kısayolunu kaldırıp Safari'den yeniden eklemek gerekebilir.
- İstek üzerine viewport yakınlaştırması ve kök alanda pinch/double-tap zoom kısıtlanır; dokunmatik cihazlarda form alanları en az 16px yazıyla odak yakınlaştırmasını önler. Erişilebilirlik ayarları, tarayıcılar ve üçüncü taraf iframe'ler bu kısıtları geçersiz kılabilir. Masaüstü klavye yakınlaştırması engellenmez.

YouTube oynarken sekmenin arka plana alınması veya odanın uygulama içinde küçültülmesi, tarayıcının yerel duraklatma olayını diğer katılımcılara durdur/konum değişikliği olarak göndermez. Oynatma tarayıcı izin verdiği sürece sürdürülür; engellenirse aynı arka plan geçişinde tekrar tekrar başlatılmaz. Geri dönüldüğünde oynatıcı güncel oda konumuna senkronlanır; odadan gelen gerçek durdur komutu korunur. Mobil tarayıcı, WebView veya işletim sisteminin ekran kilidi/uygulama askıya alma kısıtları aşılamaz; kesintisiz arka plan ve kilit ekranı oynatması garanti edilmez.

Oda mikrofonu, sekme/oda küçültüldüğü veya SignalR kısa süreli yeniden bağlandığı için uygulama tarafından kapatılmaz; mevcut WebRTC ses izi korunur ve tekrar odaya katılınca açık mikrofon durumu sunucuya yeniden bildirilir. Kamera geçici bağlantı kaybında önceki gibi kapatılır. Kullanıcının kapattığı mikrofon kendiliğinden açılmaz; susturma, ses yetkisi/süresi kaybı, odadan çıkarılma, çıkış veya bağlantının tamamen kapanması mikrofonu durdurur. Mobil işletim sisteminin arka planda mikrofon erişimini ya da WebRTC'yi askıya alması engellenemez; kilit ekranında kesintisiz ses garanti edilmez.

Asıl Admin yalnızca `admin-gold`, `admin-crimson` ve `admin-sovereign` avatarlarını; atanan adminler yalnızca ilk ikisini seçebilir. Normal üyeler yönetici avatarlarını seçemez. Hesap API'si ve oda bağlantısı da bu kuralları doğrular; adminler kullanamayacakları normal avatarları satın alamaz. Seçilmiş avatarlar herkese gösterilir.

Avatarlar başlangıçta tek **Genel** grubunda ve ücretsizdir. Avatarlar menüsüne erişimi olan adminler grup oluşturabilir, adını değiştirebilir ve her avatara ayrı grup/altın fiyatı atayabilir; 0 altın ücretsizdir. Yüklenen görseller de aynı ayarları destekler. Avatar seçiminde yalnızca kullanıcının rolüne uygun, kaldırılmamış avatar içeren gruplar sekme olarak gösterilir. Önceden edinilen avatarlar sonradan ücretlense de yeniden satın alınmaz.

Yönetim paneli yalnızca izin verilen menüleri yükler ve gösterir. Asıl Admin, **Admin yönetimi** bölümünden üye e-postasıyla admin atar; menü kutularıyla yetkileri günceller veya adminliği kaldırır. Atanan adminler admin yönetimine erişemez.