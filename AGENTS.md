# Togetherly geliştirme standartları

Bu dosyadaki kurallar tüm depoda geçerlidir. Geliştirme sırasında ürün davranışını etkileyen kararları burada güncel tut; kullanıcıdan aynı tercihi tekrar isteme.

## Arayüz ve etkileşim

- Mevcut tasarım dilini, Türkçe arayüzü ve uygulamanın gün/gece tema tercihini koru. Yeni görsel değişiklikler her iki temada da uyumlu olmalı.
- Arayüzü dar ekranlarda yatay taşma olmadan çalıştır; ikonları ve sayaçları orantılı tut. İç içe sekmelerden kaçın, aynı seviyedeki seçenekleri tek ve anlaşılır bir gezinme düzeninde sun.
- Aynı gruptaki popup ve geçici bildirimlerden aynı anda yalnızca biri açık kalmalı. Yeni popup açılırken önceki kapanmalı; özellikle profil açıklamalarında ve oda uyarılarında üst üste binme olmamalı.
- Renk Sırası ikili ve grup odalarında tam ekran oyun görünümünde açılır; oda üyelerine ve ses koltuklarına açılabilir bölümden erişilir. Odaya dönmek oyuncuyu masadan ayırmaz veya oyunu bitirmez.
- İkili oda eşleşme ekranı kısa ve yatay ekranlarda dikey kaydırılabilir olmalı; oyun ve odaya dönüş düğmeleri en az 44 × 44 piksel dokunma alanı sunmalı.
- İkili oda eşleşmesinde Odaya dön yalnızca ekranı gizler; oyunu ve rakip aramayı iptal etmez. Kullanıcı odadan eşleşme ekranını yeniden açabilir.
- İkili odalarda çıkış düğmesi ayrılmadan önce onay sorar; vazgeçildiğinde oda ve ses bağlantısı korunur.
- Geçici uyarı ve bildirimler 3 saniye içinde kapanmalı ve her birinde erişilebilir bir `×` kapatma düğmesi bulunmalı. Metin kısa, açık ve bu sürede okunabilir olmalı. Tekrar dene gibi eylemler korunmalı.
- Alan doğrulama hataları, devam eden bağlantı durumu ve kalıcı oyun/oda bilgileri geçici popup gibi ele alınmamalı; yalnızca gerçekten geçici bildirimler zaman aşımına uğratılmalı.
- Çizim etkileşimi aktifken sayfanın dokunma veya sürükleme ile kaymasını engelle. Benzer tam ekran etkileşimlerde sayfa kaymasını ayrıca değerlendir.
- Kişi beğenileri hesaplar arasında kalıcıdır; bir hesap diğerini odalardan bağımsız olarak bir kez beğenebilir ve beğenisini geri alamaz.
- Public odalarda kişisel ses susturma yalnızca susturan kişiyi etkiler. Tercih bu cihazda hesap bazında saklanır; kullanıcı sesi yeniden açana kadar public odalarda uygulanır, özel odalarda uygulanmaz.
- Raporlama hazır neden seçimiyle yapılır; "Diğer" için açıklama alınır. Raporlanan kişinin mesaj içeriği yalnızca raporlayana gizlenir ve yerine raporlu kişi bilgisi gösterilir; profilinin tamamında engelleme simgesi görünür. Kullanıcı raporunu geri çekince mesajları yeniden görür; moderasyon geçmişi silinmez.
- Herkese açık özel odalardaki Tavla ve Eşini Bul turnuvaları 3–16 oyunculu lig veya eleme biçimindedir; eşleşmeler rastgeledir ve tüm maçlar bitmeden yeni tur başlamaz. Lig eşitlikleri ek maçlarla çözülür; Eşini Bul maçında iki galibiyet gerekir. Aktif oyuncu başka maçları izleyemez ve kopan oyuncuya 60 saniye dönüş süresi tanınır.
- Herkese açık özel odada Tavla ve Eşini Bul oda koltuklarını yeniden boyutlandırmadan üstte açılır. Tavla turnuva eşleşmeleri başlatılmadan önce hazırlanıp gösterilir; iki uygun koltuk varsa ikili oyun hemen başlar, daha fazla kişi varsa oyuncular katılarak seçilir.
- Alt menüde Odalar her tıklamada Public Odalar'ı, Mesajlar bire bir sohbetleri, Profil ise başlangıçtaki Arkadaşlar bölümünü açar.
- Asıl ve atanmış adminler Public odalarda iki yana kaydırarak listedeki önceki veya sonraki Public odaya onaysız geçebilir; etkileşimli oyun ve yatay kaydırma alanları korunur.
- Admin rolü olanlar yönetimin public odalarında menü izninden bağımsız olarak üyeleri çıkarabilir ve koltuk sayısını değiştirebilir; özel odalar, kullanıcıların grup odaları ve public ban yetkileri bu kuralla genişlemez.
- Oda oluştururken koltuk sayısı varsayılan 4'tür ve 1–20 arasından seçilir; Tabu odalarında en az 4 koltuk gerekir.
- Cihaz banı yalnızca Asıl Admin tarafından son giriş kurulumuna gerekçeyle uygulanır; hedef hesap da banlanır. Hedef hesabın banı kalkınca cihaz banı kalkar; banlı cihaz yüzünden banlanan başka hesabın banı kaldırılınca cihaz banı sürer. Kimlik uygulama/tarayıcı kurulumuna bağlıdır, kalıcı donanım kimliği değildir.
- YouTube açık özel odalarda Karaoke modu oda genelinde senkronize edilir ve film modu koltuklarını kullanır; yönetici tek şarkıcı seçer, diğer kişiler de konuşabilir ve müzik sesi her kullanıcı için ayrı ayarlanır.
- YouTube bitiş bildirimleri sunucudaki oynatma konumu ve doğrulanmış video süresiyle kontrol edilir; yerel oynatıcıyı sona sürüklemek ortak kuyruğu erken ilerletmemeli. Normal public odalarda oynatmayı duraklatma/devam ettirme ve manuel sonraki şarkı kurucu/moderatör yetkisi ister; Şarkı Dinle odasında yalnızca admin duraklatıp devam ettirebilir, şarkıyı ekleyen kişinin geçiş yetkisi korunur.
- Normal public odalarda oynatma yetkisi olmayanlar YouTube videosunu pasif izler; yerel ses, tam ekran ve otomatik oynatma kurtarma erişilebilir kalır. Şarkı Dinle odasının şarkıyı ekleyene tanıdığı ileri sarma yetkisi korunur.
- Görsel/etkileşim değişikliklerinde mümkünse uygulama önizlemesini kontrol et; masaüstü ve dar ekran davranışını doğrula.
- Günlük Sayı Örgüsü ve İz Rotası için yardım beklemesi ve bitirme süresi cezası yönetim panelinden ayrı ayrı ayarlanır. Varsayılan bekleme 15 saniye, cezalar sırasıyla 5 ve 2 saniyedir. Sayaç cezayı anında gösterir ve resmi sıralama cezalı süreyi kullanır. İz Rotası yardımı çizgiyi değiştirmeden sonraki en fazla üç kareyi sırasıyla işaretler.

## Kod ve doğrulama

- Değişikliği isteğin kapsamıyla sınırla; mevcut davranışı koru, aynı davranışın başka yerde uygulanıp uygulanmadığını kontrol et ve ortak çözümleri yeniden kullan.
- Davranış değişikliğine odaklı test ekle veya mevcut testi güncelle. İşi tamamlamadan önce ilgili tam frontend test paketini, build'i ve lint'i çalıştır; backend değiştiyse ilgili .NET testlerini de çalıştır.
- Sonuçta test başarısızlığı varsa çözmeden işi tamamlanmış sayma. Önceden var olan lint uyarılarını yeni hatalardan ayır ve açıkça bildir.
- Değişiklikleri commit etme veya `main`e gönderme; kullanıcı bu işlem için açıkça istemedikçe.

Frontend doğrulama komutları (depo kökünden):

```sh
cd frontend
node --test tests/*.test.mjs
npm run build
npm run lint
```

Backend değişiklikleri için:

```sh
dotnet test backend/WatchTogether.sln
```
