# togetherly

Arkadaşlarınla YouTube videolarını **aynı anda** izle, müzik dinle, sohbet et veya sesli/görüntülü konuş. Public odalara misafir olarak katılabilir; üyelikle özel odalar açıp arkadaşlarını davet edebilirsin.

## Kullanıcı için 3 adım

1. Dört public odadan birine adını yazarak hemen katıl. Arkadaş eklemek için ücretsiz misafir profili oluştur; özel oda açmak için üyelik gerekir.
2. Kullanıcı adıyla veya arkadaş koduyla arkadaş ekle. Özel oda bağlantısına sahip olan herkes arkadaşlık gerekmeksizin odaya katılabilir.
3. YouTube'da arayıp **Oynat** ile hemen başlat veya **＋** ile sıraya ekle. İşin bitince arama panelini kapatabilirsin.

Oda panelindeki belirgin mikrofon düğmesiyle sesi açıp kapat; kamerayı ayrıca yönet. Public odalarda kamera kapalıdır. Sohbet ve sıra herkesle paylaşılır; bir içerik bitince sıradaki otomatik başlar. Üyelik sayfasında kendi odalarını seçebilir veya silebilirsin.

Arkadaşlık isteği veya özel oda daveti geldiğinde uygulama açıkken anlık bildirim penceresi gösterilir. Bildirimler düğmesinden bekleyen istekleri kabul edebilir veya davet edilen odaya doğrudan geçebilirsin; bağlantı kesilirse bildirim listesi düzenli olarak yenilenir.

Arayüzde yalnızca YouTube video araması ve oda sırası bulunur. Aramalar YouTube Data API üzerinden yapılır; video YouTube'un resmî gömülü oynatıcısıyla açılır.

## Kullanılan ücretsiz servisler

