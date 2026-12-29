import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const jsx = moduleUrl('export const jsx = (type, props) => ({ type, props }); export const jsxs = jsx; export const Fragment = Symbol("Fragment")')
const avatar = moduleUrl('export const Avatar = () => null')
const info = moduleUrl('export const GameInfo = () => null')
const games = moduleUrl("export const GAMES = [{ id: 'pisti', name: 'Pişti', icon: 'x', description: 'Oyna' }]")
const participation = moduleUrl('export const PublicGameParticipation = () => null')
const react = moduleUrl('export const useEffect = () => {}; export const useState = (initial) => [typeof initial === "function" ? initial() : initial, () => {}]; export const useMemo = (factory) => factory();')
const { PublicGameParticipation } = await import(participation)
async function load(path, imports) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8')
  let compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText.replaceAll('"react/jsx-runtime"', JSON.stringify(jsx))
  for (const [from, to] of Object.entries(imports)) {
    compiled = compiled.replaceAll(`'${from}'`, `'${to}'`).replaceAll(`"${from}"`, `"${to}"`)
  }
  return import(moduleUrl(compiled))
}
const { TeamPistiTable } = await load('../src/components/TeamPistiTable.tsx', {
  '../lib/Avatar': avatar, './GameInfo': info, './TeamPistiTable.css': moduleUrl(''),
})
const { PrivateTeamGameLobby } = await load('../src/components/PrivateTeamGameLobby.tsx', {
  '../lib/games': games, './PublicGameParticipation': participation, './PrivateTeamGameLobby.css': moduleUrl(''),
  '../lib/Avatar': avatar, react,
})
function nodes(node) {
  if (!node || typeof node !== 'object') return []
  return [node, ...[node.props?.children].flat(Infinity).flatMap(nodes)]
}

test('opening pile renders three card backs and one visible card for both player counts', () => {
  for (const count of [2, 4]) {
    const game = {
      round: 1, phase: 'playing', players: Array.from({ length: count }, (_, index) => ({ accountId: `${index}`, cardCount: 4 })),
      turn: '0', teamScores: [0, 0], captured: [0, 0], stockCount: 48 - count * 4,
      pile: [null, null, null, { id: 'spades-5', suit: 'spades', rank: 5 }], hand: [], lastCapture: null,
    }
    const tree = nodes(TeamPistiTable({ game, members: [], myAccountId: '0', connected: true }))
    assert.equal(tree.filter((node) => node.props?.['aria-label'] === 'Kapalı kart').length, 3)
    assert.equal(tree.filter((node) => node.props?.card?.id === 'spades-5').length, 1)
    if (count === 2) assert.ok(tree.some((node) => node.props?.className?.includes('pisti-player seat-2')))
  }
})

test('three-player pişti displays individual scores and captured cards', () => {
  const game = {
    round: 1, phase: 'playing', players: ['me', 'p2', 'p3'].map((accountId) => ({ accountId, cardCount: 4 })),
    turn: 'me', teamScores: [0, 0], captured: [0, 0], playerScores: [12, 7, 3], playerCaptured: [15, 10, 8],
    stockCount: 36, pile: [], hand: [], lastCapture: null,
  }
  const tree = nodes(TeamPistiTable({ game, members: [], myAccountId: 'me', connected: true }))
  assert.ok(tree.some((node) => node.props?.children === '3 OYUNCU · BİREYSEL PİŞTİ'))
  assert.ok(tree.some((node) => node.props?.children === '15 – 10 – 8'))
  assert.ok(tree.some((node) => node.props?.children === 12))
})

test('hand shows playable cards without the redundant heading, instructions or count', () => {
  for (const hand of [[], [{ id: 'spades-5', suit: 'spades', rank: 5 }]]) {
    const game = {
      round: 1, phase: 'playing', players: [{ accountId: 'me', cardCount: hand.length }, { accountId: 'p2', cardCount: 4 }],
      turn: 'me', teamScores: [0, 0], captured: [0, 0], stockCount: 32, pile: [], hand, lastCapture: null,
    }
    const tree = nodes(TeamPistiTable({ game, members: [], myAccountId: 'me', connected: true }))
    assert.ok(!tree.some((node) => node.props?.className === 'pisti-hand-label'))
    assert.ok(tree.some((node) => node.props?.className === 'pisti-hand'))
    const cards = tree.filter((node) => node.props?.className === 'pisti-hand-card')
    assert.equal(cards.length, hand.length)
    if (cards.length) assert.equal(cards[0].props.disabled, false)
  }
})

