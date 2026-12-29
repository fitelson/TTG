import P from 'parsimmon'
import { Sentence, sentence } from './types'
import { Res } from './utils'

const { letter, not, and, or, imp, iff, xor, nand } = sentence

// Connective symbols that users can type
const connectives = {
  negation: ['~'],
  conjunction: ['&'],
  disjunction: ['v'],
  conditional: ['->'],
  biconditional: ['<->'],
  xor: ['+'],
  nand: ['|', '↑'], // '↑' is how NAND is displayed, so it can be pasted back in
}

export const SYNTAX_ERROR = 'Syntax error (not a wff).'
export const GROUPING_ERROR = 'Explicit grouping required (use parentheses).'
export const PARENS_ERROR = 'Parentheses only allowed around binary connectives.'
export const NESTING_ERROR = 'Formula is too deeply nested.'

const alt_strings = (strs: string[]): P.Parser<string> =>
  P.alt(...strs.map(s => P.string(s)))

type BinaryBuilder = (left: Sentence, right: Sentence) => Sentence

// A factor followed by any number of "operator factor" pairs
type Operands = { first: Sentence, rest: [BinaryBuilder, Sentence][] }

const SentenceLang = P.createLanguage({
  // The leading factor is parsed exactly once, which keeps parsing linear in
  // the nesting depth (alternating "binary or factor" re-parsed it per level).
  Operands: (r) => P.seqMap(
    r.Factor,
    P.seqMap(P.optWhitespace, r.BinaryOp, P.optWhitespace, r.Factor,
      (_1, builder: BinaryBuilder, _2, s: Sentence): [BinaryBuilder, Sentence] => [builder, s]
    ).many(),
    (first: Sentence, rest): Operands => ({ first, rest })
  ),

  Sentence: (r) => r.Operands.chain(({ first, rest }: Operands) => {
    if (rest.length > 1) return P.fail(GROUPING_ERROR)
    return P.succeed(rest.length === 1 ? rest[0][0](first, rest[0][1]) : first)
  }),

  Factor: (r) => P.alt(
    r.Not,
    r.Wrapped,
    r.Letter
  ),

  // Brackets must enclose exactly one binary connective, so "(A)", "(~A)" and
  // "((A & B))" are not wffs. The check runs after the closing bracket so that
  // a formula still being typed gets the generic message.
  Wrapped: (r) => P.alt(
    ...[['(', ')'], ['[', ']'], ['{', '}']].map(([open, close]) =>
      P.seqMap(P.string(open), P.optWhitespace, r.Operands, P.optWhitespace, P.string(close),
        (_o, _1, operands: Operands) => operands)
    )
  ).chain(({ first, rest }: Operands) => {
    if (rest.length === 0) return P.fail(PARENS_ERROR)
    if (rest.length > 1) return P.fail(GROUPING_ERROR)
    return P.succeed(rest[0][0](first, rest[0][1]))
  }),

  Letter: () => P.regexp(/[A-Z]/)
    .map((id) => letter(id, 0)),

  Not: (r) => P.seq(alt_strings(connectives.negation), P.optWhitespace, r.Factor)
    .map(([_1, _2, s]) => not(s)),

  BinaryOp: () => P.alt(
    alt_strings(connectives.biconditional).result(iff as BinaryBuilder),
    alt_strings(connectives.conditional).result(imp as BinaryBuilder),
    alt_strings(connectives.disjunction).result(or as BinaryBuilder),
    alt_strings(connectives.conjunction).result(and as BinaryBuilder),
    alt_strings(connectives.xor).result(xor as BinaryBuilder),
    alt_strings(connectives.nand).result(nand as BinaryBuilder),
  ),
})

function diagnoseError(parseResult: P.Failure): string {
  if (parseResult.expected.includes(GROUPING_ERROR)) return GROUPING_ERROR
  if (parseResult.expected.includes(PARENS_ERROR)) return PARENS_ERROR
  return SYNTAX_ERROR
}

export const parse_sentence = (input: string): Res<Sentence, string> => {
  const trimmed = input.trim()
  let parsed: P.Result<Sentence>
  try {
    parsed = SentenceLang.Sentence.parse(trimmed)
  } catch (error) {
    // Thousands of nested connectives overflow the parser's call stack.
    if (error instanceof RangeError) return [false, NESTING_ERROR]
    throw error
  }
  if (!parsed.status) {
    return [false, diagnoseError(parsed)]
  } else {
    return [true, parsed.value]
  }
}
