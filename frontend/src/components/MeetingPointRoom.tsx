import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { Member, MeetingPointView } from '../lib/types'
import './MeetingPointRoom.css'

const TABLES = [
  { name: 'Pencere masası', seats: [0, 1] },
  { name: 'Köşe masası', seats: [2, 3] },
  { name: 'Kahve masası', seats: [4, 5] },
  { name: 'Orta masa', seats: [6, 7, 8, 9] },
]
const COFFEES = [
  { id: 'turkish', name: 'Türk kahvesi', price: 5 },
  { id: 'americano', name: 'Americano', price: 8 },
  { id: 'latte', name: 'Latte', price: 10 },
  { id: 'mocha', name: 'Mocha', price: 12 },
]

type Props = {
  members: Member[]
  me: string
  meetingPoint: MeetingPointView | null | undefined
  currentTime: number
  connected: boolean
  walletBalance: number | null
  onTakeSeat: (seat: number) => Promise<void>
  onLeaveSeat: () => Promise<void>
  onAnswerOwnership: (accept: boolean) => Promise<MeetingPointView | undefined>
  onOrderCoffee: (recipient: string, coffee: string, operationId: string) => Promise<MeetingPointView | undefined>
  onRemoveMember: (connectionId: string) => Promise<void>
}

function tableForSeat(seat: number | null | undefined) {
  if (seat == null || seat < 0 || seat > 9) return -1
  return seat < 2 ? 0 : seat < 4 ? 1 : seat < 6 ? 2 : 3
}

