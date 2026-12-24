namespace WatchTogether.Api.Realtime;

public sealed record TabooPlayer(string ConnectionId, string DisplayName, string? AvatarId, int Team);
public sealed record TabooCard(string Word, string[] ForbiddenWords);
public sealed record TabooSnapshot(
    TabooPlayer[] Players,
    int[] Scores,
    int CurrentTeam,
    string? CurrentClueGiver,
    string? CurrentClueGiverName,
    string? Word,
    string[] ForbiddenWords,
    bool IsClueGiver,
    bool CanBuzz,
    long TurnEndsAt,
    bool Finished,
    long TurnNumber,
    string? Result,
    long? TransitionEndsAt,
    long? PausedAt,
    bool WaitingForPlayers,
    bool ManuallyPaused);

public sealed class TabooGame
{
    public const long TurnDurationMilliseconds = 60_000;
    public const long TransitionDurationMilliseconds = 5_000;
    public const int MinimumPlayers = 4;
    public const int TwoPlayerPrivateMinimum = 2;

    public static readonly TabooCard[] DefaultCards =
    [
        new("Gökkuşağı", ["renk", "yağmur", "gökyüzü", "yedi", "kemer"]),
        new("Kütüphane", ["kitap", "sessiz", "okumak", "ödünç", "raf"]),
        new("Dondurma", ["soğuk", "külah", "tatlı", "süt", "yaz"]),
        new("Uçak", ["pilot", "hava", "kanat", "uçmak", "havalimanı"]),
        new("Kahvaltı", ["sabah", "yumurta", "peynir", "öğün", "çay"]),
        new("Bisiklet", ["pedal", "tekerlek", "iki", "sürmek", "zincir"]),
        new("Gitar", ["müzik", "tel", "çalmak", "enstrüman", "akor"]),
        new("Astronot", ["uzay", "roket", "kask", "gezegen", "NASA"]),
        new("Şemsiye", ["yağmur", "ıslanmak", "açmak", "hava", "sap"]),
        new("Diş fırçası", ["macun", "banyo", "temizlemek", "ağız", "dişçi"]),
        new("Futbol", ["top", "gol", "kaleci", "maç", "ayak"]),
        new("Pizza", ["İtalya", "peynir", "dilim", "hamur", "fırın"]),
        new("Fotoğraf", ["kamera", "çekmek", "resim", "poz", "albüm"]),
        new("Kar tanesi", ["kış", "beyaz", "soğuk", "yağmak", "kardan adam"]),
        new("Asansör", ["kat", "düğme", "yukarı", "aşağı", "bina"]),
        new("Tiyatro", ["sahne", "oyuncu", "perde", "seyirci", "oyun"]),
        new("Bal arısı", ["vızıldamak", "çiçek", "bal", "kovan", "sokmak"]),
        new("Kamp", ["çadır", "orman", "ateş", "uyku tulumu", "tatil"]),
        new("Saat", ["zaman", "kol", "akrep", "yelkovan", "dakika"]),
        new("Gözlük", ["görmek", "cam", "göz", "takmak", "numara"]),
        new("Tren", ["ray", "istasyon", "vagon", "makinist", "lokomotif"]),
        new("Çikolata", ["kakao", "tatlı", "sütlü", "şeker", "paket"]),
        new("Deniz feneri", ["ışık", "sahil", "gemi", "kıyı", "gece"]),
        new("Mıknatıs", ["metal", "çekmek", "demir", "buzdolabı", "kutuplar"]),
        new("Piyano", ["tuş", "müzik", "siyah", "beyaz", "nota"]),
        new("Kelebek", ["kanat", "tırtıl", "uçmak", "renkli", "çiçek"]),
        new("Harita", ["yol", "ülke", "şehir", "adres", "yön"]),
        new("Volkan", ["lav", "yanardağ", "patlamak", "kül", "dağ"]),
        new("Karpuz", ["yaz", "çekirdek", "kırmızı", "yeşil", "dilim"]),
        new("Teleskop", ["uzak", "yıldız", "gökyüzü", "bakmak", "mercek"]),
        new("Maraton", ["koşmak", "yarış", "uzun", "spor", "42 kilometre"]),
        new("Balon", ["şişirmek", "uçmak", "parti", "helyum", "patlamak"]),
        new("Çamaşır makinesi", ["kirli", "deterjan", "yıkamak", "program", "sıkmak"]),
        new("Ayna", ["yansıma", "bakmak", "cam", "yüz", "banyo"]),
        new("Korsan", ["gemi", "hazine", "göz bandı", "deniz", "kanca"]),
        new("Satranç", ["şah", "mat", "tahta", "at", "piyon"]),
        new("Balıkçı", ["olta", "deniz", "ağ", "balık", "yakalamak"]),
        new("Kardan adam", ["havuç", "kış", "kar", "atkı", "yuvarlamak"]),
        new("Eczane", ["ilaç", "reçete", "eczacı", "hastalık", "nöbetçi"]),
        new("Güneş gözlüğü", ["yaz", "göz", "cam", "ışık", "takmak"]),
        new("Çekirdek", ["ayçiçeği", "tuz", "kabuk", "çitlemek", "maç"]),
        new("Kahve", ["fincan", "kafein", "Türk", "içmek", "sabah"]),
        new("Merdiven", ["basamak", "çıkmak", "inmek", "kat", "tırmanmak"]),
        new("Penguen", ["Antarktika", "kuş", "siyah", "beyaz", "uçamamak"]),
        new("Pusula", ["yön", "kuzey", "güney", "iğne", "kaybolmak"]),
        new("Makarna", ["İtalya", "spagetti", "haşlamak", "sos", "tabak"]),
        new("Şato", ["kral", "prenses", "kale", "taş", "masal"]),
        new("Davul", ["müzik", "vurmak", "ritim", "baget", "ses"]),
        new("Kaktüs", ["çöl", "diken", "bitki", "su", "saksı"]),
        new("Yastık", ["uyumak", "baş", "yatak", "yumuşak", "kılıf"]),
        new("Bal peteği", ["arı", "altıgen", "kovan", "bal", "mum"]),
        new("Gökdelen", ["bina", "yüksek", "şehir", "kat", "asansör"]),
        new("Lunapark", ["eğlence", "dönme dolap", "hız treni", "bilet", "oyuncak"]),
        new("Kutup ayısı", ["beyaz", "Arktik", "ayı", "buz", "soğuk"]),
        new("Mum", ["ateş", "ışık", "erimek", "fitil", "doğum günü"]),
        new("Kaplumbağa", ["kabuk", "yavaş", "sürüngen", "yumurta", "kaplumbağa kabuğu"]),
        new("Posta güvercini", ["kuş", "mektup", "uçmak", "haber", "kanat"]),
        new("Termometre", ["derece", "ateş", "ölçmek", "sıcaklık", "doktor"]),
        new("Yel değirmeni", ["rüzgâr", "kanat", "dönmek", "un", "Hollanda"]),
        new("Buzdolabı", ["soğuk", "mutfak", "yiyecek", "kapak", "dondurucu"]),
        new("Ocak", ["ateş", "yemek", "mutfak", "tencere", "doğalgaz"]),
        new("Tencere", ["kapak", "yemek", "kaynatmak", "mutfak", "kulplu"]),
        new("Çatal", ["yemek", "diş", "kaşık", "tabak", "batırmak"]),
        new("Kaşık", ["çorba", "yemek", "ağız", "çatal", "metal"]),
        new("Tabak", ["yemek", "servis", "porselen", "masa", "kırılmak"]),
        new("Süpürge", ["temizlik", "toz", "yer", "elektrik", "çekmek"]),
        new("Koltuk", ["oturmak", "salon", "kanepe", "rahat", "mobilya"]),
        new("Perde", ["pencere", "cam", "güneş", "tül", "kapatmak"]),
        new("Halı", ["yer", "kilim", "salon", "dokumak", "süpürmek"]),
        new("Kapı", ["açmak", "kapatmak", "anahtar", "giriş", "kol"]),
        new("Pencere", ["cam", "perde", "açmak", "manzara", "ev"]),
        new("Anahtar", ["kapı", "kilit", "açmak", "metal", "yedek"]),
        new("Cüzdan", ["para", "kart", "cep", "deri", "kimlik"]),
        new("Çanta", ["taşımak", "omuz", "eşya", "fermuar", "okul"]),
        new("Şapka", ["baş", "güneş", "takmak", "bere", "siperlik"]),
        new("Ayakkabı", ["ayak", "giymek", "bağcık", "taban", "çift"]),
        new("Mont", ["kış", "soğuk", "giymek", "ceket", "fermuar"]),
        new("Yorgan", ["yatak", "uyumak", "örtmek", "sıcak", "battaniye"]),
        new("Havlu", ["banyo", "kurulanmak", "ıslak", "pamuk", "duş"]),
        new("Telefon", ["arama", "cep", "konuşmak", "mesaj", "numara"]),
        new("Bilgisayar", ["klavye", "ekran", "fare", "internet", "masaüstü"]),
        new("Televizyon", ["ekran", "kanal", "kumanda", "izlemek", "dizi"]),
        new("Kumanda", ["televizyon", "düğme", "kanal", "pil", "uzaktan"]),
        new("Kulaklık", ["müzik", "kulak", "ses", "takmak", "kablo"]),
        new("Şarj aleti", ["telefon", "pil", "priz", "kablo", "doldurmak"]),
        new("Klavye", ["tuş", "bilgisayar", "yazmak", "harf", "masa"]),
        new("Fare", ["bilgisayar", "tıklamak", "imleç", "kuyruk", "kemirgen"]),
        new("Yazıcı", ["kağıt", "çıktı", "mürekkep", "bilgisayar", "toner"]),
        new("İnternet", ["bağlantı", "ağ", "çevrimiçi", "modem", "site"]),
        new("Mikrofon", ["ses", "konuşmak", "şarkı", "kayıt", "sahne"]),
        new("Hoparlör", ["ses", "müzik", "yüksek", "dinlemek", "amfi"]),
        new("Tablet", ["ekran", "dokunmatik", "uygulama", "taşınabilir", "bilgisayar"]),
        new("Akıllı saat", ["kol", "zaman", "adım", "bildirim", "şarj"]),
        new("Pil", ["enerji", "şarj", "kumanda", "elektrik", "volt"]),
        new("Fener", ["ışık", "karanlık", "pil", "el", "kamp"]),
        new("Radyo", ["frekans", "müzik", "kanal", "dinlemek", "anten"]),
        new("Uydu", ["uzay", "yörünge", "televizyon", "sinyal", "Dünya"]),
        new("Uygulama", ["telefon", "yazılım", "indirmek", "program", "mağaza"]),
        new("Navigasyon", ["yol", "harita", "adres", "yön", "GPS"]),
        new("Simit", ["susam", "kahvaltı", "fırın", "çay", "halka"]),
        new("Börek", ["hamur", "peynir", "fırın", "yufka", "ıspanak"]),
        new("Lahmacun", ["hamur", "kıyma", "fırın", "maydanoz", "dürüm"]),
        new("Mantı", ["yoğurt", "hamur", "kıymalı", "kayseri", "sarımsak"]),
        new("Baklava", ["şerbet", "ceviz", "fıstık", "tatlı", "yufka"]),
        new("Lokum", ["şeker", "tatlı", "Türk", "ikram", "gül"]),
        new("Zeytin", ["siyah", "yeşil", "kahvaltı", "çekirdek", "ağaç"]),
        new("Yoğurt", ["süt", "mayalamak", "ayran", "kaşık", "ekşi"]),
        new("Ayran", ["yoğurt", "içecek", "tuz", "köpük", "kebap"]),
        new("Mercimek", ["çorba", "kırmızı", "yeşil", "bakliyat", "köfte"]),
        new("Nohut", ["bakliyat", "yemek", "humus", "leblebi", "tane"]),
        new("Fasulye", ["bakliyat", "kuru", "taze", "pilaki", "barbunya"]),
        new("Patates", ["kızartma", "püre", "sebze", "cips", "nişasta"]),
        new("Domates", ["kırmızı", "salça", "sebze", "sos", "çekirdek"]),
        new("Salatalık", ["yeşil", "cacık", "turşu", "kabuk", "sebze"]),
        new("Patlıcan", ["mor", "imam bayıldı", "musakka", "sebze", "közlemek"]),
        new("Kabak", ["dolma", "sebze", "çekirdek", "mücver", "yeşil"]),
        new("Ispanak", ["yeşil", "sebze", "Temel Reis", "demir", "yemek"]),
        new("Havuç", ["turuncu", "tavşan", "sebze", "salata", "göz"]),
        new("Soğan", ["göz", "ağlamak", "doğramak", "sebze", "kokmak"]),
        new("Sarımsak", ["kokmak", "diş", "yemek", "yoğurt", "sos"]),
        new("Limon", ["ekşi", "sarı", "C vitamini", "sıkmak", "limonata"]),
        new("Portakal", ["turuncu", "meyve", "kabuk", "sıkmak", "kış"]),
        new("Mandalina", ["kış", "meyve", "kabuk", "dilim", "turunçgil"]),
        new("Elma", ["meyve", "kırmızı", "yeşil", "ağaç", "ısırmak"]),
        new("Armut", ["meyve", "yeşil", "ağaç", "sulu", "sap"]),
        new("Kiraz", ["kırmızı", "meyve", "çekirdek", "sap", "ağaç"]),
        new("Çilek", ["kırmızı", "meyve", "tatlı", "çekirdek", "krema"]),
        new("Muz", ["sarı", "meyve", "kabuk", "maymun", "tropikal"]),
        new("Ananas", ["tropikal", "meyve", "kabuk", "dilim", "taç"]),
        new("Üzüm", ["salkım", "meyve", "asma", "kuru", "çekirdek"]),
        new("Nar", ["kırmızı", "meyve", "tane", "kabuk", "ekşi"]),
        new("Şeftali", ["meyve", "tüylü", "çekirdek", "sulu", "yaz"]),
        new("Kayısı", ["meyve", "çekirdek", "gün kurusu", "turuncu", "ağaç"]),
        new("Kestane", ["kış", "ateş", "kabuk", "pazar", "şekerleme"]),
        new("Mısır", ["patlamış", "koçan", "sarı", "tane", "haşlamak"]),
        new("Ekmek", ["fırın", "un", "hamur", "somun", "dilim"]),
        new("Tarhana", ["çorba", "kış", "yoğurt", "kurutmak", "toz"]),
        new("Reçel", ["kahvaltı", "meyve", "şeker", "kavanoz", "ekmek"]),
        new("Pekmez", ["üzüm", "tatlı", "kahvaltı", "koyu", "kaşık"]),
        new("Şelale", ["su", "düşmek", "akarsu", "yükseklik", "doğa"]),
        new("Mağara", ["karanlık", "yarasa", "taş", "yer altı", "sarkıt"]),
        new("Dağ", ["zirve", "tırmanmak", "yüksek", "tepe", "kar"]),
        new("Vadi", ["dağ", "akarsu", "iki yamaç", "doğa", "yeşil"]),
        new("Ova", ["düzlük", "tarla", "geniş", "toprak", "ekmek"]),
        new("Nehir", ["akarsu", "su", "deniz", "köprü", "kıyı"]),
        new("Göl", ["su", "kıyı", "tatlı", "balık", "durgun"]),
        new("Ada", ["deniz", "kara", "etrafı", "köprü", "sahil"]),
        new("Sahil", ["deniz", "kum", "kıyı", "plaj", "dalga"]),
        new("Kum", ["sahil", "tane", "çöl", "plaj", "kale"]),
        new("Taş", ["sert", "kaya", "yol", "fırlatmak", "maden"]),
        new("Kaya", ["taş", "sert", "tırmanmak", "dağ", "parça"]),
        new("Toprak", ["yer", "ekmek", "bitki", "kahverengi", "bahçe"]),
        new("Çamur", ["ıslak", "toprak", "kir", "yağmur", "çamur banyosu"]),
        new("Sis", ["görüş", "hava", "bulut", "yol", "yoğun"]),
        new("Fırtına", ["rüzgâr", "yağmur", "şiddetli", "hava", "deniz"]),
        new("Şimşek", ["ışık", "gök", "çakmak", "fırtına", "elektrik"]),
        new("Gök gürültüsü", ["ses", "şimşek", "fırtına", "bulut", "yağmur"]),
        new("Çiy", ["sabah", "damla", "çimen", "nem", "yaprak"]),
        new("Dolu", ["buz", "yağmak", "hava", "fırtına", "taneler"]),
        new("Kuraklık", ["susuzluk", "yağmur", "toprak", "çöl", "iklim"]),
        new("Aslan", ["yırtıcı", "orman", "kral", "yele", "kükremek"]),
        new("Kaplan", ["çizgili", "yırtıcı", "kedi", "av", "Hindistan"]),
        new("Fil", ["hortum", "büyük", "kulak", "Afrika", "diş"]),
        new("Zürafa", ["uzun", "boyun", "benek", "Afrika", "yaprak"]),
        new("Zebra", ["çizgili", "siyah", "beyaz", "at", "Afrika"]),
        new("Maymun", ["muz", "ağaç", "kuyruk", "taklit", "tropikal"]),
        new("Tilki", ["kurnaz", "kuyruk", "orman", "kızıl", "kümes"]),
        new("Kurt", ["uluma", "sürü", "yırtıcı", "orman", "ay"]),
        new("Tavşan", ["havuç", "kulak", "zıplamak", "kuyruk", "yuva"]),
        new("Sincap", ["fındık", "ağaç", "kuyruk", "tırmanmak", "orman"]),
        new("Kirpi", ["diken", "top", "orman", "küçük", "gece"]),
        new("Yarasa", ["mağara", "gece", "uçmak", "kanat", "baş aşağı"]),
        new("Kartal", ["yırtıcı", "kuş", "gaga", "yüksek", "av"]),
        new("Baykuş", ["gece", "kuş", "göz", "ötmek", "bilge"]),
        new("Papağan", ["kuş", "konuşmak", "renkli", "kafes", "gaga"]),
        new("Tavus kuşu", ["kuyruk", "tüy", "renkli", "açmak", "gösteriş"]),
        new("Flamingo", ["pembe", "kuş", "uzun bacak", "göl", "tek ayak"]),
        new("Yunus", ["deniz", "memeli", "akıllı", "zıplamak", "balık"]),
        new("Balina", ["deniz", "büyük", "memeli", "su", "kuyruk"]),
        new("Ahtapot", ["deniz", "sekiz", "kol", "mürekkep", "yumuşakça"]),
        new("Otobüs", ["durak", "yolcu", "şoför", "şehir", "bilet"]),
        new("Minibüs", ["dolmuş", "yolcu", "şehir", "şoför", "ücret"]),
        new("Metro", ["yer altı", "istasyon", "ray", "şehir", "vagon"]),
        new("Tramvay", ["ray", "şehir", "elektrik", "durak", "vagon"]),
        new("Taksi", ["sarı", "şoför", "ücret", "yolcu", "plaka"]),
        new("Motosiklet", ["iki teker", "kask", "motor", "sürmek", "hız"]),
        new("Kamyon", ["yük", "şoför", "taşımak", "büyük", "tekerlek"]),
        new("Gemi", ["deniz", "liman", "kaptan", "yolcu", "güverte"]),
        new("Tekne", ["deniz", "küçük", "motor", "balıkçı", "yüzmek"]),
        new("Feribot", ["deniz", "araba", "yolcu", "liman", "geçiş"]),
        new("Helikopter", ["pervane", "uçmak", "pilot", "hava", "iniş"]),
        new("Ambulans", ["hasta", "hastane", "sireni", "doktor", "acil"]),
        new("İtfaiye", ["yangın", "hortum", "kırmızı", "kurtarmak", "merdiven"]),
        new("Polis", ["suç", "üniforma", "karakol", "güvenlik", "devriye"]),
        new("Hastane", ["doktor", "hasta", "tedavi", "acil", "ameliyat"]),
        new("Okul", ["öğrenci", "öğretmen", "ders", "sınıf", "zil"]),
        new("Üniversite", ["öğrenci", "kampüs", "fakülte", "sınav", "mezun"]),
        new("Market", ["alışveriş", "ürün", "sepet", "kasa", "raf"]),
        new("Fırın", ["ekmek", "hamur", "sıcak", "mahalle", "usta"]),
        new("Kasap", ["et", "bıçak", "dükkan", "kıyma", "tezgâh"]),
        new("Manav", ["meyve", "sebze", "pazar", "tezgâh", "tartmak"]),
        new("Berber", ["saç", "tıraş", "makas", "sakal", "dükkan"]),
        new("Kuaför", ["saç", "fön", "boya", "makas", "salon"]),
        new("Terzi", ["dikiş", "iğne", "iplik", "kumaş", "ölçü"]),
        new("Marangoz", ["ahşap", "mobilya", "testere", "usta", "tahta"]),
        new("Doktor", ["hasta", "hastane", "muayene", "ilaç", "önlük"]),
        new("Hemşire", ["hastane", "hasta", "iğne", "doktor", "önlük"]),
        new("Öğretmen", ["okul", "ders", "öğrenci", "tahta", "sınıf"]),
        new("Avukat", ["mahkeme", "savunma", "hukuk", "dava", "cübbe"]),
        new("Hakim", ["mahkeme", "karar", "dava", "cübbe", "adalet"]),
        new("Mimar", ["bina", "çizim", "tasarım", "proje", "inşaat"]),
        new("Mühendis", ["teknik", "proje", "makine", "çizim", "hesap"]),
        new("Ressam", ["tuval", "fırça", "boya", "sanat", "çizmek"]),
        new("Şarkıcı", ["ses", "şarkı", "sahne", "mikrofon", "konser"]),
        new("Yazar", ["kitap", "roman", "yazmak", "kalem", "eser"]),
        new("Gazeteci", ["haber", "gazete", "röportaj", "basın", "muhabir"]),
        new("Aşçı", ["mutfak", "yemek", "şef", "tencere", "tarif"]),
        new("Basketbol", ["top", "pota", "smaç", "oyuncu", "NBA"]),
        new("Voleybol", ["file", "smaç", "servis", "takım", "set"]),
        new("Tenis", ["raket", "top", "kort", "file", "servis"]),
        new("Yüzme", ["havuz", "su", "kulvar", "kelebek", "serbest"]),
        new("Kayak", ["kar", "pist", "dağ", "kış", "kızak"]),
        new("Boks", ["ring", "eldiven", "yumruk", "raunt", "nakavt"]),
        new("Güreş", ["minder", "rakip", "yağ", "tutmak", "pehlivan"]),
        new("Basketbol potası", ["file", "top", "smaç", "çember", "saha"]),
        new("Hakem", ["maç", "düdük", "karar", "faul", "oyun"]),
        new("Stadyum", ["tribün", "seyirci", "maç", "saha", "koltuk"]),
        new("Madalya", ["ödül", "birinci", "boyun", "altın", "yarış"]),
        new("Kupa", ["şampiyon", "ödül", "kaldırmak", "final", "takım"]),
        new("Forma", ["takım", "spor", "giymek", "numara", "renk"]),
        new("Düdük", ["hakem", "ses", "üflemek", "maç", "başlamak"]),
        new("Antrenman", ["spor", "çalışmak", "takım", "hazırlık", "egzersiz"]),
        new("Takım", ["oyuncu", "maç", "grup", "kaptan", "forma"]),
        new("Şampiyon", ["birinci", "kazanmak", "kupa", "yarış", "zafer"]),
        new("Bowling", ["top", "labut", "salon", "devirmek", "oyun"]),
        new("Golf", ["sopa", "delik", "top", "çim", "saha"]),
        new("Hentbol", ["el", "top", "kale", "takım", "pas"]),
        new("Sinema", ["film", "salon", "perde", "bilet", "patlamış mısır"]),
        new("Film", ["oyuncu", "yönetmen", "kamera", "izlemek", "senaryo"]),
        new("Masal", ["prenses", "kral", "çocuk", "mutlu son", "hayal"]),
        new("Roman", ["kitap", "yazar", "hikâye", "sayfa", "kurgu"]),
        new("Şiir", ["dize", "kafiye", "şair", "mısra", "duygu"]),
        new("Gazete", ["haber", "kağıt", "günlük", "manşet", "okumak"]),
        new("Dergi", ["kapak", "yayın", "makale", "sayfa", "aylık"]),
        new("Mektup", ["zarf", "posta", "yazmak", "pul", "adres"]),
        new("Kalem", ["yazmak", "mürekkep", "uç", "defter", "tükenmez"]),
        new("Kurşun kalem", ["silgi", "uç", "tahta", "yazmak", "grafit"]),
        new("Defter", ["sayfa", "yazmak", "okul", "kapak", "çizgili"]),
        new("Silgi", ["kalem", "iz", "silmek", "pembe", "kırtasiye"]),
        new("Cetvel", ["ölçmek", "çizgi", "santimetre", "düz", "okul"]),
        new("Makas", ["kesmek", "kağıt", "iki", "bıçak", "kırtasiye"]),
        new("Boya", ["renk", "fırça", "duvar", "resim", "palet"]),
        new("Opera", ["sahne", "şarkı", "sanat", "perde", "tenor"]),
        new("Bale", ["dans", "sahne", "ayak", "müzik", "etek"]),
        new("Konser", ["müzik", "şarkıcı", "sahne", "seyirci", "bilet"]),
        new("Müze", ["eser", "tarih", "sergi", "ziyaret", "salon"]),
        new("Heykel", ["taş", "sanat", "yontmak", "eser", "kaide"]),
        new("Düğün", ["gelin", "damat", "nikâh", "takı", "davetiye"]),
        new("Nişan", ["yüzük", "evlilik", "söz", "gelin", "damat"]),
        new("Hediye", ["paket", "doğum günü", "vermek", "sürpriz", "kurdele"]),
        new("Yumurta", ["tavuk", "kabuk", "sarısı", "beyazı", "kahvaltı"]),
        new("Peynir", ["süt", "kahvaltı", "beyaz", "kaşar", "inek"]),
        new("Tereyağı", ["süt", "kahvaltı", "ekmek", "eritmek", "sarı"]),
        new("Bal", ["arı", "tatlı", "kovan", "kahvaltı", "petek"]),
        new("Tuz", ["beyaz", "yemek", "biber", "tat", "deniz"]),
        new("Karabiber", ["baharat", "siyah", "öğütmek", "tuz", "yemek"]),
        new("Kimyon", ["baharat", "köfte", "toz", "koku", "yemek"]),
        new("Nane", ["yeşil", "çay", "limon", "ferah", "baharat"]),
        new("Maydanoz", ["yeşil", "salata", "demet", "yaprak", "börek"]),
        new("Dereotu", ["yeşil", "ot", "salata", "cacık", "demet"]),
        new("Roka", ["yeşil", "salata", "balık", "yaprak", "acı"]),
        new("Marul", ["yeşil", "salata", "yaprak", "göbek", "sebze"]),
        new("Lahana", ["sarma", "turşu", "beyaz", "yaprak", "sebze"]),
        new("Brokoli", ["yeşil", "sebze", "haşlamak", "çiçek", "karnabahar"]),
        new("Karnabahar", ["beyaz", "sebze", "çiçek", "brokoli", "kızartmak"]),
        new("Pırasa", ["yeşil", "sebze", "soğan", "zeytinyağlı", "kış"]),
        new("Enginar", ["sebze", "yaprak", "kalp", "zeytinyağlı", "çanak"]),
        new("Bamya", ["sebze", "sümüksü", "yemek", "limon", "yeşil"]),
        new("Bezelye", ["yeşil", "tane", "sebze", "yemek", "bakla"]),
        new("Mantar", ["şapka", "orman", "zehirli", "sebze", "spor"]),
        new("İncir", ["meyve", "kuru", "ağaç", "çekirdek", "tatlı"]),
        new("Dut", ["meyve", "ağaç", "beyaz", "kara", "pekmez"]),
        new("Erik", ["meyve", "yeşil", "ekşi", "çekirdek", "tuz"]),
        new("Vişne", ["ekşi", "kırmızı", "meyve", "kiraz", "komposto"]),
        new("Kavun", ["meyve", "yaz", "çekirdek", "sarı", "karpuz"]),
        new("Hindistan cevizi", ["tropikal", "kabuk", "beyaz", "süt", "palmiye"]),
        new("Fındık", ["kabuk", "Karadeniz", "çerez", "ağaç", "yağ"]),
        new("Ceviz", ["kabuk", "iç", "ağaç", "baklava", "beyin"]),
        new("Badem", ["kuruyemiş", "kabuk", "çiğ", "çağla", "ağaç"]),
        new("Antep fıstığı", ["yeşil", "kabuk", "baklava", "kuruyemiş", "Gaziantep"]),
        new("Fıstık ezmesi", ["yer fıstığı", "ekmek", "kavanoz", "sürmek", "kahvaltı"]),
        new("Tahin", ["susam", "pekmez", "ezme", "helva", "kavanoz"]),
        new("Helva", ["tatlı", "un", "irmik", "tahin", "kavurmak"]),
        new("Sütlaç", ["süt", "pirinç", "tatlı", "fırın", "kase"]),
        new("Aşure", ["buğday", "tatlı", "nar", "kase", "nohut"]),
        new("Künefe", ["peynir", "kadayıf", "şerbet", "tatlı", "Hatay"]),
        new("Döner", ["et", "dürüm", "kesmek", "tavuk", "şiş"]),
        new("Köfte", ["kıyma", "yuvarlak", "ızgara", "et", "baharat"]),
        new("Pilav", ["pirinç", "tane", "tereyağı", "bulgur", "tencere"]),
        new("Çorba", ["kaşık", "sıcak", "kase", "içmek", "mercimek"]),
        new("Salata", ["domates", "yeşillik", "limon", "sebze", "zeytinyağı"]),
        new("Turşu", ["sirke", "kavanoz", "salatalık", "tuz", "ekşi"]),
        new("Reyhan", ["mor", "yaprak", "şerbet", "fesleğen", "kokulu"]),
        new("Kekik", ["baharat", "bitki", "et", "koku", "dağ"]),
        new("Papatya", ["çiçek", "beyaz", "yaprak", "fal", "sarı"]),
        new("Gül", ["çiçek", "diken", "kırmızı", "koku", "buket"]),
        new("Lale", ["çiçek", "Hollanda", "soğan", "bahar", "İstanbul"]),
        new("Menekşe", ["çiçek", "mor", "saksı", "yaprak", "bitki"]),
        new("Orkide", ["çiçek", "saksı", "zarif", "mor", "bitki"]),
        new("Ayçiçeği", ["sarı", "çekirdek", "güneş", "tarla", "yağ"]),
        new("Çam ağacı", ["iğne", "kozalak", "orman", "yeşil", "yılbaşı"]),
        new("Meşe", ["ağaç", "palamut", "orman", "yaprak", "odun"]),
        new("Söğüt", ["ağaç", "dal", "salkım", "dere", "yaprak"]),
        new("Palmiye", ["ağaç", "tropikal", "sahil", "yaprak", "hindistan cevizi"]),
        new("Çimen", ["yeşil", "bahçe", "biçmek", "ot", "çim"]),
        new("Yaprak", ["ağaç", "yeşil", "sonbahar", "dal", "dökülmek"]),
        new("Kozalak", ["çam", "ağaç", "orman", "tohum", "kahverengi"]),
        new("Tohum", ["ekmek", "toprak", "bitki", "filiz", "büyümek"]),
        new("Fidan", ["ağaç", "dikmek", "toprak", "genç", "kök"]),
        new("Bambu", ["panda", "bitki", "Asya", "yeşil", "kamış"]),
        new("Panda", ["ayı", "bambu", "siyah", "beyaz", "Çin"]),
        new("Koala", ["Avustralya", "okaliptüs", "ağaç", "keseli", "uyumak"]),
        new("Kanguru", ["Avustralya", "zıplamak", "keseli", "yavru", "kuyruk"]),
        new("Deve", ["çöl", "hörgüç", "kum", "hayvan", "kervan"]),
        new("At", ["yelesi", "binmek", "nal", "koşmak", "dörtnal"]),
        new("Eşek", ["anırmak", "kulak", "yük", "inatçı", "binek"]),
        new("İnek", ["süt", "çiftlik", "mölemek", "boynuz", "buzağı"]),
        new("Koyun", ["yün", "sürü", "çoban", "kuzu", "melemek"]),
        new("Keçi", ["boynuz", "süt", "dağ", "sakal", "oğlak"]),
        new("Tavuk", ["yumurta", "kümes", "kanat", "horoz", "gıdaklamak"]),
        new("Horoz", ["ötmek", "sabah", "ibik", "tavuk", "kümes"]),
        new("Ördek", ["göl", "vaklamak", "gaga", "kuş", "yüzmek"]),
        new("Kaz", ["kanat", "gaga", "kümes", "beyaz", "tüy"]),
        new("Serçe", ["küçük", "kuş", "uçmak", "ötmek", "dal"]),
        new("Leylek", ["uzun", "göç", "yuva", "gaga", "bacak"]),
        new("Karga", ["siyah", "kuş", "ötmek", "gaga", "kanat"]),
        new("Martı", ["deniz", "simit", "kuş", "beyaz", "uçmak"]),
        new("Devekuşu", ["büyük", "kuş", "uçamamak", "yumurta", "hızlı"]),
        new("Köpek", ["havlamak", "sadık", "tasma", "kuyruk", "kemik"]),
        new("Kedi", ["miyavlamak", "pati", "bıyık", "fare", "evcil"]),
        new("Arı", ["bal", "kovan", "sokmak", "çiçek", "vızıldamak"]),
        new("Karınca", ["yuva", "çalışkan", "küçük", "koloni", "böcek"]),
        new("Uğur böceği", ["kırmızı", "benek", "siyah", "kanat", "şans"]),
        new("Çekirge", ["zıplamak", "yeşil", "böcek", "tarla", "bacak"]),
        new("Sivrisinek", ["ısırmak", "kaşıntı", "kan", "yaz", "böcek"]),
        new("Örümcek", ["ağ", "sekiz", "bacak", "böcek", "örmek"]),
        new("Akrep", ["kuyruk", "sokmak", "zehir", "kıskaç", "çöl"]),
        new("Yılan", ["sürünmek", "zehir", "uzun", "tıslamak", "sürüngen"]),
        new("Kurbağa", ["zıplamak", "göl", "vıraklamak", "yeşil", "iribaş"]),
        new("Timsah", ["nehir", "diş", "sürüngen", "çene", "yeşil"]),
        new("Kertenkele", ["sürüngen", "kuyruk", "duvar", "yeşil", "güneş"]),
        new("Yengeç", ["deniz", "kıskaç", "yan", "kabuk", "yürümek"]),
        new("Deniz yıldızı", ["beş", "kol", "deniz", "kum", "canlı"]),
        new("Denizanası", ["deniz", "şeffaf", "dokunaç", "yakmak", "jel"]),
        new("Köpekbalığı", ["deniz", "yırtıcı", "yüzgeç", "diş", "av"]),
        new("Somon", ["balık", "pembe", "deniz", "nehir", "ızgara"]),
        new("Hamsi", ["Karadeniz", "balık", "küçük", "tava", "kılçık"]),
        new("Midye", ["kabuk", "deniz", "dolma", "limon", "kum"]),
        new("Akvaryum", ["balık", "cam", "su", "yem", "fanus"]),
        new("Veteriner", ["hayvan", "doktor", "klinik", "tedavi", "kedi"]),
        new("Postacı", ["mektup", "dağıtmak", "posta", "adres", "zarf"]),
        new("Çiftçi", ["tarla", "ürün", "toprak", "traktör", "hasat"]),
        new("Çoban", ["sürü", "koyun", "dağ", "köpek", "otlatmak"]),
        new("Bahçıvan", ["bahçe", "çiçek", "sulamak", "bitki", "çim"]),
        new("Garson", ["restoran", "sipariş", "masa", "servis", "müşteri"]),
        new("Pastacı", ["pasta", "tatlı", "krema", "fırın", "usta"]),
        new("Şoför", ["araba", "direksiyon", "sürmek", "yolcu", "ehliyet"]),
        new("Pilot", ["uçak", "uçmak", "kokpit", "kaptan", "hava"]),
        new("Kaptan", ["gemi", "deniz", "yönetmek", "mürettebat", "dümen"]),
        new("Makinist", ["tren", "ray", "vagon", "sürmek", "istasyon"]),
        new("Dişçi", ["diş", "muayene", "dolgu", "ağız", "klinik"]),
        new("Eczacı", ["ilaç", "eczane", "reçete", "hasta", "nöbet"]),
        new("Fotoğrafçı", ["kamera", "çekmek", "poz", "albüm", "objektif"]),
        new("Oyuncu", ["rol", "sahne", "film", "tiyatro", "performans"]),
        new("Yönetmen", ["film", "kamera", "sahne", "sinema", "çekim"]),
        new("Şair", ["şiir", "dize", "yazmak", "edebiyat", "kafiye"]),
        new("Müzisyen", ["enstrüman", "nota", "müzik", "çalmak", "konser"]),
        new("Dansçı", ["dans", "sahne", "ritim", "müzik", "hareket"]),
        new("Çığ", ["kar", "dağ", "yamaç", "kaymak", "afet"]),
        new("Tamirci", ["bozuk", "onarım", "alet", "usta", "araba"]),
        new("Elektrikçi", ["kablo", "priz", "akım", "sigorta", "usta"]),
        new("Tesisatçı", ["su", "boru", "musluk", "tamir", "usta"]),
        new("Maden", ["yer altı", "kazmak", "cevher", "işçi", "ocak"]),
        new("İnşaat", ["bina", "işçi", "şantiye", "beton", "yapmak"]),
        new("Köprü", ["nehir", "geçmek", "iki yaka", "yol", "boğaz"]),
        new("Tünel", ["yer altı", "geçit", "karanlık", "yol", "dağ"]),
        new("Kavşak", ["yol", "trafik", "dönmek", "ışık", "kesişmek"]),
        new("Trafik lambası", ["kırmızı", "sarı", "yeşil", "yol", "durmak"]),
        new("Yaya geçidi", ["çizgi", "karşı", "yol", "yürümek", "araç"]),
        new("Kaldırım", ["yaya", "yol", "yürümek", "kenar", "taş"]),
        new("Otopark", ["araba", "park", "araç", "yer", "ücret"]),
        new("Benzin istasyonu", ["yakıt", "araba", "pompa", "depo", "litre"]),
        new("Havalimanı", ["uçak", "yolcu", "pasaport", "terminal", "uçuş"]),
        new("Liman", ["gemi", "deniz", "yanaşmak", "yük", "iskele"]),
        new("İskele", ["vapur", "deniz", "yanaşmak", "kıyı", "yolcu"]),
        new("Pasaport", ["yurt dışı", "kimlik", "sınır", "vize", "seyahat"]),
        new("Bilet", ["yolcu", "ücret", "giriş", "koltuk", "etkinlik"]),
        new("Bavul", ["seyahat", "eşya", "valiz", "tekerlek", "tatil"]),
        new("Piknik", ["mangal", "doğa", "sepet", "açık hava", "örtü"]),
        new("Mangal", ["kömür", "ateş", "ızgara", "et", "piknik"]),
        new("Çadır", ["kamp", "kurmak", "bez", "uyumak", "doğa"]),
        new("Uyku tulumu", ["kamp", "uyumak", "fermuar", "çadır", "sıcak"]),
        new("Valiz", ["bavul", "seyahat", "giysi", "havaalanı", "toplamak"]),
        new("Hortum", ["rüzgâr", "dönmek", "fırtına", "huni", "afet"]),
        new("Vida", ["döndürmek", "tornavida", "metal", "somun", "diş"]),
        new("Çekiç", ["çivi", "vurmak", "alet", "sap", "tamir"]),
        new("Çivi", ["çekiç", "çakmak", "metal", "duvar", "sivri"]),
        new("Tornavida", ["vida", "çevirmek", "alet", "yıldız", "sap"]),
        new("Testere", ["kesmek", "diş", "tahta", "marangoz", "alet"]),
        new("Matkap", ["delmek", "uç", "duvar", "alet", "elektrik"]),
        new("Boya fırçası", ["boya", "duvar", "kıl", "sürmek", "sap"]),
        new("Kova", ["su", "sap", "taşımak", "plastik", "temizlik"]),
        new("Musluk", ["su", "lavabo", "açmak", "akmak", "vana"]),
        new("Lavabo", ["el", "yıkamak", "musluk", "banyo", "gider"]),
        new("Sabun", ["köpük", "temizlik", "el", "yıkamak", "koku"]),
        new("Şampuan", ["saç", "yıkamak", "köpük", "banyo", "şişe"]),
        new("Diş macunu", ["fırça", "ağız", "temizlik", "tüp", "nane"]),
        new("Tarak", ["saç", "diş", "taramak", "kuaför", "düzeltmek"]),
        new("Ütü", ["kırışık", "giysi", "sıcak", "buhar", "düzleştirmek"]),
        new("Askı", ["elbise", "dolap", "asmak", "omuz", "kanca"]),
        new("Dolap", ["kapak", "raf", "eşya", "giysi", "saklamak"]),
        new("Çekmece", ["açmak", "masa", "kulp", "eşya", "dolap"]),
        new("Yatak", ["uyku", "yorgan", "yastık", "oda", "çarşaf"]),
        new("Battaniye", ["örtü", "sıcak", "kış", "yumuşak", "yatak"]),
        new("Çarşaf", ["yatak", "örtmek", "kumaş", "nevresim", "lastik"]),
        new("Masa", ["sandalye", "yemek", "ayak", "üzerine", "mobilya"]),
        new("Sandalye", ["oturmak", "masa", "sırtlık", "ayak", "mobilya"]),
        new("Heyelan", ["toprak", "kaymak", "yamaç", "yağmur", "afet"]),
        new("Ampul", ["ışık", "elektrik", "lamba", "yanmak", "duy"]),
        new("Priz", ["elektrik", "fiş", "duvar", "akım", "şarj"]),
        new("Fiş", ["priz", "elektrik", "kablo", "takmak", "uç"]),
        new("Kapı zili", ["basmak", "ses", "misafir", "çalmak", "giriş"]),
        new("Takvim", ["gün", "ay", "yıl", "tarih", "yaprak"]),
        new("Deprem", ["yer", "sarsıntı", "fay", "bina", "afet"]),
        new("Bulmaca", ["soru", "kare", "kelime", "çözmek", "gazete"]),
        new("Yapboz", ["parça", "birleştirmek", "resim", "oyun", "tamamlamak"]),
        new("Uçurtma", ["rüzgâr", "ip", "gökyüzü", "uçurmak", "çocuk"]),
        new("Salıncak", ["park", "ileri", "geri", "sallanmak", "zincir"]),
        new("Kaydırak", ["park", "çocuk", "merdiven", "aşağı", "kaymak"]),
        new("Tahterevalli", ["park", "iki", "aşağı", "yukarı", "denge"]),
        new("Saklambaç", ["ebe", "saklanmak", "bulmak", "sobe", "oyun"]),
        new("Mendil kapmaca", ["koşmak", "iki takım", "kapmak", "çocuk", "oyun"]),
        new("Seksek", ["tek ayak", "zıplamak", "çizgi", "taş", "oyun"]),
        new("İp atlama", ["zıplamak", "çevirmek", "çocuk", "oyun", "ritim"]),
        new("Kukla", ["el", "oynatmak", "sahne", "ip", "gösteri"]),
        new("Maske", ["yüz", "takmak", "gizlemek", "kostüm", "burun"]),
        new("Kostüm", ["kıyafet", "rol", "giymek", "parti", "tiyatro"]),
        new("Palyaço", ["sirk", "komik", "burun", "makyaj", "güldürmek"]),
        new("Sihirbaz", ["numara", "şapka", "gösteri", "tavşan", "illüzyon"]),
        new("Hazine", ["altın", "sandık", "korsan", "saklamak", "harita"]),
        new("Taç", ["kral", "baş", "prenses", "altın", "takmak"]),
        new("Yüzük", ["parmak", "takı", "altın", "evlilik", "alyans"]),
        new("Kolye", ["boyun", "takı", "zincir", "altın", "takmak"]),
        new("Bilezik", ["kol", "altın", "takı", "bilek", "düğün"]),
        new("Küpe", ["kulak", "takı", "delik", "altın", "çift"]),
        new("Ceket", ["giymek", "gömlek", "düğme", "takım elbise", "kol"]),
        new("Kravat", ["boyun", "gömlek", "bağlamak", "takım elbise", "düğüm"]),
        new("Eldiven", ["el", "parmak", "soğuk", "çift", "giymek"]),
        new("Atkı", ["boyun", "soğuk", "örgü", "kış", "sarmak"]),
        new("Çorap", ["ayak", "ayakkabı", "giymek", "çift", "topuk"]),
        new("Hırka", ["örgü", "düğme", "giymek", "kazak", "kol"]),
        new("Kazak", ["yün", "kış", "giymek", "örgü", "sıcak"]),
        new("Gömlek", ["yaka", "düğme", "kol", "ütü", "giymek"]),
        new("Pantolon", ["bacak", "giymek", "paça", "kemer", "cep"]),
        new("Etek", ["giymek", "bel", "elbise", "pilili", "kumaş"]),
        new("Elbise", ["giymek", "kıyafet", "etek", "düğün", "kumaş"]),
        new("Pijama", ["uyku", "gece", "giymek", "yatak", "rahat"]),
        new("Terlik", ["ayak", "ev", "giymek", "ayakkabı", "çift"]),
        new("Bot", ["ayakkabı", "kış", "giymek", "bağcık", "kar"]),
        new("Sandalet", ["yaz", "ayak", "açık", "giymek", "plaj"]),
        new("Çizme", ["yağmur", "ayak", "uzun", "giymek", "bot"]),
        new("Kemer", ["bel", "pantolon", "toka", "deri", "takmak"]),
        new("Şal", ["omuz", "örtü", "kumaş", "sarmak", "giymek"]),
        new("Bere", ["kış", "baş", "örgü", "yün", "şapka"]),
        new("Yağmurluk", ["yağmur", "ıslanmak", "giymek", "kapüşon", "su"]),
        new("Düğme", ["gömlek", "ilik", "dikmek", "açmak", "kapatmak"]),
        new("Fermuar", ["diş", "açmak", "kapatmak", "çanta", "mont"]),
        new("İğne", ["iplik", "dikmek", "sivri", "batmak", "dikiş"]),
        new("İplik", ["iğne", "dikiş", "makara", "kumaş", "örgü"]),
        new("Kumaş", ["elbise", "dokumak", "terzi", "kesmek", "tekstil"]),
        new("Pamuk", ["beyaz", "yumuşak", "tarla", "iplik", "bitki"]),
        new("Yün", ["koyun", "iplik", "örgü", "kazak", "sıcak"]),
        new("İpek", ["böcek", "kumaş", "yumuşak", "parlak", "koza"]),
        new("Deri", ["cilt", "çanta", "ayakkabı", "kemer", "hayvan"]),
        new("Yangın merdiveni", ["acil", "kaçış", "bina", "basamak", "tahliye"]),
        new("Bardak", ["içmek", "su", "cam", "çay", "kulp"]),
        new("Fincan", ["kahve", "kulplu", "porselen", "içmek", "tabak"]),
        new("Sürahi", ["su", "dökmek", "cam", "kulp", "içecek"]),
        new("Şişe", ["kapak", "içecek", "cam", "plastik", "açmak"]),
        new("Kavanoz", ["cam", "kapak", "reçel", "saklamak", "turşu"]),
        new("Tepsi", ["taşımak", "servis", "çay", "metal", "mutfak"]),
        new("Kase", ["çorba", "derin", "yoğurt", "tabak", "kap"]),
        new("Tava", ["kızartmak", "sap", "mutfak", "yumurta", "ocak"]),
        new("Kepçe", ["çorba", "sap", "servis", "tencere", "dökmek"]),
        new("Süzgeç", ["su", "delik", "makarna", "mutfak", "süzmek"]),
        new("Rende", ["peynir", "sebze", "metal", "mutfak", "parçalamak"]),
        new("Oklava", ["hamur", "açmak", "uzun", "tahta", "merdane"]),
        new("Merdane", ["hamur", "açmak", "silindir", "mutfak", "oklava"]),
        new("Bıçak", ["kesmek", "keskin", "mutfak", "sap", "doğramak"]),
        new("Önlük", ["mutfak", "doktor", "giymek", "leke", "korumak"]),
        new("Peçete", ["ağız", "silmek", "masa", "kağıt", "yemek"]),
        new("Masa örtüsü", ["yemek", "kumaş", "sermek", "sofra", "örtmek"]),
        new("Bulaşık makinesi", ["tabak", "yıkamak", "mutfak", "deterjan", "bardak"]),
        new("Dondurucu", ["buz", "yiyecek", "soğuk", "saklamak", "buzdolabı"]),
        new("Ekmek kızartma makinesi", ["dilim", "kahvaltı", "kızarmak", "elektrik", "ısıtmak"]),
        new("Su ısıtıcısı", ["kaynatmak", "elektrik", "çay", "mutfak", "su"]),
        new("Blender", ["karıştırmak", "mutfak", "püre", "elektrik", "bıçak"]),
        new("Meyve sıkacağı", ["portakal", "içecek", "meyve", "sıkmak", "mutfak"]),
        new("Düdüklü tencere", ["basınç", "yemek", "buhar", "kapak", "pişirmek"]),
        new("Termos", ["sıcak", "içecek", "kapak", "soğuk", "saklamak"]),
        new("Vazo", ["çiçek", "su", "cam", "masa", "dekor"]),
        new("Avize", ["tavan", "ışık", "lamba", "salon", "sarkmak"]),
        new("Abajur", ["lamba", "başlık", "ışık", "komodin", "yatak"]),
        new("Komodin", ["yatak", "çekmece", "başucu", "mobilya", "lamba"]),
        new("Kanepe", ["salon", "oturmak", "koltuk", "mobilya", "uzanmak"]),
        new("Kitaplık", ["raf", "kitap", "mobilya", "dizmek", "oda"]),
        new("Balkon", ["ev", "dışarı", "korkuluk", "oturmak", "manzara"]),
        new("Çatı", ["ev", "kiremit", "üst", "yağmur", "bina"]),
        new("Bodrum", ["alt", "kat", "bina", "depo", "yer"]),
        new("Baca", ["duman", "çatı", "soba", "tütmek", "ev"]),
        new("Şömine", ["ateş", "odun", "ısınmak", "ev", "baca"]),
        new("Soba", ["odun", "kömür", "ısınmak", "baca", "kış"]),
        new("Kalorifer", ["petek", "ısınmak", "kış", "kombi", "sıcak"]),
        new("Vantilatör", ["serinlemek", "pervane", "elektrik", "hava", "yaz"]),
        new("Klima", ["soğutmak", "ısıtmak", "kumanda", "sıcaklık", "oda"]),
        new("Çöp kutusu", ["atık", "atmak", "poşet", "kapak", "çöp"]),
        new("Geri dönüşüm", ["atık", "kağıt", "plastik", "yeniden", "çevre"]),
        new("Elektrik süpürgesi", ["toz", "temizlik", "çekmek", "halı", "hortum"]),
        new("Paspas", ["yer", "silmek", "ıslak", "temizlik", "bez"]),
        new("Deterjan", ["çamaşır", "temizlik", "köpük", "yıkamak", "leke"]),
        new("Dikiş makinesi", ["iplik", "iğne", "kumaş", "terzi", "dikmek"]),
        new("Çalar saat", ["alarm", "uyanmak", "sabah", "zil", "zaman"]),
        new("Duvar saati", ["akrep", "yelkovan", "duvar", "zaman", "pil"]),
        new("Fanus", ["cam", "balık", "yuvarlak", "su", "kap"]),
        new("Saksı", ["çiçek", "toprak", "bitki", "sulamak", "kap"]),
        new("Sulama kabı", ["çiçek", "su", "bahçe", "dökmek", "sap"]),
        new("Tırmık", ["bahçe", "yaprak", "diş", "toplamak", "sap"]),
        new("Kürek", ["kazmak", "toprak", "sap", "kum", "bahçe"]),
        new("Hamak", ["ağaç", "sallanmak", "dinlenmek", "ip", "yatmak"]),
        new("Çit", ["bahçe", "sınır", "tahta", "çevirmek", "parmaklık"]),
        new("Fıskiye", ["su", "bahçe", "püskürtmek", "sulamak", "çim"]),
        new("Gübre", ["bitki", "toprak", "beslemek", "tarım", "büyümek"]),
        new("Sera", ["sebze", "cam", "bitki", "yetiştirmek", "sıcak"]),
        new("Traktör", ["tarla", "çiftçi", "tekerlek", "römork", "tarım"]),
        new("Hasat", ["ürün", "tarla", "toplamak", "çiftçi", "ekin"]),
        new("Başak", ["buğday", "tarla", "tane", "ekin", "sap"]),
        new("Buğday", ["un", "ekmek", "tarla", "başak", "tahıl"]),
        new("Arpa", ["tahıl", "hayvan", "tarla", "başak", "buğday"]),
        new("Pirinç", ["pilav", "beyaz", "tane", "çeltik", "haşlamak"]),
        new("Bulgur", ["pilav", "buğday", "kısır", "tane", "tahıl"]),
        new("Un", ["buğday", "beyaz", "hamur", "ekmek", "öğütmek"]),
        new("Hamur", ["un", "su", "yoğurmak", "fırın", "mayalamak"]),
        new("Maya", ["hamur", "kabarmak", "ekmek", "mayalamak", "fırın"]),
        new("Sirke", ["üzüm", "ekşi", "turşu", "salata", "şişe"]),
        new("Zeytinyağı", ["zeytin", "salata", "yemek", "sıvı", "şişe"]),
        new("Şeker", ["tatlı", "çay", "küp", "pancar", "beyaz"]),
        new("Kakao", ["çikolata", "kahverengi", "toz", "süt", "çekirdek"]),
        new("Vanilya", ["koku", "tatlı", "dondurma", "aroma", "beyaz"]),
        new("Tarçın", ["baharat", "koku", "çubuk", "toz", "sütlaç"]),
        new("Zencefil", ["baharat", "kök", "çay", "keskin", "limon"]),
        new("Zerdeçal", ["baharat", "sarı", "toz", "kök", "yemek"]),
        new("Sumak", ["baharat", "ekşi", "kırmızı", "soğan", "salata"]),
        new("Pul biber", ["baharat", "acı", "kırmızı", "yemek", "serpmek"]),
        new("Susam", ["simit", "tohum", "tahin", "küçük", "kavrulmuş"]),
        new("Cevizli sucuk", ["ip", "pekmez", "ceviz", "tatlı", "kurutmak"]),
        new("Leblebi", ["nohut", "kavrulmuş", "kuruyemiş", "sarı", "çerez"]),
        new("Kuru üzüm", ["meyve", "kurutmak", "salkım", "çerez", "tatlı"]),
        new("Kuru kayısı", ["meyve", "turuncu", "kurutmak", "Malatya", "tatlı"]),
        new("Hurmo", ["meyve", "Ramazan", "palmiye", "tatlı", "çekirdek"]),
        new("Avokado", ["yeşil", "meyve", "çekirdek", "kabuk", "tropikal"]),
        new("Kivi", ["yeşil", "meyve", "tüylü", "çekirdek", "ekşi"]),
        new("Greyfurt", ["turunçgil", "ekşi", "meyve", "pembe", "sıkmak"]),
        new("Böğürtlen", ["orman", "mor", "meyve", "reçel", "diken"]),
        new("Ahududu", ["kırmızı", "meyve", "frambuaz", "tatlı", "küçük"]),
        new("Yaban mersini", ["mavi", "meyve", "küçük", "orman", "antioksidan"]),
        new("Ayva", ["sarı", "meyve", "sert", "çekirdek", "tatlı"]),
        new("Muşmula", ["meyve", "kahverengi", "sonbahar", "çekirdek", "ağaç"]),
        new("Trabzon hurması", ["turuncu", "meyve", "cennet", "tatlı", "sonbahar"]),
        new("Şalgam", ["mor", "içecek", "Adana", "acı", "turp"]),
        new("Boza", ["kış", "içecek", "tarçın", "leblebi", "fermente"]),
        new("Sahlep", ["kış", "süt", "sıcak", "tarçın", "içecek"]),
        new("Limonata", ["limon", "ekşi", "içecek", "şeker", "yaz"]),
        new("Komposto", ["meyve", "şeker", "su", "kaynatmak", "içecek"]),
        new("Şerbet", ["şeker", "su", "tatlı", "içecek", "kaynatmak"]),
        new("Karamel", ["şeker", "eritmek", "kahverengi", "tatlı", "sos"]),
        new("Puding", ["süt", "tatlı", "kakao", "kase", "kaşık"]),
        new("Muhallebi", ["süt", "tatlı", "nişasta", "kase", "pişirmek"]),
        new("Güllaç", ["Ramazan", "süt", "tatlı", "yaprak", "nar"]),
        new("Revani", ["irmik", "şerbet", "tatlı", "kek", "dilim"]),
        new("Kadayıf", ["tel", "şerbet", "tatlı", "fıstık", "ceviz"]),
        new("Tulumba", ["şerbet", "tatlı", "kızartmak", "hamur", "çıtır"]),
        new("Lokma", ["şerbet", "hamur", "kızartmak", "tatlı", "yuvarlak"]),
        new("Kurabiye", ["fırın", "tatlı", "hamur", "çay", "pişirmek"]),
        new("Bisküvi", ["paket", "çay", "tatlı", "kıtır", "un"]),
        new("Kek", ["fırın", "dilim", "yumurta", "hamur", "tatlı"]),
        new("Pasta", ["doğum günü", "mum", "krema", "dilim", "tatlı"]),
        new("Poğaça", ["kahvaltı", "hamur", "peynir", "fırın", "çay"]),
        new("Gözleme", ["yufka", "sac", "peynir", "hamur", "pişirmek"]),
        new("Pide", ["fırın", "hamur", "kıymalı", "Ramazan", "peynir"]),
        new("Kumpir", ["patates", "fırın", "tereyağı", "kaşar", "garnitür"]),
        new("Dolma", ["biber", "pirinç", "iç", "doldurmak", "yemek"]),
        new("Sarma", ["yaprak", "pirinç", "sarmak", "zeytinyağlı", "lahana"]),
        new("Menemen", ["yumurta", "domates", "biber", "kahvaltı", "tava"]),
        new("Omlet", ["yumurta", "tava", "kahvaltı", "peynir", "pişirmek"]),
        new("Sucuk", ["kahvaltı", "baharat", "et", "yumurta", "dilim"]),
        new("Pastırma", ["et", "çemen", "Kayseri", "dilim", "kahvaltı"]),
        new("Kebap", ["et", "şiş", "ızgara", "Adana", "dürüm"]),
        new("Kokoreç", ["sakatat", "ekmek", "baharat", "şiş", "ızgara"]),
        new("Çiğ köfte", ["bulgur", "baharat", "marul", "yoğurmak", "acı"]),
        new("Kısır", ["bulgur", "salça", "maydanoz", "salata", "limon"]),
        new("Cacık", ["yoğurt", "salatalık", "sarımsak", "nane", "soğuk"]),
        new("Humus", ["nohut", "tahin", "meze", "limon", "ezme"]),
        new("İmam bayıldı", ["patlıcan", "soğan", "zeytinyağı", "fırın", "dolma"]),
        new("Musakka", ["patlıcan", "kıyma", "fırın", "yemek", "domates"]),
        new("Güveç", ["toprak", "kap", "fırın", "yemek", "pişirmek"]),
        new("Mücver", ["kabak", "kızartma", "yumurta", "dereotu", "tava"]),
        new("Tost", ["ekmek", "kaşar", "sucuk", "makine", "sıcak"]),
        new("Sandviç", ["ekmek", "peynir", "iç", "ara öğün", "marul"]),
        new("Hamburger", ["ekmek", "köfte", "fast food", "patates", "sos"]),
        new("Patlamış mısır", ["sinema", "tane", "ısı", "beyaz", "atıştırmalık"]),
        new("Profiterol", ["çikolata", "krema", "hamur", "top", "tatlı"]),
        new("Karanfil", ["baharat", "koku", "ağız", "kurutulmuş", "diş"]),
        new("Defne yaprağı", ["yemek", "aroma", "ağaç", "kurutulmuş", "baharat"]),
        new("Lavanta", ["mor", "koku", "çiçek", "yağ", "torba"]),
        new("Fesleğen", ["yeşil", "bitki", "koku", "saksı", "sos"]),
        new("Biberiye", ["bitki", "baharat", "koku", "dal", "yemek"]),
        new("Gelincik", ["kırmızı", "çiçek", "tarla", "ince", "yaprak"]),
        new("Karanfil çiçeği", ["çiçek", "buket", "koku", "kırmızı", "sap"]),
        new("Sümbül", ["çiçek", "mor", "bahar", "koku", "soğan"]),
        new("Zambak", ["çiçek", "beyaz", "koku", "buket", "yaprak"]),
        new("Nilüfer", ["su", "göl", "çiçek", "yaprak", "yüzmek"]),
        new("Yonca", ["yaprak", "dört", "şans", "yeşil", "tarla"]),
        new("Isırgan otu", ["bitki", "yakmak", "yaprak", "eldiven", "yeşil"]),
        new("Eğrelti otu", ["orman", "yeşil", "yaprak", "bitki", "nem"]),
        new("Yosun", ["yeşil", "nem", "taş", "deniz", "bitki"]),
        new("Kavak", ["ağaç", "uzun", "yaprak", "beyaz", "dal"]),
        new("Çınar", ["ağaç", "büyük", "yaprak", "gölge", "yaşlı"]),
        new("Servi", ["ağaç", "uzun", "ince", "mezarlık", "yeşil"]),
        new("Ihlamur", ["çay", "kış", "ağaç", "çiçek", "sıcak"]),
        new("Kızılçam", ["orman", "iğne", "kozalak", "ağaç", "Akdeniz"]),
        new("Diken", ["batmak", "gül", "sivri", "bitki", "el"]),
        new("Kök", ["toprak", "bitki", "su", "ağaç", "alt"]),
        new("Dal", ["ağaç", "yaprak", "kırmak", "kuş", "gövde"]),
        new("Tomurcuk", ["çiçek", "açmak", "dal", "bahar", "küçük"]),
        new("Polen", ["çiçek", "arı", "alerji", "sarı", "toz"]),
        new("Nektar", ["çiçek", "arı", "tatlı", "bal", "öz"]),
        new("Tırtıl", ["kelebek", "yaprak", "koza", "sürünmek", "dönüşmek"]),
        new("İpek böceği", ["koza", "dut", "kumaş", "larva", "iplik"]),
        new("Ateş böceği", ["ışık", "gece", "parlamak", "böcek", "karanlık"]),
        new("Hamam böceği", ["mutfak", "haşere", "kahverengi", "gece", "anten"]),
        new("Pire", ["küçük", "zıplamak", "hayvan", "kaşıntı", "parazit"]),
        new("Kene", ["parazit", "kan", "ısırmak", "hayvan", "çimen"]),
        new("Salyangoz", ["kabuk", "yavaş", "yağmur", "sürünmek", "iz"]),
        new("Solucan", ["toprak", "uzun", "sürünmek", "yağmur", "olta"]),
        new("Denizatı", ["deniz", "balık", "küçük", "kuyruk", "yüzmek"]),
        new("Istakoz", ["deniz", "kıskaç", "kabuk", "kırmızı", "yemek"]),
        new("Karides", ["deniz", "küçük", "kabuk", "pembe", "tava"]),
        new("Mürekkep balığı", ["deniz", "siyah", "püskürtmek", "dokunaç", "yüzmek"]),
        new("Fok", ["deniz", "yüzgeç", "buz", "memeli", "bıyık"]),
        new("Mors", ["diş", "buz", "deniz", "bıyık", "kuzey"]),
        new("Su aygırı", ["nehir", "büyük", "Afrika", "ağız", "memeli"]),
        new("Gergedan", ["boynuz", "büyük", "Afrika", "deri", "memeli"]),
        new("Ceylan", ["hızlı", "boynuz", "otlak", "zarif", "av"]),
        new("Geyik", ["boynuz", "orman", "memeli", "yılbaşı", "otçul"]),
        new("Sırtlan", ["Afrika", "gülmek", "leş", "yırtıcı", "benek"]),
        new("Çakal", ["yırtıcı", "sürü", "köpek", "uluma", "av"]),
        new("Sansar", ["orman", "küçük", "kuyruk", "yırtıcı", "kürk"]),
        new("Kunduz", ["baraj", "nehir", "diş", "ağaç", "kemirgen"]),
        new("Köstebek", ["toprak", "tünel", "yer altı", "kazmak", "göz"]),
        new("Su samuru", ["nehir", "yüzmek", "kürk", "memeli", "oynamak"]),
        new("Yaban domuzu", ["orman", "diş", "çamur", "yabani", "memeli"]),
        new("Kutup tilkisi", ["beyaz", "soğuk", "kürk", "kar", "Arktik"]),
        new("Kar leoparı", ["dağ", "benek", "kedi", "yırtıcı", "Asya"]),
        new("Leopar", ["benek", "yırtıcı", "kedi", "Afrika", "ağaç"]),
        new("Çita", ["hızlı", "benek", "koşmak", "yırtıcı", "Afrika"]),
        new("Puma", ["kedi", "dağ", "yırtıcı", "Amerika", "av"]),
        new("Vaşak", ["kulak", "püskül", "yabani", "kedi", "orman"]),
        new("Bukalemun", ["renk", "değiştirmek", "sürüngen", "dil", "ağaç"]),
        new("İguana", ["sürüngen", "yeşil", "kertenkele", "tropikal", "kuyruk"]),
        new("Semender", ["nemli", "kurbağa", "kuyruk", "su", "amfibi"]),
        new("Pelikan", ["kuş", "büyük", "gaga", "balık", "kese"]),
        new("Kırlangıç", ["kuş", "göç", "yuva", "bahar", "kanat"]),
        new("Ağaçkakan", ["ağaç", "gaga", "vurmak", "kuş", "gövde"]),
        new("Kanarya", ["sarı", "kuş", "kafes", "ötmek", "küçük"]),
        new("Bıldırcın", ["kuş", "yumurta", "küçük", "benek", "tarla"]),
        new("Sülün", ["kuş", "renkli", "kuyruk", "orman", "av"]),
        new("Hindi", ["kuş", "yılbaşı", "kümes", "gaga", "et"]),
        new("Kumru", ["kuş", "güvercin", "ötmek", "çift", "dal"]),
        new("Arı kuşu", ["renkli", "kuş", "böcek", "gaga", "uçmak"]),
        new("Orangutan", ["maymun", "kızıl", "ağaç", "Borneo", "kol"]),
        new("Goril", ["maymun", "orman", "Afrika", "göğüs", "güçlü"]),
        new("Şempanze", ["maymun", "zeka", "orman", "primat", "Afrika"]),
        new("Lama", ["And Dağları", "yün", "Güney Amerika", "tükürmek", "hayvan"]),
        new("Alpaka", ["yün", "Güney Amerika", "lama", "tüylü", "hayvan"]),
        new("Peluş", ["oyuncak", "yumuşak", "ayı", "tüylü", "çocuk"]),
        new("Oyuncak bebek", ["çocuk", "oynamak", "saç", "plastik", "giysi"]),
        new("Trambolin", ["zıplamak", "esnek", "yay", "spor", "ağ"]),
        new("Kaykay", ["tekerlek", "tahta", "kaymak", "denge", "kask"]),
        new("Paten", ["tekerlek", "ayak", "kaymak", "denge", "giymek"]),
        new("Paraşüt", ["uçak", "atlamak", "gökyüzü", "ip", "iniş"]),
        new("Akordeon", ["müzik", "körük", "tuş", "enstrüman", "çalmak"]),
        new("Amfi", ["ses", "hoparlör", "güçlendirmek", "gitar", "elektrik"]),
        new("Anahtarlık", ["anahtar", "halka", "taşımak", "süs", "cep"]),
        new("Aranjman", ["çiçek", "düzenleme", "buket", "vazo", "süslemek"]),
        new("Arıza", ["bozulmak", "tamir", "çalışmamak", "teknik", "sorun"]),
        new("Arıtma", ["su", "filtre", "temizlemek", "içmek", "cihaz"]),
        new("Arşiv", ["belge", "saklamak", "dosya", "geçmiş", "kayıt"]),
        new("Askılık", ["mont", "giysi", "asmak", "dolap", "portmanto"]),
        new("Atölye", ["çalışmak", "usta", "üretim", "alet", "sanat"]),
        new("Ayraç", ["kitap", "sayfa", "okumak", "işaret", "bırakmak"]),
        new("Ayakkabı bağı", ["düğüm", "bağlamak", "spor", "çözmek", "delik"]),
        new("Bagaj", ["araba", "eşya", "valiz", "arka", "yolculuk"]),
        new("Balerin", ["dans", "bale", "sahne", "tütü", "parmak ucu"]),
        new("Bando", ["müzik", "yürüyüş", "orkestra", "tören", "çalgı"]),
        new("Bankamatik", ["para", "kart", "banka", "çekmek", "şifre"]),
        new("Baraj", ["su", "göl", "elektrik", "nehir", "set"]),
        new("Barometre", ["basınç", "hava", "ölçmek", "meteoroloji", "alet"]),
        new("Başkent", ["ülke", "yönetim", "Ankara", "şehir", "devlet"]),
        new("Baston", ["yürümek", "destek", "yaşlı", "sap", "dayanmak"]),
        new("Bataklık", ["çamur", "sazlık", "su", "zemin", "sivrisinek"]),
        new("Bateri", ["davul", "zil", "baget", "ritim", "müzik"]),
        new("Bebek arabası", ["çocuk", "tekerlek", "itmek", "gezmek", "puset"]),
        new("Beşik", ["bebek", "uyumak", "sallamak", "yatak", "ninni"]),
        new("Bilmece", ["soru", "cevap", "tahmin", "bulmak", "ipuçları"]),
        new("Bornoz", ["banyo", "havlu", "duş", "giymek", "ıslak"]),
        new("Bostan", ["sebze", "bahçe", "yetiştirmek", "tarla", "ürün"]),
        new("Bölme", ["paylaşmak", "matematik", "işlem", "sayı", "bölü"]),
        new("Branş", ["uzmanlık", "alan", "spor", "öğretmen", "dal"]),
        new("Bumerang", ["atmak", "geri", "Avustralya", "dönmek", "tahta"]),
        new("Buzdolabı poşeti", ["yiyecek", "saklamak", "mutfak", "dondurucu", "paket"]),
        new("Bülten", ["haber", "duyuru", "yayın", "bilgi", "güncel"]),
        new("Cadde", ["sokak", "yol", "şehir", "trafik", "geniş"]),
        new("Cımbız", ["kaş", "tüy", "çekmek", "metal", "küçük"]),
        new("Cips", ["patates", "paket", "tuz", "kıtır", "atıştırmalık"]),
        new("Çakıl", ["taş", "küçük", "sahil", "kum", "yuvarlak"]),
        new("Çan", ["çalmak", "ses", "metal", "kilise", "tokmak"]),
        new("Çapa", ["gemi", "deniz", "demir", "sabitlemek", "zincir"]),
        new("Çaydanlık", ["demlik", "su", "ocak", "kaynamak", "içmek"]),
        new("Çelenk", ["çiçek", "kapı", "halka", "tören", "süs"]),
        new("Çentik", ["işaret", "oyuk", "kenar", "kesmek", "küçük"]),
        new("Çiftlik", ["hayvan", "tarla", "inek", "üretim", "köy"]),
        new("Çömlek", ["toprak", "kap", "çark", "kil", "fırın"]),
        new("Daktilo", ["tuş", "yazı", "kâğıt", "harf", "eski"]),
        new("Dalgıç", ["su", "deniz", "tüp", "yüzmek", "dalmak"]),
        new("Damga", ["mühür", "basmak", "mürekkep", "belge", "resmî"]),
        new("Defne", ["yaprak", "ağaç", "baharat", "çelenk", "kokulu"]),
        new("Değirmen", ["un", "buğday", "öğütmek", "yel", "kanat"]),
        new("Demirbaş", ["eşya", "kurum", "kayıt", "envanter", "kalıcı"]),
        new("Denizaltı", ["su", "gemi", "derin", "periskop", "dalmak"]),
        new("Derslik", ["sınıf", "öğrenci", "okul", "öğretmen", "sıra"]),
        new("Dijital", ["sayısal", "ekran", "teknoloji", "veri", "elektronik"]),
        new("Dikiş", ["iğne", "iplik", "kumaş", "dikmek", "terzi"]),
        new("Diploma", ["okul", "mezun", "belge", "üniversite", "tören"]),
        new("Direksiyon", ["araba", "sürmek", "çevirmek", "şoför", "yön"]),
        new("Dizin", ["liste", "sıralamak", "kitap", "indeks", "bulmak"]),
        new("Dolunay", ["ay", "gece", "yuvarlak", "evre", "gökyüzü"]),
        new("Dönemeç", ["viraj", "yol", "araba", "dönmek", "köşe"]),
        new("Dürbün", ["uzak", "bakmak", "mercek", "göz", "yakınlaştırmak"]),
        new("Ebru", ["su", "boya", "kâğıt", "sanat", "desen"]),
        new("Efsane", ["hikâye", "anlatı", "eski", "kuşak", "kahraman"]),
        new("Eksen", ["dönmek", "çizgi", "Dünya", "kutuplar", "geometri"]),
        new("El feneri", ["pil", "ışık", "karanlık", "tutmak", "aydınlatmak"]),
        new("Emanet", ["güven", "bırakmak", "saklamak", "geri", "eşya"]),
        new("Enkaz", ["yıkıntı", "bina", "deprem", "kalıntı", "moloz"]),
        new("Enlem", ["ekvator", "harita", "paralel", "kuzey", "güney"]),
        new("Eşarp", ["baş", "örtmek", "kumaş", "ipek", "bağlamak"]),
        new("Etiket", ["fiyat", "yapıştırmak", "ürün", "marka", "bilgi"]),
        new("Fabrika", ["üretim", "makine", "işçi", "sanayi", "bina"]),
        new("Fenerbahçe", ["İstanbul", "sarı", "lacivert", "kulüp", "futbol"]),
        new("Ferman", ["padişah", "emir", "Osmanlı", "belge", "yazı"]),
        new("Fide", ["bitki", "toprak", "ekmek", "yavru", "büyümek"]),
        new("Figüran", ["film", "oyuncu", "sahne", "arka plan", "rol"]),
        new("Filiz", ["tohum", "yeşermek", "bitki", "toprak", "büyümek"]),
        new("Firavun", ["Mısır", "piramit", "kral", "mumya", "antik"]),
        new("Fiyat", ["para", "ücret", "satmak", "etiket", "pahalı"]),
        new("Folyo", ["alüminyum", "sarmak", "mutfak", "ince", "metal"]),
        new("Formül", ["matematik", "denklem", "kimya", "hesap", "kural"]),
        new("Fosil", ["taş", "kalıntı", "dinozor", "eski", "kazı"]),
        new("Fuar", ["sergi", "stant", "tanıtım", "ziyaretçi", "etkinlik"]),
        new("Galoş", ["ayakkabı", "korumak", "plastik", "hastane", "giymek"]),
        new("Galeri", ["sanat", "resim", "sergi", "eser", "duvar"]),
        new("Garnitür", ["yemek", "yanında", "sebze", "tabak", "süs"]),
        new("Gemi dümeni", ["kaptan", "yön", "deniz", "çevirmek", "tekne"]),
        new("Gerilim", ["korku", "heyecan", "film", "endişe", "sahne"]),
        new("Gezgin", ["seyahat", "ülke", "yol", "gezi", "keşfetmek"]),
        new("Gırgır", ["halı", "temizlik", "süpürmek", "kırıntı", "fırça"]),
        new("Gişe", ["bilet", "satış", "vezne", "sinema", "sıra"]),
        new("Gölge", ["ışık", "karanlık", "güneş", "yansımak", "siluet"]),
        new("Gönüllü", ["yardım", "istek", "karşılıksız", "çalışmak", "destek"]),
        new("Gurbet", ["memleket", "uzak", "özlem", "yabancı", "ayrılık"]),
        new("Gündönümü", ["güneş", "yıl", "gün", "gece", "mevsim"]),
        new("Haberci", ["mesaj", "iletmek", "bilgi", "ulaştırmak", "duyuru"]),
        new("Halı saha", ["futbol", "top", "maç", "sentetik", "kale"]),
        new("Hamam", ["kese", "sıcak", "buhar", "yıkanmak", "göbek taşı"]),
        new("Han", ["konaklamak", "eski", "yolcu", "avlu", "tarih"]),
        new("Harman", ["ekin", "buğday", "tarla", "hasat", "saman"]),
        new("Havalandırma", ["hava", "fan", "temiz", "dolaşım", "menfez"]),
        new("Heybe", ["çuval", "omuz", "taşımak", "eşek", "çift"]),
        new("Hizalama", ["düz", "sıra", "yerleştirmek", "çizgi", "düzen"]),
        new("Höyük", ["arkeoloji", "tepe", "kazı", "tarih", "yerleşim"]),
        new("İbrik", ["su", "kap", "dökmek", "sap", "gaga"]),
        new("İğde", ["meyve", "ağaç", "çekirdek", "kahverengi", "koku"]),
        new("İhale", ["teklif", "satın alma", "kamu", "yarış", "sözleşme"]),
        new("İkram", ["sunmak", "misafir", "yiyecek", "servis", "ağırlamak"]),
        new("İletken", ["elektrik", "akım", "metal", "bakır", "yalıtkan"]),
        new("İlmek", ["örgü", "şiş", "iplik", "döngü", "kazak"]),
        new("İmza", ["ad", "atmak", "belge", "kalem", "onay"]),
        new("İnci", ["istiridye", "takı", "deniz", "beyaz", "kolye"]),
        new("İndirim", ["fiyat", "ucuz", "kampanya", "mağaza", "yüzde"]),
        new("İstiridye", ["kabuk", "deniz", "inci", "midye", "canlı"]),
        new("İzci", ["kamp", "doğa", "grup", "çadır", "düğüm"]),
        new("Jelatin", ["şeffaf", "paket", "sarmak", "korumak", "ince"]),
        new("Jest", ["hareket", "el", "mimik", "anlatmak", "beden"]),
        new("Jilet", ["tıraş", "keskin", "bıçak", "sakal", "yüz"]),
        new("Jüri", ["yarışma", "değerlendirmek", "puan", "karar", "üye"]),
        new("Kabile", ["topluluk", "insan", "gelenek", "soy", "grup"]),
        new("Kablo", ["elektrik", "tel", "bağlantı", "priz", "uzun"]),
        new("Kadife", ["kumaş", "yumuşak", "doku", "elbise", "tüylü"]),
        new("Kafile", ["grup", "yolcu", "gezi", "birlikte", "seyahat"]),
        new("Kalafat", ["tekne", "sızdırmaz", "macun", "ahşap", "tamir"]),
        new("Kaleydoskop", ["renk", "desen", "bakmak", "ayna", "dürbün"]),
        new("Kambur", ["sırt", "eğri", "duruş", "bel", "kavis"]),
        new("Kamelya", ["bahçe", "oturmak", "gölge", "çardak", "ahşap"]),
        new("Kampüs", ["üniversite", "öğrenci", "bina", "yerleşke", "fakülte"]),
        new("Kanyon", ["vadi", "derin", "kayalık", "akarsu", "doğa"]),
        new("Karahindiba", ["çiçek", "uçuşmak", "tohum", "üflemek", "sarı"]),
        new("Karavan", ["araç", "seyahat", "kamp", "tekerlek", "konaklamak"]),
        new("Karekod", ["telefon", "okutmak", "kamera", "kod", "bağlantı"]),
        new("Karikatür", ["çizim", "mizah", "abartı", "gazete", "çizer"]),
        new("Kaset", ["teyp", "müzik", "bant", "dinlemek", "eski"]),
        new("Kayıt", ["kaydetmek", "ses", "bilgi", "dosya", "saklamak"]),
        new("Kazma", ["toprak", "kazmak", "alet", "sap", "kürek"]),
        new("Keçe", ["yün", "kumaş", "şapka", "sıkıştırmak", "el işi"]),
        new("Kelepçe", ["polis", "el", "bilek", "kilit", "tutuklamak"]),
        new("Keman yayı", ["tel", "arşe", "çalmak", "enstrüman", "sürmek"]),
        new("Kepenk", ["dükkân", "kapatmak", "metal", "pencere", "indirmek"]),
        new("Kesir", ["pay", "payda", "matematik", "bölmek", "sayı"]),
        new("Kılavuz", ["rehber", "yol", "talimat", "kullanım", "yardım"]),
        new("Kızak", ["kar", "kaymak", "kış", "yokuş", "çekmek"]),
        new("Kilim", ["dokuma", "yer", "desen", "yün", "halı"]),
        new("Kireç", ["su", "beyaz", "temizlik", "çaydanlık", "birikmek"]),
        new("Kılavuz kaptan", ["gemi", "liman", "yol", "rehber", "deniz"]),
        new("Kolaj", ["kesmek", "yapıştırmak", "resim", "sanat", "parça"]),
        new("Kolonya", ["koku", "limon", "alkol", "misafir", "el"]),
        new("Konserve", ["kutu", "yiyecek", "saklamak", "teneke", "açacak"]),
        new("Korna", ["araba", "ses", "basmak", "uyarmak", "trafik"]),
        new("Korsaj", ["çiçek", "yaka", "düğün", "takmak", "süs"]),
        new("Köz", ["ateş", "kömür", "sıcak", "kül", "mangal"]),
        new("Kroki", ["çizim", "adres", "yol", "taslak", "harita"]),
        new("Kulübe", ["küçük", "ev", "orman", "ahşap", "barınak"]),
        new("Kumbara", ["para", "biriktirmek", "bozuk", "atmak", "tasarruf"]),
        new("Kurs", ["öğrenmek", "ders", "eğitim", "öğretmen", "katılmak"]),
        new("Kuşak", ["bel", "bağlamak", "nesil", "kemer", "şerit"]),
        new("Kuyruklu piyano", ["müzik", "tuş", "konser", "kapak", "enstrüman"]),
        new("Küfe", ["sepet", "sırt", "taşımak", "yük", "örgü"]),
        new("Külah", ["dondurma", "başlık", "konik", "şapka", "gofret"]),
        new("Labirent", ["yol", "çıkış", "karmaşık", "bulmak", "duvar"]),
        new("Lambader", ["lamba", "ayak", "salon", "ışık", "aydınlatma"]),
        new("Lehim", ["metal", "ısı", "birleştirmek", "elektronik", "havya"]),
        new("Lodos", ["rüzgâr", "güneybatı", "fırtına", "esmek", "hava"]),
        new("Lüle", ["saç", "kıvırcık", "bukle", "burgu", "şekil"]),
        new("Makbuz", ["ödeme", "belge", "para", "alındı", "fiş"]),
        new("Manda", ["hayvan", "süt", "boynuz", "yoğurt", "çamur"]),
        new("Manivela", ["kaldıraç", "kuvvet", "kol", "ağır", "kaldırmak"]),
        new("Mantar pano", ["not", "raptiye", "asmak", "duvar", "ilan"]),
        new("Marmelat", ["meyve", "kaynatmak", "şeker", "kavanoz", "sürmek"]),
        new("Matara", ["su", "taşımak", "kap", "içmek", "kamp"]),
        new("Matrak", ["eğlenceli", "komik", "şaka", "neşe", "gülmek"]),
        new("Mavi balina", ["deniz", "büyük", "memeli", "okyanus", "yüzmek"]),
        new("Melodi", ["müzik", "ezgi", "nota", "şarkı", "ses"]),
        new("Menteşe", ["kapı", "açılmak", "metal", "dolap", "dönmek"]),
        new("Merasim", ["tören", "kutlama", "resmî", "katılmak", "protokol"]),
        new("Mercek", ["cam", "ışık", "gözlük", "odak", "büyütmek"]),
        new("Mesafe", ["uzaklık", "yol", "metre", "iki", "ölçmek"]),
        new("Meydan", ["şehir", "alan", "kalabalık", "buluşmak", "açık"]),
        new("Mikroskop", ["küçük", "mercek", "laboratuvar", "hücre", "büyütmek"]),
        new("Mimari", ["bina", "tasarım", "yapı", "mimar", "plan"]),
        new("Minare", ["cami", "ezan", "kule", "şerefe", "yüksek"]),
        new("Minder", ["oturmak", "yumuşak", "yer", "kumaş", "dolgu"]),
        new("Mola", ["ara", "dinlenmek", "iş", "durmak", "teneffüs"]),
        new("Mozaik", ["küçük", "parça", "taş", "desen", "sanat"]),
        new("Mürekkep", ["kalem", "yazmak", "mavi", "dolma", "leke"]),
        new("Mühür", ["damga", "belge", "basmak", "resmî", "iz"]),
        new("Müzayede", ["açık artırma", "teklif", "satış", "eser", "çekiç"]),
        new("Nakış", ["iğne", "iplik", "desen", "işlemek", "kumaş"]),
        new("Nalbant", ["at", "nal", "çakmak", "toynak", "usta"]),
        new("Narenciye", ["portakal", "limon", "meyve", "turunçgil", "ekşi"]),
        new("Nefes", ["solumak", "hava", "akciğer", "almak", "vermek"]),
        new("Nöbet", ["beklemek", "sıra", "gece", "görev", "hastane"]),
        new("Numune", ["örnek", "incelemek", "küçük", "laboratuvar", "almak"]),
        new("Obruk", ["çukur", "toprak", "çökme", "yer altı", "Konya"]),
        new("Oltu taşı", ["siyah", "tespih", "Erzurum", "takı", "işlemek"]),
        new("Operatör", ["makine", "kullanmak", "görevli", "cihaz", "çalıştırmak"]),
        new("Orkestra", ["müzik", "şef", "çalgı", "konser", "topluluk"]),
        new("Oturak", ["oturmak", "yer", "tabure", "koltuk", "yükseklik"]),
        new("Özgeçmiş", ["iş", "deneyim", "eğitim", "başvuru", "CV"]),
        new("Palet", ["boya", "ressam", "renk", "karıştırmak", "tuval"]),
        new("Pandomim", ["sessiz", "hareket", "sahne", "mimik", "oyuncu"]),
        new("Panorama", ["manzara", "geniş", "görüntü", "fotoğraf", "açı"]),
        new("Paravan", ["bölme", "gizlemek", "oda", "ayırmak", "katlanır"]),
        new("Parmak izi", ["kimlik", "el", "polis", "benzersiz", "iz"]),
        new("Paten pisti", ["kaymak", "buz", "ayakkabı", "spor", "alan"]),
        new("Patika", ["dar", "yol", "orman", "yürümek", "toprak"]),
        new("Pelerin", ["omuz", "giymek", "kahraman", "kumaş", "uzun"]),
        new("Periskop", ["denizaltı", "bakmak", "ayna", "yukarı", "mercek"]),
        new("Peron", ["tren", "istasyon", "beklemek", "ray", "yolcu"]),
        new("Peştemal", ["hamam", "havlu", "sarmak", "bel", "kumaş"]),
        new("Pike", ["pamuk", "örtü", "yatak", "yaz", "ince"]),
        new("Pirinç tanesi", ["pilav", "beyaz", "tahıl", "küçük", "yemek"]),
        new("Plaket", ["ödül", "isim", "tören", "teşekkür", "vermek"]),
        new("Podyum", ["manken", "moda", "yürümek", "defile", "sahne"]),
        new("Postane", ["mektup", "kargo", "pul", "göndermek", "adres"]),
        new("Prova", ["hazırlık", "tekrar", "sahne", "denemek", "oyuncu"]),
        new("Puantiyeli", ["nokta", "desen", "kumaş", "benek", "elbise"]),
        new("Rafineri", ["petrol", "işlemek", "yakıt", "tesis", "ham"]),
        new("Rampa", ["eğim", "çıkış", "tekerlekli sandalye", "yol", "yokuş"]),
        new("Randevu", ["saat", "buluşma", "tarih", "doktor", "almak"]),
        new("Rasathane", ["gözlem", "yıldız", "teleskop", "gökyüzü", "astronomi"]),
        new("Replik", ["oyuncu", "söz", "film", "sahne", "tiyatro"]),
        new("Rezerve", ["ayırmak", "masa", "yer", "önceden", "restoran"]),
        new("Rıhtım", ["liman", "gemi", "deniz", "yanaşmak", "kıyı"]),
        new("Rota", ["yol", "harita", "güzergâh", "seyahat", "yön"]),
        new("Rulo", ["sarmak", "silindir", "kâğıt", "boya", "yuvarlak"]),
        new("Sabun köpüğü", ["su", "baloncuk", "üflemek", "renkli", "patlamak"]),
        new("Samanlık", ["ot", "depo", "hayvan", "çiftlik", "balya"]),
        new("Sandık", ["eşya", "saklamak", "kutu", "oy", "kapak"]),
        new("Sarnıç", ["su", "depo", "yer altı", "tarih", "biriktirmek"]),
        new("Satır", ["yazı", "çizgi", "metin", "alt alta", "kelime"]),
        new("Sayaç", ["ölçmek", "elektrik", "su", "tüketim", "rakam"]),
        new("Sazlık", ["göl", "kamış", "bataklık", "kuş", "su"]),
        new("Sedir", ["ağaç", "orman", "kozalak", "mobilya", "dağ"]),
        new("Semaver", ["çay", "kömür", "demlik", "su", "kaynatmak"]),
        new("Seramik", ["kil", "fırın", "çömlek", "kap", "toprak"]),
        new("Sergi", ["eser", "sanat", "gezmek", "galeri", "göstermek"]),
        new("Sığınak", ["korunmak", "barınmak", "tehlike", "gizlenmek", "yer altı"]),
        new("Simitçi", ["susam", "satmak", "tezgâh", "sokak", "halka"]),
        new("Sonde", ["tüp", "tıp", "vücut", "ince", "takmak"]),
        new("Sörf tahtası", ["dalga", "deniz", "kaymak", "denge", "spor"]),
        new("Suluk", ["su", "içmek", "kuş", "kap", "kafes"]),
        new("Şafak", ["güneş", "doğmak", "sabah", "aydınlık", "gün"]),
        new("Şantiye", ["inşaat", "bina", "işçi", "baret", "yapı"]),
        new("Şifre", ["gizli", "parola", "giriş", "rakam", "korumak"]),
        new("Şövale", ["ressam", "tuval", "boya", "ayak", "resim"]),
        new("Takas", ["değiş tokuş", "eşya", "karşılıklı", "vermek", "almak"]),
        new("Takoz", ["tekerlek", "sıkıştırmak", "durmak", "araç", "engel"]),
        new("Tartı", ["kilo", "ölçmek", "ağırlık", "baskül", "terazi"]),
        new("Taslak", ["ilk", "çalışma", "çizim", "plan", "hazırlık"]),
        new("Tavan arası", ["çatı", "ev", "eşya", "depo", "üst"]),
        new("Tebrik", ["kutlamak", "başarı", "mesaj", "mutluluk", "iyi dilek"]),
        new("Tekstil", ["kumaş", "iplik", "üretim", "giyim", "dokuma"]),
        new("Telsiz", ["konuşmak", "radyo", "haberleşme", "frekans", "ses"]),
        new("Teras", ["bina", "açık", "çatı", "oturmak", "manzara"]),
        new("Terazi", ["tartmak", "ağırlık", "denge", "kefe", "ölçmek"]),
        new("Tiyatro bileti", ["sahne", "koltuk", "seyirci", "oyun", "giriş"]),
        new("Torna", ["metal", "döndürmek", "makine", "işlemek", "atölye"]),
        new("Tulum peyniri", ["süt", "beyaz", "kahvaltı", "olgunlaşmak", "deri"]),
        new("Tükenmez kalem", ["yazmak", "mürekkep", "uç", "kâğıt", "mavi"]),
        new("Vapur", ["deniz", "yolcu", "iskele", "İstanbul", "gemi"]),
        new("Vezne", ["para", "gişe", "ödeme", "sıra", "banka"]),
        new("Vitrin", ["mağaza", "cam", "ürün", "sergilemek", "sokak"]),
        new("Yamaç", ["dağ", "eğim", "tepe", "dik", "yokuş"]),
        new("Yelken", ["rüzgâr", "tekne", "kumaş", "deniz", "direk"]),
        new("Yörünge", ["gezegen", "dolanmak", "uzay", "uydu", "Dünya"]),
        new("Zarf", ["mektup", "posta", "adres", "kâğıt", "pul"]),
        new("Zımpara", ["pürüz", "ahşap", "sürtmek", "düzeltmek", "kâğıt"]),
        new("Zincir", ["halka", "metal", "bağlamak", "bisiklet", "demir"]),
        new("Akvaryumcu", ["balık", "akvaryum", "satmak", "su", "dükkân"]),
        new("Anason", ["bitki", "tohum", "koku", "baharat", "aroma"]),
        new("Antika", ["eski", "değerli", "eşya", "koleksiyon", "tarih"]),
        new("Arkeolog", ["kazı", "tarih", "eser", "toprak", "antik"]),
        new("Alçıpan", ["duvar", "levha", "inşaat", "bölme", "tavan"]),
        new("Balkabağı", ["turuncu", "sebze", "tatlı", "çekirdek", "sonbahar"]),
        new("Buz sarkıtı", ["damla", "donmak", "çatı", "soğuk", "kış"]),
        new("Çamaşır ipi", ["mandal", "asmak", "giysi", "kurumak", "balkon"]),
        new("Çini", ["mavi", "desen", "seramik", "fayans", "sanat"]),
        new("Dikiş yüksüğü", ["parmak", "iğne", "terzi", "metal", "korumak"]),
        new("Ekinoks", ["gece", "gündüz", "eşit", "mevsim", "güneş"]),
        new("Fırıldak", ["rüzgâr", "dönmek", "oyuncak", "kanat", "üflemek"]),
        new("Gargara", ["ağız", "çalkalamak", "boğaz", "sıvı", "tükürmek"]),
        new("Havan", ["dövmek", "baharat", "tokmak", "ezmek", "mutfak"]),
        new("İplik makarası", ["dikiş", "sarmak", "ip", "terzi", "bobin"]),
        new("Kandil", ["yağ", "ışık", "fitil", "gece", "aydınlatmak"]),
        new("Kapı dürbünü", ["kapı", "bakmak", "göz", "ziyaretçi", "mercek"]),
        new("Kavanoz kapağı", ["cam", "kapatmak", "çevirmek", "sızdırmaz", "reçel"]),
        new("Kehribar", ["fosil", "reçine", "sarı", "takı", "ağaç"]),
        new("Kestane şekeri", ["Bursa", "tatlı", "şerbet", "meyve", "kutu"]),
        new("Kıl dönmesi", ["deri", "saç", "iltihap", "doktor", "tedavi"]),
        new("Kokpit", ["pilot", "uçak", "kontrol", "kabin", "gösterge"]),
        new("Kum saati", ["zaman", "kum", "cam", "akmak", "ölçmek"]),
        new("Makasçı", ["tren", "ray", "yön", "demiryolu", "değiştirmek"]),
        new("Mutfak robotu", ["doğramak", "cihaz", "bıçak", "elektrik", "karıştırmak"]),
        new("Nazar boncuğu", ["mavi", "göz", "uğur", "takmak", "korumak"]),
        new("Origami", ["kâğıt", "katlamak", "Japon", "sanat", "şekil"]),
        new("Pusula gülü", ["harita", "yön", "kuzey", "işaret", "rüzgâr"]),
        new("Roketatar", ["roket", "fırlatmak", "silah", "asker", "hedef"]),
        new("Satranç saati", ["oyuncu", "süre", "düğme", "hamle", "oyun"]),
        new("Tebessüm", ["gülümsemek", "yüz", "mutluluk", "dudak", "gülmek"]),
        new("Yol çizgisi", ["trafik", "şerit", "asfalt", "beyaz", "işaret"]),
        new("Yelpaze", ["serinlemek", "elle", "hava", "sallamak", "katlamak"]),
        new("Zeytin dalı", ["barış", "ağaç", "yaprak", "yeşil", "simge"])
    ];

