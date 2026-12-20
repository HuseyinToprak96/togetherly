# Togetherly kod yazım standartları

Bu belge, Togetherly deposunda yapılan kod değişiklikleri için uygulanabilir kalite ve güvenlik kurallarını tanımlar. Kod yazarken bu belgeyi ve [`PROJE_REHBERI.md`](PROJE_REHBERI.md) dosyasını birlikte izleyin:

- `PROJE_REHBERI.md` ürün davranışını, mimariyi, mevcut özellikleri ve operasyonel sınırları açıklar.
- Bu belge değişikliklerin nasıl tasarlanacağını, uygulanacağını, günlükleneceğini ve doğrulanacağını açıklar.
- Mevcut davranış veya güvenlik sınırlarıyla çelişen bir değişiklik yapmadan önce kapsamı netleştirin; sessizce mevcut kuralları gevşetmeyin.

## 1. Değişiklik kapsamı

- İsteği karşılayan en küçük, anlaşılır değişikliği yapın. İlgisiz yeniden düzenleme ve davranış değişikliği eklemeyin.
- Yeni koddan önce aynı işi yapan mevcut servis, yardımcı, bileşen ve desenleri arayıp yeniden kullanın.
- Var olan kullanıcı akışlarını ve platform davranışını koruyun. Bilinçli bir davranış değişikliği gerekiyorsa bunu açıkça belirtin ve ilgili testleri güncelleyin.
- İstemci güvenilir kabul edilmez: izin, ücret, süre, oda üyeliği ve oyun hamlesi gibi kuralları sunucuda doğrulayın.
- Katmanların sorumluluğunu koruyun. Frontend API erişimini ortak istemcilerde; backend kalıcı veri ve iş kurallarını uygun servis/altyapı katmanlarında tutun.

## 2. Frontend: React ve TypeScript

- Mevcut React, TypeScript, Vite ve lint yapılandırmasını izleyin; değişiklik için gerekmedikçe yeni bağımlılık eklemeyin.
- Mümkün olduğunca açık ve dar tipler kullanın. `any`, gereksiz tip dönüşümleri ve tekrar eden veri modelleri yerine mevcut tipleri genişletin.
- API sözleşmelerini `frontend/src/lib/api.ts` ve ortak modelleri ilgili `lib` dosyalarında güncelleyin; bileşenlerde doğrudan dağınık ağ istekleri oluşturmayın.
- Bileşenleri tek sorumluluklu ve mevcut tasarım/desenlerle tutarlı tutun. Paylaşılan davranışı yeni bir kopya yerine mevcut yardımcıya veya hook'a bağlayın.
- Kullanıcıya görünen hataları ve yüklenme/boş durumları açıkça ele alın. Hataları sessizce yok saymayın veya başarı gibi göstermeyin.
- Yeni etkileşimleri klavye ve dokunmatik kullanıma, farklı ekran boyutlarına ve mevcut erişilebilirlik desenlerine uygun tasarlayın.
- CSS değişikliklerini ilgili bileşen/özellik stillerinde tutun; başka ekranları etkileyen geniş seçicilerden kaçının.

## 3. Backend: ASP.NET Core

- Controller'ları HTTP, yetkilendirme ve doğrulama sınırında tutun; tekrar kullanılabilir iş kurallarını uygun servise taşıyın ve mevcut dependency injection düzenini izleyin.
- Her istekte oturum, rol/menü yetkisi, kaynak sahipliği ve oda kapsamını sunucuda doğrulayın. Yalnızca arayüzde gizlemek yetki kontrolü değildir.
- Dış girdileri sınırda doğrulayın; geçersiz girdiyi açık ve tutarlı bir hata yanıtıyla reddedin. Başarısızlığı varsayılan değerle veya başarı yanıtıyla gizlemeyin.
- I/O işlemlerinde mevcut asenkron desenleri ve mümkün olduğunda `CancellationToken` kullanımını izleyin. Eşzamanlı oda/ödeme işlemlerinde mevcut kilit ve tekrar-deneme korumalarını atlamayın.
- Kalıcı veri değişikliklerinde mevcut Firebase erişim katmanını kullanın. Sunucu belleğindeki canlı durum ile kalıcı verinin ömür farkını dikkate alın.
- REST ve SignalR sözleşmesi değişirse backend doğrulamasını, istemci tipini, olay işleyicilerini ve hata davranışını birlikte güncelleyin.

