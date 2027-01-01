# Togetherly proje rehberi

Bu belge, Togetherly deposuna yeni katılan geliştiricilerin uygulamayı hızlıca kurması, mimariyi anlaması ve doğru dosyada değişiklik yapması için hazırlanmıştır. Depodaki mevcut iç sınıf ve proje adları `WatchTogether` olarak kullanılır; kullanıcıya görünen ürün adı Togetherly'dir.

## 1. Ürün özeti

Togetherly arkadaşların odalarda buluşarak:

- sesli/görüntülü konuşmasını,
- YouTube ve desteklenen diğer oynatıcılarla içeriği eşzamanlı izlemesini,
- sohbetleşmesini ve bire bir mesajlaşmasını,
- özel/public oda davetlerini ve arkadaşlık akışını,
- Tavla, Eşini Bul, Tabu ve diğer oyunları,
- ekran paylaşımını,
- cüzdan, sosyal özellik, tema, avatar ve yönetim işlemlerini

sağlayan bir React + ASP.NET Core uygulamasıdır.

## 2. Mimari

```text
Tarayıcı / PWA / Capacitor
  React + TypeScript
    |-- REST /api/* ----------------> ASP.NET Core Controller'ları
    |-- SignalR /hubs/room ---------> oda, oyun, sohbet, eşzamanlama
    |-- SignalR /hubs/private-call -> bire bir sesli arama
    `-- WebRTC ----------------------> kullanıcılar arası ses/görüntü/ekran

ASP.NET Core
  |-- Firebase Realtime Database -> hesaplar, odalar, mesajlar, ayarlar
  |-- YouTube Data/oEmbed API ----> arama, süre ve oynatıcı bilgisi
  |-- iyzico Checkout ----------- -> altın ödeme doğrulaması
  `-- Web Push ------------------ -> çevrim dışı bildirimler
```

### Kalıcı ve canlı durum

- **Firebase'de kalıcı:** hesaplar, oturumlar, arkadaşlıklar, odalar, mesajlar, kuyruklar, bildirim abonelikleri, engeller, cüzdanlar, sosyal ayarlar ve tema/avatar ayarlar.
- **Sunucu belleğinde canlı:** katılımcılar, oda sohbeti, oynatma durumu, oyun oturumları, aramalar ve kısa süreli işlem/otorizasyon kayıtları.
- Sunucu yeniden başlatıldığında canlı oda, oyun ve arama durumu kaybolur; kalıcı veriler Firebase'den yeniden kullanılabilir.

Bu ayrımı yeni özellik tasarımında göz önünde bulundurun: sunucu belleğine yazılan verinin yeniden başlamadan sonra korunması beklenmemelidir.

## 3. Dizin haritası

| Konum | Görevi |
|---|---|
| `frontend/src/components` | Lobby, Room, mesajlar, profil, oyunlar, arama ve yönetim bileşenleri |
| `frontend/src/lib` | REST istemcisi, SignalR hook'ları, WebRTC, oynatıcı adaptörleri, ortak tipler |
| `frontend/src/main.tsx` | React giriş noktası |
| `frontend/src/App.tsx` | Üst düzey ekran yönlendirmesi |
| `backend/WatchTogether.Api` | HTTP API, SignalR hub'ları, canlı oda ve oyun mantığı |
| `backend/WatchTogether.Application` | Uygulama sözleşmeleri ve medya sağlayıcı arayüzleri |
| `backend/WatchTogether.Domain` | Alan varlıkları ve ortak modeller |
| `backend/WatchTogether.Infrastructure` | Firebase, oda, veri ve medya sağlayıcı uygulamaları |
| `backend/WatchTogether.Admin.Tests` | Yönetim ve ilişkili davranışların executable testleri |
| `backend/WatchTogether.Backgammon.Tests` | Tavla motoru executable testleri |
| `backend/WatchTogether.MemoryMatch.Tests` | Eşini Bul motoru executable testleri |
| `extension` | Desteklenen yayın sekmelerinin oynatma senkronizasyonu için tarayıcı eklentisi |
| `Dockerfile`, `render.yaml` | Tek container derleme, yayınlama ve Render yapılandırması |

## 4. Frontend akışı

