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

### Yeni yıl dilekleri

Yeni yıl dileği penceresi 100 dilekten rastgele seçim yapar; kullanıcı yeni dilek isteyebilir veya pencereyi yeniden açabilir. Her görüntüleme, dilek metniyle birlikte işlem günlüğüne bildirilir. Oturum açmış hesaplar hesap kimliğiyle, oturum açmamış ziyaretçiler anonim olarak görünür. Kaydedilemeyen bildirim için pencerede tekrar deneme sunulur; yeniden deneme aynı hesabı gerektirir. Başarısız bildirimler yalnızca açık sayfanın belleğinde tutulur ve yanıtı kaybolan bir istek tekrarlandığında çift kayıt oluşabilir.

### Buluşma Noktası önizlemesi

`npm run dev` çalışırken `/meeting-point-preview.html` adresi örnek kullanıcılar, örnek bakiye, yerel kahve siparişleri ve örnek masa sahipliğiyle 3D tasarımı gösterir. Sahiplik teklifi oturma sırasıyla 30 saniyeliğine sunulur; kabul 5 örnek altın harcar ve örnek masa sahibinin masadan kişi çıkarmasına izin verir. Bu yalnızca geliştirme önizlemesidir: gerçek oda, yönetici izni, ses bağlantısı veya altın ödemesi oluşturmaz. Örnek veriler sayfa yenilenince sıfırlanır.

Canlı **Buluşma Noktası** public oda listesinde yalnızca admin panelindeki **Public odalar → Buluşma Noktası test erişimi** bölümünden izin verilen hesaplara görünür. Aynı masaya oturan üyeler ses bağlantısı kurabilir; kahve ve masa sahipliği ücretleri sunucuda doğrulanıp hesaptan düşülür. Bu oda mevcut WebRTC eşler arası ses altyapısını kullanır: normal istemciler masa dışı ses eşlemesi yapamaz, ancak kötü niyetli istemcinin daha önce kurulmuş bir doğrudan bağlantıyı açık tutmasını sunucu kesin olarak engelleyemez. LiveKit/SFU olmadan masalar arası ses gizliliği güçlü bir sunucu garantisi değildir; yalnızca izinli test kullanıcılarıyla denenmelidir.

### Mobil web / PWA

