// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Record what the PNG exporter is handed instead of rendering an image
const toPng = vi.fn(async (_node: HTMLElement, _options?: { pixelRatio?: number }) => 'data:image/png;base64,')
vi.mock('html-to-image', () => ({ toPng }))

const setInputValue = (input: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

const clickButton = (label: string) => {
  const button = [...document.querySelectorAll('button')]
    .find(candidate => candidate.textContent === label) as HTMLButtonElement | undefined
  expect(button, `button labelled "${label}"`).toBeDefined()
  button!.click()
}

const formulaInput = (index = 0) =>
  document.querySelectorAll('.formula-row input')[index] as HTMLInputElement

const quizSelect = (cellId: string) =>
  document.querySelector(`select[data-cell-id="${cellId}"]`) as HTMLSelectElement | null

const answer = (cellId: string, value: '' | 'T' | 'F') => {
  const select = quizSelect(cellId)
  expect(select, `quiz cell ${cellId}`).not.toBeNull()
  select!.value = value
  select!.dispatchEvent(new Event('change', { bubbles: true }))
}

const startQuiz = (formula: string) => {
  setInputValue(formulaInput(), formula)
  clickButton('Quiz')
  clickButton('Start Quiz')
}

const stats = () => document.querySelector('.quiz-stats')?.textContent ?? ''

beforeEach(async () => {
  vi.resetModules()
  toPng.mockClear()
  document.body.innerHTML = '<div id="app"></div>'
  await import('./main')
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('application state transitions', () => {

  it('clears a generated table when a formula is removed', () => {
    const firstInput = document.querySelector('.formula-row input') as HTMLInputElement
    setInputValue(firstInput, 'A')
    clickButton('+ Add Formula')

    const inputs = document.querySelectorAll('.formula-row input')
    setInputValue(inputs[1] as HTMLInputElement, 'B')
    clickButton('Calculate Truth Table(s)')
    expect(document.querySelector('table.truth-table')).not.toBeNull()

    const removeButtons = document.querySelectorAll('button.remove')
    ;(removeButtons[1] as HTMLButtonElement).click()

    expect(document.querySelector('table.truth-table')).toBeNull()
    expect(document.querySelector('.output-section .placeholder')).not.toBeNull()
  })

  it('clears a generated table when batch input replaces the formulas', () => {
    const input = document.querySelector('.formula-row input') as HTMLInputElement
    setInputValue(input, 'A')
    clickButton('Calculate Truth Table(s)')
    expect(document.querySelector('table.truth-table')).not.toBeNull()

    clickButton('Show Batch Input')
    const textarea = document.querySelector('textarea.batch-input') as HTMLTextAreaElement
    setInputValue(textarea, 'B')
    clickButton('Load Formulae')

    expect(document.querySelector('table.truth-table')).toBeNull()
    expect(document.querySelector('.output-section .placeholder')).not.toBeNull()
  })

  it('clears downstream quiz answers when a prerequisite changes', () => {
    const input = document.querySelector('.formula-row input') as HTMLInputElement
    setInputValue(input, '(A & B) -> C')
    clickButton('Quiz')
    clickButton('Start Quiz')

    let prerequisite = document.querySelector('select[data-cell-id="0-0-2"]') as HTMLSelectElement
    prerequisite.value = 'T'
    prerequisite.dispatchEvent(new Event('change', { bubbles: true }))

    const dependent = document.querySelector('select[data-cell-id="0-0-5"]') as HTMLSelectElement
    expect(dependent).not.toBeNull()
    dependent.value = 'T'
    dependent.dispatchEvent(new Event('change', { bubbles: true }))
    expect(document.querySelector('.quiz-stats')?.textContent).toContain('2/16')

    prerequisite = document.querySelector('select[data-cell-id="0-0-2"]') as HTMLSelectElement
    prerequisite.value = ''
    prerequisite.dispatchEvent(new Event('change', { bubbles: true }))

    expect(document.querySelector('select[data-cell-id="0-0-5"]')).toBeNull()
    expect(document.querySelector('.quiz-stats')?.textContent).toContain('0/16')

    prerequisite = document.querySelector('select[data-cell-id="0-0-2"]') as HTMLSelectElement
    prerequisite.value = 'T'
    prerequisite.dispatchEvent(new Event('change', { bubbles: true }))
    expect((document.querySelector('select[data-cell-id="0-0-5"]') as HTMLSelectElement).value).toBe('')
  })
})

describe('formula input', () => {
  it('keeps the outer-parentheses warning styling across a full re-render', () => {
    setInputValue(formulaInput(), '(A & B)')
    expect(document.querySelector('.formula-row')!.classList.contains('has-warning')).toBe(true)

    clickButton('+ Add Formula')

    const row = document.querySelector('.formula-row')!
    expect(row.classList.contains('has-warning')).toBe(true)
    expect(row.querySelector('.warning-msg')?.textContent).toBe('Outer parentheses not required.')
  })

  it('shows the specific parser message', () => {
    setInputValue(formulaInput(), 'A & B & C')
    expect(document.querySelector('.error-msg')?.textContent).toBe('Explicit grouping required (use parentheses).')
    expect(document.querySelector('.formula-row')!.classList.contains('has-error')).toBe(true)
  })

  it('clears row highlights along with the formulas', () => {
    setInputValue(formulaInput(), 'A')
    clickButton('Calculate Truth Table(s)')
    ;(document.querySelector('table.truth-table tbody tr') as HTMLElement).click()
    clickButton('Clear')

    setInputValue(formulaInput(), 'A')
    clickButton('Calculate Truth Table(s)')
    expect(document.querySelector('tr.highlighted')).toBeNull()
  })
})

describe('copy formulae to clipboard', () => {
  const copyButton = () => document.querySelector('button.copy-formulas') as HTMLButtonElement

  const enterTwoFormulas = () => {
    setInputValue(formulaInput(0), 'A -> B')
    clickButton('+ Add Formula')
    setInputValue(formulaInput(1), 'C')
  }

  it('appears and disappears as formulas are typed', () => {
    expect(copyButton().hidden).toBe(true)
    setInputValue(formulaInput(0), 'A -> B')
    clickButton('+ Add Formula')
    expect(copyButton().hidden).toBe(true)

    setInputValue(formulaInput(1), 'C')
    expect(copyButton().hidden).toBe(false)

    setInputValue(formulaInput(1), '   ')
    expect(copyButton().hidden).toBe(true)
  })

  it('copies the text as edited after the button appeared', async () => {
    const writeText = vi.fn(async (_text: string) => {})
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    enterTwoFormulas()
    setInputValue(formulaInput(0), 'A -> D')
    copyButton().click()

    await vi.waitFor(() => expect(copyButton().textContent).toBe('Copied!'))
    expect(writeText).toHaveBeenCalledWith('A -> D\nC')
  })

  it('falls back to execCommand when navigator.clipboard is unavailable', async () => {
    vi.stubGlobal('navigator', {})
    const execCommand = vi.fn(() => true)
    document.execCommand = execCommand

    enterTwoFormulas()
    copyButton().click()

    await vi.waitFor(() => expect(copyButton().textContent).toBe('Copied!'))
    expect(execCommand).toHaveBeenCalledWith('copy')
    expect(document.querySelector('body > textarea')).toBeNull()
  })

  it('reports failure when no copy method works', async () => {
    vi.stubGlobal('navigator', {})
    document.execCommand = () => { throw new Error('unsupported') }

    enterTwoFormulas()
    copyButton().click()

    await vi.waitFor(() => expect(copyButton().textContent).toBe('Copy failed'))
  })
})

describe('calculator table', () => {
  it('toggles a row highlight in place, by click or keyboard', () => {
    setInputValue(formulaInput(), 'A & B')
    clickButton('Calculate Truth Table(s)')

    const table = document.querySelector('table.truth-table')!
    const row = table.querySelector('tbody tr') as HTMLElement
    row.click()
    expect(row.classList.contains('highlighted')).toBe(true)
    // The table is not rebuilt
    expect(document.querySelector('table.truth-table')).toBe(table)
    expect(table.querySelector('tbody tr')).toBe(row)

    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(row.classList.contains('highlighted')).toBe(false)
    row.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    expect(row.classList.contains('highlighted')).toBe(true)

    // The highlight survives a full re-render
    clickButton('+ Add Formula')
    expect(document.querySelector('table.truth-table tbody tr')!.classList.contains('highlighted')).toBe(true)
  })
})

describe('quiz', () => {
  // For "A & B" the only quiz cell in each row is token 1; rows run TT, TF, FT, FF.

  it('rebuilds only the answered row', () => {
    startQuiz('(A & B) -> C')
    const table = document.querySelector('table.truth-table')!
    const rows = [...table.querySelectorAll('tbody tr')]

    answer('0-0-2', 'T')

    const rowsAfter = [...document.querySelectorAll('table.truth-table tbody tr')]
    expect(document.querySelector('table.truth-table')).toBe(table)
    expect(rowsAfter[0]).not.toBe(rows[0])
    expect(rowsAfter.slice(1)).toEqual(rows.slice(1))
    expect(quizSelect('0-0-5')).not.toBeNull()
    expect(stats()).toContain('1/16')
  })

  it('scores checked answers and marks them without relying on colour', () => {
    startQuiz('A & B')
    answer('0-0-1', 'T')
    answer('1-0-1', 'T')
    expect(stats()).toContain('2/4')
    expect(stats()).not.toContain('Score')

    clickButton('Check Answers')

    expect(stats()).toContain('Score: 1 correct, 1 incorrect')
    expect(quizSelect('0-0-1')!.classList.contains('correct')).toBe(true)
    expect(quizSelect('1-0-1')!.classList.contains('incorrect')).toBe(true)
    expect(quizSelect('2-0-1')!.className).toBe('quiz-select quiz-main')
    expect(document.querySelector('.quiz-mark.correct')?.textContent).toBe('\u2713')
    expect(document.querySelector('.quiz-mark.incorrect')?.textContent).toBe('\u2717')
    expect(quizSelect('1-0-1')!.getAttribute('aria-label')).toBe('Row 2, A & B, incorrect')

    // Changing a checked answer clears its mark and its score
    answer('1-0-1', 'F')
    expect(quizSelect('1-0-1')!.classList.contains('incorrect')).toBe(false)
    expect(stats()).toContain('Score: 1 correct, 0 incorrect')
  })

  it('reveals answers read-only without crediting or discarding the student\'s work', () => {
    startQuiz('A & B')
    answer('1-0-1', 'T')

    clickButton('Reveal Answers')

    expect(stats()).toContain('1/4')
    expect(stats()).not.toContain('Score')
    expect(document.querySelectorAll('select.quiz-select').length).toBe(0)
    expect([...document.querySelectorAll('.quiz-revealed')].map(cell => cell.textContent))
      .toEqual(['\u22A4', '\u22A5', '\u22A5', '\u22A5'])
    const checkButton = [...document.querySelectorAll('button')]
      .find(button => button.textContent === 'Check Answers') as HTMLButtonElement
    expect(checkButton.disabled).toBe(true)

    clickButton('Hide Answers')

    expect(document.querySelectorAll('.quiz-revealed').length).toBe(0)
    expect(quizSelect('1-0-1')!.value).toBe('T')
    expect(quizSelect('0-0-1')!.value).toBe('')
    expect(stats()).toContain('1/4')
  })

  it('keeps answers when switching to Calculator and back', () => {
    startQuiz('A & B')
    answer('0-0-1', 'T')

    clickButton('Calculator')
    expect(document.querySelectorAll('select.quiz-select').length).toBe(0)
    clickButton('Quiz')

    expect(quizSelect('0-0-1')!.value).toBe('T')
    expect(stats()).toContain('1/4')
  })

  it('resets answers when Reset Quiz is clicked', () => {
    startQuiz('A & B')
    answer('0-0-1', 'T')
    clickButton('Reset Quiz')
    expect(quizSelect('0-0-1')!.value).toBe('')
    expect(stats()).toContain('0/4')
  })
})

describe('save as image', () => {
  const exportedSelectValues = () => {
    const wrapper = toPng.mock.calls[0][0]
    return [...wrapper.querySelectorAll('select')].map(select => select.value)
  }

  beforeEach(() => {
    // jsdom cannot follow the download link
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  })

  it('exports the quiz answers the student selected', async () => {
    let exported: string[] = []
    toPng.mockImplementationOnce(async () => {
      exported = exportedSelectValues()
      return 'data:image/png;base64,'
    })

    startQuiz('A & B')
    answer('0-0-1', 'T')
    answer('3-0-1', 'F')
    clickButton('Save as Image')

    await vi.waitFor(() => expect(toPng).toHaveBeenCalled())
    expect(exported).toEqual(['T', '', '', 'F'])
    await vi.waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled())
    // The temporary export copy is removed again
    expect(document.querySelectorAll('table.truth-table').length).toBe(1)
  })

  it('lowers the resolution for tall tables and refuses unreadably large ones', async () => {
    const alert = vi.fn()
    vi.stubGlobal('alert', alert)
    const size = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    setInputValue(formulaInput(), 'A')
    clickButton('Calculate Truth Table(s)')

    size.mockReturnValue({ width: 400, height: 600 } as DOMRect)
    clickButton('Save as Image')
    await vi.waitFor(() => expect(toPng).toHaveBeenCalledTimes(1))
    expect(toPng.mock.calls[0][1]?.pixelRatio).toBe(2)

    size.mockReturnValue({ width: 400, height: 16384 } as DOMRect)
    clickButton('Save as Image')
    await vi.waitFor(() => expect(toPng).toHaveBeenCalledTimes(2))
    expect(toPng.mock.calls[1][1]?.pixelRatio).toBe(1)

    size.mockReturnValue({ width: 400, height: 40000 } as DOMRect)
    clickButton('Save as Image')
    await vi.waitFor(() => expect(alert).toHaveBeenCalled())
    expect(toPng).toHaveBeenCalledTimes(2)
    expect(document.querySelectorAll('table.truth-table').length).toBe(1)
  })
})