Asıl Admin, Admin yönetiminde renkli roller oluşturup her rolün erişebileceği yönetim menülerini seçebilir; Üyeler bölümünden bir kullanıcıya birden fazla rol atanabilir. Kullanıcı listesinde avatar, kullanıcı adı, e-posta ve renkli rol rozetleri görünür. Kullanıcının rol menüleri birleşir; bir yönetim menüsü yetkisi varsa panelde yalnızca yetkili olduğu bölümleri görür. Admin'e özgü özellikler ayrıca sistem Admin rolünü gerektirir; oda giriş yetkileri bu ayrımı korur. Eski kişiye bağlı admin atamaları ve menü izinleri otomatik aktarılmaz. Botlara rol, misafirlere Admin rolü atanamaz; rol yönetimi yalnızca Asıl Admin'e açıktır.

Kullanıcı adları ilk harf büyük, kalan harfler küçük olacak biçimde tutulur. Admin kelimesi ve küfürlü ifadeler kullanıcı adı olarak kabul edilmez. Bir kullanıcı adını değiştirdiğinde ad hemen güncellenir ve değişiklik Asıl Admin'in veya Üyeler menüsüne yetkili yöneticinin "Güncellenen kullanıcı adları" listesine düşer. Admin onay vermeden yeni ad kullanılmaya devam eder; "Uygunsuz" işaretlenen kullanıcıya `Uygunsuz` + 5 haneli sayı biçiminde geçici ad atanır. Bu geçici ad için bekleme süresi ve uygunsuz isimle süreden önce yeni ad seçmeye izin veren ayrı altın ücreti Sosyal özellikler ayarlarından yönetilir; varsayılan bekleme süresi 0 saattir.

- `main.tsx` React uygulamasını başlatır.
- `App.tsx` Lobby, Room, mesaj/profil ve `/admin` ekranları arasındaki üst düzey geçişi yönetir.
- `components/Lobby.tsx` oda seçimi ve oluşturma akışını, `components/Room.tsx` oda içeriğini oluşturur.
- `lib/api.ts` REST çağrıları ve oturum belirtecini ortaklaştırır.
- `lib/useRoom.ts` oda SignalR bağlantısını, oda olaylarını ve hub komutlarını yönetir.
- `lib/useCall.ts` oda içi WebRTC medya katmanını yönetir.
- `components/PrivateCall.tsx` bire bir sesli arama ekranını ve çağrı durumu/SignalR akışını yönetir.
- `lib/types.ts` ve `lib/games.ts` istemcide kullanılan oda/oyun modellerini tutar.
- Oda ekranı aktifken `Room.tsx`, oyun bileşenini `TabooGame`, `BackgammonGame`, `MemoryMatchGame` veya parkur bileşenlerinden seçer.
- Mobil/PWA ve Capacitor yapılandırması `vite.config.ts`, `.env.mobile`, `capacitor.config.ts`, `android` ve `ios` altındadır.

Yeni bir REST veya canlı özellik eklerken sunucu doğrulaması, istemci tipi, UI durumu ve hata gösterimi birlikte güncellenmelidir.

Public oda yönetimi yetkisi olan adminler lobideki yönetim odasına girdiklerinde oda içinde public oda kartlarını ve örnek oyunculu oyun önizlemelerini görür. Oda detayındaki görünür dinleme ayrı bir bağlantı kullanır; yönetim odası bağlantısı korunur ve dinleyici hedef odada admin olarak görünür. Başka oda oturumları sonlandırılır. Bir odaya geçip ayrılınca yönetim odasına dönülür. Oyun önizlemeleri yerel simülasyondur; gerçek oyun motoru veya canlı kullanıcılarla bağlantılı değildir.

İkili odada 101 paneli başlangıçta kapalıdır. Oyun menüsünden açılır; eşleşme daveti/kuyruğu veya masa geldiğinde de açılır. Beklerken kapatmak kişinin bekleyen onayını iptal eder; devam eden masayı kapatmak ise oyundan çıkmadan yalnızca paneli gizler.
İkili eşleşme masasında rakiplerin üzerindeki sessize alma düğmesi yalnızca kendi cihazınızdaki sesi kapatır; tekrar açılabilir ve bağlantı yenilense de masa boyunca korunur.

101 masasında oyuncular taşları iki sıralı ıstakada sürükleyerek veya taşı seçip sağa/sola taşıyarak düzenleyebilir; sıra kendilerindeyken taşı masanın ortasına sürükleyerek veya seçip atma düğmesini kullanarak atabilirler. **Seri diz** mevcut ardışık dizileri ve aynı sayılı renk gruplarını, **Çift diz** aynı renk ve sayı çiftlerini öne alır; diziliş yalnızca yereldir. Açılış için taşları seçip per olarak hazırlayın, gerekiyorsa okey taşının temsil edeceği renk ve sayıyı seçin; ardından seri veya çift açın. Açılmış perler seçilerek taş işlenebilir. Hamlelerin, açılış eşiğinin ve perlerin doğruluğunu sunucu belirler.

