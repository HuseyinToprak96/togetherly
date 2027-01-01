# GatherMates backend

ASP.NET Core 10 API: public/private oda yönetimi, arkadaşlıklar, davetler, oda izinleri, süreli public oda üyeliği, sıra (queue), canlı oynatma senkronu, sohbet ve WebRTC sinyalleşmesi. Veriler Firebase Realtime Database'de saklanır; derlenmiş frontend `wwwroot` içinden sunulur.

Önbellek: `wwwroot/assets` altındaki içerik özeti taşıyan dosyalar bir yıl `immutable` olarak sunulur; `index.html` her açılışta yeniden doğrulanır. İstemci, oda teması ve avatar kataloglarını bellekte 15 saniye tutar, eşzamanlı istekleri birleştirir ve katalog değişiklik bildirimlerinde önbelleği temizler. Kişiye/işleme bağlı API yanıtları ve Firebase'deki yetkili ücret/bakiye doğrulamaları bu önbelleğe alınmaz.

Oda içi kişi beğenileri hesaplar arasında kalıcıdır: her hesap başka bir hesabı bir kez beğenebilir ve beğenisini geri alamaz. Profil sayısı oturum açılışında yüklenir; odada ilk kez görülen üyelerin sayısı oturum boyunca önbellekte tutulur ve canlı güncellenir. Canlı abonelik yalnızca aynı odada bulunan bir üye için başlatılabilir; bağlantı koparsa mevcut oda yeniden eşitlenir ve diğer üyeler tekrar görüldüklerinde yenilenir. Önceki yalnızca oda belleğinde tutulan beğeniler geriye dönük kurtarılamaz. Firebase `memberLikes` yolu yalnızca servis hesabına açık olmalıdır.

## Çalıştırma

```powershell
# Firebase Console'dan Realtime Database URL'si ve servis hesabı JSON anahtarı gerekir.
$env:Firebase__DatabaseUrl = "https://<veritabani-adin>.firebasedatabase.app"
$env:Firebase__ServiceAccountJsonBase64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\Downloads\firebase-service-account.json"))
dotnet run --project WatchTogether.Api   # http://localhost:5287
```

Servis hesabı JSON anahtarını kaynak koda veya tarayıcıya koymayın. Hesaba Firebase Realtime Database Admin IAM rolü verin. Development ortamında Swagger: `/swagger`.

## REST

### Günlük görevlerin durumu

Görev ayarları ve kullanıcı ilerlemeleri Firebase'de saklanır. `GET /api/daily-tasks` kullanıcının sıralı listesini ve ilerlemesini, `GET /api/daily-tasks/status` görevlerin açık olup olmadığını, yeni görev durumunu ve kalan ücretsiz eşleştirme hakkını döndürür. Görevler Türkiye saatiyle 12.00'de yenilenir; 1–10. görevler sırasıyla 1–10 altın verir. Yönetici `social` menüsünden `/api/admin/daily-tasks` uçlarıyla sonraki listenin görev hedeflerini ayarlayıp görevleri açıp kapatabilir; ilerleme uçları kullanıcılara göre sayfalanır. Görev ilerlemesi ve altın bakiyesi/işlem kaydı aynı cüzdan güncellemesinde atomik olarak işlenir.

Günlük bulmacayı doğru tamamlayan üyeye oyun başına 1 altın anında eklenir. Günlük sıralama kapanınca her oyunun en iyi süresini paylaşan birincilere 49 ek altın verilir (toplam 50); kalan tamamlayanlar katılım altınını alır. Katılım ve birincilik işlemleri dönem/oyun/hesap anahtarlarıyla idempotenttir ve günlük ödül uzlaştırıcısı başarısız dağıtımları tekrar dener.

Etkinlikler kullanıcı cüzdanındaki Firebase outbox'ına yazılır; işaretli kullanıcılar ve periyodik cüzdan taramasında bulunan işaretsiz kayıtlar arka plan hizmetince yeniden başlatma sonrası da işlenir. İlerleme artışı ve kuyruktan silme aynı cüzdan güncellemesinde atomiktir. Oda süresi ve canlı arama süreleri beş saniyelik örneklerle ölçülür; oyun ve mesaj etkinlikleri tekilleştirilir. Firebase'e henüz yazılmamış bellek olayları sunucu kapanırsa kaybolabilir.

