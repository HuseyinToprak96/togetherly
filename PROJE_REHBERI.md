# GatherMates proje rehberi

Bu rehber, projeyi ilk kez açan bir geliştiricinin uygulamanın ne yaptığını, parçalarının nasıl haberleştiğini ve değişiklik yaparken nereden başlaması gerektiğini anlaması için hazırlanmıştır. Kurulum ve ürün özelliklerinin ayrıntıları için [ana README](README.md) ve [backend README](backend/README.md) dosyalarına bakın.

## 1. Proje ne yapıyor?

GatherMates, kullanıcıların odalarda buluşarak sesli veya görüntülü konuşmasını, sohbet etmesini, video oynatımını senkronlamasını ve oyun oynamasını sağlayan bir web uygulamasıdır.

- **Public odalar:** Kullanıcılar açık odalara katılır; oda ayarlarına göre ses koltuğu alır veya dinleyici olarak kalır. Public odalarda kamera kapalıdır.
- **Özel odalar:** Sahip ve yetkili moderatörler oda etkinliğini yönetebilir. Tek arkadaşla sınırlı iki kişilik odalar da vardır.
- **Oyunlar:** Tavla, Eşini Bul, Tabu ve görünürlüğü yönetilebilen İkili Element Parkuru bulunur. Oyunun hangi odada seçilebildiği oyuna göre değişir.
- **Sosyal özellikler:** Hesap, arkadaşlık, davet, bildirim ve bire bir mesajlaşma bulunur.
- **Yönetim:** `/admin` üzerinden yetkili hesaplar public odaları, oyun görünürlüğünü, Tabu kartlarını ve diğer yönetim işlemlerini kullanır.
- **Avatarlar:** Yönetici panelinden kaldırılan avatarlar seçilemez; kullanan hesaplar sistem varsayılanına döner. Sistem varsayılanı kaldırılamaz ve kullanıcı seçim listesinde yer almaz.

## 2. Genel mimari

```text
Tarayıcı
  React arayüzü
    ├─ HTTP/JSON ────────> ASP.NET Core controller'ları
    ├─ SignalR ──────────> RoomHub ──> canlı oda ve oyun durumu
    └─ WebRTC <──────────> diğer katılımcıların tarayıcıları
                              (bağlantı sinyalleri SignalR üzerinden)

ASP.NET Core ──> Firebase Realtime Database
             ├─> YouTube Data API
             └─> iyzico ve diğer medya sağlayıcıları
```

**HTTP** hesap, oda yönetimi, yönetici işlemleri ve kalıcı veriler gibi istekler için kullanılır. **SignalR** odanın canlı olaylarını ve WebRTC bağlantı sinyallerini taşır. **WebRTC** ses ve görüntüyü tarayıcılar arasında aktarır; gerektiğinde yapılandırılmış TURN sunucusu kullanılabilir.

### Kalıcı ve geçici durum ayrımı

- Firebase'de hesaplar, arkadaşlıklar, odalar, video kuyrukları, mesajlar, cüzdan verileri ve oyun ayarları gibi bilgiler saklanır.
- Anlık katılımcılar, oda sohbeti, oynatma durumu ve devam eden oyunlar sunucu belleğinde tutulur. Sunucu yeniden başladığında canlı oturumlar ve devam eden oyun durumları kaybolur.
- Tabu kartları Firebase'de kalıcıdır; bir oyun başlarken destenin kopyasını alır. Yönetici değişiklikleri devam eden oyunu değil, daha sonra başlayan oyunları etkiler.

Bu ayrım önemlidir: Bir özelliğin sunucu yeniden başladıktan sonra korunması gerekiyorsa yalnızca `RoomPresence` içinde tutulması yeterli değildir.

## 3. Dizin haritası