Public grup odası açmak için altın açıkken yapılandırılmış ücret veya oda kartı kullanılır. Ücret sıfırsa asıl admin dışındaki üyelerin kartı olması gerekir; bu kural altın kapalıyken de geçerlidir ve ikili odaları etkilemez. Kart bir oda için harcanır. Profilde günlük koltuk ve süre hakları ile kullanılabilir süreli/süresiz kartlar açıklamalarıyla gösterilir; altın kapalıyken ücretsiz haklar sınırsız görünür.

Yönetim sosyal ayarlarında kart dağıtımı kapatılabilir ve altın açık/kapalı durumları için günlük sayılar ayrı belirlenebilir (varsayılan 2 ve 5). Türkiye gününde, son 24 saatte aktif olan misafir ve bot olmayan hesaplara en fazla birer rastgele kart dağıtılır; günlük kota dolana kadar yeni aktif üyeler seçilebilir. Rastgele kartlar dağıtıldıkları andan itibaren 24 saat geçerlidir. Aktiflik, oturumlu istemcinin sosyal özellik ayarlarını düzenli yenilemesiyle kaydedilir. Üyeler menüsünden yöneticiler 24 saatlik veya süresiz kart tanımlayabilir. Kart işlemleri oda oluşturma işlem kimliğiyle ilişkilendirilir; başarısız işlemde kart iade edilir.

Üyeler menüsündeki toplu hak tanımlama, başlangıçtaki kayıtlı üyelere seçilen kartları, günlük ses/süre/arkadaşlık haklarını ve yetki varsa altını ekler; misafir ve botları dışlar. Günlük ek haklar işlemin başladığı Türkiye gününde geçerlidir; 24 saatlik kartların süresi her kart verildiğinde başlar. İşlem parça parça ilerler ve kesilirse aynı tarayıcıdan aynı işlem kimliğiyle yinelenmeden sürdürülebilir. Gün değişmişse günlük hakların sona erdiği belirtilerek devam için ayrıca onay istenir.

Günlük kartla açılan public grup odaları 24 saat sürer ve ses kullanımında kişisel süre uygulanmaz. Kurucu ayrıldığında 30 saniyelik dönüş hakkı vardır; dönmezse kuruculuk ikinci koltuktaki sesli üyeye, oda boşsa daha sonra ilk sese çıkan üyeye geçer. Süresiz kartla açılan odalar 2000 saniyeyle başlar; kurucu oda süresini kendi süre uzatma hakkıyla veya başka bir üye mevcut üye-süresi uzatma tarifesiyle uzatabilir. Üye katkısı kurucunun kişisel günlük süresini tüketmez; işlem kimliği oda süresi ve ödemeyi idempotent biçimde korur. Public ve ikili oda oluşturma, mevcut odaları etkilemeden yönetim sosyal ayarlarından ayrı ayrı kapatılabilir.

## 5. Backend akışı

- `WatchTogether.Api/Program.cs` yapılandırma doğrulaması, DI, CORS, hız sınırı, controller, static dosya, Swagger ve hub kayıtlarını yapar.
- `Controllers/` REST uçlarını; `Hubs/RoomHub.cs` oda olaylarını; `Hubs/PrivateCallHub.cs` bire bir arama sinyalleşmesini yönetir.
- `Realtime/RoomPresence.cs` canlı odaları; `Realtime/RoomLifecycleService.cs` oda yaşam döngüsünü; `Realtime/*Game.cs` oyun motorlarını tutar.
- `Infrastructure/RoomService.cs` oda kayıtlarını; `Infrastructure/Persistence/FirebaseRealtimeDatabase.cs` Firebase REST erişimini sağlar.
- `Api/Moderation/` ve `Api/Controllers/ModerationController.cs` ban/admin yetkilerini yönetir.
- `Api/Payments/` ve ödeme controller'ları iyzico mutabakatını ve cüzdan işlemlerini yürütür.

Bir oda katılım akışı:

1. İstemci odayı lobiden seçer veya kodla açar.
2. `useRoom` `/hubs/room` bağlantısını kurar ve `JoinRoom` çağırır.
3. `RoomHub` oturumu, oda erişimini, ban/kilit ve katılımcı durumunu doğrular.
4. Oda görüntüsü ve ilk olaylar istemciye döner.
5. Sonraki sohbet, koltuk, oynatma ve oyun olayları SignalR üzerinden yayınlanır.
6. Ses, görüntü ve ekran akışı WebRTC ile kullanıcılar arasında kurulur.

