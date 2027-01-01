# Single-container build: React frontend is built into the API's wwwroot and served by ASP.NET Core.
FROM node:22-alpine AS web
WORKDIR /src/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api
WORKDIR /src
COPY backend/ backend/
COPY --from=web /src/frontend/src/lib/newYearWishes.json frontend/src/lib/newYearWishes.json
COPY --from=web /src/backend/WatchTogether.Api/wwwroot backend/WatchTogether.Api/wwwroot
RUN dotnet publish backend/WatchTogether.Api -c Release -o /app

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=api /app .
ENV ASPNETCORE_ENVIRONMENT=Production
# Render provides $PORT; default to 8080 elsewhere.
CMD ["sh", "-c", "ASPNETCORE_HTTP_PORTS=${PORT:-8080} dotnet WatchTogether.Api.dll"]