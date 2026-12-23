import { useCallback, useEffect, useRef, useState } from 'react'
import { RoomSeatAvatars } from './RoomSeatAvatars'

export function RoomMembersCarousel({ members, capacity, onJoin }: {
  members: { displayName: string; avatarId?: string | null }[]
  capacity?: number | null
  onJoin?: () => void
}) {
  const stripRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ pointerId: number; startX: number; startScrollLeft: number } | null>(null)
  const draggedRef = useRef(false)
  const resumeTimerRef = useRef<number | null>(null)
  const [paused, setPaused] = useState(false)
  const [hasOverflow, setHasOverflow] = useState(false)
  const memberSignature = `${capacity ?? ''}\u0000${members.map((member) => member.displayName).join('\u0000')}`

  const clearResumeTimer = useCallback(() => {
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current)
      resumeTimerRef.current = null
    }
  }, [])

  const pauseAutoScroll = () => {
    clearResumeTimer()
    setPaused(true)
  }

  const resumeAutoScrollAfterInteraction = () => {
    clearResumeTimer()
    resumeTimerRef.current = window.setTimeout(() => {
      resumeTimerRef.current = null
      setPaused(false)
    }, 2200)
  }

  const pauseAutoScrollTemporarily = () => {
    pauseAutoScroll()
    resumeAutoScrollAfterInteraction()
  }

  useEffect(() => {
    const strip = stripRef.current
    if (!strip) return
    const measureOverflow = () => {
      const overflowing = strip.scrollWidth > strip.clientWidth + 1
      setHasOverflow(overflowing)
      if (!overflowing) {
        clearResumeTimer()
        setPaused(false)
        strip.scrollLeft = 0
      }
    }
    measureOverflow()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measureOverflow)
    observer?.observe(strip)
    strip.childNodes.forEach((child) => {
      if (child instanceof HTMLElement) observer?.observe(child)
    })
    window.addEventListener('resize', measureOverflow)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measureOverflow)
    }
  }, [clearResumeTimer, memberSignature])

  useEffect(() => () => clearResumeTimer(), [clearResumeTimer])

  useEffect(() => {
    const strip = stripRef.current
    if (!hasOverflow || paused || !strip || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let frame = 0
    let lastTime = 0
    let position = strip.scrollLeft
    let direction = 1
    const step = (time: number) => {
      if (lastTime) {
        const maxScroll = strip.scrollWidth - strip.clientWidth
        if (maxScroll > 0) {
          const next = position + direction * Math.min(time - lastTime, 50) * 0.012
          if (next >= maxScroll) {
            position = maxScroll
            strip.scrollLeft = position
            direction = -1
          } else if (next <= 0) {
            position = 0
            strip.scrollLeft = position
            direction = 1
          } else {
            position = next
            strip.scrollLeft = position
          }
        }
      }
      lastTime = time
      frame = window.requestAnimationFrame(step)
    }
    frame = window.requestAnimationFrame(step)
    return () => window.cancelAnimationFrame(frame)
  }, [hasOverflow, paused])

  return (
    <div className={`private-room-members-wrap${hasOverflow ? ' is-auto-scrolling' : ''}`}>
      <div
        ref={stripRef}
        className="private-room-members"
        role="region"
        tabIndex={0}
        aria-label={capacity != null ? 'Oda koltukları' : 'Sesteki kişiler'}
        onPointerDown={(event) => {
          pauseAutoScroll()
          draggedRef.current = false
          if (event.pointerType !== 'mouse') return
          dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startScrollLeft: event.currentTarget.scrollLeft }
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          if (dragRef.current?.pointerId === event.pointerId) {
            if (Math.abs(event.clientX - dragRef.current.startX) > 5) draggedRef.current = true
            event.currentTarget.scrollLeft = dragRef.current.startScrollLeft - (event.clientX - dragRef.current.startX)
          }
        }}
        onPointerUp={() => {
          dragRef.current = null
          resumeAutoScrollAfterInteraction()
        }}
        onPointerCancel={() => {
          dragRef.current = null
          resumeAutoScrollAfterInteraction()
        }}
        onWheel={pauseAutoScrollTemporarily}
        onClick={(event) => {
          if (draggedRef.current) { event.preventDefault(); event.stopPropagation() }
          else onJoin?.()
        }}
        onKeyDown={(event) => {
          if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) {
            pauseAutoScrollTemporarily()
          }
        }}
      >
        <RoomSeatAvatars members={members} capacity={capacity ?? members.length} />
      </div>
    </div>
  )
}
