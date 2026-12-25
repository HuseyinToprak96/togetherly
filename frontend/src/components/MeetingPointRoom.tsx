import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { activeMeetingPointCoffees, MEETING_POINT_OWNER_PRICE, MEETING_POINT_TABLES as TABLES, meetingPointTableAction, tableForSeat } from '../lib/meetingPoint'
import type { Member, MeetingPointView } from '../lib/types'
import { Icon } from './Icons'
import './MeetingPointRoom.css'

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

export function MeetingPointRoom({
  members, me, meetingPoint, currentTime, connected, walletBalance,
  onTakeSeat, onLeaveSeat, onAnswerOwnership, onOrderCoffee, onRemoveMember,
}: Props) {
  const host = useRef<HTMLDivElement>(null)
  const openCoffeeMenuRef = useRef<() => void>(() => {})
  const selectTableRef = useRef<(table: number) => void>(() => {})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [coffeeOpen, setCoffeeOpen] = useState(false)
  const [selectedTable, setSelectedTable] = useState<number | null>(null)
  const [tablePositions, setTablePositions] = useState<{ left: number, top: number }[]>([])
  const [machinePosition, setMachinePosition] = useState<{ left: number, top: number } | null>(null)
  const coffeeOperationId = useRef<string | null>(null)
  const [coffee, setCoffee] = useState('turkish')
  const [recipient, setRecipient] = useState('')
  const member = members.find((item) => item.connectionId === me)
  const ownTable = tableForSeat(member?.seatIndex)
  const accountId = member?.accountId ?? ''
  const tableMembers = useMemo(() => TABLES.map((_, table) =>
    members.filter((item) => tableForSeat(item.seatIndex) === table)), [members])
  const activeCoffees = useMemo(() => activeMeetingPointCoffees(meetingPoint?.coffees ?? [], currentTime),
    [meetingPoint?.coffees, currentTime])
  const visibleCoffeeAccounts = [...activeCoffees.keys()].sort().join('|')

  useEffect(() => {
    if (!error) return
    const timer = window.setTimeout(() => setError(null), 3000)
    return () => window.clearTimeout(timer)
  }, [error])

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
    const camera = new THREE.OrthographicCamera(-11, 11, 12, -12, .1, 100)
    camera.position.set(0, 25, 12)
    camera.lookAt(0, 0, 0)
    const ambient = new THREE.HemisphereLight('#fff1df', '#593a2c', 2.5)
    scene.add(ambient)
    const light = new THREE.DirectionalLight('#ffe1bd', 3)
    light.position.set(-5, 10, 7)
    scene.add(light)
    const material = (color: string, roughness = .82) => new THREE.MeshStandardMaterial({ color, roughness })
    const floor = new THREE.Mesh(new THREE.BoxGeometry(14, .3, 21), material('#63412e'))
    floor.position.y = -.2
    scene.add(floor)
    const wallMaterial = material('#3c291f')
    for (const [x, z, sx, sz] of [[0, -10.6, 14, .25], [-7.1, 0, .25, 21]] as const) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(sx, 3.8, sz), wallMaterial)
      wall.position.set(x, 1.7, z)
      scene.add(wall)
    }
    const wood = material('#a8754d')
    const selectedWood = material('#e0ac75')
    const darkWood = material('#68432e')
    const seatMaterial = material('#986043')
    const cupMaterial = material('#f4e8d7')
    const coffeeMaterial = material('#493022')
    const bodyMaterial = [material('#6f8b80'), material('#8b6654'), material('#597180'), material('#98714e')]
    const coffeeAccounts = new Set(visibleCoffeeAccounts.split('|').filter(Boolean))
    const interactive: THREE.Object3D[] = []
    const sceneTablePositions: [number, number][] = [[-3.5, -5.4], [3.4, -5.4], [-3.5, 1.2], [3, 1.6]]
    TABLES.forEach((table, index) => {
      const [x, z] = sceneTablePositions[index]
      const radius = index === 3 ? 1.5 : 1.05
      const tableGroup = new THREE.Group()
      tableGroup.userData.table = index
      interactive.push(tableGroup)
      scene.add(tableGroup)
      const top = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, .2, 32), selectedTable === index ? selectedWood : wood)
      top.position.set(x, 1.15, z)
      tableGroup.add(top)
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(.12, .17, 1.12, 12), darkWood)
      leg.position.set(x, .55, z)
      tableGroup.add(leg)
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
        tableGroup.add(chair)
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
          tableGroup.add(figure)
          if (occupant.accountId && coffeeAccounts.has(occupant.accountId.toLowerCase())) {
            const cup = new THREE.Mesh(new THREE.CylinderGeometry(.23, .18, .3, 20), cupMaterial)
            const saucer = new THREE.Mesh(new THREE.CylinderGeometry(.31, .31, .04, 20), cupMaterial)
            const coffeeSurface = new THREE.Mesh(new THREE.CircleGeometry(.19, 20), coffeeMaterial)
            cup.position.set(x + Math.sin(angle) * radius * .62, 1.43, z + Math.cos(angle) * radius * .62)
            saucer.position.y = -.16
            coffeeSurface.rotation.x = -Math.PI / 2
            coffeeSurface.position.y = .155
            cup.add(saucer, coffeeSurface)
            tableGroup.add(cup)
          }
        }
      })
    })
    const machine = new THREE.Group()
    const machineBody = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.6, .8), material('#4b3025'))
    machineBody.position.y = .8
    const machineTop = new THREE.Mesh(new THREE.BoxGeometry(1.2, .14, .9), material('#d18d54'))
    machineTop.position.y = 1.65
    const machineCounter = new THREE.Mesh(new THREE.BoxGeometry(3.4, .35, 1.4), darkWood)
    machineCounter.position.set(0, -.17, 0)
    machine.position.set(-3.8, .55, 7.5)
    machine.userData.coffeeMachine = true
    machine.add(machineBody, machineTop, machineCounter)
    scene.add(machine)
    interactive.push(machine)
    const resize = () => {
      const bounds = mount.getBoundingClientRect()
      if (!bounds.width || !bounds.height) return
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
      renderer.setSize(bounds.width, bounds.height)
      const aspect = bounds.width / bounds.height
      camera.updateMatrixWorld()
      const corners = [-7.2, 7.2].flatMap((x) =>
        [-10.7, 10.7].flatMap((z) =>
          [0, 3.8].map((y) => new THREE.Vector3(x, y, z).applyMatrix4(camera.matrixWorldInverse))))
      const halfHeight = Math.max(
        ...corners.map((corner) => Math.max(Math.abs(corner.y), Math.abs(corner.x) / aspect)),
      ) * 1.08
      camera.left = -halfHeight * aspect
      camera.right = halfHeight * aspect
      camera.top = halfHeight
      camera.bottom = -halfHeight
      camera.updateProjectionMatrix()
      setTablePositions(sceneTablePositions.map(([x, z]) => {
        const point = new THREE.Vector3(x, 1.3, z).project(camera)
        return { left: (point.x + 1) * 50, top: (1 - point.y) * 50 }
      }))
      const machinePoint = new THREE.Vector3(-3.8, 1.4, 7.5).project(camera)
      setMachinePosition({ left: (machinePoint.x + 1) * 50, top: (1 - machinePoint.y) * 50 })
      renderer.render(scene, camera)
    }
    mount.appendChild(renderer.domElement)
    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    const sceneHit = (event: MouseEvent) => {
      const bounds = renderer.domElement.getBoundingClientRect()
      pointer.set(
        ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
        -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
      )
      raycaster.setFromCamera(pointer, camera)
      const hit = raycaster.intersectObjects(interactive, true)[0]?.object
      let object: THREE.Object3D | null = hit ?? null
      while (object && object.parent !== scene) object = object.parent
      return object
    }
    const onSceneClick = (event: MouseEvent) => {
      const object = sceneHit(event)
      if (object?.userData.coffeeMachine) openCoffeeMenuRef.current()
      else if (typeof object?.userData.table === 'number') selectTableRef.current(object.userData.table)
    }
    const onScenePointerMove = (event: MouseEvent) => {
      renderer.domElement.style.cursor = sceneHit(event) ? 'pointer' : ''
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
      scene.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return
        object.geometry.dispose()
        const materials = Array.isArray(object.material) ? object.material : [object.material]
        materials.forEach((item) => item.dispose())
      })
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [members, selectedTable, visibleCoffeeAccounts])

  const perform = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try { await action() }
    catch (e) { setError(e instanceof Error ? e.message : 'İşlem tamamlanamadı.') }
    finally { setBusy(false) }
  }
  const openCoffeeMenu = useCallback(() => {
    if (!connected || busy) return
    if (ownTable < 0) { setError('Kahve almak için önce bir masaya otur.'); return }
    const first = tableMembers[ownTable].find((item) => item.accountId)
    setRecipient(first?.accountId ?? accountId)
    setSelectedTable(null)
    setCoffeeOpen(true)
    setError(null)
  }, [ownTable, tableMembers, accountId, connected, busy])
  useEffect(() => { openCoffeeMenuRef.current = openCoffeeMenu }, [openCoffeeMenu])
  const selectTable = (index: number) => {
    if (!connected || busy) return
    const action = meetingPointTableAction(index, member?.seatIndex, members.map((person) => person.seatIndex))
    if (action.type === 'invalid') return
    setCoffeeOpen(false)
    setSelectedTable(index)
    if (action.type === 'inspect') return
    if (action.type === 'full') { setError('Bu masa dolu.'); return }
    void perform(async () => {
      if (member?.seatIndex != null) await onLeaveSeat()
      await onTakeSeat(action.seat)
    })
  }
  useEffect(() => { selectTableRef.current = selectTable })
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
  const ownOffer = ownTable < 0 ? undefined : meetingPoint?.offers[String(ownTable)]
  const myOffer = ownOffer?.accountId.toLowerCase() === accountId.toLowerCase() ? ownOffer : undefined
  const selectedPeople = selectedTable === null ? [] : tableMembers[selectedTable]
  const selectedOwner = selectedTable === null ? undefined : meetingPoint?.owners[String(selectedTable)]
  const isSelectedOwner = selectedTable === ownTable && !!accountId &&
    selectedOwner?.toLowerCase() === accountId.toLowerCase()

  return <section className="meeting-point-room" aria-label="Buluşma Noktası">
    <div className="meeting-point-heading">
      <div><span aria-hidden="true">☕</span><div><h2>Buluşma Noktası</h2><p>Oturmak için masaya dokun.</p></div></div>
      <span className={`meeting-point-connection${connected ? ' online' : ''}`}>{connected ? 'Bağlı' : 'Bağlantı bekleniyor'}</span>
    </div>
    <div className="meeting-point-scene" ref={host}>
      <div className="meeting-point-label">BULUŞMA NOKTASI</div>
      {tablePositions.map((position, index) => <button type="button" className="meeting-point-table-target"
        key={TABLES[index].name} style={{ left: `${position.left}%`, top: `${position.top}%` }}
        disabled={!connected || busy} onClick={() => selectTable(index)}
        aria-label={`${index + 1}. masa, ${tableMembers[index].length}/${TABLES[index].seats.length} kişi${ownTable === index ? ', masan' : ', otur'}`} />)}
      {machinePosition && <button type="button" className="meeting-point-machine-target"
        style={{ left: `${machinePosition.left}%`, top: `${machinePosition.top}%` }}
        disabled={!connected || busy} onClick={openCoffeeMenu} aria-label="Kahve makinesini aç">
        ☕
      </button>}
    </div>
    <div className="meeting-point-wallet">
      <span>🪙 {walletBalance === null ? 'Bakiye yükleniyor…' : `${walletBalance} altın`}</span>
      <span className="meeting-point-tip">☕ Kahve için makineye dokun</span>
    </div>
    {myOffer && <div className="meeting-point-offer" role="status">
      <p>👑 Masa sahipliği teklifi · {Math.max(0, Math.ceil((myOffer.expiresAt - currentTime) / 1000))} sn · {MEETING_POINT_OWNER_PRICE} altın</p>
      <div className="meeting-point-owner-actions">
        <button type="button" className="secondary-button" disabled={!connected || busy || (walletBalance ?? 0) < MEETING_POINT_OWNER_PRICE || myOffer.expiresAt <= currentTime}
          onClick={() => void perform(() => onAnswerOwnership(true))}>Kabul et</button>
        <button type="button" className="ghost-button" disabled={!connected || busy || myOffer.expiresAt <= currentTime}
          onClick={() => void perform(() => onAnswerOwnership(false))}>Reddet</button>
      </div>
    </div>}
    {selectedTable !== null && <article className="meeting-point-table">
      <div className="meeting-point-table-title">
        <h3>Masa · {selectedPeople.length}/{TABLES[selectedTable].seats.length}</h3>
        <button type="button" className="meeting-point-close" aria-label="Masa bilgisini kapat" onClick={() => setSelectedTable(null)}>×</button>
      </div>
      <div className="meeting-point-table-people">
        {selectedPeople.length === 0 ? <span className="meeting-point-empty">Masa boş</span> : selectedPeople.map((person) => {
          const cup = activeCoffees.get(person.accountId?.toLowerCase() ?? '')
          const left = cup ? Math.max(0, Math.ceil((cup.expiresAt - currentTime) / 1000)) : 0
          return <div className="meeting-point-person" key={person.connectionId}>
            <span className="meeting-point-person-name">{person.displayName}{person.connectionId === me ? ' · Sen' : ''}</span>
            <span className="meeting-point-person-status"><span role="img" aria-label={person.mic ? 'Mikrofon açık' : 'Mikrofon kapalı'}><Icon name={person.mic ? 'microphone' : 'microphone-off'} /></span>{cup ? ` ☕ ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : ''}</span>
            {isSelectedOwner && person.connectionId !== me && <button type="button" className="meeting-point-kick"
              disabled={!connected || busy} onClick={() => confirmRemove(person)}>Çıkar</button>}
          </div>
        })}
      </div>
      {selectedOwner && <p className="meeting-point-owner">👑 Masa sahibi: {selectedPeople.find((person) =>
        person.accountId?.toLowerCase() === selectedOwner.toLowerCase())?.displayName ?? 'Üye'}</p>}
      {ownTable === selectedTable && <button type="button" className="ghost-button meeting-point-leave" disabled={!connected || busy}
        onClick={() => void perform(async () => { await onLeaveSeat(); setSelectedTable(null) })}>Masadan kalk</button>}
    </article>}
    <details className="meeting-point-accessibility">
      <summary>Erişilebilir kontroller</summary>
      {TABLES.map((table, index) => <button type="button" key={table.name} disabled={!connected || busy}
        onClick={() => selectTable(index)}>{index + 1}. masa · {tableMembers[index].length}/{table.seats.length}</button>)}
      <button type="button" disabled={!connected || busy} onClick={openCoffeeMenu}>Kahve makinesi</button>
    </details>
    {error && <p className="meeting-point-error" role="alert">{error}<button type="button" aria-label="Uyarıyı kapat" onClick={() => setError(null)}>×</button></p>}
    {coffeeOpen && <div className="meeting-point-dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) setCoffeeOpen(false)
    }}>
      <section className="meeting-point-dialog" role="dialog" aria-modal="true" aria-labelledby="meeting-point-coffee-title">
        <h3 id="meeting-point-coffee-title">Kahve menüsü</h3>
        <p>Kahve masadaki kişinin önünde 5 dakika görünür.</p>
        <label>Kahve<select value={coffee} onChange={(event) => { coffeeOperationId.current = null; setCoffee(event.target.value) }}>
          {COFFEES.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.price} altın</option>)}
        </select></label>
        <label>Kime?<select value={recipient} onChange={(event) => { coffeeOperationId.current = null; setRecipient(event.target.value) }}>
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