    private readonly List<TabooPlayer> _players;
    private readonly List<string>[] _teams;
    private readonly Dictionary<string, int> _assignedTeams = new();
    private readonly Dictionary<string, string> _playerIdentities = new();
    private readonly int[] _scores = [0, 0];
    private readonly int[] _teamTurns = [0, 0];
    private readonly Random _random;
    private readonly TabooCard[] _deck;
    private readonly bool _isOneToOne;
    private int _deckIndex;
    private int _currentTeam;
    private TabooCard _card;
    private long _turnNumber = 1;
    private bool _manuallyPaused;
    private long? _stoppedAt;

    public TabooGame(IEnumerable<LiveMember> members, long now, Random? random = null, IEnumerable<TabooCard>? cards = null, bool isOneToOne = false, IReadOnlyDictionary<string, int>? teams = null)
    {
        _isOneToOne = isOneToOne;
        _random = random ?? Random.Shared;
        _deck = (cards ?? DefaultCards).Select(card => new TabooCard(card.Word, (string[])card.ForbiddenWords.Clone())).ToArray();
        if (_deck.Length == 0) throw new ArgumentException("Tabu için en az bir kart gerekli.", nameof(cards));
        ShuffleDeck();
        var ordered = members.ToArray();
        _players = ordered.Select((member, index) =>
            new TabooPlayer(member.ConnectionId, member.DisplayName, member.AvatarId, teams is null ? index % 2 : teams[member.ConnectionId])).ToList();
        _teams = [ _players.Where(player => player.Team == 0).Select(player => player.ConnectionId).ToList(),
                   _players.Where(player => player.Team == 1).Select(player => player.ConnectionId).ToList() ];
        if (_teams.Any(team => team.Count == 0)) throw new ArgumentException("İki takım da oyuncu içermeli.", nameof(members));
        foreach (var member in ordered)
        {
            var identity = Identity(member);
            _assignedTeams.Add(identity, _players.First(player => player.ConnectionId == member.ConnectionId).Team);
            _playerIdentities.Add(member.ConnectionId, identity);
        }
        _card = DrawCard();
        TurnEndsAt = now + TurnDurationMilliseconds;
    }

