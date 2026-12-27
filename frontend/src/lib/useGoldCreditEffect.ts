import { useEffect, useLayoutEffect, useRef, useState } from 'react'

type CreditEffect = { accountId: string; amount: number; shown: number; remaining: number; id: number }

export function useGoldCreditEffect(accountId: string | null | undefined, balance: number | null | undefined) {
  const previous = useRef<{ accountId: string; balance: number } | null>(null)
  const active = useRef<CreditEffect | null>(null)
  const timer = useRef<number | null>(null)
  const sequence = useRef(0)
  const [effect, setEffect] = useState<CreditEffect | null>(null)

  useLayoutEffect(() => {
    const stop = () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
      timer.current = null
    }
    if (!accountId || typeof balance !== 'number' || !Number.isFinite(balance)) {
      previous.current = null
      active.current = null
      stop()
      return
    }
    const last = previous.current
    previous.current = { accountId, balance }
    if (!last || last.accountId !== accountId || balance < last.balance) {
      active.current = null
      stop()
      // oxlint-disable-next-line react/set-state-in-effect
      setEffect(null)
      return
    }
    if (balance === last.balance) return

    stop()
    const shown = active.current?.accountId === accountId ? active.current.shown : last.balance
    const next: CreditEffect = {
      accountId, shown, remaining: balance - shown, amount: balance - last.balance, id: ++sequence.current,
    }
    active.current = next
    // oxlint-disable-next-line react/set-state-in-effect
    setEffect(next)
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      active.current = { ...next, shown: balance, remaining: next.amount }
      // oxlint-disable-next-line react/set-state-in-effect
      setEffect(active.current)
      timer.current = window.setTimeout(() => { active.current = null; setEffect(null) }, 2000)
      return
    }
    const step = Math.max(1, Math.ceil(next.remaining / 60))
    const advance = () => {
      const current = active.current
      if (!current || current.id !== next.id) return
      const transferred = Math.min(step, current.remaining)
      const updated = { ...current, shown: current.shown + transferred, remaining: current.remaining - transferred }
      active.current = updated
      setEffect(updated)
      timer.current = updated.remaining > 0
        ? window.setTimeout(advance, 30)
        : window.setTimeout(() => { active.current = null; setEffect(null); timer.current = null }, 650)
    }
    timer.current = window.setTimeout(advance, 250)
  }, [accountId, balance])

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current)
  }, [])

  return typeof balance === 'number' && effect?.accountId === accountId ? effect : null
}