İlk bağlantı veya sonraki bağlantı kopması geçici olarak başarısız olursa oda ekranı yeniden dener; kullanıcı beklerken ana sayfaya dönebilir. Oturum reddedildiğinde veya odaya erişim sona erdiğinde otomatik yeniden giriş yapılmaz.

### İşlem günlüğü

Ana yönetici, yönetim panelindeki **İşlem günlükleri** bölümünde UTC tarihini, kullanıcıyı, odayı ve yalnızca hataları birlikte filtreleyebilir. Kayıtlar Firebase'de tutulur; bugünün dahil olduğu 90 UTC günü sorgulanabilir ve eski günler arka plan göreviyle silinir. Mesaj, form, istek gövdesi, belirteç, sorgu parametresi ve hata açıklaması kaydedilmez.

Analizler bölümündeki günlük aktif/pasif kullanıcı raporu yalnızca kullanıcı adı `Admin` olan ve Asıl Admin olarak yapılandırılmış hesaba açıktır; API bu kısıtlamayı ayrıca doğrular. Seçilen UTC gününde en az bir uygulama etkinlik kaydı bulunan bot olmayan hesaplar aktif, o gün kaydı olmayan ve gün sonuna kadar oluşturulmuş hesaplar pasif sayılır. Misafir profilleri türleriyle gösterilir; etkin kullanıcılarda o günün son kayıt zamanı yer alır. Rapor yalnızca son 90 UTC günü için alınabilir. Üyeler bölümünde, Türkiye saatiyle 12:00–ertesi gün 12:00 arasındaki dönemde ilk kez giriş yapan hesaplar Asıl Admin'e listelenir; aynı hesaptan dönemde bir bildirim üretilir. Yeni üye bildirimleri ise ayrıca Üyeler menüsünde sayılır ve bölüm açılana kadar dönem değişiminden bağımsız olarak korunur.

Yöneticilerin oda işlem kayıtları ve katıldıkları maçların ayrıntıları ile oyun analizi özetleri yalnızca asıl yöneticiye gösterilir. Yetkili atanmış yöneticiler public oda günlüklerinde diğer üyelerin kayıtlarını görmeye devam eder. Atanmış yönetici hesapları yetkileri kaldırıldıktan sonra da gizli kalır; bu koruma mevcut atamalar ve bu sürümden itibaren kaydedilen atamalar için geçerlidir. Daha önce kaldırılmış ve geçmişi kaydedilmemiş atamalar belirlenemez. Kimliği kaydedilmemiş olaylar hesapla ilişkilendirilemez; genel, kişiselleştirilmemiş toplu istatistikler filtrelenmez.

Günlük; değişiklik yapan HTTP isteklerini, başarısız HTTP isteklerini, bazı yüksek frekanslı iletim yöntemleri dışındaki SignalR çağrılarını ve oturum açmış kullanıcıların izin verilen ekran/etkileşim türlerini içerir. Arayüzde sabit etiketlerle “Günlük görevler bölümüne girdi”, “Altın geçmişine baktı” ve “Mikrofon koltuğuna oturdu” gibi açıklamalar gösterilir; mesaj veya form içeriği ve serbest kullanıcı metni kaydedilmez. Bazı işlemler yalnızca genel tür veya yöntem adıyla görünür; tüm hareketlerin ve başarılı GET isteklerinin kaydedilmesi garanti edilmez. İstek gövdesinden oda kodu okunmadığı için bazı işlemler oda filtresiyle ilişkilendirilemez. Form değerleri ve parola alanı hareketleri kaydedilmez. SignalR medya sinyalleri (`Signal`, `SignalTo`, `ScreenSignal`, `SendGamePlayer`) ve yazıyor bildirimleri yüksek frekans ve gizlilik nedeniyle hariçtir. Ekran olayları istemci bildirimi olduğundan doğrulanmış sunucu işlemi olarak değerlendirilmemelidir.

Kayıt yazılamazsa sunucu hatayı kendi günlüklerine yazar ve çalışan süreçteki hata sayısını yönetim ekranında gösterir; istemci olay uç noktası başarısızlık döndürür. Kalıcı kuyruk veya yeniden deneme garantisi yoktur: bağlantı kesintisi, uygulamanın kapanması, istemci hız sınırı veya Firebase kesintisi sırasında olaylar kaybolabilir. Sayaç süreç başına tutulur ve yeniden başlatmada sıfırlanır. Oda/kullanıcı seçenekleri yalnızca seçilen günde kimliği kaydedilmiş olaylardan oluşur. Düzenli izleme ve sunucu/Firebase günlüklerinin kontrolü gereklidir.

