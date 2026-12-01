import { Sentence, Letter, letter_string, connective_symbols } from './types'
import { evaluate } from './truth_table'

// A token in the formula display
export type FormulaToken =
  | { type: 'text', text: string }  // Just display text (parens, spaces)
  | { type: 'value', text: string, subformula: Sentence, isMain: boolean }  // Needs a truth value

export type ValueToken = Extract<FormulaToken, { type: 'value' }>

// A cell a quiz-taker must fill in: every value except an atomic letter.
export const isQuizToken = (token: FormulaToken): token is ValueToken =>
  token.type === 'value' && token.subformula.tag !== 'letter'

export type FormulaLayout = {
  tokens: FormulaToken[]
}

export type CellDependencyMap = Map<string, string[]>

// Return every cell that directly or indirectly depends on the changed cell.
export function getTransitiveDependents(
  dependencies: CellDependencyMap,
  changedCellKey: string
): Set<string> {
  const dependents = new Set<string>()
  const queue = [changedCellKey]

  while (queue.length > 0) {
    const dependency = queue.shift()!
    for (const [cellKey, cellDependencies] of dependencies) {
      if (dependents.has(cellKey) || !cellDependencies.includes(dependency)) continue
      dependents.add(cellKey)
      queue.push(cellKey)
    }
  }

  return dependents
}

// Generate layout tokens for a sentence
export function layoutFormula(s: Sentence): FormulaLayout {
  const tokens: FormulaToken[] = []

  function emit(token: FormulaToken) {
    tokens.push(token)
  }

  function emitText(text: string) {
    emit({ type: 'text', text })
  }

  function emitValue(text: string, subformula: Sentence, isMainConn: boolean) {
    emit({ type: 'value', text, subformula, isMain: isMainConn })
  }

  function layout(s: Sentence, isMainConnective: boolean, isTopLevel: boolean): void {
    switch (s.tag) {
      case 'letter':
        emitValue(letter_string(s), s, isMainConnective)
        break

      case 'negation':
        emitValue(connective_symbols.negation, s, isMainConnective)
        layout(s.sentence, false, false)
        break

      default:
        if (!isTopLevel) emitText('(')
        layout(s.left, false, false)
        emitValue(connective_symbols[s.tag], s, isMainConnective)
        layout(s.right, false, false)
        if (!isTopLevel) emitText(')')
        break
    }
  }

  layout(s, true, true)
  return { tokens }
}

// Evaluate all value tokens for a given assignment
export function evaluateLayout(
  layout: FormulaLayout,
  assignment: (l: Letter) => boolean
): { text: string, value: boolean, isMain: boolean }[] {
  return layout.tokens
    .filter((t): t is ValueToken => t.type === 'value')
    .map(t => ({
      text: t.text,
      value: evaluate(assignment, t.subformula),
      isMain: t.isMain
    }))
}

// Get the direct non-atomic sub-formulas that a connective depends on.
export function getSubformulaDependencies(s: Sentence): Sentence[] {
  switch (s.tag) {
    case 'letter':
      return []
    case 'negation':
      return s.sentence.tag === 'letter' ? [] : [s.sentence]
    default: {
      const deps: Sentence[] = []
      if (s.left.tag !== 'letter') deps.push(s.left)
      if (s.right.tag !== 'letter') deps.push(s.right)
      return deps
    }
  }
}

// Build dependencies using actual subformula occurrences within each formula.
// This avoids collisions when the same compact formula appears elsewhere.
export function buildCellDependencies(layouts: FormulaLayout[]): CellDependencyMap {
  const dependencies: CellDependencyMap = new Map()

  layouts.forEach((layout, formulaIdx) => {
    layout.tokens.forEach((token, tokenIdx) => {
      if (!isQuizToken(token)) return

      const deps = getSubformulaDependencies(token.subformula)
      const depCellKeys: string[] = []

      for (const dep of deps) {
        layout.tokens.forEach((candidate, candidateIdx) => {
          if (candidate.type === 'value' && candidate.subformula === dep) {
            depCellKeys.push(`${formulaIdx}-${candidateIdx}`)
          }
        })
      }

      dependencies.set(`${formulaIdx}-${tokenIdx}`, depCellKeys)
    })
  })

  return dependencies
}
