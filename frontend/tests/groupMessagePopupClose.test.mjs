import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const source = await readFile(new URL('../src/components/GroupMessages.tsx', import.meta.url), 'utf8')

test('group chat popup closes immediately and late service responses cannot reopen it', () => {
  assert.match(source, /const closeGroup = \(\) => \{\s*selectedGroupIdRef\.current = null\s+setSelected\(null\)/)
  assert.match(source, /if \(selectedGroupIdRef\.current\) \{\s*const current = result\.find/)
  assert.match(source, /if \(event\.target === event\.currentTarget\) closeCreateDialog\(\)/)
  assert.match(source, /aria-label="Grubu kapat" onClick=\{closeGroup\}/)
  assert.doesNotMatch(source, /if \(event\.target === event\.currentTarget && !busy\)/)
})