    public long TurnEndsAt { get; private set; }
    public long? TransitionEndsAt { get; private set; }
    public long? PausedAt => _stoppedAt;
    public bool WaitingForPlayers => _teams.Any(team => team.Count == 0);
    public bool ManuallyPaused => _manuallyPaused;
    public bool Finished { get; private set; }
    public string? Result { get; private set; }

    public bool IsPlayer(string connectionId) => _players.Any(player => player.ConnectionId == connectionId);

    public bool UpdateAvatar(string connectionId, string? avatarId)
    {
        var index = _players.FindIndex(player => player.ConnectionId == connectionId);
        if (index < 0) return false;
        _players[index] = _players[index] with { AvatarId = avatarId };
        return true;
    }

    public static LiveMember[] EligiblePlayers(LiveRoom room) =>
        room.Members.Values
            .Where(member => room.IsInVoice(member, LiveRoom.Now()))
            .OrderBy(member => room.IsPublic ? member.SeatIndex : null)
            .ThenBy(member => member.DisplayName, StringComparer.OrdinalIgnoreCase)
            .ToArray();

    public static bool CanStart(LiveRoom room, int playerCount) =>
        playerCount >= (room.IsOneToOne ? TwoPlayerPrivateMinimum : MinimumPlayers) &&
        playerCount % 2 == 0;

