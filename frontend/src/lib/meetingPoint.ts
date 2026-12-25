import type { MeetingPointView } from './types'

export const MEETING_POINT_OWNER_PRICE = 20

export const MEETING_POINT_TABLES = [
  { name: 'Pencere masası', seats: [0, 1] },
  { name: 'Köşe masası', seats: [2, 3] },
  { name: 'Kahve masası', seats: [4, 5] },
  { name: 'Orta masa', seats: [6, 7, 8, 9] },
]

export function tableForSeat(seat: number | null | undefined) {
  if (seat == null || seat < 0 || seat > 9) return -1
  return seat < 2 ? 0 : seat < 4 ? 1 : seat < 6 ? 2 : 3
}

export function meetingPointTableAction(index: number, currentSeat: number | null | undefined, occupiedSeats: (number | null | undefined)[]) {
  const table = MEETING_POINT_TABLES[index]
  if (!table) return { type: 'invalid' } as const
  if (tableForSeat(currentSeat) === index) return { type: 'inspect' } as const
  const seat = table.seats.find((candidate) => !occupiedSeats.includes(candidate))
  return seat === undefined ? { type: 'full' } as const : { type: 'sit', seat } as const
}

export function activeMeetingPointCoffees(coffees: MeetingPointView['coffees'], now: number) {
  return new Map(coffees.filter((coffee) => coffee.expiresAt > now)
    .map((coffee) => [coffee.accountId.toLowerCase(), coffee]))
}