`pair-match` ödülü yalnızca 101, ikili 101 veya bayrakla oyuna katılma görevlerinde seçilebilir. 101 eşleştirme tarifesi sıfırsa altın veya ücretsiz hak tüketilmez. Ücretli eşleştirmede her oyuncunun hakkı ya da ücreti cüzdanda atomik olarak ayrılır; ikili eşleştirmede ayrılabilecek ücret oyuncunun onayladığı üst sınırı aşmaz. Başlatma sırasında yakalanan hatalarda ayrılan haklar ve altın iade edilmeye çalışılır. Süreç kesilmesi veya Firebase iade hatası sonrası bu ödemeler için kalıcı kurtarma henüz yoktur; ayrıca grup 101'de diğer oyuncuların ayrı ücret onayı bulunmaz. Diğer ödül türleri günlük sese çıkış, süre uzatma ve arkadaş isteği haklarına uygulanır.

### Günlük İz Rotası ve Sayı Örgüsü yarışmaları

`GET /api/daily-games` günlük ortak bulmacaları ve tamamlanan her oyun için ilk beş sırayı verir. `zipLeaderLimit` ve `sudokuLeaderLimit` sorgu parametreleri ilgili sıralamanın baştan kaç kişi döndüreceğini ayrı ayrı belirler; `hasMoreLeaders` daha fazla sonuç olup olmadığını gösterir. Sıralamalar ilgili bulmacayı tamamlamamış hesaplara gösterilmez. Bulmacalar Türkiye gününe göre oluşturulup Firebase'e kaydedilir; o gün tüm oyuncular aynı İz Rotası ve 6×6 Sayı Örgüsü panolarını görür. Sayı Örgüsü'nde her kutu 2×3 hücrelidir; gizli çözüm istemciye gönderilmez. API'deki mevcut oyun kimlikleri sırasıyla `zip` ve `sudoku` olarak korunur. Üye `POST /api/daily-games/{zip|sudoku}/start` ile günde bir kez zamanlı deneme başlatır; yarım kalan tahta aynı hesap ve tarayıcıda korunur. `POST /api/daily-games/{zip|sudoku}/complete` gönderilen yolu veya 36 hücrelik sayı tablosunu sunucuda doğrular ve süreyi sunucu başlangıç/bitiş zamanlarından hesaplar. Atanmış adminler resmi ilk denemeden sonra sınırsız pratik yapabilir; pratik sonuçları sıralamayı ve ödülleri etkilemez. Yanlış çözüm denemeyi bitirmez. Günlük dönem Türkiye saatiyle 12.00'de değişir.

Yeni üretilen Sayı Örgüsü bulmacalarında kolay, orta ve zor sırasıyla 10, 14 ve 18 boş kare içerir; her satır, sütun ve 2×3 kutuda en az iki başlangıç rakamı bulunur. Bulmacalar tek adaylı kareler sırayla doldurularak tahmin gerektirmeden çözülebilir ve tek çözümleri vardır. Zor seviye yaklaşık 90 saniye hedefi için başlangıç ayarıdır; gerçek süre oyuncuya, cihazına, bağlantıya ve yardım cezalarına bağlıdır ve hedefin oyuncu sonuçlarıyla kalibre edilmesi gerekir. Yönetim analizlerindeki ortalama tüm zorlukları birleştirir, yalnızca tamamlayanları içerir ve yardım cezası ile oyundan uzak kalınan süreyi de kapsar. Mevcut yayınlanmış bulmacalar ve önceden kaydedilmiş taslaklar değiştirilmez; gelecekteki bir taslak için yeni düzeni kullanmak istenirse yönetim panelinden ilgili zorluk yeniden üretilmelidir.

İz Rotası zorluğu her gün otomatik olarak kolay, orta veya zor seçilir ve buna göre 5×5, 6×6 veya 7×7 oluşturulur; yönetici yayın öncesi zorluğu değiştirebilir. Mevcut bulmacalar ve devam eden denemeler korunur. İstemciler büyük tahtaları desteklediklerini `zipBoardVersion=2` ile belirtir; eski istemcilere büyük tahta yerine güncelleme uyarısı verilir.

