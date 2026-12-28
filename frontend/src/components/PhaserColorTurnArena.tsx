import { useEffect, useRef, useState } from 'react'
import type PhaserTypes from 'phaser'

export function PhaserColorTurnArena() {
  const containerRef = useRef<HTMLDivElement>(null)
  const [loadError, setLoadError] = useState(false)

  useEffect(() => {
    const parent = containerRef.current
    if (!parent) return
    let cancelled = false
    let destroy: (() => void) | undefined

    void import('phaser').then(({ default: Phaser }) => {
      if (cancelled) return

      class ColorTurnArenaScene extends Phaser.Scene {
        private board?: PhaserTypes.GameObjects.Graphics

        constructor() {
          super('color-turn-arena')
        }

        create() {
          this.board = this.add.graphics()
          this.scale.on(Phaser.Scale.Events.RESIZE, this.drawTable, this)
          this.drawTable()
        }

        private drawTable() {
          const board = this.board
          if (!board) return

          const width = this.scale.width
          const height = this.scale.height
          const centerX = width * 0.5
          const centerY = height * 0.52
          const tableWidth = width * 0.88
          const tableHeight = height * 0.82
          const feltWidth = tableWidth * 0.91
          const feltHeight = tableHeight * 0.78

          board.clear()
          board.fillStyle(0x130d22, 1)
          board.fillRect(0, 0, width, height)

          board.fillStyle(0xffc653, 0.11)
          board.fillCircle(width * 0.18, height * 0.22, Math.min(width, height) * 0.16)
          board.fillStyle(0x9a4fe2, 0.16)
          board.fillCircle(width * 0.82, height * 0.24, Math.min(width, height) * 0.18)
          board.fillStyle(0x522780, 0.2)
          board.fillEllipse(centerX, centerY, tableWidth * 1.07, tableHeight * 1.08)

          board.fillStyle(0x080610, 0.55)
          board.fillEllipse(centerX, centerY + height * 0.035, tableWidth, tableHeight)
          board.fillStyle(0x3e1a3e, 1)
          board.fillEllipse(centerX, centerY, tableWidth, tableHeight)
          board.lineStyle(Math.max(3, width * 0.008), 0x9e5a56, 1)
          board.strokeEllipse(centerX, centerY, tableWidth, tableHeight)
          board.fillStyle(0x74404f, 1)
          board.fillEllipse(centerX, centerY - height * 0.012, tableWidth * 0.97, tableHeight * 0.93)
          board.lineStyle(Math.max(2, width * 0.005), 0xf0b875, 0.88)
          board.strokeEllipse(centerX, centerY - height * 0.012, tableWidth * 0.97, tableHeight * 0.93)

          board.fillStyle(0x32174f, 1)
          board.fillEllipse(centerX, centerY - height * 0.014, feltWidth, feltHeight)
          board.lineStyle(Math.max(2, width * 0.004), 0xe7a66f, 0.85)
          board.strokeEllipse(centerX, centerY - height * 0.014, feltWidth, feltHeight)
          board.fillStyle(0x51277e, 0.58)
          board.fillEllipse(centerX, centerY - height * 0.025, feltWidth * 0.95, feltHeight * 0.91)
          board.lineStyle(1, 0xc98fe3, 0.28)
          board.strokeEllipse(centerX, centerY - height * 0.025, feltWidth * 0.95, feltHeight * 0.91)

          board.lineStyle(Math.max(3, width * 0.006), 0xffc83d, 0.42)
          board.beginPath()
          board.arc(centerX, centerY, Math.min(width, height) * 0.19, -2.7, -1.35)
          board.strokePath()
          board.beginPath()
          board.arc(centerX, centerY, Math.min(width, height) * 0.19, 0.45, 1.8)
          board.strokePath()

          for (let index = 0; index < 18; index++) {
            const x = width * ((index * 37 % 89 + 5) / 100)
            const y = height * ((index * 23 % 73 + 12) / 100)
            const radius = index % 4 === 0 ? 2 : 1
            board.fillStyle(index % 3 === 0 ? 0xffdf8d : 0xe6b3ff, 0.24)
            board.fillCircle(x, y, radius)
          }
        }
      }

      const game = new Phaser.Game({
        type: Phaser.AUTO,
        parent,
        width: 900,
        height: 520,
        transparent: true,
        scene: [ColorTurnArenaScene],
        scale: { mode: Phaser.Scale.RESIZE },
        render: { antialias: true, roundPixels: true },
      })
      destroy = () => game.destroy(true)
      game.events.once(Phaser.Core.Events.READY, () => game.canvas.setAttribute('aria-hidden', 'true'))
    }).catch(() => {
      if (cancelled) return
      setLoadError(true)
    })

    return () => {
      cancelled = true
      destroy?.()
    }
  }, [])

  return <>
    <div ref={containerRef} className="color-turn-phaser-arena" aria-hidden="true" />
    {loadError && <p className="color-turn-phaser-error" role="alert">Masa görüntüsü yüklenemedi; kartlarla oynamaya devam edebilirsin.</p>}
  </>
}
