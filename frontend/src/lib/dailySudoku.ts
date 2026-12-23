export function isCompleteMiniSudoku(puzzle: string, values: readonly string[]) {
  const size = 6
  const hasAllDigits = (cells: string[]) =>
    cells.every((value) => value >= '1' && value <= '6') && new Set(cells).size === size

  if (puzzle.length !== size * size || values.length !== size * size ||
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
