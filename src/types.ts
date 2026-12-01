// Sentence types for propositional logic
export type Sentence =
  | { tag: 'letter', id: string, index: number }
  | { tag: 'negation', sentence: Sentence }
  | { tag: 'disjunction', left: Sentence, right: Sentence }
  | { tag: 'conjunction', left: Sentence, right: Sentence }
  | { tag: 'conditional', left: Sentence, right: Sentence }
  | { tag: 'biconditional', left: Sentence, right: Sentence }
  | { tag: 'xor', left: Sentence, right: Sentence }
  | { tag: 'nand', left: Sentence, right: Sentence }

export type Letter = Extract<Sentence, { tag: 'letter' }>

export type ConnectiveTag = Exclude<Sentence['tag'], 'letter'>

// Display glyph for each connective. Every renderer reads this one table.
export const connective_symbols: Record<ConnectiveTag, string> = {
  negation: '~',
  conjunction: '&',
  disjunction: '∨',
  conditional: '→',
  biconditional: '↔',
  xor: '⊕',
  nand: '|',
}

// Sentence builders
export const sentence = {
  letter: (id: string, index?: number): Letter => ({ tag: 'letter', id, index: index ?? 0 }),
  not: (s: Sentence): Sentence => ({ tag: 'negation', sentence: s }),
  and: (left: Sentence, right: Sentence): Sentence => ({ tag: 'conjunction', left, right }),
  or: (left: Sentence, right: Sentence): Sentence => ({ tag: 'disjunction', left, right }),
  imp: (left: Sentence, right: Sentence): Sentence => ({ tag: 'conditional', left, right }),
  iff: (left: Sentence, right: Sentence): Sentence => ({ tag: 'biconditional', left, right }),
  xor: (left: Sentence, right: Sentence): Sentence => ({ tag: 'xor', left, right }),
  nand: (left: Sentence, right: Sentence): Sentence => ({ tag: 'nand', left, right }),
}

// Display a letter as a string (e.g., "A", "B1", "C2")
export const letter_string = (l: Letter): string =>
  `${l.id}${l.index > 0 ? l.index : ''}`

// Display a sentence as a string (with spaces)
export const sentence_to_string = (s: Sentence): string => {
  switch (s.tag) {
    case 'letter': return letter_string(s)
    case 'negation': return `${connective_symbols.negation}${wrap_if_needed(s.sentence)}`
    default: return `${wrap_if_needed(s.left)} ${connective_symbols[s.tag]} ${wrap_if_needed(s.right)}`
  }
}

const wrap_if_needed = (s: Sentence): string => {
  if (s.tag === 'letter' || s.tag === 'negation') {
    return sentence_to_string(s)
  }
  return `(${sentence_to_string(s)})`
}
