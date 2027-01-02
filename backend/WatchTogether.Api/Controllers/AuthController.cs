using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Google.Apis.Auth;
using WatchTogether.Api.Authentication;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Contracts;
using WatchTogether.Domain.Entities;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Route("api/auth")]
[EnableRateLimiting("account-auth")]
public sealed class AuthController(
    FirebaseRealtimeDatabase db,
    IPasswordHasher<Account> passwordHasher,
    UsernameRegistry usernames,
    GoldWalletService wallet,
    AvatarVisibilityService avatars,
    SocialFeatureSettings features,
    ModerationService moderation,
    AdminDailyLoginNotifications dailyLoginNotifications,
    DeviceBanService deviceBans,
    IConfiguration configuration) : ControllerBase
{
    private const string FriendCodeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    [AllowAnonymous]
    [HttpGet("google/config")]
    public ActionResult<GoogleAuthConfigDto> GetGoogleAuthConfig()
    {
        var clientId = configuration["Google:ClientId"]?.Trim() ?? "";
        return string.IsNullOrWhiteSpace(clientId)
            ? Ok(new GoogleAuthConfigDto(""))
            : Ok(new GoogleAuthConfigDto(clientId));
    }

    [HttpPost("google/login")]
    public async Task<ActionResult<AuthResponse>> GoogleLogin(GoogleLoginRequest request, CancellationToken cancellationToken)
    {
        var google = await VerifyGoogleCredentialAsync(request.Credential);
        if (google is null)
            return Unauthorized(new { detail = "Google oturumu doğrulanamadı." });

        FirebaseAccountRecord? account = null;
        if (!string.IsNullOrWhiteSpace(google.Subject))
        {
            var linkedAccountId = await db.GetAsync<string>($"googleSubjects/{google.Subject}", cancellationToken);
            if (Guid.TryParseExact(linkedAccountId, "N", out var id))
                account = await db.GetAsync<FirebaseAccountRecord>($"accounts/{id:N}", cancellationToken);
        }
        if (account is null || account.IsGuest || account.IsBot)
            return NotFound(new { detail = "Google hesabı henüz üye değil." });

        await wallet.EnsureWalletAsync(account.Id);
        await SettleReferralRewardAsync(account);
        await dailyLoginNotifications.RecordFirstLoginAsync(account.Id, account.DisplayName, cancellationToken);
        var usernameUnique = await usernames.TryClaimAsync(account.DisplayName, account.Id);
        return await CreateSessionAsync(await EnsureFriendCodeAsync(account), usernameUnique);
    }

    [Authorize]
    [HttpPost("google/link")]
    public async Task<IActionResult> GoogleLink(GoogleLinkRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();

        var google = await VerifyGoogleCredentialAsync(request.Credential);
        if (google is null)
            return Unauthorized(new { detail = "Google oturumu doğrulanamadı." });

        var account = await db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", cancellationToken);
        if (account is null || account.IsGuest || account.IsBot)
            return Unauthorized();
        if (!string.IsNullOrWhiteSpace(account.GoogleSubject) &&
            !string.Equals(account.GoogleSubject, google.Subject, StringComparison.Ordinal))
            return Conflict(new { detail = "Bu hesap zaten başka bir Google hesabına bağlı." });

        var subjectAccountId = await db.GetAsync<string>($"googleSubjects/{google.Subject}", cancellationToken);
        if (Guid.TryParseExact(subjectAccountId, "N", out var linkedId) && linkedId != accountId)
            return Conflict(new { detail = "Bu Google hesabı başka bir üyeyle bağlı." });

        await db.UpdateAsync<FirebaseAccountRecord>($"accounts/{account.Id:N}", current =>
            current.GoogleSubject == google.Subject
                ? current
                : current with { GoogleSubject = google.Subject }, cancellationToken);
        await db.TryCreateAsync($"googleSubjects/{google.Subject}", account.Id.ToString("N"));
        return NoContent();
    }

    [HttpPost("google/register")]
    public async Task<ActionResult<AuthResponse>> GoogleRegister(GoogleRegisterRequest request, CancellationToken cancellationToken)
    {
        if (!request.IsAdultConfirmed)
            return BadRequest(new { detail = "Üye olmak için 18 yaşında veya daha büyük olduğunu onaylamalısın." });

        var google = await VerifyGoogleCredentialAsync(request.Credential);
        if (google is null)
            return Unauthorized(new { detail = "Google oturumu doğrulanamadı." });

        var linkedAccountId = await db.GetAsync<string>($"googleSubjects/{google.Subject}", cancellationToken);
        if (Guid.TryParseExact(linkedAccountId, "N", out var linkedId))
        {
            var linked = await db.GetAsync<FirebaseAccountRecord>($"accounts/{linkedId:N}", cancellationToken);
            if (linked is not null)
                return await CreateSessionAsync(await EnsureFriendCodeAsync(linked));
        }

        var normalizedEmail = google.Email.ToUpperInvariant();
        var existingId = await db.GetAsync<string>($"emailLookup/{HashEmail(normalizedEmail)}", cancellationToken);
        if (Guid.TryParseExact(existingId, "N", out var existingAccountId))
        {
            var existing = await db.GetAsync<FirebaseAccountRecord>($"accounts/{existingAccountId:N}", cancellationToken);
            if (existing is not null)
                return Conflict(new { detail = "Bu e-posta adresiyle kayıtlı bir hesap var. Şifreyle giriş yapıp Google hesabını bağla." });
        }

        Guid? referrerAccountId = null;
        if (!string.IsNullOrWhiteSpace(request.ReferralCode))
        {
            var referralCode = request.ReferralCode.Trim().ToUpperInvariant();
            if (referralCode.Length != 8 || referralCode.Any(character => !FriendCodeAlphabet.Contains(character)))
                return BadRequest(new { detail = "Referans kodu geçersiz." });
            var owner = await db.GetAsync<string>($"friendCodes/{referralCode}", cancellationToken);
            if (!Guid.TryParseExact(owner, "N", out var ownerId))
                return BadRequest(new { detail = "Referans kodu bulunamadı." });
            var referrer = await db.GetAsync<FirebaseAccountRecord>($"accounts/{ownerId:N}", cancellationToken);
            if (referrer is null || referrer.IsGuest || referrer.IsBot || referrer.FriendCode != referralCode)
                return BadRequest(new { detail = "Referans kodu geçersiz." });
            referrerAccountId = ownerId;
        }

        var displayName = UsernameRegistry.NormalizeNewUsername(request.DisplayName);
        if (!UsernameRegistry.IsValidNewUsername(displayName))
            return BadRequest(new { detail = "Kullanıcı adı 2-15 karakter olmalı; yalnızca harf ve rakam içerebilir." });

        var account = new Account
        {
            Email = google.Email,
            NormalizedEmail = normalizedEmail,
            DisplayName = displayName
        };
        account.PasswordHash = passwordHasher.HashPassword(account, RandomNumberGenerator.GetHexString(32));
        var accountRecord = ToRecord(account) with
        {
            ReferredByAccountId = referrerAccountId,
            GoogleSubject = google.Subject
        };
        var emailPath = $"emailLookup/{HashEmail(normalizedEmail)}";
        if (!await db.TryCreateAsync(emailPath, account.Id.ToString("N")))
            return Conflict(new { detail = "Bu e-posta adresi zaten kayıtlı." });
        if (!await usernames.TryClaimAsync(displayName, account.Id))
        {
            await db.DeleteIfEqualAsync(emailPath, account.Id.ToString("N"));
            return Conflict(new { detail = "Bu kullanıcı adı zaten kullanılıyor. Başka bir ad seç." });
        }
        if (!await db.TryCreateAsync($"googleSubjects/{google.Subject}", account.Id.ToString("N")))
        {
            await db.DeleteIfEqualAsync(emailPath, account.Id.ToString("N"));
            await usernames.ReleaseAsync(displayName, account.Id);
            return Conflict(new { detail = "Bu Google hesabı başka bir üyeyle bağlı." });
        }

        try
        {
            await db.PatchRootAsync(new Dictionary<string, object?>
            {
                [$"accounts/{account.Id:N}"] = accountRecord,
                [$"wallets/{account.Id:N}"] = GoldWalletService.CreateWelcomeWallet()
            }, cancellationToken);
        }
        catch
        {
            await db.DeleteIfEqualAsync($"googleSubjects/{google.Subject}", account.Id.ToString("N"));
            await db.DeleteIfEqualAsync(emailPath, account.Id.ToString("N"));
            await usernames.ReleaseAsync(displayName, account.Id);
            throw;
        }
        await SettleReferralRewardAsync(accountRecord);
        await dailyLoginNotifications.RecordNewMemberAsync(account.Id, account.DisplayName, cancellationToken);
        await dailyLoginNotifications.RecordFirstLoginAsync(account.Id, account.DisplayName, cancellationToken);
        return await CreateSessionAsync(await EnsureFriendCodeAsync(accountRecord));
    }

    [HttpPost("register")]
    public async Task<ActionResult<AuthResponse>> Register(RegisterRequest request, CancellationToken cancellationToken = default)
    {
        if (!request.IsAdultConfirmed)
            return BadRequest(new { detail = "Üye olmak için 18 yaşında veya daha büyük olduğunu onaylamalısın." });

        Guid? referrerAccountId = null;
        if (!string.IsNullOrWhiteSpace(request.ReferralCode))
        {
            var referralCode = request.ReferralCode.Trim().ToUpperInvariant();
            if (referralCode.Length != 8 || referralCode.Any(character => !FriendCodeAlphabet.Contains(character)))
                return BadRequest(new { detail = "Referans kodu geçersiz." });
            var owner = await db.GetAsync<string>($"friendCodes/{referralCode}", cancellationToken);
            if (!Guid.TryParseExact(owner, "N", out var ownerId))
                return BadRequest(new { detail = "Referans kodu bulunamadı." });
            var referrer = await db.GetAsync<FirebaseAccountRecord>($"accounts/{ownerId:N}", cancellationToken);
            if (referrer is null || referrer.IsGuest || referrer.IsBot || referrer.FriendCode != referralCode)
                return BadRequest(new { detail = "Referans kodu geçersiz." });
            referrerAccountId = ownerId;
        }

        var email = request.Email?.Trim().ToLowerInvariant() ?? "";
        var displayName = UsernameRegistry.NormalizeNewUsername(request.DisplayName);
        if (email.Length > 0 && (email.Length > 254 || !new EmailAddressAttribute().IsValid(email)))
            return BadRequest(new { detail = "Geçerli bir e-posta adresi gir." });
        if (request.Password.Length is < 10 or > 128)
            return BadRequest(new { detail = "Şifre 10-128 karakter arasında olmalı." });
        if (!string.Equals(request.Password, request.ConfirmPassword, StringComparison.Ordinal))
            return BadRequest(new { detail = "Şifre tekrarı eşleşmiyor." });
        if (!UsernameRegistry.IsValidNewUsername(displayName))
            return BadRequest(new { detail = "Kullanıcı adı 2-15 karakter olmalı; yalnızca harf ve rakam içerebilir." });

        var normalizedEmail = email.ToUpperInvariant();
        var account = new Account { Email = email, NormalizedEmail = normalizedEmail, DisplayName = displayName };
        account.PasswordHash = passwordHasher.HashPassword(account, request.Password);
        var accountRecord = ToRecord(account) with { ReferredByAccountId = referrerAccountId };
        var emailPath = email.Length == 0 ? null : $"emailLookup/{HashEmail(normalizedEmail)}";
        if (emailPath is not null && !await db.TryCreateAsync(emailPath, account.Id.ToString("N")))
            return Conflict(new { detail = "Bu e-posta adresi zaten kayıtlı." });
        if (!await usernames.TryClaimAsync(displayName, account.Id))
        {
            if (emailPath is not null) await db.DeleteIfEqualAsync(emailPath, account.Id.ToString("N"));
            return Conflict(new { detail = "Bu kullanıcı adı zaten kullanılıyor. Başka bir ad seç." });
        }

        try
        {
            await db.PatchRootAsync(new Dictionary<string, object?>
            {
                [$"accounts/{account.Id:N}"] = accountRecord,
                [$"wallets/{account.Id:N}"] = GoldWalletService.CreateWelcomeWallet()
            });
        }
        catch
        {
            if (emailPath is not null) await db.DeleteIfEqualAsync(emailPath, account.Id.ToString("N"));
            await usernames.ReleaseAsync(displayName, account.Id);
            throw;
        }
        await SettleReferralRewardAsync(accountRecord);
        await dailyLoginNotifications.RecordNewMemberAsync(account.Id, account.DisplayName, cancellationToken);
        await dailyLoginNotifications.RecordFirstLoginAsync(account.Id, account.DisplayName, cancellationToken);
        return await CreateSessionAsync(await EnsureFriendCodeAsync(accountRecord));
    }

    [HttpPost("guest")]
    public IActionResult CreateGuestSession() =>
        StatusCode(StatusCodes.Status410Gone, new { detail = "Misafir profilleri artık kullanılamıyor. Üye ol veya giriş yap." });

    [HttpPost("login")]
    public async Task<ActionResult<AuthResponse>> Login(LoginRequest request)
    {
        var identifier = request.Email.Trim();
        FirebaseAccountRecord? account;
        if (identifier.Contains('@'))
        {
            var normalizedEmail = identifier.ToUpperInvariant();
            var accountId = await db.GetAsync<string>($"emailLookup/{HashEmail(normalizedEmail)}");
            account = Guid.TryParseExact(accountId, "N", out var id)
                ? await db.GetAsync<FirebaseAccountRecord>($"accounts/{id:N}")
                : null;
        }
        else
        {
            account = (await usernames.FindByDisplayNameAsync(identifier)).Account;
        }
        var model = account is null ? null : ToDomain(account);
        if (account is null || account.IsGuest || account.IsBot || model is null || passwordHasher.VerifyHashedPassword(model, account.PasswordHash, request.Password) == PasswordVerificationResult.Failed)
            return Unauthorized(new { detail = "Kullanıcı adı, e-posta veya şifre hatalı." });

        if (!account.IsGuest) await wallet.EnsureWalletAsync(account.Id);
        await SettleReferralRewardAsync(account);
        await dailyLoginNotifications.RecordFirstLoginAsync(account.Id, account.DisplayName, CancellationToken.None);
        var usernameUnique = await usernames.TryClaimAsync(account.DisplayName, account.Id);
        return await CreateSessionAsync(await EnsureFriendCodeAsync(account), usernameUnique);
    }

    [HttpPost("recover")]
    public async Task<IActionResult> Recover(RecoverAccountRequest request, CancellationToken cancellationToken)
    {
        if (request.Password is null || request.Password.Length is < 10 or > 128)
            return BadRequest(new { detail = "Şifre 10-128 karakter arasında olmalı." });
        var code = request.Code?.Trim() ?? "";
        var parts = code.Split('.');
        if (parts.Length != 2 || !Guid.TryParseExact(parts[0], "N", out var accountId) ||
            parts[1].Length != 64 || !parts[1].All(Uri.IsHexDigit))
            return BadRequest(new { detail = "Kurtarma kodu geçersiz veya süresi dolmuş." });

        var path = $"accounts/{accountId:N}";
        var account = await db.GetAsync<FirebaseAccountRecord>(path, cancellationToken);
        if (account is null || account.IsGuest)
            return BadRequest(new { detail = "Kurtarma kodu geçersiz veya süresi dolmuş." });
        var codeHash = SessionTokens.Hash(code);
        var newPasswordHash = passwordHasher.HashPassword(ToDomain(account), request.Password);
        try
        {
            await db.UpdateAsync<FirebaseAccountRecord>(path, current =>
            {
                if (current.RecoveryCodeHash != codeHash ||
                    current.RecoveryCodeExpiresAt <= DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())
                    throw new InvalidRecoveryCodeException();
                return current with
                {
                    PasswordHash = newPasswordHash,
                    RecoveryCodeHash = null,
                    RecoveryCodeExpiresAt = 0,
                    SessionVersion = Guid.NewGuid().ToString("N")
                };
            }, cancellationToken);
        }
        catch (InvalidRecoveryCodeException)
        {
            return BadRequest(new { detail = "Kurtarma kodu geçersiz veya süresi dolmuş." });
        }
        Response.Headers.CacheControl = "no-store";
        return Ok(new { email = account.Email, displayName = account.DisplayName });
    }

    [Authorize]
    [HttpGet("me")]
    [EnableRateLimiting("account-profile")]
    public async Task<ActionResult<AccountDto>> Me()
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        var account = await db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}");
        if (account is null) return Unauthorized();
        await dailyLoginNotifications.RecordFirstLoginAsync(account.Id, account.DisplayName, HttpContext.RequestAborted);
        if (!account.IsGuest) await wallet.EnsureWalletAsync(accountId);
        var usernameUnique = await usernames.TryClaimAsync(account.DisplayName, account.Id);
        return Ok(ToDto(await EnsureFriendCodeAsync(account), usernameUnique, await wallet.GetBalanceAsync(accountId)));
    }

    [Authorize]
    [HttpGet("update-notes/seen")]
    [EnableRateLimiting("account-profile")]
    public async Task<ActionResult<UpdateNotesStatusDto>> GetUpdateNotesSeen([FromQuery] string? version, CancellationToken cancellationToken)
    {
        if (!IsValidUpdateNotesVersion(version))
            return BadRequest(new { detail = "Güncelleme notu sürümü geçersiz." });
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        var account = await db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", cancellationToken);
        if (account is null) return Unauthorized();
        Response.Headers.CacheControl = "no-store";
        return Ok(new UpdateNotesStatusDto(account.SeenUpdateNotesVersions?.GetValueOrDefault(version!) == true));
    }

    [Authorize]
    [HttpPut("update-notes/seen")]
    [EnableRateLimiting("account-profile")]
    public async Task<ActionResult<UpdateNotesStatusDto>> MarkUpdateNotesSeen(
        UpdateNotesSeenRequest request,
        CancellationToken cancellationToken)
    {
        if (!IsValidUpdateNotesVersion(request.Version))
            return BadRequest(new { detail = "Güncelleme notu sürümü geçersiz." });
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        var path = $"accounts/{accountId:N}";
        if (await db.GetAsync<FirebaseAccountRecord>(path, cancellationToken) is null)
            return Unauthorized();
        var updated = await db.UpdateAsync<FirebaseAccountRecord>(
            path,
            current =>
            {
                var seen = new Dictionary<string, bool>(current.SeenUpdateNotesVersions ?? [])
                {
                    [request.Version] = true
                };
                return current with { SeenUpdateNotesVersions = seen };
            },
            cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok(new UpdateNotesStatusDto(updated.SeenUpdateNotesVersions?.GetValueOrDefault(request.Version) == true));
    }

    private static bool IsValidUpdateNotesVersion(string? version) =>
        version is { Length: > 0 and <= 100 } &&
        version.All(character => char.IsAsciiLetterOrDigit(character) || character is '-' or '_');

    [Authorize]
    [HttpPut("username")]
    public async Task<ActionResult<AccountDto>> ChangeUsername(ChangeUsernameRequest request)
    {
        var displayName = UsernameRegistry.NormalizeNewUsername(request.DisplayName);
        if (!UsernameRegistry.IsValidNewUsername(displayName))
            return BadRequest(new { detail = "Kullanıcı adı 2-15 karakter olmalı; yalnızca harf ve rakam içerebilir." });
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();

        var account = await db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}");
        if (account is null) return Unauthorized();
        if (!account.IsGuest) await wallet.EnsureWalletAsync(accountId);
        var policy = await features.GetUsernameChangePolicyAsync();
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        if (account.UsernameChangeAvailableAt > now)
        {
            var remaining = TimeSpan.FromMilliseconds(account.UsernameChangeAvailableAt - now);
            if (!account.UsernameWasInappropriate)
                return Conflict(new { detail = $"Kullanıcı adını değiştirmek için {Math.Max(1, (int)Math.Ceiling(remaining.TotalMinutes))} dakika beklemelisin." });
            var inappropriatePrice = await features.IsEnabledAsync(SocialFeatureSettings.Gold)
                ? policy.InappropriatePrice : 0;
            if (inappropriatePrice > 0)
            {
                try
                {
                    await wallet.DebitAsync(accountId, inappropriatePrice,
                        $"username-change:{Guid.NewGuid():N}", "Uygunsuz kullanıcı adını erkenden değiştirme");
                }
                catch (GoldWalletInsufficientFundsException exception)
                {
                    return StatusCode(402, new { detail = exception.Message });
                }
            }
        }
        if (!await usernames.TryClaimAsync(displayName, accountId))
            return Conflict(new { detail = "Bu kullanıcı adı zaten kullanılıyor. Başka bir ad seç." });

        FirebaseAccountRecord updated;
        try
        {
            updated = await db.UpdateAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", current =>
                current with
                {
                    DisplayName = displayName,
                    UsernameChangeAvailableAt = now + checked((long)policy.CooldownHours * 3600 * 1000),
                    UsernameWasInappropriate = false
                });
        }
        catch
        {
            await usernames.ReleaseAsync(displayName, accountId);
            throw;
        }

        if (!UsernameRegistry.AreEquivalent(account.DisplayName, displayName))
            await usernames.ReleaseAsync(account.DisplayName, accountId);

        if (!UsernameRegistry.AreEquivalent(account.DisplayName, displayName))
        {
            var changeId = Guid.NewGuid();
            await db.TryCreateAsync($"usernameChanges/{accountId:N}/{changeId:N}",
                new UsernameChangeRequestRecord(changeId, accountId, account.DisplayName, displayName,
                    DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()),
                cancellationToken: default);
        }
        return Ok(ToDto(updated, goldBalance: await wallet.GetBalanceAsync(accountId)));
    }

    [Authorize]
    [HttpGet("avatars/owned")]
    [EnableRateLimiting("account-profile")]
    public async Task<IActionResult> OwnedAvatars()
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        var account = await db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}");
        if (account is null) return Unauthorized();
        var avatarWallet = await wallet.GetAvatarWalletAsync(accountId);
        return Ok(new { owned = avatarWallet.OwnedAvatars, balance = avatarWallet.Balance });
    }

    [Authorize]
    [HttpPost("avatars/{avatarId}/purchase")]
    [EnableRateLimiting("account-profile")]
    public async Task<IActionResult> PurchaseAvatar(string avatarId, CancellationToken cancellationToken, [FromQuery] int? expectedPrice = null)
    {
        await features.ChangeGate.WaitAsync(cancellationToken);
        try { return await PurchaseAvatarCore(avatarId, expectedPrice, cancellationToken); }
        finally { features.ChangeGate.Release(); }
    }

    private async Task<IActionResult> PurchaseAvatarCore(string avatarId, int? expectedPrice, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        var account = await db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", cancellationToken);
        if (account is null) return Unauthorized();
        if (!await avatars.IsSelectableAsync(avatarId, cancellationToken))
            return BadRequest(new { detail = "Seçilen avatar geçersiz." });
        if (!await moderation.CanSelectAvatarAsync(accountId, avatarId, cancellationToken))
            return StatusCode(StatusCodes.Status403Forbidden, new { detail = "Adminler yalnızca kendi yönetici avatarlarını kullanabilir." });
        var existing = await wallet.GetAvatarWalletAsync(accountId);
        if (existing.OwnedAvatars.ContainsKey(avatarId))
            return Ok(new { owned = existing.OwnedAvatars, balance = existing.Balance });
        var price = await avatars.GetPriceAsync(avatarId, cancellationToken);
        if (price == 0)
            return BadRequest(new { detail = "Bu avatar ücretsiz; doğrudan seçebilirsin." });
        if (expectedPrice != price)
            return Conflict(new { detail = "Avatar fiyatı değişti; güncel fiyatı onaylayıp tekrar dene." });
        if (!await features.IsEnabledAsync(SocialFeatureSettings.Gold, cancellationToken))
            return Conflict(new { detail = "Altın özelliği kapalı; avatarı ücretsiz seçebilirsin." });
        if (account.IsGuest)
            return BadRequest(new { detail = "Avatar satın almak için üye olmalısın." });
        try
        {
            var updated = await wallet.AddAvatarAsync(accountId, avatarId, purchase: true, price: price);
            return Ok(new { owned = updated.OwnedAvatars, balance = updated.Balance });
        }
        catch (GoldWalletInsufficientFundsException e)
        {
            return BadRequest(new { detail = e.Message });
        }
    }

    [Authorize]
    [HttpPut("avatar")]
    [EnableRateLimiting("account-profile")]
    public async Task<ActionResult<AccountDto>> ChangeAvatar(ChangeAvatarRequest request, CancellationToken cancellationToken)
    {
        await features.ChangeGate.WaitAsync(cancellationToken);
        try { return await ChangeAvatarCore(request, cancellationToken); }
        finally { features.ChangeGate.Release(); }
    }

    private async Task<ActionResult<AccountDto>> ChangeAvatarCore(ChangeAvatarRequest request, CancellationToken cancellationToken)
    {
        if (!await avatars.IsSelectableAsync(request.AvatarId, cancellationToken))
            return BadRequest(new { detail = "Seçilen avatar geçersiz." });
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        if (!await moderation.CanSelectAvatarAsync(accountId, request.AvatarId, cancellationToken))
            return StatusCode(StatusCodes.Status403Forbidden, new { detail = "Bu avatarı seçme yetkin yok." });

        var path = $"accounts/{accountId:N}";
        var account = await db.GetAsync<FirebaseAccountRecord>(path, cancellationToken);
        if (account is null) return Unauthorized();

        var avatarWallet = await wallet.GetAvatarWalletAsync(accountId);
        var price = await avatars.GetPriceAsync(request.AvatarId, cancellationToken);
        var administrator = await moderation.IsAdministratorAsync(accountId, cancellationToken);
        var temporary = price > 0 && !avatarWallet.OwnedAvatars.ContainsKey(request.AvatarId!);
        if (temporary && !administrator && await features.IsEnabledAsync(SocialFeatureSettings.Gold, cancellationToken))
            return BadRequest(new { detail = "Bu avatarı önce satın almalısın." });
        if (price == 0)
            await wallet.AddAvatarAsync(accountId, request.AvatarId!, purchase: false);

        var updated = await db.UpdateAsync<FirebaseAccountRecord>(
            path,
            current => current with { AvatarId = request.AvatarId, TemporaryAvatar = temporary },
            cancellationToken);
        if (!await avatars.IsSelectableAsync(request.AvatarId, cancellationToken))
        {
            await db.UpdateAsync<FirebaseAccountRecord>(path,
                current => current.AvatarId == request.AvatarId ? current with { AvatarId = AvatarCatalog.DefaultId, TemporaryAvatar = false } : current,
                cancellationToken);
            return BadRequest(new { detail = "Bu avatar artık kullanılamıyor." });
        }
        if (!updated.IsGuest) await wallet.EnsureWalletAsync(accountId);
        var usernameUnique = await usernames.TryClaimAsync(updated.DisplayName, accountId);
        return Ok(ToDto(updated, usernameUnique, await wallet.GetBalanceAsync(accountId)));
    }

    [Authorize]
    [HttpPut("about")]
    public async Task<ActionResult<AccountDto>> ChangeAbout(ChangeAboutRequest request, CancellationToken cancellationToken)
    {
        var about = request.About?.Trim() ?? "";
        if (about.Length > 100)
            return BadRequest(new { detail = "Hakkında bilgisi en fazla 100 karakter olabilir." });
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();

        var path = $"accounts/{accountId:N}";
        var account = await db.GetAsync<FirebaseAccountRecord>(path, cancellationToken);
        if (account is null) return Unauthorized();
        var updated = await db.UpdateAsync<FirebaseAccountRecord>(
            path,
            current => current with { About = string.IsNullOrEmpty(about) ? null : about },
            cancellationToken);
        if (!updated.IsGuest) await wallet.EnsureWalletAsync(accountId);
        var usernameUnique = await usernames.TryClaimAsync(updated.DisplayName, accountId);
        return Ok(ToDto(updated, usernameUnique, await wallet.GetBalanceAsync(accountId)));
    }

    [Authorize]
    [HttpPost("logout")]
    public async Task<IActionResult> Logout()
    {
        var authorization = Request.Headers["Authorization"].ToString();
        var token = authorization.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)
            ? authorization["Bearer ".Length..].Trim()
            : "";
        await db.DeleteAsync($"sessions/{SessionTokens.Hash(token)}");
        return NoContent();
    }

    private async Task<ActionResult<AuthResponse>> CreateSessionAsync(FirebaseAccountRecord account, bool usernameUnique = true)
    {
        var device = DeviceBanService.DeviceHash(ControllerContext.HttpContext);
        if (device is null) return StatusCode(426, new { detail = "Uygulamayı güncelle ve tekrar dene." });
        var balance = await wallet.GetBalanceAsync(account.Id);
        var token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
        var ct = HttpContext.RequestAborted;
        if (!await deviceBans.CreateSessionAsync(account.Id, device,
                async () =>
                {
                    await db.PatchRootAsync(new Dictionary<string, object?>
                    {
                        [$"sessions/{SessionTokens.Hash(token)}"] = new FirebaseSessionRecord(
                            account.Id, DateTimeOffset.UtcNow.AddDays(30).ToUnixTimeMilliseconds(),
                            account.SessionVersion, DeviceHash: device)
                    }, ct);
                    return true;
                }, ct))
            return StatusCode(403, new { code = "access_blocked", detail = "Uygulamaya erişimin engellendi." });
        return Ok(new AuthResponse(token, ToDto(account, usernameUnique, balance)));
    }

    private async Task SettleReferralRewardAsync(FirebaseAccountRecord account)
    {
        if (account.ReferredByAccountId is not { } referrerId || referrerId == account.Id) return;
        await wallet.CreditAsync(referrerId, 25, $"referral:{account.Id:N}",
            $"Referans ödülü · {account.DisplayName}");
    }

    public sealed class InvalidRecoveryCodeException : Exception { }

    private static FirebaseAccountRecord ToRecord(Account account) => new(
        account.Id, account.Email, account.NormalizedEmail, account.DisplayName, account.PasswordHash,
        DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());

    private static Account ToDomain(FirebaseAccountRecord record) => new()
    {
        Id = record.Id,
        Email = record.Email,
        NormalizedEmail = record.NormalizedEmail,
        DisplayName = record.DisplayName,
        FriendCode = record.FriendCode,
        PasswordHash = record.PasswordHash
    };

    private async Task<FirebaseAccountRecord> EnsureFriendCodeAsync(FirebaseAccountRecord account)
    {
        if (!string.IsNullOrWhiteSpace(account.FriendCode))
            return account;

        for (var attempt = 0; attempt < 20; attempt++)
        {
            var code = new string(Enumerable.Range(0, 8)
                .Select(_ => FriendCodeAlphabet[RandomNumberGenerator.GetInt32(FriendCodeAlphabet.Length)])
                .ToArray());
            var codePath = $"friendCodes/{code}";
            if (!await db.TryCreateAsync(codePath, account.Id.ToString("N")))
                continue;

            FirebaseAccountRecord updated;
            try
            {
                updated = await db.UpdateAsync<FirebaseAccountRecord>($"accounts/{account.Id:N}", current =>
                    string.IsNullOrWhiteSpace(current.FriendCode) ? current with { FriendCode = code } : current);
            }
            catch
            {
                await db.DeleteIfEqualAsync(codePath, account.Id.ToString("N"));
                throw;
            }

            if (updated.FriendCode != code)
            {
                await db.DeleteIfEqualAsync(codePath, account.Id.ToString("N"));
                return updated;
            }
            return updated;
        }

        throw new InvalidOperationException("Arkadaş kodu oluşturulamadı. Lütfen tekrar dene.");
    }

    private static AccountDto ToDto(FirebaseAccountRecord account, bool usernameUnique = true, int goldBalance = 0) =>
        new(account.Id, account.Email, account.DisplayName, account.FriendCode, account.IsGuest, usernameUnique, goldBalance, account.AvatarId, account.About);

    private async Task<VerifiedGoogleAccount?> VerifyGoogleCredentialAsync(string credential)
    {
        var clientId = configuration["Google:ClientId"]?.Trim() ?? "";
        if (string.IsNullOrWhiteSpace(clientId) || string.IsNullOrWhiteSpace(credential))
            return null;
        try
        {
            var payload = await GoogleJsonWebSignature.ValidateAsync(credential,
                new GoogleJsonWebSignature.ValidationSettings { Audience = [clientId] });
            if (!payload.EmailVerified ||
                string.IsNullOrWhiteSpace(payload.Email) ||
                string.IsNullOrWhiteSpace(payload.Subject))
                return null;
            return new VerifiedGoogleAccount(payload.Subject, payload.Email.Trim().ToLowerInvariant());
        }
        catch (InvalidJwtException)
        {
            return null;
        }
    }

    private sealed record VerifiedGoogleAccount(string Subject, string Email);

    private static string HashEmail(string email) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(email)));
}
