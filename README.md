# togetherly

YouTube videolarını arkadaşlarınla **aynı anda** izle; istersen **sesli veya görüntülü** konuş. Kayıt yok: oda aç → davet bağlantısını paylaş → YouTube'da ara → birlikte izle.

## Kullanıcı için 3 adım

1. Adını yaz, **Yeni oda oluştur**'a bas.
2. **Davet et** butonuyla linki kopyala ve arkadaşlarına gönder (ya da 6 haneli kodu söyle).
3. YouTube aramasından video bulup **＋** düğmesiyle sıraya ekle. Oda katılımcılarının oynatımı senkron tutulur.

Sağ panelden **Mikrofonu aç** / **Kamerayı aç** ile sohbete katıl. Sohbet ve sıra (playlist) herkesle paylaşılır; bir içerik bitince sıradaki otomatik başlar.

Arayüzde yalnızca YouTube video araması ve oda sırası bulunur. Aramalar YouTube Data API üzerinden yapılır; video YouTube'un resmî gömülü oynatıcısıyla açılır.

## Kullanılan ücretsiz servisler

- **WebRTC** (tarayıcı yerleşik) – ses/görüntü doğrudan kullanıcılar arasında akar, sunucu maliyeti yok.
- **Google public STUN** (`stun.l.google.com:19302`) – bağlantı kurulumu.
- İsteğe bağlı **ücretsiz TURN** (ör. [Metered Open Relay](https://www.metered.ca/tools/openrelay/), aylık ücretsiz kota) – katı NAT/kurumsal ağlarda ses/görüntü için. Ayar: aşağıya bakın.
- **YouTube IFrame API** – video oynatma, ücretsiz.
- YouTube araması için **YouTube Data API v3**: ücretsiz kotası var; arama özelliği Google API anahtarı ister (kurulum aşağıda).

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
2. Render'da **New → Blueprint** ile bu depoyu bağla; `render.yaml` servisi oluşturur.
3. Render'ın istediği `YouTube__ApiKey` değerini güvenli alana gir ve deploy et. Anahtarı kaynak koda veya `render.yaml` dosyasına koyma.

- Ücretsiz servis, 15 dakika istek almadığında uykuya geçer; yeniden açılması yaklaşık bir dakika sürebilir.
- Odalar ve anlık sıra/sohbet bellekte tutulur; servis uykuya geçtiğinde veya yeniden başlatıldığında oturumlar silinir. Bu nedenle ücretsiz kurulum sürekli açık ya da kalıcı depolamalı değildir.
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

Yerel geliştirme için API anahtarı yalnızca API sunucusunun ortam değişkenine verilir (istemciye koyma):

```powershell
# Windows yerel geliştirme: bu terminalde API'yi başlatmadan önce çalıştır
$env:YouTube__ApiKey = "GOOGLE_API_ANAHTARIN"
dotnet run --project backend/WatchTogether.Api
```

Arama API'si anahtarı tarayıcıya göndermez; IP başına dakikada 20 istekle sınırlandırılmıştır.

## Yapı

- `frontend/` — React + TypeScript + Vite arayüzü (lobi, oda, senkron oynatıcılar, WebRTC görüşme)
- `backend/` — ASP.NET Core 10: `Domain`, `Application`, `Infrastructure`, `Api` (REST + SignalR hub)

Görüşme "mesh" yapıdadır (herkes herkese bağlanır); 2–6 kişilik odalar için idealdir.