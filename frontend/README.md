# GatherMates frontend

React 19 + TypeScript + Vite.

```powershell
npm install
npm run dev     # http://localhost:5173 (API: http://localhost:5287 proxy)
npm run build   # ../backend/WatchTogether.Api/wwwroot içine derler
npm run lint
```

- `src/components/` — `Lobby`, `Room`, `Player` (senkron motoru), `CallPanel`, `Chat`, `Queue`, `CountdownOverlay`
- `src/lib/players.ts` — YouTube, Spotify, SoundCloud, Vimeo, Twitch, HTML5 ve eklenti (Netflix vb.) oynatıcılarını ortak bir arayüze saran adaptörler
- `src/lib/useRoom.ts` — SignalR bağlantısı ve oda durumu
- `src/lib/useCall.ts` — WebRTC mesh ses/görüntü ("perfect negotiation")
- `src/lib/extension.ts` — GatherMates Sync eklentisiyle `postMessage` köprüsü
- `src/components/YouTubeSearch.tsx` — YouTube araması ve bulunan videoları odaya ekleme

Ortam değişkenleri: `VITE_API_URL` (API farklı bir adresteyse), `VITE_API_PROXY` (dev proxy hedefi).