    public bool AdvanceIfExpired(long now)
    {
        if (Finished || PausedAt is not null) return false;
        if (now >= TurnEndsAt)
        {
            AdvanceTurn(now);
            return true;
        }
        if (TransitionEndsAt is { } transitionEnd && now >= transitionEnd)
        {
            TransitionEndsAt = null;
            return true;
        }
        return false;
    }

    public void SetPaused(bool paused, long now)
    {
        if (Finished) throw new InvalidOperationException("Oyun sona erdi.");
        if (paused) AdvanceIfExpired(now);
        _manuallyPaused = paused;
        UpdateClock(now);
    }

    private static string Identity(LiveMember member) => member.AccountId?.ToString("N") ?? $"connection:{member.ConnectionId}";

    public void ValidatePlayer(LiveMember member, int team)
    {
        if (Finished) throw new InvalidOperationException("Oyun sona erdi.");
        var identity = Identity(member);
        if (_playerIdentities.Values.Contains(identity)) throw new InvalidOperationException("Bu hesap zaten oyunda.");
        if (_assignedTeams.TryGetValue(identity, out var assigned) && assigned != team)
            throw new InvalidOperationException("Oyun bitene kadar takımını değiştiremezsin.");
        var before = Math.Abs(_teams[0].Count - _teams[1].Count);
        var after = Math.Abs(_teams[0].Count + (team == 0 ? 1 : 0) - _teams[1].Count - (team == 1 ? 1 : 0));
        if (after > 1 && after >= before) throw new InvalidOperationException("Takımlar dengeli olmalı; daha az oyunculu takımı seç.");
    }

