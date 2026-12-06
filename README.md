# togetherly

Arkadaşlarınla YouTube videolarını **aynı anda** izle, müzik dinle, sohbet et veya sesli/görüntülü konuş. Public odalara misafir olarak katılabilir; üyelikle özel odalar açıp arkadaşlarını davet edebilirsin.

## Kullanıcı için 3 adım

1. Dört public odadan birine adını yazarak hemen katıl. Özel oda ve arkadaş özellikleri için ücretsiz üye ol.
2. Arkadaş kodunu paylaşarak arkadaş ekle. Özel odanın kurucusu arkadaşlarını davet edebilir, moderatör atayabilir ve üyeleri odadan çıkarabilir.
3. YouTube'da arayıp **Oynat** ile hemen başlat veya **＋** ile sıraya ekle. İşin bitince arama panelini kapatabilirsin.

Oda panelindeki belirgin mikrofon düğmesiyle sesi açıp kapat; kamerayı ayrıca yönet. Sohbet ve sıra herkesle paylaşılır; bir içerik bitince sıradaki otomatik başlar. Üyelik sayfasında kendi odalarını seçebilir veya silebilirsin.

Arayüzde yalnızca YouTube video araması ve oda sırası bulunur. Aramalar YouTube Data API üzerinden yapılır; video YouTube'un resmî gömülü oynatıcısıyla açılır.

## Kullanılan ücretsiz servisler

- **WebRTC** (tarayıcı yerleşik) – ses/görüntü doğrudan kullanıcılar arasında akar, sunucu maliyeti yok.
- **Google public STUN** (`stun.l.google.com:19302`) – bağlantı kurulumu.
- İsteğe bağlı **ücretsiz TURN** (ör. [Metered Open Relay](https://www.metered.ca/tools/openrelay/), aylık ücretsiz kota) – katı NAT/kurumsal ağlarda ses/görüntü için. Ayar: aşağıya bakın.
- **YouTube IFrame API** – video oynatma, ücretsiz.
- YouTube araması için **YouTube Data API v3**: ücretsiz kotası var; arama özelliği Google API anahtarı ister (kurulum aşağıda).
- **Firebase Realtime Database** – üyelikleri, arkadaşlıkları, oda davetlerini, izinleri, odaları ve kuyrukları kalıcı saklamak için; sunucu bağlantısı Firebase servis hesabı üzerinden yapılır.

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
- Public odalar misafirlere açıktır. Özel odalar hesap ve oda daveti gerektirir; davet yetkisi olmayan üyeler yeni davet gönderemez.
- Üyelikler, arkadaşlıklar, davetler, oda rolleri, odalar ve video kuyrukları Firebase Realtime Database'de saklanır. O anki katılımcılar, oynatma durumu ve sohbet canlı oturum belleğindedir; servis yeniden başladığında canlı oturum sona erer.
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