## 4. Günlükleme ve gözlemlenebilirlik

- Eklenen anlamlı işlem akışlarını, özellikle yetki reddi, doğrulama/işlem hatası ve önemli durum değişikliklerini mevcut günlükleme veya audit altyapısına bağlayın. Değişiklikten önce aynı olayın middleware, hub filtresi veya servis tarafından zaten kaydedilip kaydedilmediğini kontrol edin; çift kayıt üretmeyin.
- Backend'de mevcut `ILogger` ve işlem günlüğü desenlerini kullanın. İstemcide üretim konsoluna hassas ya da gereksiz ayrıntı yazmayın; kullanıcıya gereken hata uygulama arayüzünde açıkça gösterilsin.
- Parola, oturum/bearer belirteci, servis sırrı, ödeme kimlik bilgisi, mesaj/form içeriği veya ham istek gövdesini loglamayın. Kullanıcı/oda kimliklerini yalnızca mevcut güvenli ve gerekli günlük alanlarında kullanın.
- Medya sinyali, yazıyor bildirimi ve benzeri yüksek frekanslı olayları her çağrıda loglamayın. Bu olaylar hem gürültü hem de gizlilik riski oluşturur; `PROJE_REHBERI.md` içindeki mevcut hariç tutma ve audit sınırlarını koruyun.
- Günlük yazımı başarısız olursa hatayı mevcut sunucu hata günlüğüne taşıyın; sessizce başarılı saymayın. Günlükler iş işleminin başarılı olduğu anlamına gelmez.

## 5. Hata, gizlilik ve güvenlik

- Sırları, `.env` dosyalarını, servis hesabı anahtarlarını, API anahtarlarını ve gerçek kullanıcı verilerini depoya eklemeyin.
- Kullanıcı girdisini güvenilir kabul etmeyin; HTML, URL, dosya, metin uzunluğu ve sayısal sınırları ilgili katmanda doğrulayın.
- Özel oda, mesaj, yönetim ve hesap verilerinde en az yetki ilkesini uygulayın. Bir admin görünümü için eklenen endpoint, normal kullanıcı erişimini genişletmemelidir.
- Hataları yakalayıp yok saymayın. Beklenen hata kullanıcıya uygun biçimde bildirilirken teknik ayrıntı yalnızca güvenli sunucu günlüklerine yazılmalıdır.
- Ödeme veya tekrarlanabilir isteklerde mevcut işlem kimliği, idempotency, güncel fiyat onayı ve telafi davranışlarını koruyun.

## 6. Test ve doğrulama

- Her davranış değişikliği için değişiklik olmadan başarısız olacak, ilgili sınır koşulunu kapsayan odaklı test ekleyin veya mevcut testi güncelleyin.
- Backend değişikliğinde ilgili executable test projesini çalıştırın; bu projeler için `dotnet test` varsaymayın.
- Frontend değişikliğinde en azından ilgili lint ve üretim derlemesini çalıştırın; küçük ve yerel değişikliklerde uygun en dar doğrulamayı seçin.
- Oda, oyun veya REST/SignalR sözleşmesi değişikliklerinde istemci ve sunucu tarafını birlikte doğrulayın.
- Son diff'i inceleyin; gizli anahtar, ilgisiz dosya, biçim hatası ve eksik hata/izin kontrolü olmadığını doğrulayın.
- Kullanılamayan veya kaynak nedeniyle tamamlanamayan bir doğrulamayı başarılıymış gibi bildirmeyin.

## 7. Belge ve teslim

- Davranış, yapılandırma, endpoint veya geliştirici komutu değiştiğinde ilgili proje belgesini güncelleyin.
- Yeni bağımlılıkları yalnızca gerekli olduklarında ekleyin ve kullanılan sürüm/ekosistem için güvenlik kontrolünü yapın.
- Teslim notunda neyin değiştiğini ve gerçekten çalıştırılan kontrolleri kısa biçimde belirtin; bilinen kısıtları saklamayın.

## 8. Togetherly doğrulama komutları

Proje rehberindeki komutları ve değişikliğe uygun en dar test kapsamını kullanın. Temel komutlar:

```bash
cd frontend
npm run lint
npm run build
```

```bash
dotnet build backend/WatchTogether.sln
dotnet run --project backend/WatchTogether.Admin.Tests
dotnet run --project backend/WatchTogether.Backgammon.Tests
dotnet run --project backend/WatchTogether.MemoryMatch.Tests
```
