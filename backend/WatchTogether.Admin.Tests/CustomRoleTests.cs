using System.Security.Claims;
using Google.Apis.Auth.OAuth2;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Configuration;
using WatchTogether.Api.Controllers;
using WatchTogether.Api.Moderation;
using WatchTogether.Infrastructure.Persistence;

internal static class CustomRoleTests
{
    public static async Task Run()
    {
        var admin = Guid.NewGuid();
        var member = Guid.NewGuid();
        var guest = Guid.NewGuid();
        var bot = Guid.NewGuid();
        var delegated = Guid.NewGuid();
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Firebase:DatabaseUrl"] = "https://example.test",
            ["Moderation:AdminAccountIds:0"] = admin.ToString()
        }).Build();
        var handler = new FakeFirebase();
        var db = new FirebaseRealtimeDatabase(new HttpClient(handler), GoogleCredential.FromAccessToken("test"), config);
        var moderation = new ModerationService(db, config);
        var controller = Controller(admin);
        var unauthorized = Controller(member);
        await db.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"accounts/{member:N}"] = Account(member) with { AvatarId = "fox" },
            [$"accounts/{guest:N}"] = Account(guest) with { IsGuest = true },
            [$"accounts/{bot:N}"] = Account(bot) with { IsBot = true },
            [$"moderation/admins/{delegated:N}"] = new FirebaseDelegatedAdminRecord(delegated, admin, 0, ["members"])
        });

        Check(await unauthorized.List(default) is ForbidResult, "non-admin cannot list roles");
        Check(await unauthorized.Create(new("x", "#123456"), default) is ForbidResult, "non-admin cannot create roles");
        Check(await unauthorized.GetAccountRoles(member, default) is ForbidResult, "non-admin cannot read assignments");
        Check(await unauthorized.SetAccountRoles(member, new([]), default) is ForbidResult, "non-admin cannot assign roles");
        Check(await Controller(delegated).SetAccountRoles(member, new([]), default) is ForbidResult,
            "delegated administrators cannot assign roles");
        Check(await controller.Create(new("  ", "#123456"), default) is BadRequestObjectResult, "empty names are rejected");
        Check(await controller.Create(new(new string('x', 51), "#123456"), default) is BadRequestObjectResult, "long names are rejected");
        Check(await controller.Create(new("Satır\nSonu", "#123456"), default) is BadRequestObjectResult, "control characters are rejected");
        Check(await controller.Create(new("Rol", "red"), default) is BadRequestObjectResult, "invalid colors are rejected");
        Check(await controller.Create(new("Rol", "#123456\n"), default) is BadRequestObjectResult, "colors cannot contain trailing characters");

        var created = (OkObjectResult)await controller.Create(new("  Destek  ", "#abcdef"), default);
        var role = (CustomRole)created.Value!;
        Check(role.Name == "Destek" && role.Color == "#ABCDEF", "name is trimmed and color is normalized");
        Check(await controller.Create(new("destek", "#abcdef"), default) is BadRequestObjectResult, "duplicate names are rejected");
        var concurrent = await Task.WhenAll(Enumerable.Range(0, 2).Select(_ => Controller(admin).Create(new("Ekip", "#123456"), default)));
        Check(concurrent.Count(result => result is OkObjectResult) == 1 &&
              concurrent.Count(result => result is BadRequestObjectResult) == 1, "concurrent duplicate creation is rejected");

        Check(await controller.SetAccountRoles(member, new([Guid.NewGuid()]), default) is BadRequestObjectResult,
            "unknown roles are rejected");
        Check(await controller.SetAccountRoles(member, new([role.Id, role.Id]), default) is BadRequestObjectResult,
            "duplicate assignments are rejected");
        Check(await controller.SetAccountRoles(member, new(Enumerable.Range(0, 21).Select(_ => Guid.NewGuid()).ToArray()), default)
              is BadRequestObjectResult, "too many assignments are rejected");
        Check(await controller.SetAccountRoles(bot, new([role.Id]), default) is NotFoundObjectResult, "bot assignments are rejected");
        Check(await controller.SetAccountRoles(Guid.NewGuid(), new([role.Id]), default) is NotFoundObjectResult, "missing accounts are rejected");
        Check(await controller.SetAccountRoles(member, new([role.Id]), default) is NoContentResult, "role can be assigned");
        Check(await controller.SetAccountRoles(guest, new([role.Id]), default) is NoContentResult, "guest can receive a role");
        var persisted = (OkObjectResult)await Controller(admin).GetAccountRoles(member, default);
        Check(((Guid[])persisted.Value!).SequenceEqual([role.Id]), "assignment persists across controller instances");
        Check(!await moderation.IsAdministratorAsync(member), "a custom role does not grant admin access");
        var membersController = new AdminAnalyticsController(db, moderation, null!, null!, null!, null!, null!)
        {
            ControllerContext = Controller(delegated).ControllerContext
        };
        var membersResult = (OkObjectResult)await membersController.Members(null, cancellationToken: default);
        var memberRows = (AdminMemberDto[])membersResult.Value!.GetType().GetProperty("members")!.GetValue(membersResult.Value)!;
        var listedMember = memberRows.Single(item => item.Id == member);
        Check(listedMember.AvatarId == "fox" && listedMember.Roles.Single() == role,
            "member listing includes the persisted avatar and colored role for delegated administrators");

        handler.FailNextPatch = true;
        try
        {
            await controller.SetAccountRoles(member, new([]), default);
            throw new Exception("A failed assignment update must be surfaced.");
        }
        catch (HttpRequestException) { }
        persisted = (OkObjectResult)await controller.GetAccountRoles(member, default);
        Check(((Guid[])persisted.Value!).SequenceEqual([role.Id]), "failed update does not remove existing roles");
        Check(await controller.SetAccountRoles(member, new([]), default) is NoContentResult, "role can be removed");
        persisted = (OkObjectResult)await controller.GetAccountRoles(member, default);
        Check(((Guid[])persisted.Value!).Length == 0, "removed role no longer appears");

        AdminCustomRolesController Controller(Guid actor) => new(db, moderation)
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, actor.ToString())], "test"))
                }
            }
        };
        static FirebaseAccountRecord Account(Guid id) => new(id, "", "", "Test", "", 0);
        static void Check(bool condition, string message)
        {
            if (!condition) throw new Exception($"Custom roles: {message}");
        }
        Console.WriteLine("PASS custom role management");
    }
}