    public void AddPlayer(LiveMember member, int team, long now)
    {
        ValidatePlayer(member, team);
        var identity = Identity(member);
        AdvanceIfExpired(now);
        _assignedTeams[identity] = team;
        _playerIdentities[member.ConnectionId] = identity;
        _players.Add(new TabooPlayer(member.ConnectionId, member.DisplayName, member.AvatarId, team));
        _teams[team].Add(member.ConnectionId);
        UpdateClock(now);
    }

    public bool RemovePlayer(string connectionId, long now)
    {
        var player = _players.FirstOrDefault(item => item.ConnectionId == connectionId);
        if (player is null) return false;
        AdvanceIfExpired(now);
        var giver = CurrentClueGiver;
        _players.Remove(player);
        _teams[player.Team].Remove(connectionId);
        _playerIdentities.Remove(connectionId);
        if (giver == connectionId) AdvanceTurn(_stoppedAt ?? now);
        else if (giver is not null && _teams[_currentTeam].IndexOf(giver) is var index && index >= 0)
            _teamTurns[_currentTeam] = index;
        UpdateClock(now);
        return true;
    }

    private void UpdateClock(long now)
    {
        if (_manuallyPaused || WaitingForPlayers)
            _stoppedAt ??= now;
        else if (_stoppedAt is { } stoppedAt)
        {
            var duration = Math.Max(0, now - stoppedAt);
            TurnEndsAt += duration;
            if (TransitionEndsAt is { } transitionEnd) TransitionEndsAt = transitionEnd + duration;
            _stoppedAt = null;
        }
    }

