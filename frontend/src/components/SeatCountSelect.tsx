type Props = {
  value: number
  onChange: (value: number) => void
  minimum?: number
}

export function SeatCountSelect({ value, onChange, minimum = 1 }: Props) {
  return <select value={value} onChange={(event) => onChange(Number(event.target.value))}>
    {Array.from({ length: 20 }, (_, index) => index + 1).map((count) =>
      <option key={count} value={count} disabled={count < minimum}>{count}</option>)}
  </select>
}