## 6. Geliştirme ortamı

### Gereksinimler

- .NET 10 SDK
- Node.js 20 veya üzeri
- npm
- Firebase Realtime Database
- Firebase servis hesabı JSON anahtarı
- İsteğe bağlı: YouTube Data API anahtarı, TURN sunucusu, iyzico hesabı

API başlangıcında Firebase ayarları zorunludur; eksik veya geçersiz değerlerde uygulama çalışmayabilir.

### Firebase ortam değişkenleri

PowerShell örneği:

```powershell
$env:Firebase__DatabaseUrl = "https://<database-id>.firebasedatabase.app"
$env:Firebase__ServiceAccountJsonBase64 =
  [Convert]::ToBase64String([IO.File]::ReadAllBytes("<firebase-service-account.json-yolu>"))
```

Servis hesabı JSON dosyasını depoya koymayın ve base64 değerini istemciye göndermeyin. Servis hesabına Firebase Realtime Database erişim yetkisi verilmelidir.

`appsettings.json` içinde varsayılan CORS kaynakları `localhost:5173`, `capacitor://localhost` ve `https://localhost` değerleridir. Üretim alan adını `Cors:Origins` altında ortam değişkenleriyle veya yapılandırmayla ekleyin.

### İsteğe bağlı API yapılandırması

| Anahtar | Kullanım |
|---|---|
| `YouTube__ApiKey` | YouTube arama ve süre doğrulama |
| `Moderation__AdminAccountIds` | Başlangıçtaki Asıl Admin hesap kimlikleri |
| `Ice__Servers` | TURN/STUN sunucuları |
| `Iyzico__ApiKey`, `Iyzico__SecretKey` | iyzico ödeme istemcisi |
| `Iyzico__BaseUrl` | Ödeme API tabanı |
| `Iyzico__CallbackUrl`, `Iyzico__ReturnUrl` | iyzico callback ve dönüş adresleri |
| `WebPush__Enabled`, `WebPush__Subject` | Web Push bildirimi |
| `Cors__Origins__0` | Ek CORS alan adı |
| `VITE_API_URL` | Frontend'in ayrı API adresi |
| `VITE_API_PROXY` | Vite geliştirme proxy hedefi |

Geliştirme için varsayılan API adresi `http://localhost:5287`; frontend adresi `http://localhost:5173`.

### Backend'i çalıştırma

PowerShell veya bash:

```bash
cd backend
dotnet run --project WatchTogether.Api
```

Geliştirmede Swagger `http://localhost:5287/swagger`, sağlık kontrolü `http://localhost:5287/health` adresinde açılır.

### Frontend'i çalıştırma

```bash
cd frontend
npm ci
npm run dev
```

API ayrı adreste çalışıyorsa frontend'te `.env.local` dosyasına `VITE_API_URL=http://localhost:5287` ekleyin. Vite proxy hedefini terminal ortamında `VITE_API_PROXY=http://localhost:5287 npm run dev` biçiminde değiştirebilirsiniz.

## 7. Derleme ve test

Frontend:

```bash
cd frontend
npm run lint
npm run build
```

Normal build çıktısı `backend/WatchTogether.Api/wwwroot` içine yazılır. Mobil build için:

```bash
cd frontend
npm run build:mobile
npm run cap:sync
```

`cap sync` Android/iOS Capacitor projelerini günceller.

Backend ve executable testleri depo kökünden çalıştırma:

```bash
dotnet build backend/WatchTogether.sln
dotnet run --project backend/WatchTogether.Admin.Tests
dotnet run --project backend/WatchTogether.Backgammon.Tests
dotnet run --project backend/WatchTogether.MemoryMatch.Tests
dotnet run --project backend/WatchTogether.ColorTurn.Tests
```

Bu test projeleri derleme sırasında kod çalıştıran konsol executable'larıdır; ortak `dotnet test` yapılandırması değildir.

Değişiklikten sonra en az ilgili build/testi çalıştırın. Oda, hub veya oyun protokolü değiştiyse istemcideki tip/hook davranışını ve sunucu doğrulamasını birlikte kontrol edin.

## 8. Yayınlama

Kök `Dockerfile`, React'i node imajında derleyip API `wwwroot` içine kopyalar; ardından tek ASP.NET Core image olarak yayınlar.