Sosyal özellikler yetkisi olan yöneticiler ayrı Günlük oyunlar menüsünden yayınlanmamış bir tarih seçip iki oyunu üretebilir veya düzenleyebilir. Seçilen tarihin taslakları Firebase'e kaydedilir ve onaylanmasa da o tarihte Türkiye saatiyle 12.00'de yayınlanır. `GET /api/admin/daily-games?period=yyyyMMdd` seçilen tarihin taslaklarını hazırlar; geçmiş veya başlamış dönemler değiştirilemez. Tarih seçilmezse sıradaki yayın dönemi kullanılır.

Her oyunda en kısa doğru süreyi yapan herkes ödül alır; eşit en iyi süreler aynı dereceyi ve ödülü paylaşır. Bir oyunda birinci olan ve önceden aktif günlük oda kartı bulunmayan oyuncuya günlük kart verilir; aktif günlük kartı varsa ödül kalıcıdır. İki oyunda da birinci olan, önceden günlük kartı yoksa bir günlük ve bir kalıcı kart; varsa iki kalıcı kart kazanır. Ödüller dönem başına kalıcı bir dağıtım planına yazılır ve yeniden denemelerde idempotent biçimde tamamlanır. Bir oyunun sıralaması oyuncu o oyundaki kendi bulmacasını doğru tamamlayana kadar API ve arayüzde gizlidir; sonrasında yalnızca o oyunun sıralaması görünür. Sıralamaya giriş ve ödül için misafir olmayan hesap gerekir.

### Telefon bildirimleri (Web Push)

Üyeler, uygulamadaki zil menüsünden **Bildirimleri aç** seçeneğiyle yalnızca kendi cihazları için izin verir. HTTPS gerekir; iPhone/iPad'de iOS 16.4+ ve ana ekrandan açılan PWA gerekir. Apple geliştirici üyeliği veya Firebase Cloud Messaging anahtarı gerekmez.

- `GET /api/notifications/push` → `{ enabled, publicKey }`
- `PUT /api/notifications/push` → tarayıcının `PushSubscription.toJSON()` çıktısı (`endpoint`, `keys.p256dh`, `keys.auth`).
- `DELETE /api/notifications/push` → `{ endpoint }`; yalnızca giriş yapan hesabın kaydı kaldırılır.

Özel mesaj (otomatik yanıtlar dahil), arkadaşlık isteği, dürtme, oda daveti, özel odaya katılım ve cevapsız arama bildirimleri sunucudan gönderilir. Oda içindeki her sohbet mesajı/oynatma olayı push üretmez. Bu, uygulama kapalıyken canlı aramaya cevap verme/CallKit desteği değildir. Çevrim dışı kişiye arama başlatılamaz; bu denemeler cevapsız arama bildirimi üretmez. Çevrim içiyken çaldırılan ancak yanıtlanmayan aramalar bildirim üretmeye devam eder.

`Lib.Net.Http.WebPush` standart `aes128gcm` şifreli Web Push gönderir. VAPID anahtar çifti ilk kullanımda atomik olarak bir kez oluşturulur ve Firebase `webPush/vapid` altında korunur; deploy sırasında yeniden üretilmez. Bu yol ve `webPush/devices`, `webPush/accounts` verileri **yalnızca servis hesabına açık** olmalıdır; Firebase istemci read/write kuralları bunlara erişim vermemelidir. Private key ve abonelik URL/anahtarları hiçbir public API yanıtında veya logda yer almaz. Yedekleme ve anahtar güvenliği mevcut veritabanı yönetiminin parçasıdır; anahtar silinirse cihazlarda yeniden abonelik gerekir.

`WebPush__Enabled=false` ile özellik kapatılabilir (varsayılan açık). `WebPush__Subject` isteğe bağlı geçerli bir `mailto:` veya HTTPS iletişim adresidir; varsayılan `https://gathermates.com`. Bildirimler sunucudaki 512 öğelik sınırlı bellek kuyruğundan iletilir; kuyruk dolması/iletim hataları loglanır, mesaj gönderimi veya ödeme işlemi push servisinin yanıtını beklemez. Bu best-effort kuyruk yeniden başlatmada korunmaz; başarısız gönderimler kalıcı yeniden deneme kuyruğuna alınmaz. Push servisine verilen TTL bir saattir; teslimat ve zamanlama garantisi yoktur.

