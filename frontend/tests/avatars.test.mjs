import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/avatars.tsx', import.meta.url), 'utf8')
const avatarSource = await readFile(new URL('../src/lib/Avatar.tsx', import.meta.url), 'utf8')
const featuredSource = await readFile(new URL('../src/lib/featuredAvatars.tsx', import.meta.url), 'utf8')
const featuredCompiled = ts.transpileModule(featuredSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
const featuredModuleUrl = `data:text/javascript;base64,${Buffer.from(featuredCompiled).toString('base64')}`
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from \'react\'', `from '${import.meta.resolve('react')}'`)
const catalogUrl = `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`
const avatarCompiled = ts.transpileModule(avatarSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${import.meta.resolve('react')}'`)
  .replace("from './featuredAvatars'", `from '${featuredModuleUrl}'`)
  .replace("from './avatars'", `from '${catalogUrl}'`)
const { Avatar } = await import(`data:text/javascript;base64,${Buffer.from(avatarCompiled).toString('base64')}`)
const { AVATAR_OPTIONS, AvatarSettingsContext, DEFAULT_AVATAR_ID, avatarIdForDisplay, avatarGroupTabs, groupAvatars } = await import(catalogUrl)

test('avatar groups put current first, then owned by acquisition date, with free and paid options separate', () => {
  const custom = { id: 'upload-0123456789abcdef0123456789abcdef', name: 'Yüklenen', imageUrl: '/avatar' }
  const groups = groupAvatars('bee', { 'moon-cat': 10, 'aurora-fox': 20, bee: 1 }, { 'cloud-dragon': true }, [custom], false, false,
    { 'panda-star': { groupId: 'general', price: 25 }, 'cloud-dragon': { groupId: 'general', price: 10 } })
  assert.deepEqual(groups.owned.map((option) => option.id), ['bee', 'aurora-fox', 'moon-cat'])
  assert.ok(groups.free.some((option) => option.id === custom.id))
  assert.ok(groups.free.some((option) => option.id === 'fox'))
  assert.ok(groups.paid.some((option) => option.id === 'panda-star'))
  assert.ok(!groups.paid.some((option) => option.id === 'cloud-dragon'))
  assert.ok(!groups.free.some((option) => option.id === 'bee'))
})

test('all avatars start free in General, regardless of artwork type or role', () => {
  for (const [admin, primary] of [[false, false], [true, false], [true, true]]) {
    const groups = groupAvatars(DEFAULT_AVATAR_ID, {}, {}, [], admin, primary)
    assert.equal(groups.paid.length, 0)
    assert.ok(groups.free.length > 0)
    assert.ok(groups.free.every((option) => option.price === 0 && option.groupId === 'general'))
  }
})

test('individual prices and groups apply to regular, photo, featured and uploaded avatars without overriding ownership', () => {
  const custom = { id: 'upload-0123456789abcdef0123456789abcdef', name: 'Yüklenen', imageUrl: '/avatar' }
  const settings = Object.fromEntries(['bee', 'sugar-beet', custom.id, 'moon-cat'].map((id, index) =>
    [id, { groupId: 'collection', price: index + 3 }]))
  const groups = groupAvatars(DEFAULT_AVATAR_ID, { 'moon-cat': 1 }, {}, [custom], false, false, settings)
  assert.deepEqual(groups.paid.map(({ id, price }) => [id, price]), [['bee', 3], ['sugar-beet', 4], [custom.id, 5]])
  assert.equal(groups.owned[0].id, 'moon-cat')
  assert.ok(groups.free.some((option) => option.id === 'aurora-fox'))
  assert.ok(groups.paid.every((option) => option.groupId === 'collection'))
})

test('avatar package mappings follow the catalog for free, owned and paid avatars', () => {
  const settings = {
    'night-explorer': { groupId: 'general', price: 4, themeId: 'night-lounge' },
    'night-explorer-woman': { groupId: 'general', price: 0, themeId: 'night-lounge' },
  }
  const groups = groupAvatars('fox', { 'night-explorer': 1 }, {}, [], false, false, settings)
  assert.equal(groups.owned.find((avatar) => avatar.id === 'night-explorer').themeId, 'night-lounge')
  assert.equal(groups.free.find((avatar) => avatar.id === 'night-explorer-woman').themeId, 'night-lounge')
  assert.equal(groups.free.find((avatar) => avatar.id === 'bee').themeId, null)
})

test('tabs omit empty, removed and role-inaccessible groups, including owned or current restricted avatars', () => {
  const catalogGroups = [{ id: 'general', name: 'Genel' }, { id: 'admins', name: 'Yönetim' },
    { id: 'root', name: 'Asıl Admin' }, { id: 'empty', name: 'Boş' }, { id: 'removed', name: 'Kaldırılan' }]
  const settings = { 'admin-gold': { groupId: 'admins', price: 0 }, 'admin-crimson': { groupId: 'admins', price: 0 },
    'admin-sovereign': { groupId: 'root', price: 0 }, bee: { groupId: 'removed', price: 3 } }
  const tabsFor = (admin, primary) => avatarGroupTabs(catalogGroups,
    Object.values(groupAvatars('bee', { bee: 1, 'admin-sovereign': 2 }, { bee: true }, [], admin, primary, settings)).flat())
  assert.deepEqual(tabsFor(false, false).map((group) => group.id), ['general'])
  assert.deepEqual(tabsFor(true, false).map((group) => group.id), ['admins'])
  assert.deepEqual(tabsFor(true, true).map((group) => group.id), ['admins', 'root'])
})

test('avatar tabs preserve the catalog order while omitting hidden and empty groups', () => {
  const groups = [{ id: 'special', name: 'Özel' }, { id: 'hidden', name: 'Gizli', hidden: true },
    { id: 'general', name: 'Genel' }, { id: 'empty', name: 'Boş' }]
  const choices = Object.values(groupAvatars('fox', {}, {}, [], false, false,
    { bee: { groupId: 'special', price: 0 }, cat: { groupId: 'hidden', price: 0 } })).flat()
  assert.deepEqual(avatarGroupTabs(groups, choices).map((group) => group.id), ['special', 'general'])
})

test('new avatar can be selected without changing existing fallback avatars', () => {
  assert.ok(AVATAR_OPTIONS.some((option) => option.id === 'pink-cat'))
  assert.equal(avatarIdForDisplay('pink-cat', 'Ali'), 'pink-cat')
  assert.equal(avatarIdForDisplay(null, 'Ali'), 'owl')
  assert.equal(avatarIdForDisplay(null, 'Zeynep'), 'alien')
  assert.equal(avatarIdForDisplay('unknown', 'Ahmet'), 'whale')
})

test('uploaded avatars keep their id and render from the public image endpoint', () => {
  const id = 'upload-0123456789abcdef0123456789abcdef'
  assert.equal(avatarIdForDisplay(id, 'Ali'), id)
  const markup = renderToStaticMarkup(createElement(
    AvatarSettingsContext.Provider,
    { value: { removed: {}, customAvatars: [{ id, name: 'Yüklenen', imageUrl: `/api/avatars/custom/${id}/image` }], error: null } },
    createElement(Avatar, { avatarId: id, name: 'Ali' }),
  ))
  assert.match(markup, new RegExp(`/api/avatars/custom/${id}/image`))
  assert.match(markup, /avatar-custom-image/)
})

test('photo portraits are free selectable avatars with local artwork and respect removal', async () => {
  const groups = groupAvatars('fox', {}, {}, [])
  for (const id of [
    'dj-woman', 'dj-man', 'neon-woman', 'moon-wolf',
    'snow-leopard', 'detective-raccoon', 'space-explorer', 'night-explorer', 'night-explorer-woman', 'sun-lion', 'ocean-cat',
    'library-raven', 'city-adventurer', 'bamboo-panda', 'steam-robot', 'lantern-fox', 'sugar-beet',
    'violet-portrait-man', 'violet-portrait-woman',
    'moon-wolf-woman', 'moon-wolf-man', 'golden-portrait-man', 'flower-portrait-woman',
    'redhead-portrait-woman', 'amber-portrait-woman', 'brunette-portrait-woman', 'neon-mask',
    'crew-smile-boy', 'crew-wink-girl', 'crew-sunglasses-boy', 'crew-redhead-girl',
    'crew-bearded-man', 'crew-glasses-girl', 'crew-curly-boy', 'crew-headphones-girl',
    'crew-cap-boy', 'crew-blonde-girl', 'crew-thoughtful-boy', 'crew-red-hoodie-girl',
    'crew-bangs-girl', 'crew-curly-smile-boy', 'crew-wink-woman', 'crew-golden-boy',
  ]) {
    assert.ok(groups.free.some((option) => option.id === id))
    assert.equal(avatarIdForDisplay(id, 'Ali'), id)
    const markup = renderToStaticMarkup(createElement(Avatar, { avatarId: id, name: 'Ali' }))
    assert.match(markup, new RegExp(`/avatars/${id}\\.png`))
    assert.match(markup, /avatar-photo/)
    assert.ok((await readFile(new URL(`../public/avatars/${id}.png`, import.meta.url))).length > 0)
    const removed = renderToStaticMarkup(createElement(
      AvatarSettingsContext.Provider,
      { value: { removed: { [id]: true }, customAvatars: [], error: null } },
      createElement(Avatar, { avatarId: id, name: 'Ali' }),
    ))
    assert.doesNotMatch(removed, /avatar-photo/)
  }
})

test('Togetherly Crew avatars are grouped together by default', () => {
  const ids = AVATAR_OPTIONS.filter((option) => option.id.startsWith('crew-')).map((option) => option.id)
  const choices = Object.values(groupAvatars(DEFAULT_AVATAR_ID, {}, {}, [], false, false,
    Object.fromEntries(ids.map((id) => [id, { groupId: 'togetherly-crew', price: 0 }])))).flat()
  assert.equal(ids.length, 16)
  assert.ok(choices.filter((option) => option.id.startsWith('crew-')).every((option) => option.groupId === 'togetherly-crew'))
  assert.deepEqual(avatarGroupTabs([{ id: 'togetherly-crew', name: 'Togetherly Crew' }], choices).map((group) => group.name),
    ['Togetherly Crew'])
})

test('new avatar renders independently when shown more than once', () => {
  const markup = renderToStaticMarkup(createElement(Fragment, null,
    createElement(Avatar, { avatarId: 'pink-cat', name: 'A' }),
    createElement(Avatar, { avatarId: 'pink-cat', name: 'B' }),
  ))
  assert.equal((markup.match(/viewBox="0 0 100 100"/g) ?? []).length, 2)
  const gradientIds = [...markup.matchAll(/<linearGradient id="([^"]+)"/g)].map((match) => match[1])
  assert.equal(new Set(gradientIds).size, 2)
  for (const id of gradientIds) assert.ok(markup.includes(`url(#${id})`))
})

test('admin portraits are hidden from non-admin choices, including owned and current, but render publicly', async () => {
  for (const id of ['admin-gold', 'admin-crimson', 'admin-sovereign']) {
    for (const groups of [groupAvatars('fox', {}, {}, []), groupAvatars(id, { [id]: 1 }, {}, [], false)]) {
      assert.ok(!Object.values(groups).flat().some((option) => option.id === id))
    }
    assert.ok(groupAvatars('fox', {}, {}, [], true, true).free.some((option) => option.id === id))
    assert.ok(!Object.values(groupAvatars('fox', {}, { [id]: true }, [], true)).flat().some((option) => option.id === id))
    assert.equal(avatarIdForDisplay(id, 'Admin'), id)
    const markup = renderToStaticMarkup(createElement(Avatar, { avatarId: id, name: 'Admin' }))
    assert.match(markup, new RegExp(`/avatars/${id}\\.png`))
    assert.ok((await readFile(new URL(`../public/avatars/${id}.png`, import.meta.url))).length > 0)
  }
})

test('root and delegated admins can select only their three or two role avatars, never normal or uploaded ones', () => {
  const custom = { id: 'upload-0123456789abcdef0123456789abcdef', name: 'Yüklenen', imageUrl: '/avatar' }
  const owned = { fox: 1, 'aurora-fox': 2, 'admin-sovereign': 3, [custom.id]: 4 }
  const choices = (isAdmin, primary) => Object.values(groupAvatars('fox', owned, {}, [custom], isAdmin, primary))
    .flat().map((option) => option.id).sort()
  assert.deepEqual(choices(true, false), ['admin-crimson', 'admin-gold'])
  assert.deepEqual(choices(true, true), ['admin-crimson', 'admin-gold', 'admin-sovereign'])
  assert.deepEqual(choices(false, true), ['admin-crimson', 'admin-gold', 'admin-sovereign'])
  const normal = choices(false, false)
  assert.ok(normal.includes('fox') && normal.includes('aurora-fox') && normal.includes(custom.id))
  assert.ok(!normal.some((id) => id.startsWith('admin-')))
})

test('full-frame avatars fill transparent artwork corners with the displayed avatar background', () => {
  const render = (avatarId, removed = {}) => renderToStaticMarkup(createElement(
    AvatarSettingsContext.Provider,
    { value: { removed, customAvatars: [], error: null } },
    createElement(Avatar, { avatarId, name: 'Ali', fillFrame: true }),
  ))
  assert.match(render('pink-cat'), /background-color:#fff2fb/)
  assert.match(render('pink-cat', { 'pink-cat': true }), /background-color:#e5d8f3/)
  assert.doesNotMatch(renderToStaticMarkup(createElement(Avatar, { avatarId: 'pink-cat', name: 'Ali' })), /background-color/)
})

test('superhero avatars are selectable and each has a distinct rendering', () => {
  const ids = ['hero-star', 'hero-lightning', 'hero-moon', 'hero-nature']
  const renderings = ids.map((id) => {
    assert.ok(AVATAR_OPTIONS.some((option) => option.id === id))
    assert.equal(avatarIdForDisplay(id, 'Ali'), id)
    const markup = renderToStaticMarkup(createElement(Avatar, { avatarId: id, name: 'Ali' }))
    assert.match(markup, /viewBox="0 0 100 100"/)
    return markup
  })
  assert.equal(new Set(renderings).size, ids.length)
})

test('additional characters can be selected and render their own artwork', () => {
  const ids = ['astronaut', 'wizard', 'pirate', 'ghost', 'bee', 'mushroom', 'octopus']
  const renderings = ids.map((id) => {
    assert.ok(AVATAR_OPTIONS.some((option) => option.id === id))
    assert.equal(avatarIdForDisplay(id, 'Ali'), id)
    return renderToStaticMarkup(createElement(Avatar, { avatarId: id, name: 'Ali' }))
  })
  assert.equal(new Set(renderings).size, ids.length)
})

test('ten featured voice avatars are selectable and visually distinct', () => {
  const featured = AVATAR_OPTIONS.filter((option) => option.shape === 'featured')
  assert.equal(featured.length, 10)
  const renderings = featured.map((option) => {
    assert.equal(avatarIdForDisplay(option.id, 'Ali'), option.id)
    return renderToStaticMarkup(createElement(Avatar, { avatarId: option.id, name: option.name }))
  })
  assert.equal(new Set(renderings).size, 10)
})

test('removed avatars display the system default except in admin previews', () => {
  const render = (id, showRemoved = false) => renderToStaticMarkup(createElement(
    AvatarSettingsContext.Provider,
    { value: { removed: { bee: true }, customAvatars: [], error: null } },
    createElement(Avatar, { avatarId: id, name: 'Ali', showRemoved }),
  ))
  assert.equal(render('bee'), render(DEFAULT_AVATAR_ID))
  assert.notEqual(render('bee', true), render(DEFAULT_AVATAR_ID))
  assert.notEqual(render('cat'), render(DEFAULT_AVATAR_ID))
})
