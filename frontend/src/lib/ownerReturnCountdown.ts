export function ownerReturnSeconds(deadline: number, now: number): number | null {
  const remaining = deadline - now
  return remaining > 0 && remaining <= 10_000 ? Math.ceil(remaining / 1000) : null
}