- **WebRTC** (tarayıcı yerleşik) – ses/görüntü doğrudan kullanıcılar arasında akar, sunucu maliyeti yok.
- **Google public STUN** (`stun.l.google.com:19302`) – bağlantı kurulumu.
- İsteğe bağlı **ücretsiz TURN** (ör. [Metered Open Relay](https://www.metered.ca/tools/openrelay/), aylık ücretsiz kota) – katı NAT/kurumsal ağlarda ses/görüntü için. Ayar: aşağıya bakın.
- **YouTube IFrame API** – video oynatma, ücretsiz.
- YouTube araması için **YouTube Data API v3**: ücretsiz kotası var; arama özelliği Google API anahtarı ister (kurulum aşağıda).
- **Firebase Realtime Database** – üyelikleri, arkadaşlıkları, oda davetlerini, izinleri, odaları ve kuyrukları kalıcı saklamak için; sunucu bağlantısı Firebase servis hesabı üzerinden yapılır.
- **Moderasyon** – kullanıcı raporları, süreli public-oda banları ve adminin verdiği sınırlı ban yetkileri Firebase'de saklanır.

## Geliştirme

Gereksinimler: .NET 10 SDK, Node.js 20+.

```powershell
# 1) API (http://localhost:5287)
cd backend
dotnet run --project WatchTogether.Api

# 2) Frontend (http://localhost:5173) – /api ve /hubs istekleri API'ye proxy'lenir
cd frontend
npm install
npm run dev
```

`npm run build` çıktısı `backend/WatchTogether.Api/wwwroot` klasörüne yazılır; böylece API tek başına tüm siteyi sunar (`http://localhost:5287`).

## Ücretsiz yayına alma (Render)

Kök dizindeki `render.yaml`, frontend + API'yi tek Docker web servisi olarak yayınlar.

1. Projeyi bir GitHub deposuna yükle.
2. Firebase Console'da bir proje oluştur veya mevcut Google Cloud projesini Firebase'e ekle; **Realtime Database** oluştur ve veritabanı URL'sini kopyala.
3. Google Cloud IAM'de uygulama için servis hesabı oluştur, **Firebase Realtime Database Admin** rolünü ver ve JSON anahtarı indir. Bu anahtar tam veritabanı erişimi sağlar; kaynak koda veya tarayıcıya koyma. Veritabanı kurallarını herkese açık okuma/yazmaya açma. Sunucu erişimi [Firebase'in REST kimlik doğrulama yönergelerine](https://firebase.google.com/docs/database/rest/auth) göre Google OAuth servis hesabıyla yapılır.
4. JSON anahtarını PowerShell'de base64'e çevir ve çıktıyı güvenli biçimde kopyala:

   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\Downloads\firebase-service-account.json"))
   ```

5. Render'da **New → Blueprint** ile depoyu bağla. `Firebase__DatabaseUrl` için Firebase'in Realtime Database URL'sini, `Firebase__ServiceAccountJsonBase64` için base64 çıktısını Render'ın gizli environment alanlarına gir. `YouTube__ApiKey` değerini de ekleyip deploy et. Firebase servis hesabı anahtarını sohbete veya Git deposuna koyma.

- Ücretsiz servis, 15 dakika istek almadığında uykuya geçer; yeniden açılması yaklaşık bir dakika sürebilir.
- Public odalar misafirlere açıktır. Özel oda bağlantısı oda daveti niteliğindedir; arkadaşlık veya üyelik olmadan bağlantıyı bilen kişiler odaya katılabilir. Oda oluşturmak ve oda yönetmek için üyelik gerekir.
- Kullanıcı adları büyük/küçük harfe duyarsız ve benzersizdir. Eski hesaplarda çakışma varsa giriş yaptıktan sonra lobi benzersiz ad seçmeni ister.
- Public oda kamerası hem arayüzde hem sunucuda engellenir; kamera yalnızca özel odalarda açılabilir. YouTube oynatma public odalarda yalnızca Şarkı Dinle odasında kullanılabilir.
- Banlar hesap kimliklerine uygulanır ve tüm public odalara erişimi süre boyunca engeller. Admin en fazla 24 saat, ban yetkisi verilen kullanıcılar en fazla 60 dakika ban verebilir. E-postasız misafir profili yeni bir profil oluşturarak banı aşabilir.
- Üyelikler, misafir profilleri, benzersiz kullanıcı adları, arkadaşlıklar, davetler, oda rolleri, odalar, video kuyrukları, raporlar, banlar ve ban yetkileri Firebase Realtime Database'de saklanır. Misafir profili tarayıcıdaki oturumla ilişkilidir; tarayıcı verileri silinirse profile erişim kaybolur. O anki katılımcılar, oynatma durumu ve sohbet canlı oturum belleğindedir; servis yeniden başladığında canlı oturum sona erer.
- Admin paneli `/admin` adresindedir. Güvenlik için admin, görünen adla değil hesap ID'siyle belirlenir. Admin hesabıyla giriş yapıp hesap ekranındaki ID'yi kopyala; Render'da `Moderation__AdminAccountIds__0` ayarına bu ID'yi ekle. Ayar boşken admin erişimi kapalıdır. Delege ban yetkileri panelden yönetilir.
- Render servisi uygulamayı HTTPS üzerinden sunar; mikrofon/kamera erişimi için HTTPS gerekir.
- YouTube araması için Google Cloud'da YouTube Data API v3'ü etkinleştirip API anahtarı oluştur. Render panelinde servisin `YouTube__ApiKey` ortam değişkenine ekle. Anahtarı yalnızca YouTube Data API için kısıtla.

### TURN sunucusu ekleme (isteğe bağlı)

Ortam değişkenleriyle (ya da `appsettings.json` → `Ice:Servers`):

```
Ice__Servers__0__Urls__0=stun:stun.l.google.com:19302
Ice__Servers__1__Urls__0=turn:global.relay.metered.ca:80
Ice__Servers__1__Urls__1=turn:global.relay.metered.ca:443?transport=tcp
Ice__Servers__1__Username=<metered-kullanıcı-adı>
Ice__Servers__1__Credential=<metered-şifre>
```

Yerel geliştirme için Firebase ayarları ve YouTube API anahtarı yalnızca API sunucusunun ortam değişkenlerine verilir (istemciye koyma):

```powershell
# Windows yerel geliştirme: bu terminalde API'yi başlatmadan önce çalıştır
$env:YouTube__ApiKey = "GOOGLE_API_ANAHTARIN"
$env:Firebase__DatabaseUrl = "https://<veritabani-adin>.firebasedatabase.app"
$env:Firebase__ServiceAccountJsonBase64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\Downloads\firebase-service-account.json"))
dotnet run --project backend/WatchTogether.Api
```

Arama API'si anahtarı tarayıcıya göndermez; IP başına dakikada 20 istekle sınırlandırılmıştır.

## Yapı

- `frontend/` — React + TypeScript + Vite arayüzü (lobi, oda, senkron oynatıcılar, WebRTC görüşme)
- `backend/` — ASP.NET Core 10: `Domain`, `Application`, `Infrastructure`, `Api` (REST + SignalR hub)

Görüşme "mesh" yapıdadır (herkes herkese bağlanır); 2–6 kişilik odalar için idealdir.