import * as THREE from 'three'
import { activeCoffee, buyCoffee, COFFEES, createPreviewState, OWNER_PRICE, removeFromTable, respondToOwnerOffer, selectTable, updateOwnership } from './lib/meetingPointPreviewState.mjs'

const mount = document.querySelector('#scene')
const markers = document.querySelector('#markers')
const hint = document.querySelector('#hint')
let renderer
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
} catch (error) {
  document.querySelector('#error').style.display = 'block'
  throw error
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftShadowMap
renderer.outputColorSpace = THREE.SRGBColorSpace
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.25
mount.appendChild(renderer.domElement)

const scene = new THREE.Scene()
scene.background = new THREE.Color('#df9a66')
const camera = new THREE.OrthographicCamera(-10, 10, 7, -7, .1, 100)
camera.position.set(13, 13, 20)
camera.lookAt(0, 1, -1.1)
scene.add(new THREE.HemisphereLight('#ffe3b9', '#543321', 2.0))
const sunlight = new THREE.DirectionalLight('#ffd298', 3)
sunlight.position.set(-7, 11, 6)
sunlight.castShadow = true
Object.assign(sunlight.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: .5, far: 40 })
sunlight.shadow.mapSize.set(2048, 2048)
sunlight.shadow.bias = -.00025
scene.add(sunlight)
const warm = new THREE.PointLight('#ff893b', 35, 18)
warm.position.set(1, 6, 1)
scene.add(warm)

const mat = (color, roughness = .8, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness })
const darkWood = mat('#563022')
const wall = mat('#a84d2e')
const trim = mat('#512c20')
const brass = mat('#be8548', .35, .65)
const iron = mat('#322720', .5, .25)
const seat = mat('#9d644b')
const green = [mat('#3c6539'), mat('#506f36'), mat('#294f34')]
const cream = mat('#e9c79e')
function box(x, y, z, w, h, d, material, parent = scene) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material)
  mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh)
  return mesh
}
function cylinder(x, y, z, radiusTop, radiusBottom, height, material, parent = scene, sides = 24) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, height, sides), material)
  mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh)
  return mesh
}
function sphere(x, y, z, r, material, parent = scene, sx = 1, sy = 1, sz = 1) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 9), material)
  mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz); mesh.castShadow = true; parent.add(mesh)
  return mesh
}

// Floorboards and rug.
box(0, -.2, 0, 19, .35, 14, darkWood)
for (let i = 0; i < 29; i++) {
  const plankMat = mat(['#ac603b','#b46a41','#a85d39','#be7047','#9f5838'][i % 5])
  box(-9.18 + i * .65, .005, 0, .63, .055, 13.95, plankMat)
  for (let j = 0; j < 5; j++) box(-9.18 + i * .65, .04, -6.4 + j * 2.8 + (i % 2) * 1.35, .63, .006, .018, darkWood)
}
box(-.3, .075, 2.8, 7.5, .035, 4.7, mat('#8a3d32'))
box(-.3, .1, 2.8, 7.13, .015, 4.32, mat('#bb7450'))
box(-.3, .115, 2.8, 6.85, .01, 4.05, mat('#9d4c37'))
for (let i = 0; i < 13; i++) for (let j = 0; j < 7; j++) {
  const diamond = box(-3.4 + i * .52, .13, 1.06 + j * .58, .12, .01, .12, mat('#d9a070'))
  diamond.rotation.y = Math.PI / 4
}