    public bool Correct(string connectionId, long now)
    {
        if (!EnsureActiveTurn(connectionId, now, clueGiverOnly: true)) return false;
        _scores[_currentTeam]++;
        _card = DrawCard();
        return true;
    }

    public bool Skip(string connectionId, long now)
    {
        if (!EnsureActiveTurn(connectionId, now, clueGiverOnly: true)) return false;
        _card = DrawCard();
        return true;
    }

    public bool Buzz(string connectionId, long now)
    {
        if (_isOneToOne) throw new InvalidOperationException("İki kişilik oyunda yasaklı kelime zili yok.");
        if (!EnsureActiveTurn(connectionId, now, clueGiverOnly: false)) return false;
        var player = _players.FirstOrDefault(item => item.ConnectionId == connectionId);
        if (player is null || player.Team == _currentTeam)
            throw new InvalidOperationException("Yasak kelimeyi yalnızca rakip takım bildirebilir.");
        _scores[_currentTeam]--;
        _scores[player.Team]++;
        _card = DrawCard();
        return true;
    }

    public bool EndTurn(string connectionId, long now)
    {
        if (!EnsureActiveTurn(connectionId, now, clueGiverOnly: true)) return false;
        AdvanceTurn(now);
        return true;
    }

    public void EndGame(string connectionId)
    {
        if (Finished) throw new InvalidOperationException("Oyun zaten bitti.");
        if (!IsPlayer(connectionId)) throw new InvalidOperationException("Oyuncu listesinde değilsin.");
        Finished = true;
        Result = _scores[0] == _scores[1] ? "Berabere!" : _isOneToOne
            ? $"{_players.FirstOrDefault(player => player.Team == (_scores[0] > _scores[1] ? 0 : 1))?.DisplayName ?? "Oyuncu"} kazandı!"
            : $"Takım {(_scores[0] > _scores[1] ? "A" : "B")} kazandı!";
    }