| Konum | Görevi |
|---|---|
| [frontend/src](frontend/src) | React ve TypeScript arayüzü |
| [frontend/src/components](frontend/src/components) | Lobi, oda, oyun, sohbet ve yönetim ekranları |
| [frontend/src/lib](frontend/src/lib) | API istemcisi, SignalR ve WebRTC hook'ları, tipler ve yardımcılar |
| [backend/WatchTogether.Api](backend/WatchTogether.Api) | HTTP controller'ları, SignalR hub'ı ve canlı oyun mantığı |
| [backend/WatchTogether.Application](backend/WatchTogether.Application) | Uygulama sözleşmeleri ve medya sağlayıcısı arayüzleri |
| [backend/WatchTogether.Domain](backend/WatchTogether.Domain) | Alan varlıkları ve ortak alan modelleri |
| [backend/WatchTogether.Infrastructure](backend/WatchTogether.Infrastructure) | Firebase erişimi, oda servisi ve medya sağlayıcıları |
| [backend/WatchTogether.Admin.Tests](backend/WatchTogether.Admin.Tests) | Yönetim ve ilişkili davranış testleri |
| [backend/WatchTogether.Backgammon.Tests](backend/WatchTogether.Backgammon.Tests), [backend/WatchTogether.MemoryMatch.Tests](backend/WatchTogether.MemoryMatch.Tests) | Oyun motoru testleri |
| [extension](extension) | Desteklenen yayın sekmelerindeki oynatımı eşitlemeye yardımcı tarayıcı eklentisi |
| [Dockerfile](Dockerfile), [render.yaml](render.yaml) | Derleme ve yayın yapılandırması |

## 4. Frontend nasıl çalışır?

1. [main.tsx](frontend/src/main.tsx), React uygulamasını başlatır.
2. [App.tsx](frontend/src/App.tsx), lobi, oda ve `/admin` ekranı arasındaki üst düzey geçişleri yönetir.
3. [Lobby.tsx](frontend/src/components/Lobby.tsx) oda seçimi ve giriş akışını; [Room.tsx](frontend/src/components/Room.tsx) oda içeriğini bir araya getirir.
4. [api.ts](frontend/src/lib/api.ts), REST çağrıları ve oturum belirteci kullanımının ortak noktasıdır.
5. [useRoom.ts](frontend/src/lib/useRoom.ts), SignalR bağlantısını kurar, oda olaylarını dinler ve oda eylemlerini hub'a iletir.
6. [useCall.ts](frontend/src/lib/useCall.ts), medya ve WebRTC bağlantı mantığını içerir. Ortak oda ve oyun veri tipleri [types.ts](frontend/src/lib/types.ts) içindedir.
7. Yönetim ekranının giriş noktası [AdminPanel.tsx](frontend/src/components/AdminPanel.tsx), stil dosyaları ise [App.css](frontend/src/App.css) ve [index.css](frontend/src/index.css) dosyalarıdır.

Örneğin Tabu kartı yönetimi `AdminPanel` → `AdminGames` → [AdminTabooCards.tsx](frontend/src/components/AdminTabooCards.tsx) zinciriyle açılır ve işlemler `api.ts` üzerinden sunucuya gönderilir.

## 5. Backend nasıl çalışır?

- [Program.cs](backend/WatchTogether.Api/Program.cs): Servis kayıtları, kimlik doğrulama, CORS, hız sınırları, controller'lar ve `/hubs/room` uç noktasının başlangıç noktasıdır.
- [Controllers](backend/WatchTogether.Api/Controllers): HTTP isteklerini karşılar. Örneğin `AuthController` hesap işlemlerini, `RoomsController` odaları, `AdminTabooCardsController` yönetici kart işlemlerini ele alır.
- [RoomHub.cs](backend/WatchTogether.Api/Hubs/RoomHub.cs): Odaya katılma, mesaj, koltuk, oynatma, oyun ve sinyalleşme gibi gerçek zamanlı işlemleri yönetir.
- [RoomPresence.cs](backend/WatchTogether.Api/Realtime/RoomPresence.cs): Sunucu belleğindeki canlı odaları ve katılımcıları tutar. [RoomLifecycleService.cs](backend/WatchTogether.Api/Realtime/RoomLifecycleService.cs) oda yaşam döngüsüyle ilgili arka plan işlemlerini yürütür.
- [RoomService.cs](backend/WatchTogether.Infrastructure/RoomService.cs): Oda verileri için uygulama servisidir.
- [FirebaseRealtimeDatabase.cs](backend/WatchTogether.Infrastructure/Persistence/FirebaseRealtimeDatabase.cs): Firebase REST erişimini ve eşzamanlı değişikliklerde kullanılan koşullu güncellemeleri sağlar.

