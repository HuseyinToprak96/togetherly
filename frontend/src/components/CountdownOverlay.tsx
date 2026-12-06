import { useEffect, useState } from 'react'
import type { Countdown } from '../lib/types'

export function CountdownOverlay({ countdown, serverOffset, onDone }: { countdown: Countdown; serverOffset: number; onDone: () => void }) {
  const remaining = () => countdown.startsAt - (Date.now() + serverOffset)
  const [ms, setMs] = useState(remaining)

  useEffect(() => {
    const timer = window.setInterval(() => {
      const left = countdown.startsAt - (Date.now() + serverOffset)
      setMs(left)
      if (left < -1500) onDone()
    }, 100)
    return () => window.clearInterval(timer)
  }, [countdown, serverOffset, onDone])

  return (
    <div className="countdown-overlay">
      <small>{countdown.by} geri sayım başlattı</small>
      <strong key={Math.ceil(ms / 1000)}>{ms > 0 ? Math.ceil(ms / 1000) : 'OYNAT!'}</strong>
      <small>Sıfırda herkes kendi sekmesinde oynat'a bassın</small>
    </div>
  )
}
