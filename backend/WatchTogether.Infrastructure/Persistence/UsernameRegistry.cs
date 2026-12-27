using System.Security.Cryptography;
using System.Text;

namespace WatchTogether.Infrastructure.Persistence;

public sealed record UsernameLookupResult(FirebaseAccountRecord? Account, bool IsAmbiguous);

public sealed class UsernameRegistry(FirebaseRealtimeDatabase db)
{
    public async Task<bool> IsClaimedByAsync(string displayName, Guid accountId,
        CancellationToken cancellationToken = default)
    {
        if (!TryNormalize(displayName, out var normalized)) return false;
        var owner = await db.GetAsync<string>($"usernames/{Hash(normalized)}", cancellationToken);
        return Guid.TryParseExact(owner, "N", out var ownerId) && ownerId == accountId;
    }

    public static bool IsValid(string? displayName) =>
        !string.IsNullOrWhiteSpace(displayName) &&
        displayName.Trim().Length is >= 2 and <= 30;

    public static bool IsValidNewUsername(string? displayName)
    {
        if (string.IsNullOrWhiteSpace(displayName))
            return false;

        var trimmed = displayName.Trim();
        if (trimmed.Length is < 2 or > 15)
            return false;

        foreach (var rune in trimmed.EnumerateRunes())
            if (!Rune.IsLetterOrDigit(rune))
                return false;

        return true;
    }

    public static bool AreEquivalent(string first, string second) =>
        TryNormalize(first, out var normalizedFirst) &&
        TryNormalize(second, out var normalizedSecond) &&
        normalizedFirst == normalizedSecond;

    public async Task<bool> TryClaimAsync(
        string displayName,
        Guid accountId,
        CancellationToken cancellationToken = default)
    {
        if (!TryNormalize(displayName, out var normalized))
            return false;

        var path = $"usernames/{Hash(normalized)}";
        Guid ownerId;
        var currentOwner = await db.GetAsync<string>(path, cancellationToken);
        if (!string.IsNullOrWhiteSpace(currentOwner))
        {
            if (Guid.TryParseExact(currentOwner, "N", out ownerId))
                return ownerId == accountId;

            await db.DeleteIfEqualAsync(path, currentOwner, cancellationToken);
        }

        var accounts = await db.GetAsync<Dictionary<string, FirebaseAccountRecord>>("accounts", cancellationToken);
        if (accounts?.Values.Any(account =>
                account.Id != accountId &&
                TryNormalize(account.DisplayName, out var existingName) &&
                existingName == normalized) == true)
            return false;

        if (await db.TryCreateAsync(path, accountId.ToString("N"), cancellationToken))
            return true;

        currentOwner = await db.GetAsync<string>(path, cancellationToken);
        return Guid.TryParseExact(currentOwner, "N", out ownerId) && ownerId == accountId;
    }

    public async Task<UsernameLookupResult> FindByDisplayNameAsync(
        string displayName,
        CancellationToken cancellationToken = default)
    {
        if (!TryNormalize(displayName, out var normalized))
            return new UsernameLookupResult(null, false);

        var path = $"usernames/{Hash(normalized)}";
        Guid ownerId;
        var ownerValue = await db.GetAsync<string>(path, cancellationToken);
        if (!string.IsNullOrWhiteSpace(ownerValue))
        {
            if (Guid.TryParseExact(ownerValue, "N", out ownerId))
            {
                var owner = await db.GetAsync<FirebaseAccountRecord>($"accounts/{ownerId:N}", cancellationToken);
                if (owner is null)
                    return new UsernameLookupResult(null, false);
                if (TryNormalize(owner.DisplayName, out var ownerName) && ownerName == normalized)
                    return new UsernameLookupResult(owner, false);
            }

            await db.DeleteIfEqualAsync(path, ownerValue, cancellationToken);
        }

        var accounts = await db.GetAsync<Dictionary<string, FirebaseAccountRecord>>("accounts", cancellationToken);
        var matches = accounts?.Values
            .Where(account => TryNormalize(account.DisplayName, out var existingName) && existingName == normalized)
            .Take(2)
            .ToArray() ?? [];
        if (matches.Length > 1)
            return new UsernameLookupResult(null, true);
        if (matches.Length == 0)
            return new UsernameLookupResult(null, false);

        if (await TryClaimAsync(matches[0].DisplayName, matches[0].Id, cancellationToken))
            return new UsernameLookupResult(matches[0], false);

        ownerValue = await db.GetAsync<string>(path, cancellationToken);
        if (Guid.TryParseExact(ownerValue, "N", out ownerId))
        {
            var owner = await db.GetAsync<FirebaseAccountRecord>($"accounts/{ownerId:N}", cancellationToken);
            if (owner is not null && TryNormalize(owner.DisplayName, out var ownerName) && ownerName == normalized)
                return new UsernameLookupResult(owner, false);
        }
        return new UsernameLookupResult(null, true);
    }

    public async Task ReleaseAsync(string displayName, Guid accountId, CancellationToken cancellationToken = default)
    {
        if (TryNormalize(displayName, out var normalized))
            await db.DeleteIfEqualAsync($"usernames/{Hash(normalized)}", accountId.ToString("N"), cancellationToken);
    }

    private static bool TryNormalize(string? displayName, out string normalized)
    {
        normalized = "";
        if (!IsValid(displayName))
            return false;

        try
        {
            normalized = displayName!.Trim().Normalize(NormalizationForm.FormKC).ToUpperInvariant();
            return normalized.Length > 0;
        }
        catch (ArgumentException)
        {
            return false;
        }
    }

    private static string Hash(string normalized) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(normalized)));
}