### Bir odaya katılmanın akışı

1. Kullanıcı lobiden oda seçer veya oda kodunu girer.
2. `App` oda ekranını açar; `useRoom` `/hubs/room` bağlantısını başlatır ve `JoinRoom` çağırır.
3. `RoomHub`, oda ve erişim kurallarını kontrol eder; canlı oda durumunu hazırlar ve istemciye anlık görüntüyü döndürür.
4. Sonraki katılımcı, sohbet, oynatma ve oyun değişiklikleri SignalR olaylarıyla oda ekranlarına yansıtılır.
5. Ses/görüntü için tarayıcılar WebRTC bağlantısı kurar; bağlantı kurulurken gerekli sinyaller hub üzerinden iletilir.

## 6. Tabu örneği: bir özelliği uçtan uca takip etmek

1. [games.ts](frontend/src/lib/games.ts), arayüzde kullanılabilen oyun tanımlarını içerir.
2. [Room.tsx](frontend/src/components/Room.tsx), Tabu seçildiğinde [TabooGame.tsx](frontend/src/components/TabooGame.tsx) bileşenini gösterir.
3. `useRoom`, `StartTaboo`, `TabooCorrect`, `TabooSkip` ve diğer eylemleri `RoomHub` üzerindeki karşılıklarına iletir.
4. [TabooGame.cs](backend/WatchTogether.Api/Realtime/TabooGame.cs), takımlar, tur, süre, kart ve puanlama durumunu yönetir. Normal Tabu'da anlatan ve rakip takım kartı görebilir, anlatanın takım arkadaşı göremez. İki kişilik özel odada yalnızca anlatan hedef kelimeyi görür; yasaklı kelimeler ve zil kullanılmaz.
5. [TabooCardService.cs](backend/WatchTogether.Api/Realtime/TabooCardService.cs), kartları Firebase'den okur; yeni kartları doğrular ve değişiklikleri kaydeder. Varsayılan kartlar, henüz kayıtlı deste yokken kullanılır.
6. [AdminTabooCardsController.cs](backend/WatchTogether.Api/Controllers/AdminTabooCardsController.cs), kart listeleme, ekleme, düzenleme ve silme işlemlerini yalnızca yöneticiye açar.

Tabu, iki kişilik özel odada iki oyuncu; diğer uygun odalarda en az dört oyuncu eşit takımları seçince başlar. Ses alanındaki kişiler mikrofon kapalı olsa da takım seçebilir. Seçimlerde takım sayıları arasındaki fark en fazla bir olur; ayrılmalar farkı büyütürse sonraki seçim farkı azaltmalıdır. Oyun sürerken yeni oyuncular katılabilir ama takım değiştiremez. Ayrılan oyuncular oyundan çıkarılır; bir takım boşsa oyun süreyi dondurup oyuncu bekler. Turlar 60 saniye, tur geçişi beş saniyedir; kurucu ve moderatör süreyi durdurabilir. İki kişilik oyunda oyuncular sırayla birbirine kelime anlatır ve doğru cevap anlatana puan kazandırır.

## 7. Yerelde çalıştırma

