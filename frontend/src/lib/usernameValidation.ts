export const USERNAME_PATTERN = String.raw`[\p{L}\p{Nd}]{2,15}`
export const USERNAME_VALIDATION_MESSAGE = 'Kullanıcı adı 2-15 karakter olmalı; yalnızca harf ve rakam içerebilir.'

export function isValidUsername(value: string) {
  return /^[\p{L}\p{Nd}]{2,15}$/u.test(value.trim())
}
