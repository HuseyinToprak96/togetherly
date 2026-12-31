export function canToggleMinimizedMicrophone(enabled: boolean, canEnable: boolean, online: boolean) {
  return online && (enabled || canEnable)
}
