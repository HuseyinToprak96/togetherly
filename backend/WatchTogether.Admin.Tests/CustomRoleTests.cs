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
        var oldNamedAdmin = Guid.NewGuid();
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
            [$"accounts/{delegated:N}"] = Account(delegated),
            [$"customRoles/catalog/roles/{oldNamedAdmin:N}"] = new CustomRole(oldNamedAdmin, "Admin", "#112233"),
            [$"moderation/admins/{delegated:N}"] = new FirebaseDelegatedAdminRecord(delegated, admin, 0, ["members"])
        });

        Check(!await moderation.IsAdministratorAsync(delegated) &&
              !await moderation.CanAccessAdminMenuAsync(delegated, "members"),
            "legacy administrator records do not grant access");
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
        Check(await controller.Create(new("Admin", "#123456"), default) is BadRequestObjectResult, "the system role name is reserved");
        Check(await controller.SetAccountRoles(member, new([oldNamedAdmin]), default) is NoContentResult &&
              !await moderation.IsAdministratorAsync(member), "an older custom role named Admin does not grant admin identity");
        var roleList = (CustomRole[])((OkObjectResult)await controller.List(default)).Value!;
        Check(roleList.Single(item => item.Id == RoleAuthorizationStore.AdminRoleId).IsSystem &&
              !roleList.Single(item => item.Id == oldNamedAdmin).IsSystem,
            "the system Admin role is distinguishable from an older custom role with the same name");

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
        Check(await controller.SetAccountRoles(guest, new([RoleAuthorizationStore.AdminRoleId]), default) is BadRequestObjectResult,
            "guest cannot receive the system admin role");
        Check(await controller.SetMenus(role.Id, new(["members", "public-rooms"]), default) is OkObjectResult,
            "primary admin can configure role menus");
        await db.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"customRoles/accounts/{delegated:N}"] = new CustomRoleAssignment([role.Id])
        });
        Check(await moderation.GetAccountMenusAsync(delegated) is { Length: 0 } &&
              !await moderation.IsAdministratorAsync(delegated) &&
              !await moderation.CanAccessAdminMenuAsync(delegated, "members") &&
              !(await moderation.GetAccountsWithMenuAsync("members")).Contains(delegated),
            "old personal admin assignments block legacy role access until roles are explicitly reassigned");
        await db.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"customRoles/accounts/{delegated:N}"] = new CustomRoleAssignment([role.Id, RoleAuthorizationStore.AdminRoleId])
        });
        Check(await new RoleAuthorizationStore(db).GetAdminMenusAsync(delegated) is null,
            "legacy admin records also block role-based special room access");
        var legacyAccessController = new ModerationController(db, null!, moderation, null!, null!, null!, null!)
        {
            ControllerContext = Controller(delegated).ControllerContext
        };
        var legacyAccess = (ModerationAccessDto)((OkObjectResult)(await legacyAccessController.Me(default)).Result!).Value!;
        Check(!legacyAccess.IsAdmin && legacyAccess.Menus.Length == 0,
            "legacy administrators receive no panel menus from the access endpoint");
        Check(await controller.SetMenus(role.Id, new(["administrators"]), default) is BadRequestObjectResult &&
              await unauthorized.SetMenus(role.Id, new(["members"]), default) is ForbidResult,
            "primary-only menus and unauthorized edits are rejected");
        Check(!await moderation.IsAdministratorAsync(member) &&
              await moderation.CanAccessAdminMenuAsync(member, "members") &&
              (await moderation.GetAccountsWithMenuAsync("members")).Contains(member) &&
              !await moderation.CanAccessAdminRoomMenuAsync(member, "public-rooms"),
            "role menus grant panel access without admin identity or admin room access");
        var memberAccessController = new ModerationController(db, null!, moderation, null!, null!, null!, null!)
        {
            ControllerContext = Controller(member).ControllerContext
        };
        var memberAccess = (ModerationAccessDto)((OkObjectResult)(await memberAccessController.Me(default)).Result!).Value!;
        Check(!memberAccess.IsAdmin && memberAccess.Menus.Contains("members") && !memberAccess.CanViewGameRooms,
            "menu permissions are exposed without granting admin identity or game-room access");
        var team = (CustomRole)((OkObjectResult)concurrent.Single(result => result is OkObjectResult)).Value!;
        Check(await controller.SetMenus(team.Id, new(["avatars"]), default) is OkObjectResult &&
              await controller.SetAccountRoles(member, new([role.Id, team.Id]), default) is NoContentResult &&
              await moderation.CanAccessAdminMenuAsync(member, "members") &&
              await moderation.CanAccessAdminMenuAsync(member, "avatars") &&
              !await moderation.IsAdministratorAsync(member),
            "multiple ordinary roles combine menu permissions without granting admin identity");
        Check(await controller.SetAccountRoles(member, new([role.Id]), default) is NoContentResult &&
              !await moderation.CanAccessAdminMenuAsync(member, "avatars") &&
              await moderation.CanAccessAdminMenuAsync(member, "members"),
            "removing one role revokes only its menus");
        Check(await controller.SetMenus(RoleAuthorizationStore.AdminRoleId, new(["avatars"]), default) is OkObjectResult &&
              await controller.SetAccountRoles(delegated, new([role.Id, RoleAuthorizationStore.AdminRoleId]), default) is NoContentResult,
            "explicit role assignment clears legacy admin state and allows the new roles to take effect");
        Check(await moderation.IsAdministratorAsync(delegated) &&
              !await moderation.HasLegacyAdminAssignmentAsync(delegated) &&
              await moderation.CanAccessAdminMenuAsync(delegated, "members") &&
              await moderation.CanAccessAdminMenuAsync(delegated, "avatars") &&
              !await moderation.CanAccessAdminMenuAsync(delegated, "gold") &&
              (await moderation.GetAccountsWithMenuAsync("members")).Contains(delegated),
            "admin receives the union of assigned role menus");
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
        Check(listedMember.AvatarId == "fox" &&
              listedMember.Roles.Single() is { } listedRole && listedRole.Id == role.Id &&
              listedRole.Name == role.Name && listedRole.Color == role.Color,
            "member listing includes the persisted avatar and colored role for delegated administrators");
        Check(memberRows.Single(item => item.Id == delegated).Roles.Any(item => item.Id == RoleAuthorizationStore.AdminRoleId),
            "member listing includes the system admin role");
        Check(await controller.SetMenus(role.Id, new([]), default) is OkObjectResult &&
              !await moderation.CanAccessAdminMenuAsync(delegated, "members") &&
              !(await moderation.GetAccountsWithMenuAsync("members")).Contains(delegated) &&
              !await moderation.CanAccessAdminMenuAsync(member, "members"),
            "changing a role immediately revokes its menus");
        Check(await controller.SetAccountRoles(delegated, new([role.Id]), default) is NoContentResult &&
              !await moderation.IsAdministratorAsync(delegated) &&
              (await moderation.GetProtectedAdminAccountsAsync()).Contains(delegated),
            "removing the admin role revokes access and preserves audit privacy");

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
