using System.Globalization;
using System.Security.Claims;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.WebUtilities;
using WatchTogether.Api.Payments;
using WatchTogether.Api.Realtime;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Route("api/payments")]
public sealed class PaymentsController(
    FirebaseRealtimeDatabase database,
    GoldWalletService wallet,
    SocialFeatureSettings features,
    IyzicoCheckoutClient iyzico,
    IConfiguration configuration,
    ILogger<PaymentsController> logger) : ControllerBase
{
    private const string InitializePath = "/payment/iyzipos/checkoutform/initialize/auth/ecom";
    private const string RetrievePath = "/payment/iyzipos/checkoutform/auth/ecom/detail";

    [Authorize]
    [HttpGet("/api/wallet")]
    public async Task<ActionResult<WalletOverview>> GetWallet(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        var account = await database.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", cancellationToken);
        if (account is null) return Unauthorized();
        var transactions = await database.GetAsync<Dictionary<string, FirebaseWalletTransactionRecord>>(
            $"wallets/{accountId:N}/transactions", cancellationToken);
        var packages = await features.IsEnabledAsync(SocialFeatureSettings.GoldPurchase)
            ? GoldWalletService.Packages
            : [];
        var referralCount = transactions?.Count(transaction =>
            transaction.Key.StartsWith("referral:", StringComparison.Ordinal) && transaction.Value.Amount == 25) ?? 0;
        Response.Headers.CacheControl = "no-store";
        return Ok(new WalletOverview(await wallet.GetBalanceAsync(accountId), packages,
            account.FriendCode, referralCount));
    }

    [Authorize]
    [HttpGet("/api/wallet/history")]
    public async Task<ActionResult<IReadOnlyList<FirebaseWalletTransactionRecord>>> GetWalletHistory()
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        Response.Headers.CacheControl = "no-store";
        var current = await database.GetAsync<FirebaseWalletRecord>($"wallets/{accountId:N}");
        return Ok(current?.Transactions?
            .Select(entry => entry.Key.StartsWith("gift-send:", StringComparison.Ordinal)
                ? entry.Value with { Description = string.IsNullOrWhiteSpace(entry.Value.GiftRecipientName)
                    ? "Hediye gönderimi"
                    : $"{entry.Value.GiftRecipientName} kişisine hediye" }
                : entry.Value)
            .OrderByDescending(transaction => transaction.CreatedAt).ToArray() ?? []);
    }

    [Authorize]
    [HttpPost("checkout")]
    public async Task<ActionResult<CheckoutStartResponse>> StartCheckout(CreateGoldCheckoutRequest request)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        if (!await features.IsEnabledAsync(SocialFeatureSettings.Gold))
            return Conflict(new { detail = "Altın özelliği kapalı." });
        if (!await features.IsEnabledAsync(SocialFeatureSettings.GoldPurchase))
            return Conflict(new { detail = "Altın satın alma özelliği kapalı." });
        var account = await database.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}");
        if (account is null) return Unauthorized();
        if (account.IsGuest)
            return StatusCode(StatusCodes.Status403Forbidden, new { detail = "Altın satın almak için üye hesabı gerekli." });
        if (!iyzico.IsConfigured)
            return StatusCode(StatusCodes.Status503ServiceUnavailable, new { detail = "iyzico ödeme ayarları henüz tamamlanmadı." });
        if (!TryValidateBuyer(request, out var validationError))
            return BadRequest(new { detail = validationError });

        var package = GoldWalletService.Packages.FirstOrDefault(item => item.Id == request.PackageId);
        if (package is null) return BadRequest(new { detail = "Geçersiz altın paketi." });
        var callbackBaseUrl = configuration["Iyzico:CallbackUrl"];
        if (!Uri.TryCreate(callbackBaseUrl, UriKind.Absolute, out var callbackBase) || callbackBase.Scheme != Uri.UriSchemeHttps)
            return StatusCode(StatusCodes.Status503ServiceUnavailable, new { detail = "iyzico callback adresi HTTPS olarak yapılandırılmamış." });
        var returnUrl = configuration["Iyzico:ReturnUrl"];
        if (!Uri.TryCreate(returnUrl, UriKind.Absolute, out var returnUri) || returnUri.Scheme != Uri.UriSchemeHttps)
            return StatusCode(StatusCodes.Status503ServiceUnavailable, new { detail = "iyzico dönüş adresi HTTPS olarak yapılandırılmamış." });

        var orderId = Guid.NewGuid().ToString("N");
        var callbackUrl = QueryHelpers.AddQueryString(callbackBaseUrl!, "orderId", orderId);
        var order = new FirebaseGoldOrderRecord(
            orderId, accountId, package.Id, package.Gold, package.Price, "", "created",
            DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        await database.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"goldOrders/{orderId}"] = order
        });

        IyzicoInitializeResponse result;
        try
        {
            result = await iyzico.PostAsync<IyzicoInitializeResponse>(InitializePath, new
            {
                locale = "tr",
                conversationId = orderId,
                price = package.Price,
                paidPrice = package.Price,
                currency = "TRY",
                basketId = orderId,
                paymentGroup = "PRODUCT",
                callbackUrl,
                enabledInstallments = new[] { 1 },
                buyer = new
                {
                    id = accountId.ToString("N"),
                    name = request.FirstName.Trim(),
                    surname = request.LastName.Trim(),
                    identityNumber = request.IdentityNumber.Trim(),
                    email = account.Email,
                    gsmNumber = NormalizeTurkishPhone(request.Phone),
                    registrationAddress = request.Address.Trim(),
                    city = request.City.Trim(),
                    country = "Turkey",
                    ip = HttpContext.Connection.RemoteIpAddress?.ToString() ?? "127.0.0.1",
                    registrationDate = DateTimeOffset.FromUnixTimeMilliseconds(account.CreatedAt)
                        .UtcDateTime.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture)
                },
                billingAddress = new
                {
                    address = request.Address.Trim(),
                    contactName = $"{request.FirstName.Trim()} {request.LastName.Trim()}",
                    city = request.City.Trim(),
                    country = "Turkey"
                },
                basketItems = new[]
                {
                    new
                    {
                        id = package.Id,
                        price = package.Price,
                        name = $"{package.Gold} Altın",
                        category1 = "Dijital Ürün",
                        itemType = "VIRTUAL"
                    }
                }
            });
        }
        catch (IyzicoApiException exception)
        {
            await UpdateOrderStatusAsync(orderId, "failed");
            return StatusCode(StatusCodes.Status502BadGateway, new { detail = $"iyzico ödeme formu oluşturulamadı: {exception.Message}" });
        }

        if (!string.Equals(result.Status, "success", StringComparison.OrdinalIgnoreCase) ||
            string.IsNullOrWhiteSpace(result.Token) ||
            !Uri.TryCreate(result.PaymentPageUrl, UriKind.Absolute, out var paymentPage) ||
            paymentPage.Scheme != Uri.UriSchemeHttps)
        {
            await UpdateOrderStatusAsync(orderId, "failed");
            return StatusCode(StatusCodes.Status502BadGateway, new
            {
                detail = result.ErrorMessage ?? "iyzico güvenli ödeme bağlantısı oluşturamadı."
            });
        }

        await database.UpdateAsync<FirebaseGoldOrderRecord>($"goldOrders/{orderId}", current =>
            current with { Token = result.Token, Status = "pending" });
        return Ok(new CheckoutStartResponse(paymentPage.ToString()));
    }

    [AllowAnonymous]
    [HttpPost("iyzico/callback")]
    public async Task<IActionResult> IyzicoCallback([FromQuery] string orderId, [FromForm] string? token)
    {
        if (!Regex.IsMatch(orderId, @"^[a-fA-F0-9]{32}$") ||
            string.IsNullOrWhiteSpace(token) ||
            await database.GetAsync<FirebaseGoldOrderRecord>($"goldOrders/{orderId}") is not { } order ||
            !string.Equals(order.Token, token, StringComparison.Ordinal))
            return PaymentRedirect("basarisiz");
        if (order.Status == "paid") return PaymentRedirect("basarili");

        IyzicoRetrieveResponse result;
        try
        {
            result = await iyzico.PostAsync<IyzicoRetrieveResponse>(RetrievePath, new { locale = "tr", token });
        }
        catch (IyzicoApiException exception)
        {
            logger.LogWarning(exception, "Could not verify iyzico payment for order {OrderId}; keeping it pending.", orderId);
            await UpdateOrderStatusAsync(orderId, "pending");
            return PaymentRedirect("beklemede");
        }

        if (!string.Equals(result.Status, "success", StringComparison.OrdinalIgnoreCase))
        {
            await UpdateOrderStatusAsync(orderId, "failed");
            return PaymentRedirect("basarisiz");
        }
        if (result.FraudStatus == 0)
        {
            await UpdateOrderStatusAsync(orderId, "pending");
            return PaymentRedirect("beklemede");
        }

        var verified = result.FraudStatus == 1 &&
            string.Equals(result.PaymentStatus, "SUCCESS", StringComparison.OrdinalIgnoreCase) &&
            string.Equals(result.BasketId, order.Id, StringComparison.Ordinal) &&
            string.Equals(result.Token, token, StringComparison.Ordinal) &&
            string.Equals(result.Currency, "TRY", StringComparison.OrdinalIgnoreCase) &&
            result.Price == order.Price &&
            result.PaidPrice == order.Price;
        if (!verified)
        {
            await UpdateOrderStatusAsync(orderId, "failed");
            return PaymentRedirect("basarisiz");
        }

        await wallet.CreditAsync(order.AccountId, order.Gold, $"purchase:{order.Id}", $"{order.Gold} altın paketi satın alımı");
        await UpdateOrderStatusAsync(orderId, "paid");
        return PaymentRedirect("basarili");
    }

    private IActionResult PaymentRedirect(string result)
    {
        var returnUrl = configuration["Iyzico:ReturnUrl"];
        if (!Uri.TryCreate(returnUrl, UriKind.Absolute, out var destination) || destination.Scheme != Uri.UriSchemeHttps)
            return StatusCode(StatusCodes.Status503ServiceUnavailable, "iyzico dönüş adresi HTTPS olarak yapılandırılmamış.");
        return Redirect(QueryHelpers.AddQueryString(destination.ToString(), "odeme", result));
    }

    private async Task UpdateOrderStatusAsync(string orderId, string status)
    {
        await database.UpdateAsync<FirebaseGoldOrderRecord>($"goldOrders/{orderId}", current =>
            current with { Status = status });
    }

    private static bool TryValidateBuyer(CreateGoldCheckoutRequest request, out string error)
    {
        if (!HasLength(request.FirstName, 2, 50) || !HasLength(request.LastName, 2, 50))
            error = "Ad ve soyad 2-50 karakter arasında olmalı.";
        else if (!Regex.IsMatch(request.IdentityNumber ?? "", @"^\d{11}$"))
            error = "iyzico ödemesi için 11 haneli T.C. kimlik numarası gerekli.";
        else if (!IsTurkishMobileNumber(request.Phone))
            error = "Türkiye cep telefonu numaranı +90 ile veya 05xx biçiminde gir.";
        else if (!HasLength(request.Address, 10, 200))
            error = "Fatura adresi 10-200 karakter arasında olmalı.";
        else if (!HasLength(request.City, 2, 50))
            error = "Şehir adı 2-50 karakter arasında olmalı.";
        else
        {
            error = "";
            return true;
        }
        return false;
    }

    private static bool HasLength(string? value, int min, int max) =>
        value?.Trim().Length is { } length && length >= min && length <= max;

    private static bool IsTurkishMobileNumber(string? phone)
    {
        var digits = Regex.Replace(phone ?? "", @"\D", "");
        return digits.Length == 12 && digits.StartsWith("905", StringComparison.Ordinal) ||
            digits.Length == 11 && digits.StartsWith("05", StringComparison.Ordinal) ||
            digits.Length == 10 && digits.StartsWith("5", StringComparison.Ordinal);
    }

    private static string NormalizeTurkishPhone(string phone)
    {
        var digits = Regex.Replace(phone, @"\D", "");
        if (digits.StartsWith("0", StringComparison.Ordinal) && digits.Length == 11)
            digits = digits[1..];
        if (digits.Length == 10) digits = $"90{digits}";
        return $"+{digits}";
    }
}

public sealed record CreateGoldCheckoutRequest(
    string PackageId,
    string FirstName,
    string LastName,
    string IdentityNumber,
    string Phone,
    string Address,
    string City);

public sealed record CheckoutStartResponse(string PaymentUrl);
public sealed record IyzicoInitializeResponse(string? Status, string? Token, string? PaymentPageUrl, string? ErrorMessage);
public sealed record IyzicoRetrieveResponse(
    string? Status,
    string? PaymentStatus,
    string? Token,
    string? BasketId,
    string? Currency,
    decimal Price,
    decimal PaidPrice,
    int? FraudStatus);
public sealed record FirebaseGoldOrderRecord(
    string Id,
    Guid AccountId,
    string PackageId,
    int Gold,
    decimal Price,
    string Token,
    string Status,
    long CreatedAt);
