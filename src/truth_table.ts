import { Sentence, Letter, letter_string } from './types'
import { assert_exists } from './utils'

export const MAX_TRUTH_TABLE_VARIABLES = 12

// Compare letters for sorting (alphabetical, then by index).
// Uses code-unit order, not localeCompare: some locales sort Z before T.
const comp_letters = (a: Letter, b: Letter): number => {
  if (a.id !== b.id) return a.id < b.id ? -1 : 1
  return a.index - b.index
}

// A set of letters that handles id+index pairs properly
export class LetterSet {
  private readonly map = new Map<string, Set<number>>()
  private readonly all: Letter[] = []

  constructor(letters: Letter[] = []) {
    for (const l of letters) this.add(l)
  }

  [Symbol.iterator]() { return this.all[Symbol.iterator]() }

  has(letter: Letter): boolean {
    return this.map.get(letter.id)?.has(letter.index) ?? false
  }

  add(l: Letter): boolean {
    const set = this.map.get(l.id)
    if (set === undefined) {
      this.map.set(l.id, new Set([l.index]))
      this.insertSorted(l)
      return true
    } else if (!set.has(l.index)) {
      set.add(l.index)
      this.insertSorted(l)
      return true
    }
    return false
  }

  private insertSorted(l: Letter): void {
    const idx = this.all.findIndex(existing => comp_letters(l, existing) < 0)
    if (idx === -1) this.all.push(l)
    else this.all.splice(idx, 0, l)
  }

  size(): number { return this.all.length }

  toArray(): Letter[] { return [...this.all] }
}

// Collect all letters from a sentence
export const collect_letters = (s: Sentence): LetterSet => {
  const letters = new LetterSet()
  const rec = (s: Sentence): void => {
    switch (s.tag) {
      case 'letter': letters.add(s); break
      case 'negation': rec(s.sentence); break
      case 'conjunction':
      case 'disjunction':
      case 'conditional':
      case 'biconditional':
      case 'xor':
      case 'nand':
        rec(s.left)
        rec(s.right)
        break
    }
  }
  rec(s)
  return letters
}

// Evaluate a sentence given an assignment
export const evaluate = (assignment: (l: Letter) => boolean, s: Sentence): boolean => {
  switch (s.tag) {
    case 'letter': return assignment(s)
    case 'negation': return !evaluate(assignment, s.sentence)
    case 'conjunction': return evaluate(assignment, s.left) && evaluate(assignment, s.right)
    case 'disjunction': return evaluate(assignment, s.left) || evaluate(assignment, s.right)
    case 'conditional': return !evaluate(assignment, s.left) || evaluate(assignment, s.right)
    case 'biconditional': return evaluate(assignment, s.left) === evaluate(assignment, s.right)
    case 'xor': return evaluate(assignment, s.left) !== evaluate(assignment, s.right)
    case 'nand': return !(evaluate(assignment, s.left) && evaluate(assignment, s.right))
  }
}

// Convert state index to binary string for assignments
const to_bin_str = (n: number, width: number): string =>
  (n >>> 0).toString(2).padStart(width, '0')

export type TruthTableRow = {
  assignment: Map<string, boolean>  // letter_string -> value
}

export type TruthTableResult = {
  letters: Letter[]
  formulas: Sentence[]
  rows: TruthTableRow[]
}

// Generate truth table for multiple formulas
export const generate_truth_table = (formulas: Sentence[]): TruthTableResult => {
  // Collect all unique letters across all formulas
  const allLetters = new LetterSet()
  for (const f of formulas) {
    for (const l of collect_letters(f)) {
      allLetters.add(l)
    }
  }

  const letters = allLetters.toArray()

  if (letters.length > MAX_TRUTH_TABLE_VARIABLES) {
    throw new Error(`Too many variables (${letters.length}). Maximum supported is ${MAX_TRUTH_TABLE_VARIABLES}.`)
  }

  const n_states = letters.length === 0 ? 1 : Math.pow(2, letters.length)
  const rows: TruthTableRow[] = []

  for (let state = 0; state < n_states; state++) {
    const bin = to_bin_str(state, letters.length)

    // Build assignment map
    const assignment = new Map<string, boolean>()
    for (let i = 0; i < letters.length; i++) {
      const letter = assert_exists(letters[i])
      // 0 = true, 1 = false (standard truth table ordering)
      assignment.set(letter_string(letter), bin[i] === '0')
    }

    rows.push({ assignment })
  }

  return { letters, formulas, rows }
}