// Back wall, framed windows and a stylised sunset landscape.
box(0, 3.2, -7, 19, 6.5, .3, wall)
box(0, .35, -6.78, 19, .7, .12, mat('#813c29'))
const sky = mat('#f5bd88')
function windowPanel(x, width) {
  box(x, 3.55, -6.78, width + .25, 4.5, .1, trim)
  box(x, 3.55, -6.7, width, 4.25, .06, sky)
  box(x, 2.1, -6.65, width, 1.1, .035, mat('#bca679'))
  box(x, 2.1, -6.61, width, .45, .035, mat('#81916d'))
  for (let i = 0; i < 8; i++) {
    const height = .25 + (i % 3) * .17
    box(x - width / 2 + .22 + i * width / 8, 2.35 + height / 2, -6.59, width / 11, height, .025, mat(i % 2 ? '#c87853' : '#db9a6d'))
  }
  box(x, 3.55, -6.52, .12, 4.3, .13, trim)
  box(x, 3.55, -6.51, width, .12, .13, trim)
  box(x, 1.38, -6.48, width + .4, .14, .45, darkWood)
}
windowPanel(-6.8, 3.7)
windowPanel(-2.2, 3.5)
box(-4.55, 3.35, -6.55, .28, 6.4, .28, trim)

// Wooden coffee bar and shelves.
box(5.2, 1.25, -5.15, 7.5, 2.5, 2, mat('#8e4629'))
for (let i = 0; i < 22; i++) box(1.63 + i * .34, 1.25, -4.13, .055, 2.42, .04, mat('#693823'))
box(5.2, 2.55, -5.1, 7.8, .18, 2.2, mat('#d49458'))
for (let k = 0; k < 2; k++) {
  box(5.9, 3.45 + k * 1.1, -6.67, 5.3, .12, .65, darkWood)
  for (let j = 0; j < 7; j++) {
    const x = 3.5 + j * .78
    cylinder(x, 3.66 + k * 1.1, -6.4, .12, .11, .33, j % 2 ? cream : mat('#d69e68'))
  }
}
box(5.3, 3.05, -5.07, 2.15, .95, .84, mat('#913b2b', .35))
box(5.3, 3.57, -5.07, 2.2, .12, .9, brass)
for (let i = 0; i < 4; i++) cylinder(4.55 + i * .48, 3.73, -5.07, .16, .12, .22, cream)
cylinder(7.0, 3.0, -5.05, .18, .24, .85, iron)
cylinder(7.0, 3.55, -5.05, .3, .13, .3, mat('#57453b'))

// Lamps and plants.
function lamp(x, z) {
  cylinder(x, 6.15, z, .025, .025, 1, iron)
  cylinder(x, 5.6, z, .15, .48, .55, mat('#af522c', .55, .2))
  const glow = new THREE.PointLight('#ffb15e', 7, 5)
  glow.position.set(x, 5.25, z); scene.add(glow)
}
lamp(3.2, -4.8); lamp(7.2, -4.8)
function plant(x, z, scale = 1) {
  const g = new THREE.Group(); g.position.set(x, .12, z); g.scale.setScalar(scale); scene.add(g)
  cylinder(0, .28, 0, .25, .19, .55, mat('#b36a42'), g)
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4
    const leaf = sphere(Math.cos(angle) * .27, .7 + (i % 3) * .14, Math.sin(angle) * .27, .28, green[i % 3], g, .45, 1.5, .72)
    leaf.rotation.z = Math.cos(angle) * -.5; leaf.rotation.x = Math.sin(angle) * .5
  }
}
plant(-8.3, -5.7, 1.65); plant(.1, -5.7, 1.35); plant(8.35, -3.2, 1.5)
plant(-8.6, 4.5, 1.8); plant(8.5, 5.3, 1.8)