    public TabooSnapshot ViewFor(string connectionId)
    {
        var player = _players.FirstOrDefault(item => item.ConnectionId == connectionId);
        var active = !Finished && PausedAt is null && TransitionEndsAt is null;
        var isClueGiver = active && player?.ConnectionId == CurrentClueGiver;
        var canBuzz = active && !_isOneToOne && player is not null && player.Team != _currentTeam;
        var showCard = isClueGiver || canBuzz;
        return new TabooSnapshot(
            _players.ToArray(),
            (int[])_scores.Clone(),
            _currentTeam,
            CurrentClueGiver,
            _players.FirstOrDefault(item => item.ConnectionId == CurrentClueGiver)?.DisplayName,
            showCard ? _card.Word : null,
            showCard && !_isOneToOne ? (string[])_card.ForbiddenWords.Clone() : [],
            isClueGiver,
            canBuzz,
            TurnEndsAt,
            Finished,
            _turnNumber,
            Result,
            TransitionEndsAt,
            PausedAt,
            WaitingForPlayers,
            ManuallyPaused);
    }

    private string? CurrentClueGiver
    {
        get
        {
            var team = _teams[_currentTeam];
            return team.Count == 0 ? null : team[_teamTurns[_currentTeam] % team.Count];
        }
    }

    private bool EnsureActiveTurn(string connectionId, long now, bool clueGiverOnly)
    {
        if (Finished) throw new InvalidOperationException("Oyun sona erdi.");
        if (PausedAt is not null) throw new InvalidOperationException("Oyun süresi durduruldu.");
        if (AdvanceIfExpired(now)) return false;
        if (TransitionEndsAt is not null) throw new InvalidOperationException("Sonraki tur için geri sayım sürüyor.");
        var player = _players.FirstOrDefault(item => item.ConnectionId == connectionId);
        if (player is null) throw new InvalidOperationException("Oyuncu listesinde değilsin.");
        if (clueGiverOnly && player.ConnectionId != CurrentClueGiver)
            throw new InvalidOperationException("Bu turda ipucu veren oyuncu değilsin.");
        if (!clueGiverOnly && player.Team == _currentTeam)
            throw new InvalidOperationException("Bu turda yalnızca rakip takım zil çalabilir.");
        return true;
    }

    private void AdvanceTurn(long now)
    {
        _teamTurns[_currentTeam]++;
        _currentTeam = 1 - _currentTeam;
        TransitionEndsAt = now + TransitionDurationMilliseconds;
        TurnEndsAt = TransitionEndsAt.Value + TurnDurationMilliseconds;
        _turnNumber++;
        _card = DrawCard();
    }

    private TabooCard DrawCard()
    {
        if (_deckIndex >= _deck.Length)
        {
            ShuffleDeck();
            _deckIndex = 0;
        }
        return _deck[_deckIndex++];
    }

    private void ShuffleDeck()
    {
        for (var index = _deck.Length - 1; index > 0; index--)
        {
            var other = _random.Next(index + 1);
            (_deck[index], _deck[other]) = (_deck[other], _deck[index]);
        }
    }
}