- Yalnızca lobinin **Odalar** sekmesindeki **Uygulama ve tam ekran** düğmesi, destekleyen tarayıcılarda kullanıcı dokunuşuyla tam ekranı açar/kapatır. Oda içinde, Mesajlar/Profilim sekmelerinde ve yönetim ekranında gösterilmez. Desteklenmeyen veya reddedilen istekler için ana ekrana ekleme yönergesi gösterilir.
- HTTPS üzerinden Android'de **Uygulamayı yükle / Ana ekrana ekle**, iPhone/iPad'de Safari **Paylaş → Ana Ekrana Ekle** kullanılır. Ana ekrandaki MIMO simgesi tarayıcı çubukları olmadan açılır; desteklenirse tam ekran, aksi halde standalone görünümü kullanılır. İşletim sisteminin durum/gezinti çubuklarını gizleme kararı platforma aittir.
- Mevcut bildirim service worker'ı paylaşılır; ayrı worker, çevrimdışı uygulama önbelleği veya API/hesap verisi önbelleği eklenmez. Canlı odalar internet gerektirir. Native Capacitor uygulamasında PWA denetimleri ve Web Push aboneliği kullanılmaz.
- Uygulama görünür ekran yüksekliğini ve çentik güvenli alanlarını kullanır; oda kontrolleri görsel ekranın alt sınırına göre konumlanır. Sayfa yerine kök içerik alanı kayar; uzun listeler/sohbetler kaydırılabilir kalır. Yatay sayfa taşması ve dış kaydırma zinciri engellenir.
- Mobilde Odalar / Mesajlar / Profilim menüsü ekranın altına tam genişlikte sabittir; iPhone ana ekran çizgisi ve yatay kullanım çentik boşlukları menünün iç dolgusunda korunur. Masaüstündeki yüzen menü görünümü değişmez.
- Public ses ve herkese açık grup odalarında koltuk başlığı/sayacı gösterilmez. 2 koltuk tek sütun; 3–9 koltuk iki sütun; 10 ve üzeri dört sütun yerleşir; grup odaları da public odalarla aynı ızgarayı ve responsive boyutlandırmayı kullanır. 10'dan az koltukta aralık 8px, daha kalabalık yerleşimlerde 4px'tir. Sadece koltuk düzeni olan odalarda kartlar kullanılabilir ekran yüksekliğine sığar; grup odalarında koltuk ekleme düğmesi oda ayarlarına taşınmıştır.
- Oda adı doğrudan üst çubuktadır; uzun adlar iki satıra kadar gösterilir ve araçları itmez. Özel/grup odalarındaki arkadaş daveti ikon düğmesidir. Ortadaki oda rozeti ve public oda linki düğmesi kaldırılmıştır. Katılımcı simgesi yalnız dinleyicileri sayar; açıldığında ses üyelerini göstermeden dinleyici üyeleri ve ek dinleyicileri public kart düzeniyle listeler. Sayı rozeti butonun içinde kalır. Public ses odasının alt çubuğu yalnızca kontrolleri gösterir; açıklama metinleri düğmeleri sıkıştırmaz.
- Asıl Admin görünür olarak odadayken `public/admin-room-background.jpg` oda arka planı olur; odaya girdikten sonra görünür moda geçmesi de arka planı anında değiştirir. Görünmez olduğunda veya odadan ayrıldığında, başka görünür Asıl Admin yoksa arka plan oda temasına döner ve oda kartları güncellenir. Public ve grup oda kartları admin odadayken görseli ve “Admin girdi” işaretini gösterir. Tema bulunan özel odalarda kişi/koltuk kartları ile avatarlar saydamlaştırılmaz.
- Web/PWA simgesi `public/favicon.svg` içindeki MIMO oynat/sohbet işaretidir; ana ekran için 180/192/512px PNG sürümleri kullanılır. iOS önceden eklenen simgeyi önbellekte tutarsa ana ekran kısayolunu kaldırıp Safari'den yeniden eklemek gerekebilir.
- İstek üzerine viewport yakınlaştırması ve kök alanda pinch/double-tap zoom kısıtlanır; dokunmatik cihazlarda form alanları en az 16px yazıyla odak yakınlaştırmasını önler. Erişilebilirlik ayarları, tarayıcılar ve üçüncü taraf iframe'ler bu kısıtları geçersiz kılabilir. Masaüstü klavye yakınlaştırması engellenmez.

### Telefon bildirimleri

Üye girişinden sonra zil menüsündeki **Bildirimleri aç** düğmesi bu cihazı Web Push'a kaydeder; izin yalnızca kullanıcı dokununca istenir. iPhone/iPad'de iOS 16.4+ gerekir ve uygulama ana ekrandaki simgeden açılmalıdır. Aynı bölümden cihazın bildirimleri kapatılabilir; izin reddedilmişse telefon/tarayıcı ayarlarından değiştirilmesi gerekir.

Mesaj, arkadaşlık isteği, dürtme, oda daveti, özel odaya katılım ve cevapsız aramalar, uygulama kapalıyken de sunucudan bildirilir. SignalR mesajları ayrıca cihaz bildirimi üretmez; çift bildirim önlenir. Bildirime dokunmak açık odayı terk etmeden ilgili sohbeti veya bildirim menüsünü açar; uygulama kapalıysa hedef girişten sonra açılır. Kilit ekranına mesaj metni gönderilmez.

Arkadaş listesinde çevrim dışı kişinin arama düğmesi kapalıdır; arama sırasında çevrim dışı olursa sunucu da isteği reddeder ve cevapsız arama bildirimi bırakmaz. Dürttüğün kişiyi, seni geri dürtene veya 24 saat geçene kadar tekrar dürtemezsin. Dürtme düğmesi sunucunun `canPoke` bilgisine göre kapanır ve mevcut arkadaş/bildirim yenilemeleriyle tekrar açılır; bildirimi kapatmak beklemeyi kaldırmaz.

Gelen arkadaşlık isteklerinde gönderenin güncel avatarı görünür. İstek sahibi engellenirse bekleyen istek kaldırılır ve kişi yeniden istek gönderemez. Profildeki üç nokta menüsünden **Engellediklerim** açılıp engel kaldırılabilir. Bu engel odaları veya diğer etkileşimleri değil, yalnızca arkadaşlık isteklerini kapsar.

