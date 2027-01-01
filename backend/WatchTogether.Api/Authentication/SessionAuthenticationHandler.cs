using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Options;
using WatchTogether.Api.Moderation;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Authentication;

public static class SessionTokens
{
    public static string Hash(string token) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
}

public sealed class SessionAuthenticationHandler(
    IOptionsMonitor<AuthenticationSchemeOptions> options,
    ILoggerFactory logger,
    UrlEncoder encoder,
    FirebaseRealtimeDatabase db,
    UsernameRegistry usernames,
    DeviceBanService deviceBans)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    protected override async Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        var authorization = Request.Headers["Authorization"].ToString();
        var token = authorization.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)
            ? authorization["Bearer ".Length..].Trim()
            : Request.Path.StartsWithSegments("/hubs/room") || Request.Path.StartsWithSegments("/hubs/private-call")
                ? Request.Query["access_token"].ToString()
                : "";
        if (string.IsNullOrWhiteSpace(token))
            return AuthenticateResult.NoResult();

        if (token.Length < 32)
            return AuthenticateResult.Fail("Oturum geçersiz.");

        var session = await db.GetAsync<FirebaseSessionRecord>($"sessions/{SessionTokens.Hash(token)}");
        if (session is null || session.ExpiresAt <= DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())
            return AuthenticateResult.Fail("Oturum sona ermiş. Yeniden giriş yap.");

        var account = await db.GetAsync<FirebaseAccountRecord>($"accounts/{session.AccountId:N}");
        if (account is null)
            return AuthenticateResult.Fail("Hesap bulunamadı.");
        if (account.IsGuest)
            return AuthenticateResult.Fail("Misafir profilleri artık kullanılamıyor. Üye ol veya giriş yap.");
        if (session.SessionVersion != account.SessionVersion)
            return AuthenticateResult.Fail("Oturum sona ermiş. Yeniden giriş yap.");
        var device = DeviceBanService.DeviceHash(Context);
        if (device is null || session.DeviceHash != device)
            return AuthenticateResult.Fail("Oturum bu cihaza ait değil. Yeniden giriş yap.");
        if (await deviceBans.AccountBlockedAsync(account.Id, Context.RequestAborted))
        {
            Context.Items[DeviceBanService.BlockedItem] = true;
            return AuthenticateResult.Fail("Bu hesap engellendi.");
        }
        var usernameUnique = await usernames.IsClaimedByAsync(account.DisplayName, account.Id, Context.RequestAborted);

        var claims = new[]
        {
            new Claim(ClaimTypes.NameIdentifier, account.Id.ToString()),
            new Claim(ClaimTypes.Name, account.DisplayName),
            new Claim(ClaimTypes.Email, account.Email),
            new Claim("friend_code", account.FriendCode ?? ""),
            new Claim("avatar_id", account.AvatarId ?? ""),
            new Claim("about", account.About ?? ""),
            new Claim("is_guest", account.IsGuest.ToString()),
            new Claim("username_unique", usernameUnique.ToString())
        };
        var identity = new ClaimsIdentity(claims, Scheme.Name);
        return AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), Scheme.Name));
    }
}
