export const USERNAME_PATTERN = String.raw`[\p{L}\p{Nd}]{2,15}`
export const USERNAME_VALIDATION_MESSAGE = 'Kullanıcı adı 2-15 karakter olmalı; yalnızca harf ve rakam içerebilir.'

export function isValidUsername(value: string) {
  return /^[\p{L}\p{Nd}]{2,15}$/u.test(value.trim())
}

export function normalizeUsername(value: string) {
  const trimmed = value.trim()
  if (!trimmed) return ''
  return trimmed.toLocaleLowerCase('tr-TR').replace(/^\w/, (character) => character.toLocaleUpperCase('tr-TR'))
}

export function containsDisallowedUsernameText(value: string) {
  const normalized = normalizeUsername(value).toLocaleLowerCase('tr-TR')
  if (normalized.includes('admin')) return true
  return ['amk', 'aq', 'amq', 'anan', 'siktir', 'sik', 'göt', 'got', 'orospu', 'kahbe', 'kahpe', 'piç', 'pic', 'ibne', 'gavat', 'yarrak', 'yarak', 'salak', 'aptal', 'gerizekal', 'gerzek', 'mal', 'bok', 'kıç', 'kic']
    .some((word) => normalized.includes(word))
}
