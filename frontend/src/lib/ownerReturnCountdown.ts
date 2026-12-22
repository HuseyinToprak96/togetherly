export function ownerReturnSeconds(deadline: number, now: number): number | null {
  const remaining = deadline - now
  return remaining <= 10_000 ? Math.max(0, Math.ceil(remaining / 1000)) : null
}