Abonelikler endpoint başına tek hesaba ve izin verilirken geçerli sunucu oturumuna bağlıdır; çıkış, oturum süresi dolması veya hesap oturum sürümü değişmesi eski oturumun bildirimlerini keser. Mevcut izinli abonelik uygulama açılınca güncel oturuma tekrar bağlanır. Hesap başına en fazla 20 cihaz; API IP başına 40 istek/dakika ile sınırlıdır. Yalnızca Apple/FCM/Mozilla/Windows push alan adlarına HTTPS istekleri gönderilir; yönlendirmeler izlenmez. 404/410 abonelikleri temizlenir. Kilit ekranında mesaj metni yerine yalnızca gönderen ve yeni mesaj bilgisi gösterilir.

Yayın sonrası gerçek iPhone'da iki hesapla uçtan uca doğrulayın: ana ekrandan giriş → zil → bildirimleri aç/izin ver → uygulamayı kapat → diğer hesaptan mesaj gönder → bildirime dokununca sohbeti kontrol et. Sonra bildirimleri kapatmayı ve hesaptan çıkınca eski hesaba ait push gelmemesini doğrulayın. Focus/OS ayarları bildirimi sessize alabilir veya geciktirebilir.

### Yönetim yetkileri

`Moderation:AdminAccountIds` içindeki mevcut hesaplar Asıl Admin olarak tüm menülere erişir. Yalnızca bu hesaplar `GET/PUT /api/moderation/admins` ve `DELETE /api/moderation/admins/{accountId}` ile admin atayabilir, menü yetkilerini değiştirebilir veya kaldırabilir. Atamalar Firebase `moderation/admins` altında saklanır. `PUT` gövdesi `{ "email": "uye@example.com", "menus": ["members", "avatars"] }` biçimindedir.

IP banı varsayılan olarak kapalıdır. Yalnızca Asıl Admin, Üyeler ekranında bir hesabın **halen bağlı olduğu** adresi seçip zorunlu gerekçeyle banlayabilir; kendi ağı ve yönetici hesabının bağlı olduğu ağ korunur. Aynı ağdaki diğer kişiler ve açık hesapları da etkilenir. IP cihaz kimliği değildir: paylaşılan ağdaki başka kişileri de engeller ve adres değişebilir. Aktif bağlantılar kapatılır; daha sonra banlı ağdan geçerli parolayla giriş yapan hesap da ayrıca banlanır. Yanlış parola hesap banı oluşturmaz. IP ve hesap banları ayrı ayrı kaldırılır; IP banını kaldırmak hesap banlarını kaldırmaz.

Bu özellik proxy zinciri canlı ortamda doğrulanmadan etkinleştirilmemelidir. `IpBans__Enabled=true` ve `IpBans__TrustedProxies__0`, `IpBans__TrustedProxies__1` gibi yapılandırmalarla yalnızca uygulamaya doğrudan bağlanabilen güvenilir proxy'lerin **tam IP adresleri** tanımlanır. Sunucu `X-Forwarded-For` zincirini sağdan inceler ve ilk güvenilmeyen genel adresi kullanır; soket eşinin güvenilmemesi, eksik/geçersiz zincir veya özel adres durumunda API erişimi güvenlik için reddedilir. Render'ın gerçek proxy adresleri ve zincir davranışı bu depoda doğrulanmamıştır; varsayılan yapılandırmayı canlıda açmayın. Güvenilir adresler değişirse yapılandırmayı güncellemek gerekir. Özelliği kapatmak mevcut IP ve hesap banlarının uygulanmasını da durdurur.

IP ve hesap banları Firebase'de `moderation/ipBans` ve `moderation/ipAccountBans` altında saklanır; bu yollar yalnızca sunucu servis hesabına açık olmalıdır. Banların önbelleği, eşzamanlama kilidi ve etkin bağlantılar işlem belleğindedir; özellik mevcut mimari gibi tek API örneği gerektirir. Firebase'deki kayıtları doğrudan dışarıdan değiştirmeyin.

