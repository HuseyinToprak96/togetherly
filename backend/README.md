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

### Yönetim yetkileri

`Moderation:AdminAccountIds` içindeki mevcut hesaplar Asıl Admin olarak tüm menülere erişir. Yalnızca bu hesaplar `GET/PUT /api/moderation/admins` ve `DELETE /api/moderation/admins/{accountId}` ile admin atayabilir, menü yetkilerini değiştirebilir veya kaldırabilir. Atamalar Firebase `moderation/admins` altında saklanır. `PUT` gövdesi `{ "email": "uye@example.com", "menus": ["members", "avatars"] }` biçimindedir.

`GET /api/moderation/me`, `isPrimaryAdmin`, `isAdmin` ve `menus` döndürür. Her yönetim isteğinde ilgili menü yetkisi yeniden doğrulanır; admin yönetimi devredilemez. Oyun kartları `games`, bot oda işlemleri `public-rooms`, tarifeler ve hediyeler `social` menüsüne bağlıdır. `ban` menüsü verilen adminler en fazla 24 saat ban uygulayabilir; eski ban moderatörlerinin 60 dakikalık sınırı korunur. Hiç menü verilmeyen adminler panel bölümlerine erişemez ama admin avatarlarını seçebilir. Asıl Adminin mevcut uygulama içi ayrıcalıkları otomatik olarak devredilmez.

Atanan adminler admin hesaplarını banlayamaz veya kurtarma koduyla devralamaz. Asıl Admin yalnızca `admin-gold`, `admin-crimson`, `admin-sovereign`; atanan adminler yalnızca `admin-gold` ve `admin-crimson` seçebilir. Adminler normal veya yüklenmiş avatar seçemez ve kullanamayacakları ücretli avatarları satın alamaz. Normal üyeler yönetici avatarlarını seçemez. Bu kurallar hesap API'sinde ve oda hub'ında doğrulanır; seçilmiş görseller herkese gösterilir.

### Avatar grupları ve fiyatları

`GET /api/avatars/catalog`, `removed`, `customAvatars`, `groups` (`id`, `name`) ve `options` (avatar kimliğine göre `groupId`, `price`) döndürür. Ayarı bulunmayan bütün avatarlar `general` (Genel) grubunda ve 0 altındır; görsel türü fiyatı belirlemez. Firebase kayıtları `settings/avatarGroups` ve `settings/avatarOptions` altındadır.

`avatars` menü yetkisiyle `POST /api/admin/avatar-groups` ve `PUT /api/admin/avatar-groups/{id}` isteklerinin `{ "name": "Koleksiyon" }` gövdesiyle gruplar oluşturulur veya yeniden adlandırılır. `PUT /api/admin/avatars/{avatarId}/settings`, `{ "groupId": "general", "price": 0 }` ile avatarın grubunu ve 0–1.000.000 arası tam sayı altın fiyatını kaydeder. Gruplar rol kısıtlarını değiştirmez.

Satın alma isteği `POST /api/auth/avatars/{avatarId}/purchase?expectedPrice=13` biçiminde onaylanan fiyatı gönderir. Güncel fiyat farklıysa 409 döner ve tahsilat yapılmaz; sahip olunan avatarlar tekrar ücretlendirilmez. Ücretsiz seçilen avatarların sahipliği de kaydedilir. Altın tekrar açıldığında artık ücretsiz olan geçici avatarlar sıfırlanmaz.

### Genel uç noktalar

- `GET /health`
- `GET /api/rooms/public` — yönetimin açık public odaları
- `GET /api/rooms/groups` — özel odalar bölümündeki herkese açık kullanıcı odaları
- `POST /api/rooms` `{ "hostName": "Ayşe", "name": "Film gecesi", "isPublic": true }` — herkese açık katılımlı kullanıcı odası oluşturur; oda özel odalar bölümünde görünür
- `POST /api/rooms` `{ "hostName": "Ayşe", "name": "Film gecesi", "isOneToOne": true, "invitedFriendAccountId": "<friend-id>" }` — seçilmiş bir arkadaşla sınırlı özel oda oluşturur
- `GET /api/rooms/{id}`, `GET /api/rooms/by-code/{code}`
- `GET/POST /api/rooms/{roomId}/queue`, `DELETE /api/rooms/{roomId}/queue/{itemId}`
- `POST /api/auth/register`, `POST /api/auth/login` — üyelik ve giriş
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

`gold` özelliği varsayılan olarak açıktır ve sosyal özellik yönetiminden değiştirilebilir. Kapalıyken kullanıcıya sunulan ve yeni işlemlerde uygulanan ücretler sıfırdır; yönetici tarifeleri değiştirebilir ve kayıtlı değerler açılınca tekrar geçerli olur. Önceden başlatılmış ödeme kayıtları mutabakat için korunur; ödeme kaydı oluşmamış bekleyen arama ve davetler kapalıyken ücretsiz yanıtlanır. Geçici seçilmiş ücretli avatarlar yeniden açılışta varsayılana döner; satın alınmış avatarlar korunur.

Hediyeler kapalı altın özelliğinde gönderilemez. Oda sunucusundaki `SendGift`, hediye kimliğiyle istemcideki tarifenin tutarını ve kesintisini alır; ayarlar değişmişse tahsilat yapmadan isteği reddeder. Hediye tarifeleri Firebase'de saklanır ve altın kapalıyken de yönetilebilir.

Arama süresi dolduğunda sunucu sinyallemeyi durdurur ve istemcilere aramayı kapatma bildirimi gönderir. Ses doğrudan WebRTC ile aktığı için değiştirilmiş bir istemcinin mevcut medya bağlantısını sürdürmesi sunucu tarafından kesin olarak engellenemez. Arama kabulünün ödeme kaydı Firebase'e yazılamadan kesinti olması durumunda kurtarma işlemi ücreti iade edebilir.

Başlık/küçük resim YouTube, Spotify, SoundCloud ve Vimeo'nun anahtarsız oEmbed uç noktalarından alınır; ulaşılamazsa varsayılan başlık kullanılır.

YouTube araması için API anahtarı sunucuya `YouTube__ApiKey` ortam değişkeniyle verilir; anahtar tarayıcıya gönderilmez. Ücretsiz kota ve kurulum için kök README'ye bakın.