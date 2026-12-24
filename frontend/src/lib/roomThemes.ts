import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { API_BASE, getRoomThemes, invalidateRoomThemeCatalogCache, type RoomThemeCatalog } from './api'

const backgrounds: Record<string, string> = {
  aurora: 'repeating-linear-gradient(118deg, transparent 0 42px, #93ffe42e 43px 45px, transparent 46px 86px), radial-gradient(ellipse at 18% 12%, #20d4ad 0%, transparent 48%), radial-gradient(ellipse at 78% 12%, #7462d1 0%, transparent 48%), linear-gradient(145deg, #102641, #101c30)',
  sunset: 'radial-gradient(circle at 76% 32%, #ffd18a 0 7%, transparent 7.5%), linear-gradient(165deg, transparent 58%, #682f594d 58.5% 66%, #2d234d 66.5% 72%, #22243d 72.5%), linear-gradient(155deg, #ab587b, #da805f 45%, #463458 85%)',
  ocean: 'repeating-radial-gradient(ellipse at 50% 110%, transparent 0 23px, #8ee4e83b 24px 26px, transparent 27px 48px), radial-gradient(ellipse at 60% 0%, #43afbb, transparent 55%), linear-gradient(145deg, #164f70, #081f3a)',
  forest: 'repeating-linear-gradient(90deg, transparent 0 48px, #081b1d85 49px 57px, transparent 58px 98px), repeating-conic-gradient(from 48deg at 50% 100%, #7dbb8150 0deg 7deg, transparent 8deg 27deg), radial-gradient(ellipse at 50% 0%, #6d9c6c, #143c36 65%, #101e27)',
  cosmos: 'radial-gradient(circle at 17% 23%, #fff 0 1px, transparent 2px), radial-gradient(circle at 76% 19%, #fff 0 2px, transparent 3px), radial-gradient(circle at 62% 69%, #ffdfff 0 1px, transparent 2px), radial-gradient(circle at 36% 57%, #fff 0 1px, transparent 2px), radial-gradient(ellipse at 55% 40%, #9d64ae, transparent 50%), linear-gradient(140deg, #171c3a, #42245b, #101725)',
  rose: 'repeating-radial-gradient(circle at 82% 25%, transparent 0 12px, #ffd2e436 13px 15px, transparent 16px 27px), repeating-radial-gradient(circle at 15% 88%, transparent 0 18px, #ffd2e42b 19px 21px, transparent 22px 40px), linear-gradient(135deg, #ba6384, #69385e 55%, #2b233c)',
  golden: 'repeating-linear-gradient(45deg, transparent 0 27px, #ffe8ad2e 28px 29px, transparent 30px 56px), repeating-linear-gradient(-45deg, transparent 0 27px, #ffe8ad24 28px 29px, transparent 30px 56px), radial-gradient(ellipse at 75% 15%, #e8b65c, transparent 55%), linear-gradient(145deg, #715039, #292027)',
  lavender: 'repeating-linear-gradient(60deg, #e6d9ff24 0 2px, transparent 2px 38px), repeating-linear-gradient(-60deg, #e6d9ff24 0 2px, transparent 2px 38px), radial-gradient(ellipse at 20% 20%, #b7a3e6, transparent 50%), linear-gradient(140deg, #62548e, #252744)',
  rain: 'repeating-linear-gradient(110deg, transparent 0 20px, #d0eaff55 21px 22px, transparent 23px 42px), linear-gradient(90deg, transparent 48%, #111c2c8a 48% 51%, transparent 51%), linear-gradient(0deg, transparent 45%, #111c2c8a 45% 48%, transparent 48%), radial-gradient(ellipse at 75% 10%, #7896ac, #263a50 60%, #101a2d)',
  ember: 'radial-gradient(circle at 18% 30%, #ffd078 0 2px, transparent 3px), radial-gradient(circle at 71% 28%, #ffc16a 0 2px, transparent 3px), radial-gradient(circle at 57% 60%, #ffa75a 0 1px, transparent 2px), repeating-radial-gradient(ellipse at 50% 110%, transparent 0 30px, #ffae6440 31px 33px, transparent 34px 59px), radial-gradient(ellipse at 50% 100%, #ec8046, #753e46 50%, #241c2a)',
  midnight: 'radial-gradient(circle at 78% 24%, #fff3cc 0 21px, #f8eab950 22px 28px, transparent 43px), radial-gradient(circle, #ffffff 0 1px, transparent 1.6px), radial-gradient(circle, #b9d6ff 0 1px, transparent 1.7px), linear-gradient(160deg, #102245, #25335b 55%, #111629)',
  mountain: 'radial-gradient(circle at 76% 21%, #ffdeb0 0 19px, transparent 20px), linear-gradient(151deg, transparent 54%, #536b80 54.3% 63%, #273e54 63.3%), linear-gradient(207deg, transparent 53%, #708698 53.3% 64%, #30475c 64.3%), linear-gradient(180deg, #b6848c, #53677e 65%, #26384b)',
  sakura: 'radial-gradient(ellipse, #ffe2ed 0 3px, transparent 4px), radial-gradient(ellipse, #ffb7d0 0 2px, transparent 3px), linear-gradient(125deg, #b96c88, #795275 52%, #33304b)',
  artdeco: 'repeating-linear-gradient(45deg, transparent 0 28px, #f6d79480 29px 30px, transparent 31px 58px), repeating-linear-gradient(-45deg, transparent 0 28px, #f6d79480 29px 30px, transparent 31px 58px), repeating-linear-gradient(90deg, transparent 0 56px, #f6d79438 57px 58px, transparent 59px 116px), linear-gradient(140deg, #28464a, #192e38 60%, #141e29)',
  waves: 'repeating-radial-gradient(ellipse at 0% 100%, transparent 0 20px, #ffd2bb65 21px 23px, transparent 24px 43px), repeating-radial-gradient(ellipse at 100% 0%, transparent 0 32px, #ffc8bd45 33px 35px, transparent 36px 68px), linear-gradient(140deg, #cf746c, #9a5266 54%, #443046)',
  'night-lounge': 'url("/room-themes/night-lounge.png")',
  'cloud-dawn': 'url("/room-themes/cloud-dawn.png")',
  'moonlit-lake': 'url("/room-themes/moonlit-lake.png")',
  'ocean-depths': 'url("/room-themes/ocean-depths.png")',
  'lakeside-patio': 'url("/room-themes/lakeside-patio.png")',
  'moonlit-retreat': 'url("/room-themes/moonlit-retreat.png")',
}