`GET /api/moderation/me`, `isPrimaryAdmin`, `isAdmin` ve `menus` döndürür. Her yönetim isteğinde ilgili menü yetkisi yeniden doğrulanır; admin yönetimi devredilemez. Oyun kartları `games`, bot oda işlemleri `public-rooms`, tarifeler ve hediyeler `social` menüsüne bağlıdır. `ban` menüsü verilen adminler en fazla 24 saat ban uygulayabilir; eski ban moderatörlerinin 60 dakikalık sınırı korunur. Hiç menü verilmeyen adminler panel bölümlerine erişemez ama admin avatarlarını seçebilir. Asıl Adminin mevcut uygulama içi ayrıcalıkları otomatik olarak devredilmez.

`themes` yetkili adminler yeni uygulama görünümünü açabilir veya kapatabilir. Görünüm varsayılan olarak kapalıdır; açıkken kullanıcı profil menüsünden klasik veya yeni görünümü seçer. Tercih cihazda saklanır ve seçenek kapatıldığında silinmez. Gündüz ve gece geçişi yerel saate göre otomatik kalır.

Atanan adminler admin hesaplarını banlayamaz veya kurtarma koduyla devralamaz. Asıl Admin yalnızca `admin-gold`, `admin-crimson`, `admin-sovereign`; atanan adminler yalnızca `admin-gold` ve `admin-crimson` seçebilir. Adminler normal veya yüklenmiş avatar seçemez ve kullanamayacakları ücretli avatarları satın alamaz. Normal üyeler yönetici avatarlarını seçemez. Bu kurallar hesap API'sinde ve oda hub'ında doğrulanır; seçilmiş görseller herkese gösterilir.

### Oda içi public yönetimi

Normal public odada (`IsPublic=true`, `OwnerAccountId=null`) `public-rooms` yetkili admin, oda ayarlarından mevcut `PUT /api/admin/public-rooms/{roomId}/seats` yoluyla 2–20 koltuk seçebilir. Dolu koltuk sayısının altına inilemez. `public-rooms` veya `ban` yetkili admin `KickMember` ile kişiyi kalıcı oda engeli oluşturmadan çıkarabilir.

Asıl Admin `GET /api/admin/rooms` ile tüm açık oda türlerini görebilir ve `DELETE /api/admin/rooms/{roomId}` ile kapatabilir. Bu uçlar devredilmiş `public-rooms` yetkisini kabul etmez. SignalR oda girişi de Asıl Admin'in kilitli odalara katılmasına izin verir; kapanmış odalar için bu ayrıcalık geçerli değildir.

`BanPublicMember(targetConnectionId, hours, days, reason)` yalnızca `ban` menü yetkili adminlere açıktır; eski ban moderatörü yetkisi yeterli değildir. Saat 1/3/6/12 veya pozitif tam gün sayısı seçilir; gün için politika üst sınırı yoktur, yalnızca sayısal/tarih temsil sınırları geçerlidir. Neden 5–500 karakterdir. Kendini ve başka admin hesaplarını engelleme reddedilir. Bu oda içi işlem, paneldeki eski 24 saatlik hesap banı yolundan ayrı süre doğrulaması kullanır.

Engel mevcut `moderation/bans/{accountId}` kaydına yazılır; daha uzun mevcut süre kısaltılmaz. Yalnızca seçilen hesap tüm public odalardan sunucu tarafında çıkarılır, tekrar giriş hem katılım öncesinde hem oda kilidi altında reddedilir. Kullanıcı odasının kurucusu çıkarılıyorsa mevcut oda kapatma akışı kullanılır. `IsPublic=false` özel odalar ve diğer hesaplar etkilenmez; IP kaydedilmez veya engellenmez. Engel mevcut **Aktif banlar** listesinde görünür, `bans` menü yetkisiyle mevcut kaldırma işlemi kullanılır. Süresi biten kayıt erişimi engellemez.

### Avatar grupları ve fiyatları