İkili aramada kameralar kapalıyken karşı tarafın avatarı ana kareyi doldurur; kendi avatarın sol üstte küçük bir kare olarak gösterilir. Kameralardan biri açılırsa iki kare kart alt alta gelir. Üç/dört katılımcıda kare kartlar 2×2 yerleşir; kamera görüntüsü kartı oranı bozulmadan doldurur. Mikrofon ve kişi ekleme ikon düğmeleridir. Ayrı ses aç düğmesi ve ses çıkışı seçicisi yoktur: sağ üstteki hoparlör simgesi sesi yeniden etkinleştirmeyi dener, destekleyen tarayıcıda ses çıkışını değiştirir. Desteklenmeyen cihazda fiziksel çıkış sistem ayarlarından seçilir. Küçültülmüş arama çubuğu, odanın küçük penceresiyle aynı tutamaçtan sürüklenebilir veya yukarı/aşağı ok tuşlarıyla taşınabilir; ekran sınırlarında tutulur.

Özel mesajlar gönderilmeden önce hesap bazlı cihaz kuyruğuna kaydedilir. Mesaj metni ve yanıt bilgisi, sunucu onayına kadar tarayıcı depolamasında açık olarak bulunur; tarayıcı verileri temizlenirse bekleyen mesajlar kaybolur. Uygulama açıkken bağlantı geri geldiğinde mesajlar her sohbet için sırayla yeniden gönderilir; uygulama kapalıysa sonraki açılışta devam eder. Ücretli başlangıç için onay gerekir; reddedilen veya sunucunun kabul etmediği mesajlar gösterilir ve elle yeniden denenebilir. Her mesajın ayrı işlem kimliği ve onaylanmış koşulları yeniden denemelerde korunur; aynı metinle yazılmış iki mesaj ayrı işlemlerdir. Eski sürümde sonucu belirsiz kalan bir mesaj aynı içerikle yeniden gönderilirse önceki işlem kimliği ve koşulları devralınır.

Mevcut izinli abonelik uygulama açılınca geçerli hesaba/oturuma tekrar kaydedilir. Hesaptan çıkıldığında sunucu artık geçersiz oturuma göndermez. Teslimat için internet, çalışan API ve işletim sistemi izni gerekir; sessiz/Focus modu ve platform kısıtları geçerlidir. Ayrıntılar ve yayın sonrası gerçek cihaz kontrolü için backend README'sindeki Web Push bölümüne bakın.

YouTube oynarken sekmenin arka plana alınması veya odanın uygulama içinde küçültülmesi, tarayıcının yerel duraklatma olayını diğer katılımcılara durdur/konum değişikliği olarak göndermez. Oynatma tarayıcı izin verdiği sürece sürdürülür; engellenirse aynı arka plan geçişinde tekrar tekrar başlatılmaz. Geri dönüldüğünde oynatıcı güncel oda konumuna senkronlanır; odadan gelen gerçek durdur komutu korunur. Mobil tarayıcı, WebView veya işletim sisteminin ekran kilidi/uygulama askıya alma kısıtları aşılamaz; kesintisiz arka plan ve kilit ekranı oynatması garanti edilmez.

Küçültülmüş oda çubuğundan YouTube oynat/duraklat ve mikrofon aç/kapat kullanılabilir; önceki/sonraki simgeleri sıradaki konuma ve yetkiye göre gösterilir. Normal public odalarda sonraki şarkıya yalnızca kurucu/moderatör veya mevcut yönetici yetkisiyle geçilebilir; Şarkı Dinle odasının şarkıyı ekleyen kişiye ait geçiş yetkisi korunur. YouTube bitiş bildirimleri sunucudaki oynatma konumu ve doğrulanmış video süresiyle kontrol edilir; yerel oynatıcıyı sona sürüklemek erken bitiş olarak kabul edilmez. Süre doğrulanamazsa şarkı otomatik olarak kaldırılmaz. `/minimized-room-seed-preview.html` geliştirme adresinde bu kontroller örnek verilerle denenebilir; gerçek oda veya mikrofon bağlantısı açılmaz.

