import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { clampMinimizedRoomTop } from './minimizedRoomPosition'

export function useMinimizedBarPosition<T extends HTMLElement = HTMLElement>(enabled = true) {
  const barRef = useRef<T>(null)
  const drag = useRef<{ pointerId: number; startY: number; startTop: number } | null>(null)
  const [top, setTop] = useState<number | null>(null)
  const clamp = useCallback((value: number) =>
    clampMinimizedRoomTop(value, window.innerHeight, barRef.current?.offsetHeight ?? 0), [])

  useEffect(() => {
    if (!enabled) return
    const handleResize = () => setTop((current) => current === null ? null : clamp(current))
    handleResize()
    window.addEventListener('resize', handleResize)
    return () => {
      drag.current = null
      window.removeEventListener('resize', handleResize)
    }
  }, [enabled, clamp])

  const startDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (!enabled || !event.isPrimary || event.button !== 0 || !barRef.current) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { pointerId: event.pointerId, startY: event.clientY, startTop: barRef.current.getBoundingClientRect().top }
  }
  const moveDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return
    setTop(clamp(drag.current.startTop + event.clientY - drag.current.startY))
  }
  const endDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.pointerId === event.pointerId) drag.current = null
  }
  const moveByKeyboard = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!enabled || event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    const currentTop = barRef.current?.getBoundingClientRect().top ?? 0
    setTop(clamp(currentTop + (event.key === 'ArrowUp' ? -20 : 20)))
  }
  const style: CSSProperties | undefined = enabled && top !== null ? { top, bottom: 'auto' } : undefined
  return {
    barRef,
    style,
    dragHandlers: {
      onPointerDown: startDrag, onPointerMove: moveDrag, onPointerUp: endDrag,
      onPointerCancel: endDrag, onLostPointerCapture: endDrag, onKeyDown: moveByKeyboard,
    },
  }
}