`GET /api/avatars/catalog`, `removed`, `customAvatars`, `groups` (`id`, `name`) ve `options` (avatar kimliğine göre `groupId`, `price`, `themeId`) döndürür. Ayarı bulunmayan bütün avatarlar `general` (Genel) grubunda ve 0 altındır; Gece Kâşifi avatarlarının varsayılan paket teması `night-lounge` olur. Firebase kayıtları `settings/avatarGroups` ve `settings/avatarOptions` altındadır.

`avatars` menü yetkisiyle `POST /api/admin/avatar-groups` ve `PUT /api/admin/avatar-groups/{id}` isteklerinin `{ "name": "Koleksiyon" }` gövdesiyle gruplar oluşturulur veya yeniden adlandırılır. `PUT /api/admin/avatars/{avatarId}/settings`, `{ "groupId": "general", "price": 0, "themeId": "night-lounge" }` ile avatarın grubunu, fiyatını ve isteğe bağlı paket temasını kaydeder. `themeId: null` eşleşmeyi kaldırır; geçersiz veya kaldırılmış temalar reddedilir. Seçili avatarın kullanılabilir paket teması yeni odanın temasına ve ücretsiz oda etkinliklerine kaydedilir. Gruplar rol kısıtlarını değiştirmez.

Satın alma isteği `POST /api/auth/avatars/{avatarId}/purchase?expectedPrice=13` biçiminde onaylanan fiyatı gönderir. Güncel fiyat farklıysa 409 döner ve tahsilat yapılmaz; sahip olunan avatarlar tekrar ücretlendirilmez. Ücretsiz seçilen avatarların sahipliği de kaydedilir. Altın tekrar açıldığında artık ücretsiz olan geçici avatarlar sıfırlanmaz.

### Genel uç noktalar

Bir arkadaş, karşı taraf geri dürtene veya son başarılı dürtmesinden itibaren 24 saat dolana kadar yeniden dürtülemez. Kural ücretsiz ve ücretli dürtmelerde aynıdır; engellenen dürtme tahsilat yapmaz. Son dürtme `friendPokeStates/{sirali-hesap-cifti}` altında bildirimle aynı atomik güncellemede saklanır; bildirimi kapatmak veya arkadaşlıktan çıkarıp yeniden eklemek beklemeyi sıfırlamaz. `GET /api/friends` her arkadaş için `canPoke` döndürür; sunucu tekrar gönderim girişiminde `409` ile gerekçeyi bildirir. Aynı başarılı ücretli işlem kimliğinin tekrarı yeni dürtme/tahsilat sayılmaz.

- `GET /health`
- `GET /api/rooms/public` — yönetimin açık public odaları
- `GET /api/rooms/groups` — özel odalar bölümündeki herkese açık kullanıcı odaları
- `POST /api/rooms` `{ "hostName": "Ayşe", "name": "Film gecesi", "isPublic": true }` — herkese açık katılımlı kullanıcı odası oluşturur; oda özel odalar bölümünde görünür
- `POST /api/rooms` `{ "hostName": "Ayşe", "name": "Film gecesi", "isOneToOne": true, "invitedFriendAccountId": "<friend-id>" }` — seçilmiş bir arkadaşla sınırlı özel oda oluşturur
- `GET /api/rooms/{id}`, `GET /api/rooms/by-code/{code}`
- `GET/POST /api/rooms/{roomId}/queue`, `DELETE /api/rooms/{roomId}/queue/{itemId}`
- `POST /api/auth/register`, `POST /api/auth/login` — üyelik ve giriş. Kayıt için 18+ beyanı (`isAdultConfirmed: true`) zorunludur; doğum tarihi istenmez veya saklanmaz.
- `GET /api/auth/me`, `POST /api/auth/logout` — Bearer oturumu
- `GET /api/rooms/mine`, `DELETE /api/rooms/{roomId}` — kullanıcının odaları ve oda silme. Erişilebilir özel oda özetleri kurucu bilgisi ve o an odadaki katılımcıların ad ve avatarlarını içerir.
- `GET /api/friends`, `POST /api/friends/requests`, `POST /api/friends/requests/{accountId}/accept`, `DELETE /api/friends/{accountId}` — arkadaş kodu ve karşılıklı istek/kabul akışı
- `GET /api/social/features`, `GET /api/social/tariffs` — sosyal özelliklerin durumu, ücretleri ve süreleri
- `PUT /api/admin/social/features/{feature}`, `PUT /api/admin/social/tariffs/{feature}` — sosyal özellik ve tarife ayarları; yalnızca admin
- `GET /api/gifts`, `PUT /api/admin/gifts` — 20 hediye tarifesi; değiştirme yalnızca admin. Tutar 1–1000000, kesinti 0 ile tutardan küçük bir tam sayıdır.
- `GET /api/messages/{friendId}/access` — seçilen arkadaşla geçerli mesajlaşma hakkı ve güncel tarife
- `GET /api/rooms/invitations` — gelen oda davetleri
- `POST /api/rooms/{roomId}/invitations` — kurucu veya davet yetkili moderatör tarafından arkadaş daveti
- `PUT /api/rooms/{roomId}/permissions` — yalnızca kurucu, odadaki üyeye davet/çıkarma yetkisi atayabilir
- `PUT /api/rooms/{roomId}/camera-permissions` — yalnızca kurucu başka bir üyeye kamera izni verir veya kaldırır
- `GET /api/config/ice` — WebRTC ICE sunucuları (`Ice:Servers` ayarından)
- `GET /api/youtube/search?q=...` — YouTube Data API v3'te gömülebilir videoları arar; sunucu `YouTube:ApiKey` ayarını kullanır. IP başına 20 istek/dakika.