function chair(x, z, facing) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = facing; scene.add(g)
  for (const dx of [-.35, .35]) for (const dz of [-.31, .31]) {
    const leg = box(dx, .38, dz, .09, .76, .09, darkWood, g)
    leg.rotation.z = dx * -.12
  }
  box(0, .78, 0, .88, .18, .78, seat, g)
  const back = box(0, 1.25, -.36, .88, .98, .16, seat, g)
  back.rotation.x = -.12
}
function table(x, z, radius, angles) {
  cylinder(x, .13, z, .5, .55, .17, iron)
  cylinder(x, .7, z, .1, .13, 1.1, iron)
  cylinder(x, 1.3, z, radius, radius, .18, mat('#c47a44'), scene, 40)
  cylinder(x, 1.41, z, radius * .98, radius * .98, .04, mat('#d18c51'), scene, 40)
  for (const angle of angles) {
    const distance = radius + .65
    chair(x + Math.sin(angle) * distance, z + Math.cos(angle) * distance, angle + Math.PI)
  }
  plant(x - .18, z, .34)
  cylinder(x + .28, 1.52, z + .08, .11, .12, .23, mat('#f5bd67'))
  sphere(x + .28, 1.68, z + .08, .08, new THREE.MeshBasicMaterial({ color: '#ffe5a0' }))
}
table(-5.65, -1.65, 1.05, [-1.4, 1.4])
table(-1.0, -4.05, 1.05, [-1.35, 1.35])
table(5.35, .4, 1.08, [-1.4, 1.4])
table(-.2, 2.65, 1.6, [0, Math.PI / 2, Math.PI, -Math.PI / 2])

