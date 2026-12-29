namespace WatchTogether.Application.Contracts;

public static class GameRoomAccess
{
    public static string AccessPath(Guid accountId) => $"gameRooms/access/{accountId:N}";
}
