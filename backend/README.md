# GatherMates backend

ASP.NET Core 10 API: public/private oda yönetimi, arkadaşlıklar, davetler, oda izinleri, süreli public oda üyeliği, sıra (queue), canlı oynatma senkronu, sohbet ve WebRTC sinyalleşmesi. Veriler Firebase Realtime Database'de saklanır; derlenmiş frontend `wwwroot` içinden sunulur.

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
- `GET /api/rooms/public` — sabit ve kullanıcıların oluşturduğu açık public odalar; misafir erişimi açık
- `POST /api/rooms` `{ "hostName": "Ayşe", "name": "Film gecesi", "isPublic": true }` — açık public oda oluşturur
- `POST /api/rooms` `{ "hostName": "Ayşe", "name": "Film gecesi", "isOneToOne": true, "invitedFriendAccountId": "<friend-id>" }` — seçilmiş bir arkadaşla sınırlı özel oda oluşturur
- `GET /api/rooms/{id}`, `GET /api/rooms/by-code/{code}`
- `GET/POST /api/rooms/{roomId}/queue`, `DELETE /api/rooms/{roomId}/queue/{itemId}`
- `POST /api/auth/register`, `POST /api/auth/login` — üyelik ve giriş
- `GET /api/auth/me`, `POST /api/auth/logout` — Bearer oturumu
- `GET /api/rooms/mine`, `DELETE /api/rooms/{roomId}` — kullanıcının odaları ve oda silme. Erişilebilir özel oda özetleri kurucu bilgisi ve o an odadaki katılımcıların ad ve avatarlarını içerir.
- `GET /api/friends`, `POST /api/friends/requests`, `POST /api/friends/requests/{accountId}/accept`, `DELETE /api/friends/{accountId}` — arkadaş kodu ve karşılıklı istek/kabul akışı
- `GET /api/social/features`, `GET /api/social/tariffs` — sosyal özelliklerin durumu, ücretleri ve süreleri
- `PUT /api/admin/social/features/{feature}`, `PUT /api/admin/social/tariffs/{feature}` — sosyal özellik ve tarife ayarları; yalnızca admin
- `GET /api/messages/{friendId}/access` — seçilen arkadaşla geçerli mesajlaşma hakkı ve güncel tarife
- `GET /api/rooms/invitations` — gelen oda davetleri
- `POST /api/rooms/{roomId}/invitations` — kurucu veya davet yetkili moderatör tarafından arkadaş daveti
- `PUT /api/rooms/{roomId}/permissions` — yalnızca kurucu, odadaki üyeye davet/çıkarma yetkisi atayabilir
- `GET /api/config/ice` — WebRTC ICE sunucuları (`Ice:Servers` ayarından)
- `GET /api/youtube/search?q=...` — YouTube Data API v3'te gömülebilir videoları arar; sunucu `YouTube:ApiKey` ayarını kullanır. IP başına 20 istek/dakika.

## SignalR hub: `/hubs/room`

İstemci → sunucu: `JoinRoom(code, displayName)` (oda anlık görüntüsü döner), `LeaveRoom`, `TakeSeat`, `LeaveSeat`, `AddSeat`, `RemoveSeat(index)`, `MoveToListener(connectionId)`, `ExtendMyTime` (+500 saniye), `SendChat`, `AddToQueue(url)`, `PlayYouTubeNow(videoId, title, author)` (sıraya eklemeden oynat), `RemoveFromQueue`, `PlayItem`, `UpdatePlayback({itemId, playing, position})`, `Next(currentItemId)`, `StartCountdown`, `SetMedia(mic, cam)`, `KickMember(targetConnectionId)`, `Signal(targetConnectionId, payload)`.

Sunucu → istemci: `memberJoined`, `memberLeft`, `memberUpdated`, `memberExpired`, `roomClosed`, `permissionsChanged`, `removedFromRoom`, `queue`, `currentItem`, `playback`, `chat`, `countdown`, `signal`, `roomDeleted`.

Tek arkadaşla sınırlı özel odalara SignalR oturum belirteciyle bağlanılır; yalnızca kurucu ve oluşturma sırasında seçilen arkadaş katılabilir. Açık public odalar misafirlere açıktır. Public oda katılımı hesap başına Türkiye günüyle 20, süre uzatma 10 defadır. Katılımcılar 500 saniye, kurucu 4000 saniye alır; uzatmalar 500 saniyedir. Kurucu süresi dolarsa veya kurucu bilerek ayrılırsa oda kapanır; kurucu bağlantısı beklenmedik biçimde kesilirse 2 dakikalık yeniden bağlanma süresi tanınır.

Kullanıcıların oluşturduğu public odalara giriş için hesap veya misafir profili gerekir; yönetimin kurucu hesabı olmayan odaları anonim dinleyicilere açık kalır. Kurucu ilk koltuğa normal ses kullanım kurallarıyla oturur. Kurucu ve moderatör koltuk ekleyip silebilir; silinen koltuktaki kişi dinleyiciye iner. Kurucu konuşmacıyı dinleyiciye indirebilir; kurucu ve moderatör konuşmacı veya dinleyiciyi odadan çıkarabilir. Çıkarma hesap kimliğine ve yalnızca ilgili odaya uygulanır; kurucu `GET /api/rooms/{roomId}/blocked` ve `DELETE /api/rooms/{roomId}/blocked/{accountId}` ile listeyi yönetir. Misafir yeni bir profil oluşturarak engeli aşabilir. Her kurucunun aynı anda en fazla bir açık public odası olabilir.

Oynatma durumu `{ itemId, playing, position, updatedAt }` olarak tutulur; istemciler sunucu saat farkını hesaba katarak beklenen konumu hesaplar ve sapmayı düzeltir. Canlı durum (kimler çevrimiçi, oynatma, son 100 mesaj) bellektedir; üyelikler, odalar ve video sırası Firebase Realtime Database'dedir.

Sosyal işlemler varsayılan olarak ücretsizdir; arama ve mesajlaşma süresi varsayılan olarak sınırsızdır. Ücretli işlemlerde onaylanan tarife ve işlem kimliği sunucuya gönderilir. Ödemeler ve bekleyen işlem kayıtları Firebase'de saklanır; kesinti sonrası bekleyen işlemler yeniden işlenir. Canlı aramalar ve eşzamanlama kilitleri sunucu belleğinde olduğundan mevcut yapı tek API örneğiyle çalıştırılmalıdır.

Arama süresi dolduğunda sunucu sinyallemeyi durdurur ve istemcilere aramayı kapatma bildirimi gönderir. Ses doğrudan WebRTC ile aktığı için değiştirilmiş bir istemcinin mevcut medya bağlantısını sürdürmesi sunucu tarafından kesin olarak engellenemez. Arama kabulünün ödeme kaydı Firebase'e yazılamadan kesinti olması durumunda kurtarma işlemi ücreti iade edebilir.

Başlık/küçük resim YouTube, Spotify, SoundCloud ve Vimeo'nun anahtarsız oEmbed uç noktalarından alınır; ulaşılamazsa varsayılan başlık kullanılır.

YouTube araması için API anahtarı sunucuya `YouTube__ApiKey` ortam değişkeniyle verilir; anahtar tarayıcıya gönderilmez. Ücretsiz kota ve kurulum için kök README'ye bakın.