const tables = [
  { name: 'Pencere masası', pos: [-5.65, 1.65, -1.65], radius: 1.05, angle: 1.4 },
  { name: 'Köşe masası', pos: [-1, 1.65, -4.05], radius: 1.05, angle: 1.35 },
  { name: 'Kahve masası', pos: [5.35, 1.65, .4], radius: 1.08, angle: 1.4 },
  { name: 'Orta masa', pos: [-.2, 1.65, 2.65], radius: 1.6, angle: 0 },
]
function seatPosition(table, angle) {
  const distance = table.radius + .65
  return [table.pos[0] + Math.sin(angle) * distance, 1.55, table.pos[2] + Math.cos(angle) * distance]
}
function seatedFigure(position, angle, color) {
  const figure = new THREE.Group()
  figure.position.set(position[0], 0, position[2])
  figure.rotation.y = angle + Math.PI
  scene.add(figure)
  const clothing = mat(color)
  const trousers = mat('#423432')
  box(0, 1.15, -.06, .55, .58, .34, clothing, figure)
  for (const x of [-.16, .16]) {
    box(x, .86, .2, .2, .17, .53, trousers, figure)
    box(x, .52, .43, .18, .62, .18, trousers, figure)
  }
  for (const x of [-.36, .36]) box(x, 1.14, -.02, .16, .5, .2, clothing, figure)
  return figure
}
const people = [
  { id: 'deniz', name: 'Deniz', avatar: 'space-explorer', table: 0, angle: -1.4, color: '#49637c', mic: true },
  { id: 'kaan', name: 'Kaan', avatar: 'lantern-fox', table: 1, angle: -1.35, color: '#b17440', mic: false },
  { id: 'ali', name: 'Ali', avatar: 'golden-portrait-man', table: 2, angle: -1.4, color: '#52777b', mic: false },
  { id: 'zeynep', name: 'Zeynep', avatar: 'flower-portrait-woman', table: 3, angle: -Math.PI / 2, color: '#9b5b79', mic: true, talking: true },
  { id: 'mirmir', name: 'Mırmır', avatar: 'ocean-cat', table: 3, angle: Math.PI / 2, color: '#827a7b', mic: false },
]
for (const person of people) {
  person.pos = seatPosition(tables[person.table], person.angle)
  person.figure = seatedFigure(person.pos, person.angle, person.color)
  person.element = document.createElement('div')
  person.element.className = `person${person.talking ? ' talking' : ''}`
  const image = document.createElement('img'); image.src = `/avatars/${person.avatar}.png`; image.alt = ''
  const label = document.createElement('span'); label.textContent = person.name
  const mic = document.createElement('i'); mic.textContent = person.mic ? '🟢' : '🔴'; label.appendChild(mic)
  person.element.append(image, label); markers.appendChild(person.element)
}
let state = createPreviewState()
const you = { id: 'you', pos: seatPosition(tables[0], tables[0].angle), element: document.createElement('div') }
you.figure = seatedFigure(you.pos, tables[0].angle, '#56836e')
you.figure.visible = false
you.element.className = 'person talking'
you.element.hidden = true
const yourAvatar = document.createElement('img'); yourAvatar.src = '/avatars/night-explorer.png'; yourAvatar.alt = ''
const yourName = document.createElement('span'); yourName.textContent = 'Sen 🟢'
you.element.append(yourAvatar, yourName); markers.appendChild(you.element)
for (const [index, table] of tables.entries()) {
  table.element = document.createElement('button'); table.element.className = 'table-marker'
  table.element.dataset.tableIndex = String(index)
  table.element.dataset.mobileLabel = `${table.name} · Otur`
  table.element.textContent = '＋ Otur'; table.element.setAttribute('aria-label', `${table.name}: otur (örnek)`)
  table.element.addEventListener('click', () => {
    try {
      state = selectTable(state, index)
      you.pos = seatPosition(table, table.angle)
      you.figure.position.set(you.pos[0], 0, you.pos[2]); you.figure.rotation.y = table.angle + Math.PI
      you.figure.visible = true; you.element.hidden = false; project(you)
      hint.textContent = `${table.name} seçildi · Bu bir örnek önizlemedir`
      renderer.render(scene, camera)
      refreshCoffees()
      refreshOwnership()
    } catch (error) { hint.textContent = error.message }
  })
  markers.appendChild(table.element)
}
const coffeeMarkers = [...people, you].map((person) => {
  const element = document.createElement('div')
  element.className = 'coffee-marker'; element.hidden = true
  markers.appendChild(element)
  return { person, element, pos: [0, 0, 0] }
})
const machine = { pos: [5.3, 4.0, -5.05], element: document.createElement('button') }
machine.element.className = 'table-marker machine'
machine.element.textContent = '☕ Kahve menüsü'
machine.element.setAttribute('aria-label', 'Kahve menüsünü aç')
markers.appendChild(machine.element)
const dialog = document.querySelector('#coffee-dialog')
const coffeeChoice = document.querySelector('#coffee-choice')
const recipientChoice = document.querySelector('#coffee-recipient')
const coffeeError = document.querySelector('#coffee-error')
const balance = document.querySelector('#balance')
const ownerPanel = document.querySelector('#owner-panel')
let ownerPanelSignature = ''
for (const coffee of COFFEES) coffeeChoice.add(new Option(`${coffee.name} · ${coffee.price} örnek altın`, coffee.id))
machine.element.addEventListener('click', () => {
  const table = state.members.find((member) => member.id === 'you').table
  recipientChoice.replaceChildren()
  for (const member of state.members.filter((member) => table !== null && member.table === table))
    recipientChoice.add(new Option(member.name, member.id))
  if (table !== null) recipientChoice.value = 'you'
  coffeeError.textContent = table === null ? 'Sipariş için önce bir masaya otur.' : ''
  dialog.showModal()
})
document.querySelector('#coffee-cancel').addEventListener('click', () => dialog.close())
document.querySelector('#coffee-buy').addEventListener('click', () => {
  try {
    state = buyCoffee(state, coffeeChoice.value, recipientChoice.value, Date.now())
    const recipient = state.members.find((member) => member.id === recipientChoice.value)
    hint.textContent = `${recipient.name} için örnek kahve hazır · Gerçek altın harcanmadı`
    dialog.close()
    refreshCoffees()
  } catch (error) { coffeeError.textContent = error.message }
})
function refreshCoffees() {
  const now = Date.now()
  balance.textContent = `🪙 ${state.balance} örnek altın`
  for (const marker of coffeeMarkers) {
    const coffee = activeCoffee(state, marker.person.id, now)
    const member = state.members.find((item) => item.id === marker.person.id)
    marker.element.hidden = !coffee || member.table === null
    if (marker.element.hidden) continue
    const table = tables[member.table]
    marker.pos = [
      table.pos[0] + (marker.person.pos[0] - table.pos[0]) * .85,
      1.65,
      table.pos[2] + (marker.person.pos[2] - table.pos[2]) * .85,
    ]
    const seconds = Math.max(0, Math.ceil((coffee.expiresAt - now) / 1000))
    const name = COFFEES.find((item) => item.id === coffee.coffeeId).name
    marker.element.textContent = `☕ ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
    marker.element.setAttribute('aria-label', `${member.name}: ${name}, ${seconds} saniye kaldı`)
    project(marker)
  }
}
function refreshOwnership() {
  const now = Date.now()
  state = updateOwnership(state, now)
  const table = state.members.find((member) => member.id === 'you').table
  for (const person of people) {
  const seated = state.members.find((member) => member.id === person.id).table !== null
  person.figure.visible = seated
  person.element.hidden = !seated
  }
  ownerPanel.hidden = table === null
  if (table === null) {
    ownerPanel.replaceChildren()
  ownerPanelSignature = ''
  return
  }
  const status = state.ownership[table]
  const signature = JSON.stringify([table, status.ownerId, status.offer?.memberId,
  state.members.filter((member) => member.table === table).map((member) => member.id)])
  const description = signature === ownerPanelSignature ? ownerPanel.querySelector('p') : document.createElement('p')
  if (status.ownerId) {
  const owner = state.members.find((member) => member.id === status.ownerId)
  description.textContent = `Örnek masa sahibi: ${owner.name}`
  } else if (status.offer) {
  const member = state.members.find((item) => item.id === status.offer.memberId)
  const seconds = Math.ceil((status.offer.expiresAt - now) / 1000)
  description.textContent = `Örnek sahiplik teklifi: ${member.name} · ${OWNER_PRICE} altın · ${seconds} sn`
  } else description.textContent = 'Örnek masada sahip yok.'
  if (signature === ownerPanelSignature) return
  ownerPanelSignature = signature
  ownerPanel.replaceChildren()
  ownerPanel.appendChild(description)
  const addButton = (text, action) => {
  const button = document.createElement('button')
  button.textContent = text
  button.addEventListener('click', () => {
    try {
      state = action()
      hint.textContent = 'Örnek işlem · Gerçek altın harcanmadı'
    } catch (error) { hint.textContent = error.message }
    refreshCoffees()
    refreshOwnership()
    renderer.render(scene, camera)
  })
  ownerPanel.appendChild(button)
  }
  if (status.offer?.memberId === 'you') {
  addButton('Kabul et', () => respondToOwnerOffer(state, true, Date.now()))
  addButton('Reddet', () => respondToOwnerOffer(state, false, Date.now()))
  }
  if (status.ownerId === 'you') {
  for (const member of state.members.filter((item) => item.table === table && item.id !== 'you'))
    addButton(`${member.name} çıkar`, () => removeFromTable(state, member.id, Date.now()))
  }
}
document.querySelector('#sound').addEventListener('click', (event) => {
  event.currentTarget.textContent = event.currentTarget.textContent === '◖))' ? '◖×' : '◖))'
  hint.textContent = 'Ses kontrolü örnek gösterimdir'
})
document.querySelector('#mic').addEventListener('click', (event) => {
  event.currentTarget.classList.toggle('mic')
  hint.textContent = 'Mikrofon kontrolü örnek gösterimdir'
})
document.querySelector('#emoji').addEventListener('click', () => { hint.textContent = '✨ Tepki · örnek gösterim' })

function project(item) {
  const point = new THREE.Vector3(...item.pos).project(camera)
  item.element.style.left = `${(point.x + 1) * innerWidth / 2}px`
  item.element.style.top = `${(-point.y + 1) * innerHeight / 2}px`
}
function resize() {
  const aspect = innerWidth / innerHeight
  const span = aspect < 1 ? 12.5 / aspect : 9.5
  camera.left = -span * aspect; camera.right = span * aspect; camera.top = span; camera.bottom = -span
  camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight)
  renderer.render(scene, camera)
  people.forEach(project); tables.forEach(project); project(you); project(machine); refreshCoffees()
}
window.addEventListener('resize', resize)
window.setInterval(() => { refreshCoffees(); refreshOwnership(); renderer.render(scene, camera) }, 1000)
resize()
