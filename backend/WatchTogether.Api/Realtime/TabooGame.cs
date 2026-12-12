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
        new("Yel değirmeni", ["rüzgâr", "kanat", "dönmek", "un", "Hollanda"])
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