## SignalR hub: `/hubs/room`

İstemci → sunucu: `JoinRoom(code, displayName)` (oda anlık görüntüsü döner), `LeaveRoom`, `TakeSeat`, `LeaveSeat`, `AddSeat`, `RemoveSeat(index)`, `MoveToListener(connectionId)`, `ExtendMyTime` (+500 saniye), `SendChat`, `AddToQueue(url)`, `PlayYouTubeNow(videoId, title, author)` (sıraya eklemeden oynat), `RemoveFromQueue`, `PlayItem`, `UpdatePlayback({itemId, playing, position})`, `Next(currentItemId)`, `StartCountdown`, `SetMedia(mic, cam)`, `KickMember(targetConnectionId)`, `Signal(targetConnectionId, payload)`.

Sunucu → istemci: `memberJoined`, `memberLeft`, `memberUpdated`, `memberExpired`, `roomClosed`, `permissionsChanged`, `removedFromRoom`, `queue`, `currentItem`, `playback`, `chat`, `countdown`, `signal`, `roomDeleted`.

Odalara SignalR oturum belirteciyle yalnızca üyeler katılabilir; eski misafir oturumları reddedilir. Tek arkadaşla sınırlı özel odalara yalnızca kurucu ve oluşturma sırasında seçilen arkadaş katılabilir. Herkese açık kullanıcı odaları özel odalar bölümünde görünür. Kurucu koltuğundan kalkarsa veya ses süresi dolarsa oda kapanır; bağlantı kesintisinde koltuğuna dönmesi için 30 saniye tanınır.

Kurucu ilk koltuğa normal ses kullanım kurallarıyla oturur. Kurucu ve moderatör diğer tüm koltukları silebilir; silinen koltuktaki kişi dinleyiciye iner. Kurucu konuşmacıyı dinleyiciye indirebilir; kurucu ve moderatör konuşmacı veya dinleyiciyi odadan çıkarabilir. Çıkarma hesap kimliğine ve yalnızca ilgili odaya uygulanır; kurucu `GET /api/rooms/{roomId}/blocked` ve `DELETE /api/rooms/{roomId}/blocked/{accountId}` ile listeyi yönetir. Her kurucunun aynı anda en fazla bir açık kullanıcı grup odası olabilir. Özel odalarda kamerayı kurucu ve yalnızca onun izin verdiği üyeler açabilir; WebRTC medya akışı doğrudan cihazlar arasında olduğundan değiştirilmiş bir istemcinin mevcut bağlantıda medya göndermeye devam etmesi sunucu tarafından kesin olarak engellenemez.

Oynatma durumu `{ itemId, playing, position, updatedAt }` olarak tutulur; istemciler sunucu saat farkını hesaba katarak beklenen konumu hesaplar ve sapmayı düzeltir. Canlı durum (kimler çevrimiçi, oynatma, son 100 mesaj) bellektedir; üyelikler, odalar ve video sırası Firebase Realtime Database'dedir.