export function roomThemeStyle(themeId: string | null | undefined, catalog: RoomThemeCatalog | null): CSSProperties | undefined {
  const theme = catalog?.themes.find((item) => item.id === themeId)
  if (!theme) return undefined
  const image = theme.uploaded && /^upload-[0-9a-f]{32}$/.test(theme.id)
    ? `url("${API_BASE}/api/room-themes/${theme.id}/image")`
    : backgrounds[theme.id]
  const overlay = theme.uploaded ? 'linear-gradient(#10131a99, #10131ac0)' : 'linear-gradient(#10131a70, #10131a99)'
  const backgroundSize = theme.id === 'midnight'
    ? 'cover, cover, 96px 72px, 143px 109px, cover'
    : theme.id === 'sakura' ? 'cover, 75px 56px, 113px 87px, cover' : 'cover'
  return image ? { backgroundImage: `${overlay}, ${image}`, backgroundSize, backgroundPosition: 'center' } : undefined
}

export function useRoomThemes() {
  const [catalog, setCatalog] = useState<RoomThemeCatalog | null>(null)
  const [error, setError] = useState<string | null>(null)
  const revision = useRef(0)
  const refresh = useCallback(() => {
    const request = ++revision.current
    void getRoomThemes().then((result) => {
      if (request === revision.current) { setCatalog(result); setError(null) }
    }).catch((e: unknown) => {
      if (request === revision.current) setError(e instanceof Error ? e.message : 'Oda temaları alınamadı.')
    })
  }, [])
  const onCatalogChanged = useCallback(() => {
    invalidateRoomThemeCatalogCache()
    refresh()
  }, [refresh])
  useEffect(() => {
    const revisionRef = revision
    refresh()
    const timer = window.setInterval(refresh, 30000)
    window.addEventListener('focus', refresh)
    window.addEventListener('togetherly:room-themes-changed', onCatalogChanged)
    return () => {
      revisionRef.current++
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('togetherly:room-themes-changed', onCatalogChanged)
    }
  }, [refresh, onCatalogChanged])
  return { catalog, error, refresh }
}