test('only Pişti removes the separate close-game button', async () => {
  const room = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
  assert.match(room, /canModerate && privateTeamGame !== 'pisti' && <button[^]*?Oyunu kapat/)
  assert.match(room, /onClose=\{canModerate \? \(\) => void selectGame\(null\) : undefined\}/)
})

test('public pişti allows a game to start with exactly two or four selected players', () => {
  for (const count of [0, 1, 2, 3, 4]) {
    const tree = nodes(PrivateTeamGameLobby({
      game: 'pisti', playerCount: count, isPublic: true, directPairMode: true, flexiblePisti: true,
      canStart: true, connected: true, onStart() {}, onSetPublicGameParticipation: async () => {},
    }))
    const start = tree.find((node) => node.type === 'button' && node.props.children === 'Oyunu başlat')
    assert.equal(start.props.disabled, count !== 2 && count !== 4)
    assert.equal(tree.find((node) => node.type === PublicGameParticipation).props.maxPlayers, 4)
  }
})

test('public group pişti accepts three players and displays its server countdown', () => {
  const tree = nodes(PrivateTeamGameLobby({
    game: 'pisti', playerCount: 3, isPublic: true, directPairMode: true, flexiblePisti: true,
    supportsThreePlayers: true, autoStartPisti: true, pistiStartAt: Date.now() + 5000,
    canStart: false, connected: true, onStart() {}, onSetPublicGameParticipation: async () => {},
  }))
  const status = tree.find((node) => node.props?.role === 'status')
  const participation = tree.find((node) => node.type === PublicGameParticipation)
  assert.match(status.props.children, /Pişti \d+ saniye içinde başlayacak/)
  assert.equal(participation.props.maxPlayers, 4)
  assert.ok(tree.some((node) => node.props?.children === '2, 3 VEYA 4 OYUNCU'))
})

test('card lobby seats show selected public players and pair-room members', () => {
  const members = [
    { accountId: 'one', displayName: 'Deniz' },
    { accountId: 'two', displayName: 'Ece' },
    { accountId: 'spectator', displayName: 'İzleyici' },
  ]
  const common = { game: 'pisti', connected: true, canStart: false, onStart() {}, members }
  const publicTree = nodes(PrivateTeamGameLobby({
    ...common, isPublic: true, playerCount: 1, publicGameParticipantAccountIds: ['two'],
  }))
  const publicSeats = publicTree.filter((node) => /^card-game-lobby-player(?: |$)/.test(node.props?.className ?? ''))
  assert.equal(publicSeats.length, 4)
  assert.ok(nodes(publicSeats[0]).some((node) => node.props?.children === 'Ece'))
  assert.ok(!publicTree.some((node) => node.props?.children === 'İzleyici'))

  const pairTree = nodes(PrivateTeamGameLobby({ ...common, members: members.slice(0, 2), pairMode: true, playerCount: 2 }))
  assert.equal(pairTree.filter((node) => /^card-game-lobby-player(?: |$)/.test(node.props?.className ?? '')).length, 2)
  assert.equal(pairTree.filter((node) => node.props?.children === 'Oda üyesi').length, 2)
})

test('two-person room pişti offers local play and pair matchmaking', () => {
  const tree = nodes(PrivateTeamGameLobby({
    game: 'pisti', playerCount: 2, pairMode: true, allowDirectPairPlay: true, canStart: true,
    connected: true, onStart() {}, onPairConsent: async () => {},
  }))
  assert.ok(tree.some((node) => node.type === 'button' && node.props.children === "Bu odada 1'e 1 oyna"))
  assert.ok(tree.some((node) => node.type === 'button' && node.props.children === 'Eşleşmeye katıl · Ücretsiz'))
})

test('free pair matchmaking is identified before consent', () => {
  const tree = nodes(PrivateTeamGameLobby({
    game: 'pisti', playerCount: 2, pairMode: true, connected: true,
    canStart: false, onStart() {}, onPairConsent: async () => {},
  }))
  assert.ok(tree.some((node) => node.type === 'button' && node.props.children === 'Eşleşmeye katıl · Ücretsiz'))
  assert.doesNotMatch(tree.map((node) => node.props?.children).join('|'), /Oyunu başlat/)
})