Gerekenler: **.NET 10 SDK**, **Node.js 20+**, npm ve API için bir Firebase Realtime Database ile uygun servis hesabı. Firebase yapılandırması olmadan backend başlangıcı başarısız olur. Gizli anahtarları depoya, frontend'e veya sohbete koymayın.

İlk terminalde, Firebase ortam değişkenlerini güvenli biçimde ayarladıktan sonra:

```powershell
dotnet --list-sdks
dotnet run --project backend\WatchTogether.Api
```

İkinci terminalde:

```powershell
cd frontend
npm install
npm run dev
```

Varsayılan geliştirme adresleri frontend için `http://localhost:5173`, API için `http://localhost:5287`'dir. [vite.config.ts](frontend/vite.config.ts), `/api` ve `/hubs` isteklerini API'ye yönlendirir; hedef `VITE_API_PROXY` ile değiştirilebilir. Firebase ve isteğe bağlı YouTube, TURN ve ödeme ayarlarının adları ve örnekleri [ana README'de](README.md) bulunur.

Tarayıcıda “Sunucuya ulaşılamadı” görülürse önce API'nin çalıştığını, Firebase yapılandırmasını ve Vite proxy hedefini kontrol edin. Mikrofon/kamera erişimi tarayıcı izni ve uygun güvenli bağlam gerektirir.

## 8. Test ve derleme

Frontend:

```powershell
cd frontend
npm run lint
npm run build
```

Build, TypeScript kontrolünü çalıştırır ve çıktıyı API'nin `wwwroot` dizinine yazar. Bu dizin API tarafından statik site olarak sunulur.

Depo kökünden backend testleri:

```powershell
dotnet run --project backend\WatchTogether.Admin.Tests
dotnet run --project backend\WatchTogether.Backgammon.Tests
dotnet run --project backend\WatchTogether.MemoryMatch.Tests
```

Bu projeler `.NET 10` hedefler; daha eski SDK ile testlerin çalıştırılması hedef ortam doğrulaması yerine geçmez. Bir değişiklik yaparken önce ilgili en küçük test veya derlemeyi çalıştırın; oda/oyun protokolü değişiyorsa hem sunucudaki davranışı hem de frontend olay ve tiplerini kontrol edin.

## 9. Nerede değişiklik yapmalıyım?

| İstek | Başlangıç noktaları |
|---|---|
| Oda görünümü veya koltuk arayüzü | `Room.tsx`, `RoomSeats.tsx`, `App.css` |
| Yeni oda olayı veya eylemi | `RoomHub.cs`, `useRoom.ts`, gerekirse `types.ts` |
| Yeni REST yönetim işlemi | İlgili controller ve servis, `api.ts`, ilgili admin bileşeni |
| Tabu kuralları | `TabooGame.cs`, `RoomHub.cs`, `TabooGame.tsx`, yönetim testleri |
| Kalıcı veri yapısı | İlgili servis, `FirebaseRealtimeDatabase.cs` ve çağrı noktaları |
| Ses/görüntü | `useCall.ts`, `CallPanel.tsx`, hub sinyalleşmesi ve ICE yapılandırması |
| Senkron oynatma | `Player.tsx`, `useRoom.ts`, `RoomHub.cs`; eklenti gerektiren platformlar için [extension README](extension/README.md) |

Yeni bir özellik eklerken önce hangi verinin kalıcı, hangisinin canlı olduğunu belirleyin. Ardından sunucu doğrulaması ve yetkilendirmesini, istemci tiplerini ve kullanıcıya gösterilen hata durumlarını birlikte ele alın.

## 10. Önerilen okuma sırası

1. Bu rehber ve [ana README](README.md).
2. `App.tsx` → `Lobby.tsx` → `Room.tsx`.
3. `useRoom.ts` → `RoomHub.cs` → `RoomPresence.cs`.
4. `api.ts` → ilgili controller → servis → Firebase erişimi.
5. İlgilendiğiniz oyun veya özellik ve ona ait test projesi.
