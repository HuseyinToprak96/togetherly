namespace WatchTogether.Api.Realtime;

public sealed record TabooPlayer(string ConnectionId, string DisplayName, string? AvatarId, int Team);
public sealed record TabooCard(string Word, string[] ForbiddenWords);
public sealed record TabooSnapshot(
    TabooPlayer[] Players,
    int[] Scores,
    int CurrentTeam,
    string CurrentClueGiver,
    string CurrentClueGiverName,
    string? Word,
    string[] ForbiddenWords,
    bool IsClueGiver,
    bool CanBuzz,
    long TurnEndsAt,
    bool Finished,
    long TurnNumber,
    string? Result);

public sealed class TabooGame
{
    public const long TurnDurationMilliseconds = 60_000;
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
        new("Yel değirmeni", ["rüzgâr", "kanat", "dönmek", "un", "Hollanda"])
    ];

    private readonly TabooPlayer[] _players;
    private readonly string[][] _teams;
    private readonly int[] _scores = [0, 0];
    private readonly int[] _teamTurns = [0, 0];
    private readonly Random _random;
    private readonly TabooCard[] _deck;
    private readonly bool _isOneToOne;
    private int _deckIndex;
    private int _currentTeam;
    private TabooCard _card;
    private long _turnNumber = 1;

    public TabooGame(IEnumerable<LiveMember> members, long now, Random? random = null, IEnumerable<TabooCard>? cards = null, bool isOneToOne = false)
    {
        _isOneToOne = isOneToOne;
        _random = random ?? Random.Shared;
        _deck = (cards ?? DefaultCards).Select(card => new TabooCard(card.Word, (string[])card.ForbiddenWords.Clone())).ToArray();
        if (_deck.Length == 0) throw new ArgumentException("Tabu için en az bir kart gerekli.", nameof(cards));
        ShuffleDeck();
        var ordered = members.ToArray();
        _players = ordered.Select((member, index) =>
            new TabooPlayer(member.ConnectionId, member.DisplayName, member.AvatarId, index % 2)).ToArray();
        _teams = [ _players.Where(player => player.Team == 0).Select(player => player.ConnectionId).ToArray(),
                   _players.Where(player => player.Team == 1).Select(player => player.ConnectionId).ToArray() ];
        if (_teams.Any(team => team.Length == 0)) throw new ArgumentException("İki takım da oyuncu içermeli.", nameof(members));
        _card = DrawCard();
        TurnEndsAt = now + TurnDurationMilliseconds;
    }

    public long TurnEndsAt { get; private set; }
    public bool Finished { get; private set; }
    public string? Result { get; private set; }

    public bool IsPlayer(string connectionId) => _players.Any(player => player.ConnectionId == connectionId);

    public static LiveMember[] EligiblePlayers(LiveRoom room) =>
        room.Members.Values
            .Where(member => room.IsPublic ? member.SeatIndex is not null : member.Mic)
            .OrderBy(member => room.IsPublic ? member.SeatIndex : null)
            .ThenBy(member => member.DisplayName, StringComparer.OrdinalIgnoreCase)
            .ToArray();

    public static bool CanStart(LiveRoom room, int playerCount) =>
        playerCount >= (room.IsOneToOne ? TwoPlayerPrivateMinimum : MinimumPlayers) &&
        playerCount % 2 == 0;

    public bool AdvanceIfExpired(long now)
    {
        if (Finished || now < TurnEndsAt) return false;
        AdvanceTurn(now);
        return true;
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
            ? $"{_players.First(player => player.Team == (_scores[0] > _scores[1] ? 0 : 1)).DisplayName} kazandı!"
            : $"Takım {(_scores[0] > _scores[1] ? "A" : "B")} kazandı!";
    }

    public TabooSnapshot ViewFor(string connectionId)
    {
        var player = _players.FirstOrDefault(item => item.ConnectionId == connectionId);
        var isClueGiver = player?.ConnectionId == CurrentClueGiver;
        var canBuzz = !_isOneToOne && !Finished && player is not null && player.Team != _currentTeam;
        var showCard = isClueGiver || canBuzz;
        return new TabooSnapshot(
            (TabooPlayer[])_players.Clone(),
            (int[])_scores.Clone(),
            _currentTeam,
            CurrentClueGiver,
            _players.First(item => item.ConnectionId == CurrentClueGiver).DisplayName,
            showCard ? _card.Word : null,
            showCard && !_isOneToOne ? (string[])_card.ForbiddenWords.Clone() : [],
            isClueGiver,
            canBuzz,
            TurnEndsAt,
            Finished,
            _turnNumber,
            Result);
    }

    private string CurrentClueGiver
    {
        get
        {
            var team = _teams[_currentTeam];
            return team[_teamTurns[_currentTeam] % team.Length];
        }
    }

    private bool EnsureActiveTurn(string connectionId, long now, bool clueGiverOnly)
    {
        if (Finished) throw new InvalidOperationException("Oyun sona erdi.");
        if (now >= TurnEndsAt)
        {
            AdvanceTurn(now);
            return false;
        }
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
        TurnEndsAt = now + TurnDurationMilliseconds;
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
