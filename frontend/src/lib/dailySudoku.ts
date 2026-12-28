const size = 6
const cellCount = size * size

export function findMiniSudokuSolution(puzzle: string): string[] | null {
  if (puzzle.length !== cellCount || /[^0-6]/.test(puzzle)) return null

  const board = puzzle.split('')
  const candidatesFor = (cell: number) => {
    const row = Math.floor(cell / size)
    const column = cell % size
    const used = new Set<string>()
    for (let index = 0; index < size; index++) {
      used.add(board[row * size + index])
      used.add(board[index * size + column])
    }
    const boxRow = Math.floor(row / 2) * 2
    const boxColumn = Math.floor(column / 3) * 3
    for (let boxRowOffset = 0; boxRowOffset < 2; boxRowOffset++)
      for (let boxColumnOffset = 0; boxColumnOffset < 3; boxColumnOffset++)
        used.add(board[(boxRow + boxRowOffset) * size + boxColumn + boxColumnOffset])
    return ['1', '2', '3', '4', '5', '6'].filter((digit) => !used.has(digit))
  }

  for (let cell = 0; cell < cellCount; cell++) {
    if (board[cell] === '0') continue
    const given = board[cell]
    board[cell] = '0'
    const valid = candidatesFor(cell).includes(given)
    board[cell] = given
    if (!valid) return null
  }

  const solve = (): boolean => {
    let bestCell = -1
    let bestCandidates: string[] = []
    for (let cell = 0; cell < cellCount; cell++) {
      if (board[cell] !== '0') continue
      const candidates = candidatesFor(cell)
      if (candidates.length === 0) return false
      if (bestCell === -1 || candidates.length < bestCandidates.length) {
        bestCell = cell
        bestCandidates = candidates
        if (candidates.length === 1) break
      }
    }
    if (bestCell === -1) return true

    for (const digit of bestCandidates) {
      board[bestCell] = digit
      if (solve()) return true
    }
    board[bestCell] = '0'
    return false
  }

  return solve() ? board : null
}

export function getMiniSudokuHint(
  puzzle: string,
  values: readonly string[],
  selection: number | null,
): { cell: number; digit: string } | null {
  const cell = findMiniSudokuHintCell(puzzle, values, selection)
  if (cell < 0) return null
  const solution = findMiniSudokuSolution(puzzle)
  return solution ? { cell, digit: solution[cell] } : null
}

export function findMiniSudokuHintCell(puzzle: string, values: readonly string[], selection: number | null) {
  if (values.length !== cellCount || puzzle.length !== cellCount) return -1
  const isEmptyEditableCell = (cell: number) =>
    cell >= 0 && cell < cellCount && puzzle[cell] === '0' && values[cell] === '0'
  return selection !== null && isEmptyEditableCell(selection)
    ? selection
    : values.findIndex((value, index) => value === '0' && puzzle[index] === '0')
}

export function findMiniSudokuConflicts(values: readonly string[]): Set<number> {
  const conflicts = new Set<number>()
  if (values.length !== cellCount) return conflicts

  const markDuplicates = (cells: number[]) => {
    const positions = new Map<string, number[]>()
    for (const cell of cells) {
      if (values[cell] === '0') continue
      positions.set(values[cell], [...(positions.get(values[cell]) ?? []), cell])
    }
    for (const duplicates of positions.values())
      if (duplicates.length > 1) duplicates.forEach((cell) => conflicts.add(cell))
  }
  for (let group = 0; group < size; group++) {
    markDuplicates(Array.from({ length: size }, (_, index) => group * size + index))
    markDuplicates(Array.from({ length: size }, (_, index) => index * size + group))
  }
  for (let boxRow = 0; boxRow < size / 2; boxRow++)
    for (let boxColumn = 0; boxColumn < size / 3; boxColumn++)
      markDuplicates(Array.from({ length: 6 }, (_, index) =>
        (boxRow * 2 + Math.floor(index / 3)) * size + boxColumn * 3 + index % 3))

  return conflicts
}

export function isCompleteMiniSudoku(puzzle: string, values: readonly string[]) {
  const hasAllDigits = (cells: string[]) =>
    cells.every((value) => value >= '1' && value <= '6') && new Set(cells).size === size

  if (puzzle.length !== cellCount || values.length !== cellCount ||
      values.some((value, index) => value < '1' || value > '6' ||
        (puzzle[index] !== '0' && puzzle[index] !== value))) return false

  for (let group = 0; group < size; group++) {
    if (!hasAllDigits(values.slice(group * size, group * size + size)) ||
        !hasAllDigits(Array.from({ length: size }, (_, row) => values[row * size + group]))) return false
  }

  for (let boxRow = 0; boxRow < size; boxRow += 2)
    for (let boxColumn = 0; boxColumn < size; boxColumn += 3)
      if (!hasAllDigits(Array.from({ length: 6 }, (_, index) =>
        values[(boxRow + Math.floor(index / 3)) * size + boxColumn + index % 3]))) return false

  return true
}