```bash
docker build -t togetherly .
docker run --rm -p 8080:8080 \
  -e ASPNETCORE_HTTP_PORTS=8080 \
  -e Firebase__DatabaseUrl="<firebase-url>" \
  -e Firebase__ServiceAccountJsonBase64="<base64-json>" \
  togetherly
```

`render.yaml`, Togetherly için Docker tabanlı Frankfurt bölgesinde web service tanımını ve gerekli Firebase/ödeme/YouTube ortam anahtarlarını içerir. Production için CORS, HTTPS, TURN, Web Push VAPID ve gerçek ödeme callback adreslerini yapılandırın.

Tek API örneği varsayımı canlı aramalar, eşzamanlama kilitleri ve anlık oda belleği için önemlidir. Birden fazla API örneğine ölçeklenmeden önce oda belleği ve arama registry'lerinin dağıtık hale getirilmesi gerekir.

101 Okey bayrakları, eşleşme kuyruğu ve masaları bellektedir; API yeniden başladığında kaybolur. Bayrak ve eşleşme ücretleri yönetim panelindeki işlem ücretlerinden gelir; varsayılan değer 0'dır. Bayrak ücreti bayrak başına, eşleşme ücreti oyuncu başına tahsil edilir; bayrak iptalinde iade yapılmaz. Oyun aktivasyon ücreti mevcut oda etkinliği ödeme akışını kullanır.

Aktif bayraklar, oda dışında bildirimlerin yanındaki bayrak düğmesinde listelenir. Sayaç aktif bayrakları gösterir; listede 101 Okey masası ile public odadaki oturan oyuncuların avatarları, koltuk dağılımı, 4 kişilik kuyruk doluluğu ve boş koltuk sayısı gösterilir. İkili odalarda eşleşme onay durumu, canlı eşleşme kuyruğundaki oyuncu/oda sayısı ve eşleşme bulundu bilgisi oyun ekranında görünür. Bayrak listesi odadayken gizlenir; bu gösterim uygulama içindedir, cihaz bildirimi değildir.

Oda kapandığında, 101 Okey kapatıldığında, dört farklı oyuncu oturduğunda veya odanın koltukları dolduğunda bayrak kaldırılır. Yer tekrar açılsa bile eski bayrak geri gelmez; oda yöneticisi gerekirse yeni bayrak açabilir.

Koltuklu public odalarda ses koltukları etkinlikler açıldığında aynı boyut ve konumda kalır; YouTube ve oyunlar koltukların altında kaydırılarak görüntülenir. Film ve Tabu modlarında koltuk değişiklikleri bu alandan yapılamaz.

### Renk Sırası

**Oyunlar → Renk Sırası** üzerinden ücretsiz masa açılır. İkili özel odada oda sahibi ve daveti kabul eden arkadaşı, eşleştirme beklemeden aynı masada oynar. Herkese açık veya kapalı özel grup odasında masa oda sahibi veya moderatör tarafından açılır ve 2–6 kişi oynayabilir. Oyuncular oyun masasına ayrı ayrı katılır; bu işlem oda ses koltuklarını değiştirmez. Yönetim panelinde üç oda tipinin görünürlüğü ayrı ayarlanabilir. Deste, eller ve hamleler sunucudadır; SignalR her bağlantıya yalnızca kendi elini verir.

İkili ve grup odalarında oyun tam ekran görünümünde açılır; oda üyeleri ve ses koltukları üstteki açılabilir bölümden kullanılabilir. Oyuncuların kapalı kartları ve toplam kart sayıları masada görünür. Sunucudan onaylanan normal ve cezalı çekişlerde kartlar tüm oyunculara sırayla, ses ve görsel efektle gösterilir; çekiş tamamlanana kadar hamle bekler ve bu süre oyuncunun hamle süresinden düşülmez. Hareketi azaltma tercihinde kart hareketi yerine çekiş bildirimi gösterilir. **Odaya dön** oyun ekranını yalnızca senin için gizler, oyun ve hamle süresi devam eder. **Renk Sırası masasını aç** ile geri dönülebilir. **Masayı herkes için kapat** yalnızca oda yöneticilerine görünür ve oyunu bitirir.

Sırası gelen oyuncunun oynayabileceği kart yoksa istemci o sıra için bir kez otomatik kart çeker. Çekilen kart oynanabiliyorsa animasyonla gösterilir ve oyuncu kartı oynamayı veya pas geçmeyi seçebilir; oynanamıyorsa sıra otomatik geçer. Özel kartlar altın çerçeveyle belirtilir ve oynanınca kartın etkisi belirgin biçimde gösterilir. Bağlantı ve sunucu zaman aşımındaki çekiş kuralları değişmez.