export function MeetingPointRoom({
  members, me, meetingPoint, currentTime, connected, walletBalance,
  onTakeSeat, onLeaveSeat, onAnswerOwnership, onOrderCoffee, onRemoveMember,
}: Props) {
  const host = useRef<HTMLDivElement>(null)
  const openCoffeeMenuRef = useRef<() => void>(() => {})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [coffeeOpen, setCoffeeOpen] = useState(false)
  const coffeeOperationId = useRef<string | null>(null)
  const [coffee, setCoffee] = useState('turkish')
  const [recipient, setRecipient] = useState('')
  const member = members.find((item) => item.connectionId === me)
  const ownTable = tableForSeat(member?.seatIndex)
  const accountId = member?.accountId ?? ''
  const tableMembers = useMemo(() => TABLES.map((_, table) =>
    members.filter((item) => tableForSeat(item.seatIndex) === table)), [members])
  const activeCoffees = useMemo(() => new Map((meetingPoint?.coffees ?? [])
    .filter((item) => item.expiresAt > currentTime)
    .map((item) => [item.accountId.toLowerCase(), item])), [meetingPoint?.coffees, currentTime])

  useEffect(() => {
    const mount = host.current
    if (!mount) return
    let renderer: THREE.WebGLRenderer
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }) }
    catch {
      mount.classList.add('no-webgl')
      const message = document.createElement('p')
      message.textContent = '3D sahne bu tarayıcıda açılamadı.'
      mount.appendChild(message)
      return () => { mount.classList.remove('no-webgl'); message.remove() }
    }
    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#211813')
    const camera = new THREE.OrthographicCamera(-11, 11, 7.5, -7.5, .1, 100)
    camera.position.set(10, 14, 12)
    camera.lookAt(0, 0, 0)
    const ambient = new THREE.HemisphereLight('#fff1df', '#593a2c', 2.5)
    scene.add(ambient)
    const light = new THREE.DirectionalLight('#ffe1bd', 3)
    light.position.set(-5, 10, 7)
    scene.add(light)
    const material = (color: string, roughness = .82) => new THREE.MeshStandardMaterial({ color, roughness })
    const floor = new THREE.Mesh(new THREE.BoxGeometry(19, .3, 13), material('#63412e'))
    floor.position.y = -.2
    scene.add(floor)
    const wallMaterial = material('#3c291f')
    for (const [x, z, sx, sz] of [[0, -6.65, 19, .25], [-9.65, 0, .25, 13], [9.65, 0, .25, 13]] as const) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(sx, 3.8, sz), wallMaterial)
      wall.position.set(x, 1.7, z)
      scene.add(wall)
    }
    const wood = material('#a8754d')
    const darkWood = material('#68432e')
    const seatMaterial = material('#986043')
    const bodyMaterial = [material('#6f8b80'), material('#8b6654'), material('#597180'), material('#98714e')]
    const tablePositions: [number, number][] = [[-5.3, -2], [-1.2, -3.8], [5.2, -.2], [-.1, 2.8]]
    TABLES.forEach((table, index) => {
      const [x, z] = tablePositions[index]
      const radius = index === 3 ? 1.5 : 1.05
      const top = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, .2, 32), wood)
      top.position.set(x, 1.15, z)
      scene.add(top)
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(.12, .17, 1.12, 12), darkWood)
      leg.position.set(x, .55, z)
      scene.add(leg)
      table.seats.forEach((seat, position) => {
        const angle = index === 3 ? position * Math.PI / 2 : position === 0 ? -.9 : 2.2
        const distance = radius + .65
        const chairX = x + Math.sin(angle) * distance
        const chairZ = z + Math.cos(angle) * distance
        const chair = new THREE.Group()
        const cushion = new THREE.Mesh(new THREE.BoxGeometry(.78, .16, .72), seatMaterial)
        cushion.position.y = .72
        const back = new THREE.Mesh(new THREE.BoxGeometry(.78, .9, .13), seatMaterial)
        back.position.set(0, 1.15, -.31)
        chair.add(cushion, back)
        chair.position.set(chairX, 0, chairZ)
        chair.rotation.y = angle + Math.PI
        scene.add(chair)
        const occupant = members.find((person) => person.seatIndex === seat)
        if (occupant) {
          const figure = new THREE.Group()
          figure.position.set(chairX, .82, chairZ)
          figure.rotation.y = angle + Math.PI
          const torso = new THREE.Mesh(new THREE.BoxGeometry(.48, .55, .32), bodyMaterial[index])
          torso.position.y = .25
          const head = new THREE.Mesh(new THREE.SphereGeometry(.2, 16, 12), material('#d6a981'))
          head.position.y = .7
          figure.add(torso, head)
          scene.add(figure)
        }
      })
    })
    const machine = new THREE.Group()
    const machineBody = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.6, .8), material('#4b3025'))
    machineBody.position.y = .8
    const machineTop = new THREE.Mesh(new THREE.BoxGeometry(1.2, .14, .9), material('#d18d54'))
    machineTop.position.y = 1.65
    const machineCounter = new THREE.Mesh(new THREE.BoxGeometry(3.4, .35, 1.4), darkWood)
    machineCounter.position.set(-6.7, .38, 3.8)
    machine.position.set(-6.7, .55, 3.8)
    machine.add(machineBody, machineTop, machineCounter)
    scene.add(machine)
    const resize = () => {
      const bounds = mount.getBoundingClientRect()
      if (!bounds.width || !bounds.height) return
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
      renderer.setSize(bounds.width, bounds.height)
      const aspect = bounds.width / bounds.height
      camera.left = -7.5 * aspect
      camera.right = 7.5 * aspect
      camera.top = 7.5
      camera.bottom = -7.5
      camera.updateProjectionMatrix()
      renderer.render(scene, camera)
    }
    mount.appendChild(renderer.domElement)
    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    const machineHit = (event: MouseEvent) => {
      const bounds = renderer.domElement.getBoundingClientRect()
      pointer.set(
        ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
        -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
      )
      raycaster.setFromCamera(pointer, camera)
      return raycaster.intersectObjects(machine.children, true).length > 0
    }
    const onSceneClick = (event: MouseEvent) => {
      if (machineHit(event)) openCoffeeMenuRef.current()
    }
    const onScenePointerMove = (event: MouseEvent) => {
      renderer.domElement.style.cursor = machineHit(event) ? 'pointer' : ''
    }
    renderer.domElement.addEventListener('click', onSceneClick)
    renderer.domElement.addEventListener('pointermove', onScenePointerMove)
    const observer = new ResizeObserver(resize)
    observer.observe(mount)
    resize()
    return () => {
      observer.disconnect()
      renderer.domElement.removeEventListener('click', onSceneClick)
      renderer.domElement.removeEventListener('pointermove', onScenePointerMove)
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [members])

  const perform = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try { await action() }
    catch (e) { setError(e instanceof Error ? e.message : 'İşlem tamamlanamadı.') }
    finally { setBusy(false) }
  }
  const openCoffeeMenu = useCallback(() => {
    if (ownTable < 0) { setError('Kahve almak için önce bir masaya otur.'); return }
    const first = tableMembers[ownTable].find((item) => item.accountId)
    setRecipient(first?.accountId ?? accountId)
    setCoffeeOpen(true)
    setError(null)
  }, [ownTable, tableMembers, accountId])
  useEffect(() => { openCoffeeMenuRef.current = openCoffeeMenu }, [openCoffeeMenu])
  const orderCoffee = () => {
    if (!recipient) { setError('Kahveyi alacağın kişi bulunamadı.'); return }
    coffeeOperationId.current ??= crypto.randomUUID()
    void perform(async () => {
      await onOrderCoffee(recipient, coffee, coffeeOperationId.current!)
      coffeeOperationId.current = null
      setCoffeeOpen(false)
    })
  }
  const confirmRemove = (target: Member) => {
    if (window.confirm(`${target.displayName} masadan çıkarılsın mı?`))
      void perform(() => onRemoveMember(target.connectionId))
  }

  return <section className="meeting-point-room" aria-label="Buluşma Noktası">
    <div className="meeting-point-heading">
      <div><span aria-hidden="true">☕</span><div><h2>Buluşma Noktası</h2><p>Masana otur, aynı masadakilerle sohbet et.</p></div></div>
      <span className={`meeting-point-connection${connected ? ' online' : ''}`}>{connected ? 'Bağlı' : 'Bağlantı bekleniyor'}</span>
    </div>
    <div className="meeting-point-scene" ref={host}>
      <div className="meeting-point-label">BULUŞMA NOKTASI</div>
    </div>
    <div className="meeting-point-wallet">
      <span>🪙 {walletBalance === null ? 'Bakiye yükleniyor…' : `${walletBalance} altın`}</span>
      <button type="button" className="secondary-button" disabled={!connected || busy} onClick={openCoffeeMenu}>☕ Kahve makinesi</button>
      {member?.seatIndex != null && <button type="button" className="ghost-button" disabled={!connected || busy}
        onClick={() => void perform(onLeaveSeat)}>Masadan kalk</button>}
    </div>
    <div className="meeting-point-tables">
      {TABLES.map((table, index) => {
        const people = tableMembers[index]
        const owner = meetingPoint?.owners[String(index)]
        const offer = meetingPoint?.offers[String(index)]
        const isOwner = owner?.toLowerCase() === accountId.toLowerCase() && ownTable === index
        const myOffer = offer?.accountId.toLowerCase() === accountId.toLowerCase() && ownTable === index
        const seatFree = table.seats.some((seat) => !members.some((person) => person.seatIndex === seat))
        const coffeeItems = people.map((person) => activeCoffees.get(person.accountId?.toLowerCase() ?? '')).filter(Boolean)
        return <article className={`meeting-point-table${ownTable === index ? ' selected' : ''}`} key={table.name}>
          <div className="meeting-point-table-title">
            <h3>{table.name}</h3><span>{people.length}/{table.seats.length}</span>
          </div>
          <div className="meeting-point-table-people">
            {people.length === 0 ? <span className="meeting-point-empty">Masa boş</span> : people.map((person) => {
              const cup = activeCoffees.get(person.accountId?.toLowerCase() ?? '')
              const left = cup ? Math.max(0, Math.ceil((cup.expiresAt - currentTime) / 1000)) : 0
              return <div className="meeting-point-person" key={person.connectionId}>
                <span className="meeting-point-person-name">{person.displayName}{person.connectionId === me ? ' · Sen' : ''}</span>
                <span className="meeting-point-person-status">{person.mic ? '🎙' : '◦'}{cup ? ` ☕ ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : ''}</span>
                {isOwner && person.connectionId !== me && <button type="button" className="meeting-point-kick"
                  disabled={!connected || busy} onClick={() => confirmRemove(person)}>Çıkar</button>}
              </div>
            })}
          </div>
          {owner
            ? <p className="meeting-point-owner">👑 Masa sahibi: {people.find((person) => person.accountId?.toLowerCase() === owner.toLowerCase())?.displayName ?? 'Üye'}</p>
            : offer && <p className="meeting-point-owner-offer">
              {people.find((person) => person.accountId?.toLowerCase() === offer.accountId.toLowerCase())?.displayName ?? 'Üye'} için sahiplik teklifi
              {offer.accountId.toLowerCase() === accountId.toLowerCase() && ownTable === index
                ? <span> · {Math.max(0, Math.ceil((offer.expiresAt - currentTime) / 1000))} sn · 5 altın</span> : null}
            </p>}
          {myOffer && <div className="meeting-point-owner-actions">
            <button type="button" className="secondary-button" disabled={!connected || busy || (walletBalance ?? 0) < 5}
              onClick={() => void perform(() => onAnswerOwnership(true))}>5 altına kabul et</button>
            <button type="button" className="ghost-button" disabled={!connected || busy}
              onClick={() => void perform(() => onAnswerOwnership(false))}>Reddet</button>
          </div>}
          {ownTable !== index && seatFree && <button type="button" className="meeting-point-seat-button"
            disabled={!connected || busy}
            onClick={() => {
              const freeSeat = table.seats.find((seat) => !members.some((person) => person.seatIndex === seat))
              if (freeSeat !== undefined) void perform(async () => {
                if (member?.seatIndex != null) await onLeaveSeat()
                await onTakeSeat(freeSeat)
              })
            }}>Masaya otur</button>}
          {!owner && !offer && ownTable === index && <p className="meeting-point-owner-hint">Sahiplik teklifi sıradaki kişiye iletiliyor.</p>}
          {coffeeItems.length > 0 && <span className="meeting-point-coffee-count">☕ Masada {coffeeItems.length} kahve</span>}
        </article>
      })}
    </div>
    {error && <p className="meeting-point-error" role="alert">{error}<button type="button" aria-label="Uyarıyı kapat" onClick={() => setError(null)}>×</button></p>}
    {coffeeOpen && <div className="meeting-point-dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) setCoffeeOpen(false)
    }}>
      <section className="meeting-point-dialog" role="dialog" aria-modal="true" aria-labelledby="meeting-point-coffee-title">
        <h3 id="meeting-point-coffee-title">Kahve menüsü</h3>
        <p>Kahve masadaki kişinin önünde 5 dakika görünür.</p>
        <label>Kahve<select value={coffee} onChange={(event) => setCoffee(event.target.value)}>
          {COFFEES.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.price} altın</option>)}
        </select></label>
        <label>Kime?<select value={recipient} onChange={(event) => setRecipient(event.target.value)}>
          {tableMembers[ownTable]?.filter((person) => person.accountId).map((person) =>
            <option key={person.accountId} value={person.accountId!}>{person.displayName}{person.connectionId === me ? ' (Sen)' : ''}</option>)}
        </select></label>
        <div className="meeting-point-dialog-actions">
          <button type="button" className="ghost-button" disabled={busy} onClick={() => setCoffeeOpen(false)}>Vazgeç</button>
          <button type="button" className="secondary-button" disabled={busy || !connected || walletBalance == null ||
            walletBalance < (COFFEES.find((item) => item.id === coffee)?.price ?? 0)} onClick={orderCoffee}>
            {busy ? 'İşleniyor…' : `${COFFEES.find((item) => item.id === coffee)?.price} altına al`}
          </button>
        </div>
      </section>
    </div>}
  </section>
}