Oda mikrofonu, sekme/oda küçültüldüğü veya SignalR geçici olarak koptuğu için uygulama tarafından kapatılmaz; mevcut WebRTC ses izi korunur ve tekrar odaya katılınca açık mikrofon durumu sunucuya yeniden bildirilir. SignalR'ın kısa yeniden bağlanma denemeleri tükenirse, daha önce katılınan oda için 5 saniye arayla yeniden bağlantı denenir; uygulamaya dönüşte ve ağ geri geldiğinde bekleyen süreyi doldurmak gerekmez. Bu yeni bağlantılardan önce geçerli oturum doğrulanır; taşıma hataları yeniden denenir, oturum/yetki reddi veya odaya yeniden kabul edilmeme durumu açık hata olarak gösterilir ve mikrofon kapatılır.

Sistem mikrofon izini sonlandırdıysa uygulama görünür ve oda bağlantısı hazır olduğunda, önceki açık mikrofon mevcut izinlerle yeniden alınır; cihaz hatası görünür biçimde bildirilir. Kullanıcının kapattığı mikrofon kendiliğinden açılmaz; susturma, ses yetkisi/süresi kaybı, odadan çıkarılma, oturum değişimi, oda kapanması ve çıkış korunur. Kamera geçici bağlantı kaybında önceki gibi kapatılır. Sunucunun oda/koltuk geri dönüş süreleri değişmez; dolmuş süre veya alınmış bir koltuk otomatik olarak aşılmaz. Mobil işletim sisteminin arka planda mikrofon erişimini, JavaScript'i ya da WebRTC'yi askıya alması engellenemez; bu iyileştirme kesinti sonrası geri kazanım içindir, kilit ekranında kesintisiz ses veya sunucuda kesintisiz üyelik garantisi değildir.

Asıl Admin yalnızca `admin-gold`, `admin-crimson` ve `admin-sovereign` avatarlarını; atanan adminler yalnızca ilk ikisini seçebilir. Normal üyeler yönetici avatarlarını seçemez. Hesap API'si ve oda bağlantısı da bu kuralları doğrular; adminler kullanamayacakları normal avatarları satın alamaz. Seçilmiş avatarlar herkese gösterilir.

Avatarlar başlangıçta tek **Genel** grubunda ve ücretsizdir. Avatarlar menüsüne erişimi olan adminler grup oluşturabilir, adını değiştirebilir ve her avatara ayrı grup/altın fiyatı atayabilir; 0 altın ücretsizdir. Yüklenen görseller de aynı ayarları destekler. Avatar seçiminde yalnızca kullanıcının rolüne uygun, kaldırılmamış avatar içeren gruplar sekme olarak gösterilir. Önceden edinilen avatarlar sonradan ücretlense de yeniden satın alınmaz.

Avatar ayarlarında bir oda teması paket olarak eşleştirilebilir. Paket, avatar seçiminde gösterilir; seçili avatarla oda oluşturulurken arka plan ve oda kartı önizlenir. Arka plan otomatik uygulanır ve oda için ayrıca ücret alınmaz. Kaldırılan temalar uygulanmaz.

Yönetim paneli yalnızca izin verilen menüleri yükler ve gösterir. Asıl Admin, **Admin yönetimi** bölümünden üye e-postasıyla admin atar; menü kutularıyla yetkileri günceller veya adminliği kaldırır. Atanan adminler admin yönetimine erişemez.

Normal public odalarda `public-rooms` yetkili admin, **Oda ayarları → Koltuk sayısı** üzerinden 2–20 koltuk seçebilir; dolu koltukların altına inilemez. `public-rooms` veya `ban` menü yetkili admin kişinin profilinden odadan çıkarabilir. `ban` yetkili admin ayrıca **Public oda engeli** ile 1/3/6/12 saat veya serbest pozitif tam gün sayısı belirleyerek hesabı çıkarıp tüm public odalara girişini engeller. Gün seçeneği aylık/uzun süreler için de kullanılabilir; politika gün üst sınırı yoktur. Özel odalar ve aynı interneti kullanan diğer hesaplar etkilenmez; IP engeli uygulanmaz. Engeller mevcut **Aktif banlar** listesinden kaldırılır. Sıradan oda moderatörleri bu global admin yetkilerini kazanmaz.