# Togetherly backend

ASP.NET Core 10 API: oda yönetimi, sıra (queue), canlı oynatma senkronu, sohbet ve WebRTC sinyalleşmesi. Üyelikler, odalar ve kuyruk Firebase Realtime Database'de saklanır; derlenmiş frontend `wwwroot` içinden sunulur.

## Çalıştırma

```powershell
# Firebase Console'dan Realtime Database URL'si ve servis hesabı JSON anahtarı gerekir.
$env:Firebase__DatabaseUrl = "https://<veritabani-adin>.firebasedatabase.app"
$env:Firebase__ServiceAccountJsonBase64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\Downloads\firebase-service-account.json"))
dotnet run --project WatchTogether.Api   # http://localhost:5287
```

Servis hesabı JSON anahtarını kaynak koda veya tarayıcıya koymayın. Hesaba Firebase Realtime Database Admin IAM rolü verin. Development ortamında Swagger: `/swagger`.

## REST

- `GET /health`
- `POST /api/rooms` `{ "hostName": "Ayşe", "name": "Film gecesi" }` (`name` isteğe bağlı)
- `GET /api/rooms/{id}`, `GET /api/rooms/by-code/{code}`
- `GET/POST /api/rooms/{roomId}/queue`, `DELETE /api/rooms/{roomId}/queue/{itemId}`
- `POST /api/auth/register`, `POST /api/auth/login` — üyelik ve giriş
- `GET /api/auth/me`, `POST /api/auth/logout` — Bearer oturumu
- `GET /api/rooms/mine`, `DELETE /api/rooms/{roomId}` — kullanıcının odaları ve oda silme
- `GET /api/config/ice` — WebRTC ICE sunucuları (`Ice:Servers` ayarından)
- `GET /api/youtube/search?q=...` — YouTube Data API v3'te gömülebilir videoları arar; sunucu `YouTube:ApiKey` ayarını kullanır. IP başına 20 istek/dakika.

## SignalR hub: `/hubs/room`

İstemci → sunucu: `JoinRoom(code, displayName)` (oda anlık görüntüsü döner), `SendChat`, `AddToQueue(url)`, `PlayYouTubeNow(videoId, title, author)` (sıraya eklemeden oynat), `RemoveFromQueue`, `PlayItem`, `UpdatePlayback({itemId, playing, position})`, `Next(currentItemId)`, `StartCountdown`, `SetMedia(mic, cam)`, `Signal(targetConnectionId, payload)`.

Sunucu → istemci: `memberJoined`, `memberLeft`, `memberUpdated`, `queue`, `currentItem`, `playback`, `chat`, `countdown`, `signal`, `roomDeleted`.

Oynatma durumu `{ itemId, playing, position, updatedAt }` olarak tutulur; istemciler sunucu saat farkını hesaba katarak beklenen konumu hesaplar ve sapmayı düzeltir. Canlı durum (kimler çevrimiçi, oynatma, son 100 mesaj) bellektedir; üyelikler, odalar ve video sırası Firebase Realtime Database'dedir.

Başlık/küçük resim YouTube, Spotify, SoundCloud ve Vimeo'nun anahtarsız oEmbed uç noktalarından alınır; ulaşılamazsa varsayılan başlık kullanılır.

YouTube araması için API anahtarı sunucuya `YouTube__ApiKey` ortam değişkeniyle verilir; anahtar tarayıcıya gönderilmez. Ücretsiz kota ve kurulum için kök README'ye bakın.