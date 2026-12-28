import { useEffect, useRef, useState } from 'react'
import type PhaserTypes from 'phaser'
import { Avatar } from '../lib/Avatar'
import type { ColorTurnCard, ColorTurnView, Member } from '../lib/types'

type Props = {
  view: ColorTurnView
  members: Member[]
  me?: string | null
  disabled: boolean
  serverOffset: number
  onPlayCard: (card: ColorTurnCard) => void
  onReadyChange: (ready: boolean) => void
}

export function PhaserColorTurnArena({ view, members, me, disabled, serverOffset, onPlayCard, onReadyChange }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const avatarsRef = useRef<HTMLDivElement>(null)
  const [loadError, setLoadError] = useState(false)
  const [avatarError, setAvatarError] = useState(false)
  const current = useRef({ view, me, disabled, serverOffset, onPlayCard })
  const avatarSources = useRef(new Map<string, string>())
  const knownAvatars = useRef(new Map<string, string | null | undefined>())
  const refresh = useRef<(() => void) | null>(null)
  current.current = { view, me, disabled, serverOffset, onPlayCard }
  for (const id of knownAvatars.current.keys()) {
    if (!view.players.some((player) => player.accountId === id)) knownAvatars.current.delete(id)
  }
  for (const member of members) {
    if (member.accountId && view.players.some((player) => player.accountId === member.accountId))
      knownAvatars.current.set(member.accountId, member.avatarId)
  }

  useEffect(() => {
    refresh.current?.()
  }, [view, me, disabled, serverOffset])

  useEffect(() => {
    const root = avatarsRef.current
    if (!root) return
    const update = () => {
      const next = new Map<string, string>()
      for (const element of root.querySelectorAll<HTMLElement>('[data-account-id]')) {
        const accountId = element.dataset.accountId
        const svg = element.querySelector('svg')
        const image = element.querySelector('img')
        if (!accountId) continue
        if (svg) {
          const clone = svg.cloneNode(true) as SVGElement
          clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
          clone.setAttribute('width', '128')
          clone.setAttribute('height', '128')
          next.set(accountId, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(clone))}`)
        } else if (image?.src) next.set(accountId, image.src)
      }
      if (next.size === avatarSources.current.size &&
        [...next].every(([id, source]) => avatarSources.current.get(id) === source)) return
      avatarSources.current = next
      refresh.current?.()
    }
    update()
    const observer = new MutationObserver(update)
    observer.observe(root, { subtree: true, childList: true, attributes: true })
    return () => observer.disconnect()
  }, [view.players, members])

  useEffect(() => {
    const parent = containerRef.current
    if (!parent) return
    let cancelled = false
    let destroy: (() => void) | undefined

    void import('phaser').then(({ default: Phaser }) => {
      if (cancelled) return
      const pixelRatio = Math.min(2, Math.max(1, window.devicePixelRatio || 1))

      class ColorTurnArenaScene extends Phaser.Scene {
        private board?: PhaserTypes.GameObjects.Graphics
        private objects: PhaserTypes.GameObjects.GameObject[] = []
        private avatars = new Map<string, { source: string; key: string | null }>()
        private active = true
        private textureId = 0

        constructor() {
          super('color-turn-arena')
        }

        private handLayout(count: number) {
          const width = this.scale.width
          const height = this.scale.height
          const h = Math.min(height * 0.18, width * 0.14)
          const w = h * 0.7
          const spacing = Math.min(w * 0.75, (width * 0.66 - w) / Math.max(1, count - 1))
          return { h, w, spacing, first: (width - w - spacing * (count - 1)) / 2, y: height - h - 4 }
        }

        create() {
          this.board = this.add.graphics()
          this.scale.on(Phaser.Scale.Events.RESIZE, this.drawTable, this)
          this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => { this.active = false })
          this.input.on('pointerup', (pointer: PhaserTypes.Input.Pointer) => {
            const state = current.current
            const hand = state.view.hand
            if (state.disabled || !hand.length || state.view.turnAccountId !== state.me) return
            const { h, w, spacing, first, y } = this.handLayout(hand.length)
            const indexAt = (x: number, positionY: number) => {
              if (positionY < y || positionY > y + h || x < first || x > first + spacing * (hand.length - 1) + w) return -1
              return Math.min(hand.length - 1, Math.floor((x - first) / spacing))
            }
            const index = indexAt(pointer.x, pointer.y)
            if (index < 0 || index !== indexAt(pointer.downX, pointer.downY)) return
            const card = hand[index]
            if (state.view.playableCardIds.includes(card.id)) state.onPlayCard(card)
          })
          this.time.addEvent({
            delay: 1000,
            loop: true,
            callback: () => {
              if (!this.input.activePointer.isDown && current.current.view.players.some((player) => player.reconnectUntil != null))
                this.drawTable()
            },
          })
          refresh.current = () => this.drawTable()
          this.drawTable()
          onReadyChange(true)
        }

        private drawTable() {
          const board = this.board
          if (!board) return
          for (const object of this.objects) object.destroy()
          this.objects = []

          const width = this.scale.width
          const height = this.scale.height
          const centerX = width * 0.5
          const centerY = height * 0.63
          const tableWidth = width * 0.8
          const tableHeight = height * 0.52
          const feltWidth = tableWidth * 0.91
          const feltHeight = tableHeight * 0.78
          const text = (x: number, y: number, value: string, size: number, color = '#ffffff') => {
            const label = this.add.text(x, y, value, {
              fontFamily: 'Arial, sans-serif', fontSize: `${Math.max(10 * pixelRatio, Math.round(size))}px`,
              fontStyle: 'bold', color, stroke: '#1b102c', strokeThickness: 2 * pixelRatio,
            }).setOrigin(0.5)
            this.objects.push(label)
            return label
          }

          board.clear()
          board.fillStyle(0x392044, 1)
          board.fillRect(0, 0, width, height)
          board.fillStyle(0x513356, 1)
          board.fillRect(0, height * 0.48, width, height * 0.52)
          board.lineStyle(1, 0xb77d76, 0.35)
          for (let i = 0; i < 7; i++) board.lineBetween(0, height * (0.53 + i * 0.075), width, height * (0.53 + i * 0.075))

          board.fillStyle(0x160f2b, 1)
          board.fillRoundedRect(width * 0.29, height * 0.025, width * 0.42, height * 0.38, 12)
          board.fillStyle(0x253672, 1)
          board.fillRoundedRect(width * 0.305, height * 0.04, width * 0.39, height * 0.35, 8)
          board.fillStyle(0x4156a2, 0.8)
          board.fillRect(width * 0.31, height * 0.23, width * 0.38, height * 0.15)
          for (let i = 0; i < 14; i++) {
            const x = width * (0.315 + i * 0.027)
            const buildingHeight = height * (0.04 + (i * 13 % 8) * 0.01)
            board.fillStyle(i % 2 ? 0x182755 : 0x273b71, 1)
            board.fillRect(x, height * 0.38 - buildingHeight, width * 0.022, buildingHeight)
            board.fillStyle(0xffd184, 0.8)
            for (let j = 0; j < 3; j++) board.fillRect(x + width * 0.005, height * 0.375 - buildingHeight + j * height * 0.03, width * 0.003, height * 0.008)
          }
          board.fillStyle(0x191330, 1)
          board.fillRect(width * 0.495, height * 0.04, width * 0.01, height * 0.35)
          board.fillRect(width * 0.305, height * 0.19, width * 0.39, height * 0.012)
          for (const x of [0.23, 0.77]) {
            board.fillStyle(0x130d22, 1)
            board.fillRect(width * x, 0, width * 0.004, height * 0.07)
            board.fillEllipse(width * x, height * 0.08, width * 0.075, height * 0.055)
            board.fillStyle(0xffbf69, 0.85)
            board.fillEllipse(width * x, height * 0.093, width * 0.06, height * 0.012)
          }
          for (const x of [0.07, 0.75]) {
            board.fillStyle(0x2d183b, 1)
            board.fillRoundedRect(width * x, height * 0.31, width * 0.19, height * 0.17, 10)
            board.fillStyle(0x714986, 1)
            board.fillRoundedRect(width * (x + 0.01), height * 0.3, width * 0.17, height * 0.12, 8)
            board.fillStyle(0xa2739d, 1)
            board.fillRoundedRect(width * (x + 0.025), height * 0.37, width * 0.055, height * 0.045, 4)
          }
          board.fillStyle(0x8e6271, 1)
          board.fillRoundedRect(width * 0.81, height * 0.22, width * 0.1, height * 0.1, 3)
          board.fillStyle(0x24182c, 1)
          board.fillRect(width * 0.82, height * 0.23, width * 0.08, height * 0.075)
          board.fillStyle(0xffa442, 1)
          board.fillTriangle(width * 0.825, height * 0.3, width * 0.86, height * 0.24, width * 0.895, height * 0.3)
          board.fillStyle(0xffe68a, 1)
          board.fillTriangle(width * 0.845, height * 0.3, width * 0.86, height * 0.265, width * 0.875, height * 0.3)
          board.lineStyle(Math.max(2, width * 0.003), 0xf879ff, 1)
          board.strokePoints([
            new Phaser.Geom.Point(width * 0.81, height * 0.1),
            new Phaser.Geom.Point(width * 0.83, height * 0.16),
            new Phaser.Geom.Point(width * 0.86, height * 0.1),
            new Phaser.Geom.Point(width * 0.89, height * 0.16),
            new Phaser.Geom.Point(width * 0.91, height * 0.1),
            new Phaser.Geom.Point(width * 0.9, height * 0.19),
            new Phaser.Geom.Point(width * 0.82, height * 0.19),
          ], true)
          for (const x of [0.025, 0.94]) {
            board.fillStyle(0xc9a59f, 1)
            board.fillRoundedRect(width * x, height * 0.36, width * 0.04, height * 0.11, 3)
            board.fillStyle(0x2b614d, 1)
            for (let i = 0; i < 5; i++) board.fillEllipse(width * (x + 0.02 + (i - 2) * 0.009), height * (0.32 - (i % 2) * 0.04), width * 0.026, height * 0.085)
          }
          board.fillStyle(0x291734, 0.75)
          board.fillEllipse(centerX, height * 0.72, width * 0.96, height * 0.48)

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

          const state = current.current
          const game = state.view
          for (const [id, avatar] of this.avatars) {
            if (game.players.some((player) => player.accountId === id) && avatarSources.current.get(id) === avatar.source) continue
            if (avatar.key) this.textures.remove(avatar.key)
            this.avatars.delete(id)
          }
          const cardColors = { red: 0xd8273e, yellow: 0xe4b321, green: 0x16995a, blue: 0x2266ca }
          const symbols = { number: '', skip: '⊘', reverse: '↔', 'draw-two': '+2', wild: '✦', 'wild-four': '+4' }
          const drawCard = (card: ColorTurnCard | null, x: number, y: number, w: number, h: number, playable = false, muted = false, hand = false) => {
            const special = card !== null && card.kind !== 'number'
            board.fillStyle(0x100b1b, 0.55)
            board.fillRoundedRect(x + 2, y + 3, w, h, 5)
            board.fillStyle(playable || special ? 0xffdc6a : 0xf9f6f1, 1)
            board.fillRoundedRect(x, y, w, h, 5)
            board.fillStyle(card?.color ? cardColors[card.color] : 0x221a31, 1)
            board.fillRoundedRect(x + w * 0.07, y + h * 0.05, w * 0.86, h * 0.9, 4)
            if (card && !card.color) {
              board.fillStyle(cardColors.red, 1)
              board.fillTriangle(x + w * 0.1, y + h * 0.08, x + w * 0.9, y + h * 0.08, x + w * 0.5, y + h * 0.5)
              board.fillStyle(cardColors.blue, 1)
              board.fillTriangle(x + w * 0.9, y + h * 0.08, x + w * 0.9, y + h * 0.92, x + w * 0.5, y + h * 0.5)
              board.fillStyle(cardColors.green, 1)
              board.fillTriangle(x + w * 0.9, y + h * 0.92, x + w * 0.1, y + h * 0.92, x + w * 0.5, y + h * 0.5)
              board.fillStyle(cardColors.yellow, 1)
              board.fillTriangle(x + w * 0.1, y + h * 0.92, x + w * 0.1, y + h * 0.08, x + w * 0.5, y + h * 0.5)
            }
            board.lineStyle(2, 0xffffff, 0.8)
            board.strokeEllipse(x + w * 0.5, y + h * 0.5, w * 0.7, h * 0.65)
            if (special) {
              board.lineStyle(playable ? 3 * pixelRatio : 2 * pixelRatio, playable ? 0xffed86 : 0xf3cb72, 0.95)
              board.strokeRoundedRect(x + w * 0.035, y + h * 0.025, w * 0.93, h * 0.95, 6 * pixelRatio)
            }
            if (muted) {
              board.fillStyle(0x140e20, 0.48)
              board.fillRoundedRect(x + w * 0.07, y + h * 0.05, w * 0.86, h * 0.9, 4)
            }
            const symbol = !card ? '✦' : card.kind === 'number' ? String(card.number) : symbols[card.kind]
            text(x + w * 0.5, y + h * 0.5, symbol, w * 0.48, muted ? '#bcb1c7' : '#ffffff')
            if (card?.kind !== 'number' && hand && playable && special) {
              const labels = { skip: 'ATLA', reverse: 'YÖN', 'draw-two': '+2', wild: 'RENK', 'wild-four': '+4' }
              text(x + w * 0.5, y + h * 0.78, labels[card.kind], w * 0.18, '#fff1a8')
            }
          }
          if (game.topCard) {
            const w = width * 0.095
            const h = height * 0.18
            drawCard(null, width * 0.37, height * 0.50, w, h)
            const topCard = game.topCard.color === null && game.color ? { ...game.topCard, color: game.color } : game.topCard
            drawCard(topCard, width * 0.53, height * 0.50, w, h, game.topCard.kind !== 'number')
            text(width * 0.417, height * 0.72, `Deste ${game.stockCount}`, width * 0.022)
            if (game.color) {
              const names = { red: 'Kırmızı', yellow: 'Sarı', green: 'Yeşil', blue: 'Mavi' }
              text(width * 0.577, height * 0.72, names[game.color], width * 0.022)
            }
          } else text(centerX, centerY, 'RENK SIRASI', width * 0.027, '#eed4ff')

          game.players.forEach((player, index) => {
            const count = game.players.length
            const x = width * (count === 1 ? 0.5 : 0.16 + index * 0.68 / (count - 1))
            const y = height * (count <= 2 ? 0.28 : index === 0 || index === count - 1 ? 0.32 : 0.15)
            const radius = Math.max(12, Math.min(width * 0.055, height * 0.075))
            board.fillStyle(0x24152f, 1)
            board.fillCircle(x, y, radius + 3)
            board.lineStyle(player.accountId === game.turnAccountId ? 3 : 2, player.accountId === game.turnAccountId ? 0xffd34d : 0xa875c1, 1)
            board.strokeCircle(x, y, radius + 2)
            const source = avatarSources.current.get(player.accountId)
            let avatar = this.avatars.get(player.accountId)
            if (source && avatar?.source !== source) {
              const key = `color-turn-avatar-${++this.textureId}`
              avatar = { source, key: null }
              this.avatars.set(player.accountId, avatar)
              const image = new Image()
              image.crossOrigin = 'anonymous'
              image.onload = () => {
                if (!this.active || avatarSources.current.get(player.accountId) !== source) return
                this.textures.addImage(key, image)
                this.avatars.set(player.accountId, { source, key })
                this.drawTable()
              }
              image.onerror = () => {
                if (this.active && avatarSources.current.get(player.accountId) === source) {
                  setAvatarError(true)
                  this.drawTable()
                }
              }
              image.src = source
            }
            if (avatar?.key && this.textures.exists(avatar.key)) {
              const image = this.add.image(x, y, avatar.key).setDisplaySize(radius * 2, radius * 2)
              this.objects.push(image)
            } else text(x, y, player.name.slice(0, 1).toLocaleUpperCase('tr-TR'), radius)
            const nameY = y + radius * 1.1
            const scoreY = nameY + Math.max(radius * 0.45, 11 * pixelRatio)
            board.fillStyle(0x1e1230, 0.95)
            board.fillRoundedRect(x - radius * 1.9, y + radius * 0.8, radius * 3.8, scoreY - y - radius * 0.8 + 7 * pixelRatio, radius * 0.3)
            const name = text(x, nameY, player.name.length > 12 ? `${player.name.slice(0, 11)}…` : player.name, radius * 0.38)
            const score = text(x, scoreY, game.phase === 'lobby' ? 'Hazır' : `${player.cardCount} kart · ${player.score} puan`, radius * 0.3, '#e1cce9')
            for (const label of [name, score]) {
              if (label.width > radius * 3.6) label.setScale(radius * 3.6 / label.width)
            }
            if (player.reconnectUntil != null && game.phase !== 'abandoned')
              text(x, scoreY + 11 * pixelRatio, `Dönüş: ${Math.max(0, Math.ceil((player.reconnectUntil - Date.now() - state.serverOffset) / 1000))} sn`, radius * 0.3, '#ffdc9a')
            if (player.accountId !== state.me && player.cardCount > 0) {
              const count = Math.min(player.cardCount, 6)
              const cardWidth = radius * 0.3
              for (let card = 0; card < count; card++) {
                board.fillStyle(0xfaf2ec, 1)
                board.fillRoundedRect(x - count * cardWidth * 0.3 + card * cardWidth * 0.6, scoreY + 7 * pixelRatio, cardWidth, cardWidth * 1.4, 2)
                board.fillStyle(0x552877, 1)
                board.fillRoundedRect(x - count * cardWidth * 0.3 + card * cardWidth * 0.6 + 1, scoreY + 7 * pixelRatio + 1, cardWidth - 2, cardWidth * 1.4 - 2, 1)
              }
            }
          })

          if (game.hand.length && game.phase !== 'abandoned') {
            const { h, w, spacing, first, y } = this.handLayout(game.hand.length)
            game.hand.forEach((card, index) => {
              const x = first + index * spacing
              const playable = !state.disabled && game.turnAccountId === state.me && game.playableCardIds.includes(card.id)
              drawCard(card, x, y, w, h, playable, !playable, true)
            })
          }
          if (parent) {
            parent.dataset.avatarCount = String(game.players.filter((player) => {
              const avatar = this.avatars.get(player.accountId)
              return avatar?.key && avatar.source === avatarSources.current.get(player.accountId)
            }).length)
          }
        }
      }

      const game = new Phaser.Game({
        type: Phaser.AUTO,
        parent,
        width: Math.max(1, Math.round(parent.clientWidth * pixelRatio)),
        height: Math.max(1, Math.round(parent.clientHeight * pixelRatio)),
        zoom: 1 / pixelRatio,
        transparent: true,
        scene: [ColorTurnArenaScene],
        scale: { mode: Phaser.Scale.NONE },
        render: { antialias: true, roundPixels: false },
      })
      const resize = () => {
        const width = Math.round(parent.clientWidth * pixelRatio)
        const height = Math.round(parent.clientHeight * pixelRatio)
        if (width > 0 && height > 0 && (game.scale.width !== width || game.scale.height !== height))
          game.scale.resize(width, height)
      }
      const observer = new ResizeObserver(resize)
      destroy = () => { observer.disconnect(); game.destroy(true) }
      game.events.once(Phaser.Core.Events.READY, () => {
        game.canvas.setAttribute('aria-hidden', 'true')
        resize()
        observer.observe(parent)
      })
    }).catch(() => {
      if (cancelled) return
      setLoadError(true)
    })

    return () => {
      cancelled = true
      refresh.current = null
      onReadyChange(false)
      destroy?.()
    }
  }, [onReadyChange])

  return <>
    <div ref={avatarsRef} className="color-turn-avatar-sources" aria-hidden="true">
      {view.players.map((player) => {
        const avatarId = knownAvatars.current.has(player.accountId)
          ? knownAvatars.current.get(player.accountId) : 'default-profile'
        return <span key={player.accountId} data-account-id={player.accountId}>
          <Avatar avatarId={avatarId} name={player.name} />
        </span>
      })}
    </div>
    <div ref={containerRef} className="color-turn-phaser-arena" aria-hidden="true" />
    {loadError && <p className="color-turn-phaser-error" role="alert">Masa görüntüsü yüklenemedi; kartlarla oynamaya devam edebilirsin.</p>}
    {avatarError && <p className="color-turn-phaser-error" role="status">Bazı oyuncu avatarları yüklenemedi.</p>}
  </>
}