Joker veya açılış rengi için dört renk kartı ekranın ortasında açılır; seçim sunucuya gönderilir ve onaylanan renk masada gösterilir. Joker seçimi iptal edilebilir. Masa katılımı, kart çekme, pas, itiraz ve son kart bildirimi kontrolleri sabit yükseklikteki oyun çubuğunda kalır; oyuncunun kartları masa alanında kullanılır. Alt kart şeridi tam ekranda gösterilmez, klavye odağı el kartlarına getirildiğinde erişilebilir hale gelir. Çok kartlı elde önceki/sonraki düğmeleriyle kartlara erişilebilir; hamleler için sayfayı aşağı kaydırmak gerekmez.

Her onaylı kart atışında kart sesi, özel kartlarda buna ek olarak kartın etkisine özgü ses çalınır; yön değiştirmede dönüş, ceza kartlarında çekilen kartları çağrıştıran sesler kullanılır. Kart çekme için de cihazda üretilen ayrı ses kullanılır. Tarayıcı ses izni için ilk dokunuş veya tuş vuruşu gerekir. **Ses açık/kapalı** düğmesi sesleri yalnızca bu oyun görünümünde kontrol eder.

Oyun, [klasik 108 kartlık W2085 destesini](https://service.mattel.com/instruction_sheets/W2085-Eng.pdf) temel alır: dört renk, yedi başlangıç kartı, kart/simge eşleştirme, özel kartlar, +4 itirazı, son kart bildirimi ve 500 puanlık maç. Ev kuralı olarak +2 cezası, sıradaki oyuncunun elinde +2 bulunduğu sürece aktarılır; her +2 cezaya iki kart ekler ve zincirdeki her kart masada gösterilir. Elinde +2 olmayan oyuncu için sunucu 0,5 saniye sonra cezayı otomatik başlatır; kartlar 0,3 saniyede bir ele eklenir ve oyuncu sırasını geçirir. Süresi dolan oyuncunun elinde +2 varsa zincir otomatik devam eder. İki oyuncuda yön değiştirme de sıra atlatır. Bir sonraki hamle başlamadan yakalanan oyuncu iki kart çeker. İtirazda el gösterilmez; sunucu sonucu açıklar ve cezayı uygular.

Oyun salonu, masa, oyuncuların mevcut avatarları ve kartlar Phaser ile çizilir. Masadaki oyuncular oda üyelerinin gerçek avatarlarını kullanır; örnek karakter eklenmez. Kartlar Phaser sahnesinden veya erişilebilir HTML kontrollerinden oynanabilir. Phaser yalnızca gelen oyun görünümünü sunar; hamleler mevcut SignalR sözleşmesi ve sunucu kuralları üzerinden ilerler.

Çevrimiçi masada hamle süresi 30 saniyedir; süre dolarsa normal turda bir kart çekilip pas geçilir, açılış rengi otomatik seçilir, bekleyen +4 kabul edilir veya elde +2 varsa ceza zincirine otomatik eklenir. Kopan oyuncu 60 saniye içinde aynı hesapla dönebilir; dönmezse maç galip ilan edilmeden kapanır. Masa sunucu belleğindedir; oda etkinliği kapanınca veya sunucu yeniden başlayınca maç saklanmaz.

## 9. Özellik eşlemesi

| İstek | Başlangıç noktaları |
|---|---|
| Oda görünümü veya koltuklar | `frontend/src/components/Room.tsx`, `RoomSeats.tsx`, `App.css` |
| Yeni oda SignalR olayı | `backend/WatchTogether.Api/Hubs/RoomHub.cs`, `frontend/src/lib/useRoom.ts`, gerekli ortak tipler |
| Yeni REST işlemi | İlgili controller + servis, `frontend/src/lib/api.ts` |
| Tabu | `Realtime/TabooGame.cs`, `RoomHub.cs`, `components/TabooGame.tsx` |
| 101 Okey | `Realtime/Okey101Round.cs`, `Realtime/Okey101MatchmakingService.cs`, `RoomHub.cs`, `components/Okey101Game.tsx` |
| Tavla | `Realtime/Backgammon.cs`, `RoomHub.cs`, `components/Backgammon.tsx` |
| Eşini Bul | `Realtime/MemoryMatch.cs`, `RoomHub.cs`, `components/MemoryMatch.tsx` |
| Renk Sırası | `Realtime/ColorTurnGame.cs`, `Hubs/RoomHub.ColorTurn.cs`, `components/ColorTurnTable.tsx` |
| Ses/görüntü | `frontend/src/lib/useCall.ts`, `RoomHub.cs`, ICE yapılandırması |
| Bire bir arama | `frontend/src/components/PrivateCall.tsx`, `Hubs/PrivateCallHub.cs` |
| Senkron oynatma | `components/Player.tsx`, `useRoom.ts`, `RoomHub.cs`, gerekirse `extension` |
| Mesajlaşma ve bildirim | `Controllers/MessagesController.cs`, `NotificationsController.cs`, `Realtime/WebPushService.cs` |
| Yönetim/ban/avatarlar | `Controllers/Admin*Controller.cs`, `Controllers/ModerationController.cs`, `components/AdminPanel.tsx` |
| Kalıcı veri | İlgili servis/controller ve `Infrastructure/Persistence/FirebaseRealtimeDatabase.cs` |

## 10. Güvenlik ve operasyon kontrolleri

- `.env`, servis hesabı JSON, API anahtarları veya ödeme sırlarını hiçbir commit'e eklemeyin.
- Firebase verilerinde admin/ödeme alanlarına istemciden doğrudan yazma yetkisi vermeyin.
- İstemci tarafından gönderilen fiyat, süre, izin ve oyun durumu değerleri sunucuda yeniden doğrulanmalıdır.
- Yeni ücretli işlem eklerken bekleyen işlem kimliği, oturum doğrulaması, iade ve tekrar işleme senaryosu birlikte tasarlanmalıdır.
- Web Push abonelikleri hesap oturumuna bağlanır; çıkış veya oturum değişikliğinde eski cihaz kaydı temizlenmelidir.
- WebRTC, HTTPS ve tarayıcı izinleri gerektirir. TURN yapılandırılması yalnızca STUN'a yeterli olmayan NAT ağlarında yardımcı olur.
- WebRTC odada mevcut mesh mimarisini kullanır: her kullanıcı mikrofonunu odadaki diğer kullanıcılarla ayrı peer bağlantısıyla paylaşır. 2–6 kullanıcı için uygundur; bundan sonraki ölçekte bağlantı ve NAT yükü artar. Kaliteli ses için TURN relay'i zorunlu/opsiyonel değil, erişilemeyen STUN peer bağlantılarında en azından fallback olarak yapılandırılmalıdır.
- Mikrofon akışı Opus odaklı 128 kbps'e kadar RTP tercihi, 48 kHz mono ve echo/noise/AGC ile gönderilir. Peer `disconnected` olduğunda ICE yeniden başlatılır; `failed` olduğunda bağlantı kaldırılıp yeniden kurulmaya çalışılır.
- TURN yapılandırması `Ice:Servers` altındaki kullanıcı adı ve geçici credential ile tanımlanır; örnek ortam anahtarı yapısı `Ice__Servers__0__Urls__0=turn:turn.example.com:3478`, `Ice__Servers__0__Username=<kullanıcı>`, `Ice__Servers__0__Credential=<credential>`. TURN anahtarları tarayıcıya verildiği için uzun ömürlü statik sırlar yerine kısa ömürlü credential kullanın.
- Daha yüksek ölçek/kalite için SFU (LiveKit, mediasoup veya Janus) değerlendirilmelidir. Aday yapı ilk aşamada LiveKit/LiveKit Cloud ile mesh'lerin SFU relayiyle değiştirilmesi; ses oda başına tek çıkış değil, sunucu üzerinden tek up-link ve optimize subscription aboneliği ile çoğaltılmasıdır.
- Büyük dosya veya görsel yüklemelerinde boyut, tip ve piksel doğrulaması hem istemci hem sunucuda yapılmalıdır.

## 11. Önerilen okuma sırası

Kod değişikliği yaparken bu rehberle birlikte [`CODE_STANDARDS.md`](CODE_STANDARDS.md) dosyasındaki standartları da uygulayın.

1. `CODE_STANDARDS.md`, bu rehber ve ana `README.md`
2. `frontend/src/App.tsx` → `Lobby.tsx` → `Room.tsx`
3. `frontend/src/lib/useRoom.ts` → `backend/WatchTogether.Api/Hubs/RoomHub.cs` → `Realtime/RoomPresence.cs`
4. `frontend/src/lib/api.ts` → ilgili controller → servis → Firebase erişimi
5. İlgilendiğiniz oyun ve test executable'ı