Sosyal işlemler varsayılan olarak ücretsizdir; arama ve mesajlaşma süresi varsayılan olarak sınırsızdır. Ücretli işlemlerde onaylanan tarife ve işlem kimliği sunucuya gönderilir. Ödemeler ve bekleyen işlem kayıtları Firebase'de saklanır; kesinti sonrası bekleyen işlemler yeniden işlenir. Canlı aramalar ve eşzamanlama kilitleri sunucu belleğinde olduğundan mevcut yapı tek API örneğiyle çalıştırılmalıdır.

Oda oluşturma tarifeleri herkese açık kullanıcı odaları ve iki kişilik odalar için ayrıdır. İki kişilik odalarda YouTube ve her oyun ayrı fiyatlandırılabilir; ilk ücretli açılışta onaylanan tutar işlemi başlatandan alınır ve satın alma oda için saklanır. `GetActivityPrice`, `SetYouTubeEnabledWithPrice` ve `SetActiveGameWithPrice` güncel fiyat onayıyla çalışır; yarım kalan ödemeler yeniden işlenir ve silinmiş oda için tahsil edilen tutar iade edilir. Tüm yeni tarifeler varsayılan olarak sıfırdır.

`gold` özelliği varsayılan olarak açıktır ve sosyal özellik yönetiminden değiştirilebilir. Kapalıyken kullanıcıya sunulan ve yeni işlemlerde uygulanan ücretler sıfırdır; özel odalar bölümündeki herkese açık çoklu kullanıcı odası açmak için oda kartı gerekliliği devam eder. Yönetici tarifeleri değiştirebilir ve kayıtlı değerler açılınca tekrar geçerli olur. Önceden başlatılmış ödeme kayıtları mutabakat için korunur; ödeme kaydı oluşmamış bekleyen arama ve davetler kapalıyken ücretsiz yanıtlanır. Geçici seçilmiş ücretli avatarlar yeniden açılışta varsayılana döner; satın alınmış avatarlar korunur.

Altın satın alma ayrı `gold-purchase` ayarıyla yönetilir ve varsayılan olarak kapalıdır; kapalıyken cüzdan paket listesi boş döner ve checkout endpoint'i isteği reddeder. Oda profillerinden üye hesabına tek altın gönderimi, mevcut altın cüzdanlarına idempotent gönderici/alıcı işlemleri olarak kaydedilir. Hediyeler kapalı altın özelliğinde gönderilemez. Oda sunucusundaki `SendGift`, hediye kimliğiyle istemcideki tarifenin tutarını ve kesintisini alır; ayarlar değişmişse tahsilat yapmadan isteği reddeder. Hediye tarifeleri Firebase'de saklanır ve altın kapalıyken de yönetilebilir.

Arama süresi dolduğunda sunucu sinyallemeyi durdurur ve istemcilere aramayı kapatma bildirimi gönderir. Ses doğrudan WebRTC ile aktığı için değiştirilmiş bir istemcinin mevcut medya bağlantısını sürdürmesi sunucu tarafından kesin olarak engellenemez. Arama kabulünün ödeme kaydı Firebase'e yazılamadan kesinti olması durumunda kurtarma işlemi ücreti iade edebilir.

Başlık/küçük resim YouTube, Spotify, SoundCloud ve Vimeo'nun anahtarsız oEmbed uç noktalarından alınır; ulaşılamazsa varsayılan başlık kullanılır.

YouTube araması için API anahtarı sunucuya `YouTube__ApiKey` ortam değişkeniyle verilir; anahtar tarayıcıya gönderilmez. Ücretsiz kota ve kurulum için kök README'ye bakın.
Yeni yıl dileği görüntülemeleri mevcut işlem günlüğüne, sunucunun doğruladığı dilek metni ve oturum kimliğiyle kaydedilir. Giriş yapmamış ziyaretçiler anonimdir; istek hesabı mevcut oturumla eşleşmezse kayıt reddedilir. Dilek kataloğu frontend ve API tarafından aynı JSON kaynağından kullanılır; kayıtlar mevcut işlem günlüğünün erişim ve saklama kurallarına tabidir.
