# Togetherly backend

ASP.NET Core 9 API: oda yönetimi, sıra (queue), canlı oynatma senkronu, sohbet ve WebRTC sinyalleşmesi. Derlenmiş frontend `wwwroot` içinden sunulur.

## Çalıştırma

```powershell
dotnet run --project WatchTogether.Api   # http://localhost:5287
```

Bağlantı dizesi yoksa EF Core in-memory veritabanı kullanılır. SQL Server için `ConnectionStrings__DefaultConnection` verin (şema `EnsureCreated` ile oluşturulur). Development ortamında Swagger: `/swagger`.

## REST

- `GET /health`
- `POST /api/rooms` `{ "hostName": "Ayşe", "name": "Film gecesi" }` (`name` isteğe bağlı)
- `GET /api/rooms/{id}`, `GET /api/rooms/by-code/{code}`
- `GET/POST /api/rooms/{roomId}/queue`, `DELETE /api/rooms/{roomId}/queue/{itemId}`
- `GET /api/config/ice` — WebRTC ICE sunucuları (`Ice:Servers` ayarından)
- `GET /api/youtube/search?q=...` — YouTube Data API v3'te gömülebilir videoları arar; sunucu `YouTube:ApiKey` ayarını kullanır. IP başına 20 istek/dakika.

## SignalR hub: `/hubs/room`

İstemci → sunucu: `JoinRoom(code, displayName)` (oda anlık görüntüsü döner), `SendChat`, `AddToQueue(url)`, `RemoveFromQueue`, `PlayItem`, `UpdatePlayback({itemId, playing, position})`, `Next(currentItemId)`, `StartCountdown`, `SetMedia(mic, cam)`, `Signal(targetConnectionId, payload)`.

Sunucu → istemci: `memberJoined`, `memberLeft`, `memberUpdated`, `queue`, `playback`, `chat`, `countdown`, `signal`.

Oynatma durumu `{ itemId, playing, position, updatedAt }` olarak tutulur; istemciler sunucu saat farkını hesaba katarak beklenen konumu hesaplar ve sapmayı düzeltir. Canlı durum (kimler çevrimiçi, oynatma, son 100 mesaj) bellektedir; sıra veritabanındadır.

Başlık/küçük resim YouTube, Spotify, SoundCloud ve Vimeo'nun anahtarsız oEmbed uç noktalarından alınır; ulaşılamazsa varsayılan başlık kullanılır.

YouTube araması için API anahtarı sunucuya `YouTube__ApiKey` ortam değişkeniyle verilir; anahtar tarayıcıya gönderilmez. Ücretsiz kota ve kurulum için kök README'ye bakın.