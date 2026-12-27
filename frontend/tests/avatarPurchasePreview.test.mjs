import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const lobby = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
const styles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')

test('avatar choices open a large preview before selection or purchase', () => {
  assert.match(lobby, /onClick=\{\(\) => setAvatarPreviewId\(option\.id\)\}/)
  assert.match(lobby, /className="avatar-preview-overlay"/)
  assert.match(lobby, /className="avatar-preview-large"/)
  assert.match(lobby, /aria-modal="true"[\s\S]*aria-labelledby="avatar-preview-title"/)
  assert.match(styles, /\.avatar-preview-card \.avatar-preview-large \{ width: 156px; height: 156px;/)
})

test('paid avatars require confirmation only while gold is enabled', () => {
  assert.match(lobby, /if \(!moderationAccess\?\.isAdmin && goldEnabled && option\.price > 0 && !\(avatarId in \(ownedAvatars \?\? \{\}\)\)\) \{[\s\S]*window\.confirm\(`Emin misin\? \$\{option\.name\} avatarı için \$\{option\.price\} altın harcanacak/)
  assert.match(lobby, /const paid = !moderationAccess\?\.isAdmin && goldEnabled && option\.price > 0/)
  assert.match(lobby, /`Satın Al · \$\{avatarPreview\.price\} altın`/)
  assert.match(lobby, /const updated = await changeAvatar\(avatarId\)/)
})
