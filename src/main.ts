import './style.css'
import { el } from './el'
import { parse_sentence } from './parser'
import { evaluate, generate_truth_table, TruthTableResult } from './truth_table'
import { Sentence, letter_string, sentence_to_string, Letter } from './types'
import {
  layoutFormula,
  FormulaLayout,
  evaluateLayout,
  buildCellDependencies,
  CellDependencyMap,
  getTransitiveDependents,
  isQuizToken,
} from './formula_layout'
import { sentence_to_html, letter_to_html, token_to_html } from './sentence_to_html'
import { toPng } from 'html-to-image'

// Application state
type FormulaInput = {
  text: string
  parsed: Sentence | null
  error: string | null
  warning: string | null
}

type QuizMode = 'calculator' | 'quiz'

type AppState = {
  formulas: FormulaInput[]
  currentResult: TruthTableResult | null
  outputError: string | null
  showQuasiColumns: boolean
  batchMode: boolean
  batchText: string
  highlightedRows: Set<number>
  showConnectiveRef: boolean
  connectiveRefPosition: { left: number, top: number } | null
  currentMode: QuizMode
  userAnswers: Map<string, 'T' | 'F'>
  cellStatuses: Map<string, 'correct' | 'incorrect'>
  quizChecked: boolean
  answersRevealed: boolean
}

const state: AppState = {
  formulas: [{ text: '', parsed: null, error: null, warning: null }],
  currentResult: null,
  outputError: null,
  showQuasiColumns: true,
  batchMode: false,
  batchText: '',
  highlightedRows: new Set(),
  showConnectiveRef: false,
  connectiveRefPosition: null,
  currentMode: 'calculator',
  userAnswers: new Map(),
  cellStatuses: new Map(),
  quizChecked: false,
  answersRevealed: false,
}

function resetQuizState() {
  state.userAnswers.clear()
  state.cellStatuses.clear()
  state.quizChecked = false
  state.answersRevealed = false
}

function invalidateTruthTableState() {
  state.currentResult = null
  state.outputError = null
  state.highlightedRows.clear()
  resetQuizState()
}

// DOM references
const app = (() => {
  const el = document.getElementById('app')
  if (!el) throw new Error('Missing #app element in document')
  return el
})()

// Layouts and quiz dependencies depend only on the generated table, so they
// are computed once per table rather than on every render.
type TableLayout = {
  layouts: FormulaLayout[]
  dependencies: CellDependencyMap
  quizCellsPerRow: number
}

const tableLayouts = new WeakMap<TruthTableResult, TableLayout>()

function getTableLayout(result: TruthTableResult): TableLayout {
  let tableLayout = tableLayouts.get(result)
  if (!tableLayout) {
    const layouts = result.formulas.map(f => layoutFormula(f))
    tableLayout = {
      layouts,
      dependencies: buildCellDependencies(layouts),
      quizCellsPerRow: layouts.reduce((n, layout) => n + layout.tokens.filter(isQuizToken).length, 0),
    }
    tableLayouts.set(result, tableLayout)
  }
  return tableLayout
}

// Create assignment lookup from a row's assignment map
function makeLookup(assignment: Map<string, boolean>): (l: Letter) => boolean {
  return (l: Letter): boolean => {
    const val = assignment.get(letter_string(l))
    if (val === undefined) throw new Error(`Letter ${letter_string(l)} not found`)
    return val
  }
}

// Render the entire UI
function render() {
  // Save focus state
  const activeEl = document.activeElement
  let focusInfo:
    | { type: 'input', index: number, selStart: number | null, selEnd: number | null }
    | { type: 'select', cellId: string }
    | null = null

  if (activeEl instanceof HTMLInputElement && activeEl.closest('.formula-row')) {
    const rows = Array.from(document.querySelectorAll('.formula-row'))
    const rowIndex = rows.indexOf(activeEl.closest('.formula-row')!)
    focusInfo = {
      type: 'input',
      index: rowIndex,
      selStart: activeEl.selectionStart,
      selEnd: activeEl.selectionEnd,
    }
  } else if (activeEl instanceof HTMLSelectElement && activeEl.dataset.cellId) {
    focusInfo = { type: 'select', cellId: activeEl.dataset.cellId }
  }

  // Re-render
  app.innerHTML = ''
  app.appendChild(renderHeader())
  app.appendChild(renderInputSection())
  app.appendChild(renderOutputSection())
  if (state.showConnectiveRef) {
    app.appendChild(renderConnectiveRefModal())
  }

  // Restore focus
  if (focusInfo?.type === 'input') {
    const inputs = document.querySelectorAll('.formula-row input[type="text"]')
    const input = inputs[focusInfo.index] as HTMLInputElement | undefined
    if (input) {
      input.focus()
      if (focusInfo.selStart !== null && focusInfo.selEnd !== null) {
        input.setSelectionRange(focusInfo.selStart, focusInfo.selEnd)
      }
    }
  } else if (focusInfo?.type === 'select') {
    const select = document.querySelector(`select[data-cell-id="${focusInfo.cellId}"]`) as HTMLSelectElement | undefined
    select?.focus()
  }
}

function renderHeader(): HTMLElement {
  return el('div', { class: 'header' },
    el('h1', {}, 'Truth Table Generator'),
    el('p', {}, 'Enter LSL formulae and generate (or quiz yourself on calculating) their truth tables.')
  )
}

function renderInputSection(): HTMLElement {
  const section = el('div', { class: 'input-section' })

  // Header with batch mode button
  const header = el('div', { class: 'input-header' },
    el('h2', {}, 'Formulae')
  )

  const batchBtn = document.createElement('button')
  batchBtn.className = 'batch-toggle'
  batchBtn.textContent = state.batchMode ? 'Hide Batch Input' : 'Show Batch Input'
  batchBtn.addEventListener('click', () => {
    state.batchMode = !state.batchMode
    if (!state.batchMode) {
      state.batchText = ''
    }
    render()
  })
  header.appendChild(batchBtn)

  const clearBtn = document.createElement('button')
  clearBtn.className = 'batch-toggle'
  clearBtn.textContent = 'Clear'
  clearBtn.style.marginLeft = '0.5em'
  clearBtn.addEventListener('click', () => {
    state.formulas = [{ text: '', parsed: null, error: null, warning: null }]
    state.batchText = ''
    invalidateTruthTableState()
    render()
  })
  header.appendChild(clearBtn)

  section.appendChild(header)

  if (state.batchMode) {
    // Batch mode: textarea to enter multiple formulas at once (shown above individual inputs)
    const batchContainer = el('div', { class: 'batch-container' })

    const textarea = document.createElement('textarea')
    textarea.className = 'batch-input'
    textarea.value = state.batchText
    textarea.placeholder = 'Enter one formula per line, e.g.:\nA -> B\n~A v B\nA <-> B'
    textarea.rows = 6
    textarea.setAttribute('aria-label', 'Batch formula input, one formula per line')
    textarea.addEventListener('input', (e) => {
      state.batchText = (e.target as HTMLTextAreaElement).value
    })
    batchContainer.appendChild(textarea)

    // Load button to populate individual fields
    const loadBtn = document.createElement('button')
    loadBtn.className = 'add'
    loadBtn.textContent = 'Load Formulae'
    loadBtn.style.marginTop = '0.5em'
    loadBtn.style.marginRight = '0.5em'
    loadBtn.addEventListener('click', () => {
      const lines = state.batchText.split('\n').filter(l => l.trim())
      if (lines.length > 0) {
        state.formulas = lines.map(text => ({ text, parsed: null, error: null, warning: null }))
        state.formulas.forEach((_, i) => validateFormula(i))
        invalidateTruthTableState()
      }
      state.batchMode = false
      state.batchText = ''
      render()
    })
    batchContainer.appendChild(loadBtn)
    section.appendChild(batchContainer)
  }

  // Individual formula inputs (always shown)
  const inputsContainer = el('div', { class: 'formula-inputs' })

  state.formulas.forEach((_formula, index) => {
    const row = el('div', {})

    const input = document.createElement('input')
    input.type = 'text'
    input.value = state.formulas[index].text
    input.placeholder = `Formula ${index + 1} (e.g., A -> B)`
    input.setAttribute('aria-label', `Formula ${index + 1}`)
    input.addEventListener('input', (e) => {
      state.formulas[index].text = (e.target as HTMLInputElement).value
      validateFormula(index)
      renderFormulaRow(row, index)
      updateGenerateButton()
      updateCopyButton()
      clearTruthTable()
    })

    row.appendChild(input)

    // Row styling plus the parsed formula, error or warning
    renderFormulaRow(row, index)

    if (state.formulas.length > 1) {
      const removeBtn = document.createElement('button')
      removeBtn.className = 'remove'
      removeBtn.textContent = '\u00D7'
      removeBtn.title = 'Remove formula'
      removeBtn.setAttribute('aria-label', `Remove formula ${index + 1}`)
      removeBtn.addEventListener('click', () => {
        state.formulas.splice(index, 1)
        invalidateTruthTableState()
        render()
      })
      row.appendChild(removeBtn)
    }

    inputsContainer.appendChild(row)
  })

  section.appendChild(inputsContainer)

  // Add formula button
  const addBtn = document.createElement('button')
  addBtn.className = 'add'
  addBtn.textContent = '+ Add Formula'
  addBtn.style.marginTop = '0.5em'
  addBtn.addEventListener('click', () => {
    state.formulas.push({ text: '', parsed: null, error: null, warning: null })
    render()
  })
  section.appendChild(addBtn)

  // Copy button: shown once two or more formulas have text (see updateCopyButton)
  const copyBtn = document.createElement('button')
  copyBtn.className = 'add copy-formulas'
  copyBtn.textContent = COPY_LABEL
  copyBtn.style.marginTop = '0.5em'
  copyBtn.style.marginLeft = '0.5em'
  copyBtn.hidden = nonEmptyFormulaTexts().length < 2
  copyBtn.addEventListener('click', async () => {
    const copied = await copyText(nonEmptyFormulaTexts().join('\n'))
    copyBtn.textContent = copied ? 'Copied!' : 'Copy failed'
    setTimeout(() => { copyBtn.textContent = COPY_LABEL }, 1500)
  })
  section.appendChild(copyBtn)

  // Mode toggle (Calculator / Quiz)
  const modeContainer = el('div', { class: 'mode-toggle' })

  const calculatorBtn = document.createElement('button')
  calculatorBtn.className = `mode-btn ${state.currentMode === 'calculator' ? 'active' : ''}`
  calculatorBtn.textContent = 'Calculator'
  calculatorBtn.setAttribute('aria-pressed', String(state.currentMode === 'calculator'))
  // Switching modes keeps the quiz answers; they are reset only with the table.
  calculatorBtn.addEventListener('click', () => {
    if (state.currentMode !== 'calculator') {
      state.currentMode = 'calculator'
      render()
    }
  })
  modeContainer.appendChild(calculatorBtn)

  const quizBtn = document.createElement('button')
  quizBtn.className = `mode-btn ${state.currentMode === 'quiz' ? 'active' : ''}`
  quizBtn.textContent = 'Quiz'
  quizBtn.setAttribute('aria-pressed', String(state.currentMode === 'quiz'))
  quizBtn.addEventListener('click', () => {
    if (state.currentMode !== 'quiz') {
      state.currentMode = 'quiz'
      render()
    }
  })
  modeContainer.appendChild(quizBtn)

  section.appendChild(modeContainer)

  // Generate button
  const generateBtn = document.createElement('button')
  generateBtn.className = 'generate'
  generateBtn.textContent = state.currentMode === 'calculator' ? 'Calculate Truth Table(s)' : 'Start Quiz'
  const nonEmptyFormulas = state.formulas.filter(f => f.text.trim() !== '')
  const allValid = nonEmptyFormulas.length > 0 && nonEmptyFormulas.every(f => f.parsed !== null)
  generateBtn.disabled = !allValid
  generateBtn.addEventListener('click', calculateTruthTables)
  section.appendChild(generateBtn)

  // Connective definitions button
  const refBtn = document.createElement('button')
  refBtn.className = 'add'
  refBtn.textContent = 'Show Definitions of Connectives'
  refBtn.style.marginTop = '0.5em'
  refBtn.style.marginLeft = '0.5em'
  refBtn.addEventListener('click', () => {
    state.showConnectiveRef = true
    render()
  })
  section.appendChild(refBtn)

  // Syntax help
  section.appendChild(renderSyntaxHelp())

  return section
}

const COPY_LABEL = 'Copy Formulae to Clipboard'

function nonEmptyFormulaTexts(): string[] {
  return state.formulas.map(f => f.text.trim()).filter(text => text !== '')
}

function updateCopyButton() {
  const btn = document.querySelector('button.copy-formulas') as HTMLButtonElement | null
  if (btn) btn.hidden = nonEmptyFormulaTexts().length < 2
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to the legacy path below
  }

  // navigator.clipboard does not exist on plain-http pages, so fall back to
  // the older selection-based copy.
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  try {
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    textarea.remove()
  }
}

function renderFormulaRow(row: HTMLElement, index: number) {
  const formula = state.formulas[index]
  row.className = `formula-row${formula.error ? ' has-error' : ''}${formula.warning ? ' has-warning' : ''}`

  // Remove existing error/parsed/warning display
  const existingError = row.querySelector('.error-msg')
  const existingParsed = row.querySelector('.parsed-formula')
  const existingWarning = row.querySelector('.warning-msg')
  existingError?.remove()
  existingParsed?.remove()
  existingWarning?.remove()

  const input = row.querySelector('input')!

  // Show parsed formula or error after input
  if (formula.error) {
    const errorSpan = el('span', { class: 'error-msg' }, formula.error)
    input.after(errorSpan)
  } else if (formula.parsed) {
    const parsedSpan = el('span', { class: 'parsed-formula' })
    parsedSpan.appendChild(sentence_to_html(formula.parsed))
    input.after(parsedSpan)
    if (formula.warning) {
      const warningSpan = el('span', { class: 'warning-msg' }, formula.warning)
      parsedSpan.after(warningSpan)
    }
  }
}

function renderSyntaxHelp(): HTMLElement {
  const container = el('div', { class: 'syntax-help' },
    el('strong', {}, 'Syntax: '),
    'Atoms: ', el('code', {}, 'A'), ', ', el('code', {}, 'B'), ', ', el('code', {}, 'C'), ', etc. ',
    'Not: ', el('code', {}, '~'), '. ',
    'And: ', el('code', {}, '&'), '. ',
    'Or: ', el('code', {}, 'v'), '. ',
    'If: ', el('code', {}, '->'), '. ',
    'Iff: ', el('code', {}, '<->'), '. ',
    'XOR: ', el('code', {}, '+'), '. ',
    'NAND: ', el('code', {}, '|'), '. ',
    'Grouping: ', el('code', {}, '()'), ', ', el('code', {}, '[]'), ', or ', el('code', {}, '{}'),
  )

  return container
}

function renderConnectiveRefModal(): HTMLElement {
  const modal = el('div', { class: 'floating-panel' })

  // Apply saved position if available
  if (state.connectiveRefPosition) {
    modal.style.left = `${state.connectiveRefPosition.left}px`
    modal.style.top = `${state.connectiveRefPosition.top}px`
    modal.style.right = 'auto'
  }

  // Header (draggable)
  const header = el('div', { class: 'modal-header' },
    el('h3', {}, 'Connective Definitions')
  )

  const closeBtn = document.createElement('button')
  closeBtn.className = 'modal-close'
  closeBtn.innerHTML = '&times;'
  closeBtn.setAttribute('aria-label', 'Close connective definitions')
  closeBtn.addEventListener('click', () => {
    state.showConnectiveRef = false
    state.connectiveRefPosition = null
    render()
  })
  header.appendChild(closeBtn)

  // Make modal draggable — listeners added only during drag to avoid leaks
  header.addEventListener('mousedown', (e) => {
    const rect = modal.getBoundingClientRect()
    const offsetX = e.clientX - rect.left
    const offsetY = e.clientY - rect.top
    modal.style.left = `${rect.left}px`
    modal.style.top = `${rect.top}px`
    modal.style.right = 'auto'

    const onMouseMove = (ev: MouseEvent) => {
      const newLeft = ev.clientX - offsetX
      const newTop = ev.clientY - offsetY
      modal.style.left = `${newLeft}px`
      modal.style.top = `${newTop}px`
      state.connectiveRefPosition = { left: newLeft, top: newTop }
    }

    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
    }

    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
  })

  modal.appendChild(header)

  // Body with connective tables
  const body = el('div', { class: 'modal-body' })

  // Row 1: Negation, Conjunction, Disjunction
  const row1 = el('div', { class: 'connective-row' })
  row1.appendChild(renderConnectiveCard('Negation (~)', ['P', '~P'], [
    ['⊤', '⊥'],
    ['⊥', '⊤']
  ]))
  row1.appendChild(renderConnectiveCard('Conjunction (&)', ['P', 'Q', 'P & Q'], [
    ['⊤', '⊤', '⊤'],
    ['⊤', '⊥', '⊥'],
    ['⊥', '⊤', '⊥'],
    ['⊥', '⊥', '⊥']
  ]))
  row1.appendChild(renderConnectiveCard('Disjunction (v)', ['P', 'Q', 'P v Q'], [
    ['⊤', '⊤', '⊤'],
    ['⊤', '⊥', '⊤'],
    ['⊥', '⊤', '⊤'],
    ['⊥', '⊥', '⊥']
  ]))
  body.appendChild(row1)

  // Row 2: Conditional, Biconditional (centered)
  const row2 = el('div', { class: 'connective-row centered' })
  row2.appendChild(renderConnectiveCard('Conditional (->)', ['P', 'Q', 'P -> Q'], [
    ['⊤', '⊤', '⊤'],
    ['⊤', '⊥', '⊥'],
    ['⊥', '⊤', '⊤'],
    ['⊥', '⊥', '⊤']
  ]))
  row2.appendChild(renderConnectiveCard('Biconditional (<->)', ['P', 'Q', 'P <-> Q'], [
    ['⊤', '⊤', '⊤'],
    ['⊤', '⊥', '⊥'],
    ['⊥', '⊤', '⊥'],
    ['⊥', '⊥', '⊤']
  ]))
  body.appendChild(row2)

  // Divider
  body.appendChild(el('div', { class: 'connective-divider' }))

  // Row 3: XOR, NAND (centered)
  const row3 = el('div', { class: 'connective-row centered' })
  row3.appendChild(renderConnectiveCard('XOR (+)', ['P', 'Q', 'P + Q'], [
    ['⊤', '⊤', '⊥'],
    ['⊤', '⊥', '⊤'],
    ['⊥', '⊤', '⊤'],
    ['⊥', '⊥', '⊥']
  ]))
  row3.appendChild(renderConnectiveCard('NAND (|)', ['P', 'Q', 'P | Q'], [
    ['⊤', '⊤', '⊥'],
    ['⊤', '⊥', '⊤'],
    ['⊥', '⊤', '⊤'],
    ['⊥', '⊥', '⊤']
  ]))
  body.appendChild(row3)
  modal.appendChild(body)

  return modal
}

function renderConnectiveCard(title: string, headers: string[], rows: string[][]): HTMLElement {
  const card = el('div', { class: 'connective-card' })
  card.appendChild(el('h4', {}, title))

  const table = document.createElement('table')
  const thead = document.createElement('thead')
  const headerRow = document.createElement('tr')
  headers.forEach(h => {
    const th = document.createElement('th')
    th.textContent = h
    headerRow.appendChild(th)
  })
  thead.appendChild(headerRow)
  table.appendChild(thead)

  const tbody = document.createElement('tbody')
  rows.forEach(row => {
    const tr = document.createElement('tr')
    row.forEach(cell => {
      const td = document.createElement('td')
      td.textContent = cell
      tr.appendChild(td)
    })
    tbody.appendChild(tr)
  })
  table.appendChild(tbody)

  card.appendChild(table)
  return card
}

// Export functions

// html-to-image shrinks any canvas above this many pixels per side
const MAX_CANVAS_SIDE = 16384
// Below this scale the text in the exported image is too small to read
const MIN_EXPORT_SCALE = 0.5

async function downloadAsImage() {
  const table = document.querySelector('table.truth-table') as HTMLElement
  if (!table) return

  // Create a wrapper div with padding to ensure full capture
  const wrapper = document.createElement('div')
  wrapper.style.display = 'inline-block'
  wrapper.style.padding = '16px'
  wrapper.style.backgroundColor = '#ffffff'
  wrapper.style.position = 'fixed'
  wrapper.style.left = '0'
  wrapper.style.top = '0'
  wrapper.style.zIndex = '9999'

  // Clone the table into the wrapper
  const tableClone = table.cloneNode(true) as HTMLElement
  // cloneNode drops dropdown selections, so carry the quiz answers across
  const originalSelects = table.querySelectorAll('select')
  tableClone.querySelectorAll('select').forEach((select, i) => {
    select.value = originalSelects[i].value
  })
  wrapper.appendChild(tableClone)

  // Add wrapper to body
  document.body.appendChild(wrapper)

  try {
    // Force reflow
    await new Promise(resolve => setTimeout(resolve, 50))

    // Use 2x for sharpness, less when that would exceed the canvas limit
    const { width, height } = wrapper.getBoundingClientRect()
    const pixelRatio = Math.min(2, MAX_CANVAS_SIDE / Math.max(width, height))
    if (pixelRatio < MIN_EXPORT_SCALE) {
      alert('This table is too large to save as a single readable image. Try formulae with fewer atoms.')
      return
    }

    const dataUrl = await toPng(wrapper, {
      backgroundColor: '#ffffff',
      pixelRatio
    })

    const link = document.createElement('a')
    link.download = 'truth-table.png'
    link.href = dataUrl
    link.click()
  } catch (error) {
    console.error('Failed to generate image:', error)
    alert('Failed to generate image. Please try again.')
  } finally {
    // Remove the wrapper
    document.body.removeChild(wrapper)
  }
}

function renderOutputSection(): HTMLElement {
  const section = el('div', { class: 'output-section' })

  // Header with title and download button
  const header = el('div', { class: 'output-header' },
    el('h2', {}, 'Truth Table(s)')
  )

  if (state.currentResult) {
    // Download button on the right
    const imageBtn = document.createElement('button')
    imageBtn.className = 'download-btn'
    imageBtn.textContent = 'Save as Image'
    imageBtn.title = 'Download as PNG image'
    imageBtn.addEventListener('click', downloadAsImage)
    header.appendChild(imageBtn)
  }

  section.appendChild(header)

  if (!state.currentResult) {
    if (state.outputError) {
      section.appendChild(el('div', { class: 'error-msg output-error' }, state.outputError))
      return section
    }

    section.appendChild(el('div', { class: 'placeholder' },
      'Enter formulae above and click "Calculate Truth Table(s)" to see the results.',
      el('br', {}),
      'Or click "Start Quiz" to generate a Truth Table Self-Quiz for those formulae.'
    ))
    return section
  }

  // Centered toggle for quasi-columns (only in calculator mode)
  if (state.currentMode === 'calculator') {
    const toggleContainer = el('div', { class: 'toggle-container' })
    const toggleLabel = el('label', { class: 'toggle-label' })
    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    checkbox.checked = state.showQuasiColumns
    checkbox.addEventListener('change', () => {
      state.showQuasiColumns = checkbox.checked
      render()
    })
    toggleLabel.appendChild(checkbox)
    toggleLabel.appendChild(document.createTextNode(' Show Quasi-Columns'))
    toggleContainer.appendChild(toggleLabel)
    section.appendChild(toggleContainer)
  }

  // Quiz controls (only in quiz mode with a result)
  if (state.currentMode === 'quiz') {
    section.appendChild(renderQuizControls())
  }

  section.appendChild(renderTruthTable(state.currentResult))
  return section
}

function getQuizStats(): { total: number, filled: number, correct: number, incorrect: number } {
  if (!state.currentResult) return { total: 0, filled: 0, correct: 0, incorrect: 0 }

  // userAnswers and cellStatuses only ever hold cells of the current table
  let correct = 0
  let incorrect = 0
  for (const status of state.cellStatuses.values()) {
    if (status === 'correct') correct++
    else incorrect++
  }

  return {
    total: state.currentResult.rows.length * getTableLayout(state.currentResult).quizCellsPerRow,
    filled: state.userAnswers.size,
    correct,
    incorrect,
  }
}

function renderQuizControls(): HTMLElement {
  const controls = el('div', { class: 'quiz-controls' })

  // Action buttons
  const actions = el('div', { class: 'quiz-actions' })

  const checkBtn = document.createElement('button')
  checkBtn.className = 'quiz-btn check'
  checkBtn.textContent = 'Check Answers'
  checkBtn.disabled = state.answersRevealed
  checkBtn.addEventListener('click', checkAnswers)
  actions.appendChild(checkBtn)

  const revealBtn = document.createElement('button')
  revealBtn.className = `quiz-btn reveal ${state.answersRevealed ? 'active' : ''}`
  revealBtn.textContent = state.answersRevealed ? 'Hide Answers' : 'Reveal Answers'
  revealBtn.addEventListener('click', toggleRevealAnswers)
  actions.appendChild(revealBtn)

  const resetBtn = document.createElement('button')
  resetBtn.className = 'quiz-btn reset'
  resetBtn.textContent = 'Reset Quiz'
  resetBtn.addEventListener('click', () => {
    resetQuizState()
    render()
  })
  actions.appendChild(resetBtn)

  controls.appendChild(actions)

  // Statistics
  const stats = getQuizStats()
  const statsDiv = el('div', { class: 'quiz-stats' })

  const progressSpan = el('span', { class: 'quiz-stat' },
    `Progress: `,
    el('span', { class: 'quiz-stat-value' }, `${stats.filled}/${stats.total}`)
  )
  statsDiv.appendChild(progressSpan)

  if (state.quizChecked) {
    const scoreSpan = el('span', { class: 'quiz-stat' },
      ` | Score: `,
      el('span', { class: 'quiz-stat-value quiz-stat-correct' }, `${stats.correct}`),
      ` correct, `,
      el('span', { class: 'quiz-stat-value quiz-stat-incorrect' }, `${stats.incorrect}`),
      ` incorrect`
    )
    statsDiv.appendChild(scoreSpan)
  }

  controls.appendChild(statsDiv)

  return controls
}

function checkAnswers() {
  if (!state.currentResult) return

  const { rows } = state.currentResult
  const { layouts } = getTableLayout(state.currentResult)
  state.cellStatuses.clear()

  // Unanswered cells are left unmarked
  for (const [cellId, userAnswer] of state.userAnswers) {
    const [rowIdx, formulaIdx, tokenIdx] = cellId.split('-').map(Number)
    const token = layouts[formulaIdx].tokens[tokenIdx]
    if (!isQuizToken(token)) continue

    const correctAnswer = evaluate(makeLookup(rows[rowIdx].assignment), token.subformula)
    state.cellStatuses.set(cellId, (userAnswer === 'T') === correctAnswer ? 'correct' : 'incorrect')
  }

  state.quizChecked = true
  render()
}

// Revealing is only a view: it shows the computed values read-only and leaves
// the student's own answers, statuses and score untouched.
function toggleRevealAnswers() {
  if (!state.currentResult) return
  state.answersRevealed = !state.answersRevealed
  render()
}

function renderQuizCell(
  cellId: string,
  rowIdx: number,
  cellKey: string,
  dependencies: CellDependencyMap,
  token: { subformula: Sentence, isMain: boolean },
  classes: string[],
  rerenderRow: () => void
): HTMLElement {
  const td = el('td', { class: classes.join(' ') })
  const cellStatus = state.cellStatuses.get(cellId)
  const userAnswer = state.userAnswers.get(cellId)

  // Create dropdown
  const select = document.createElement('select')
  const selectClasses = ['quiz-select']
  if (cellStatus) selectClasses.push(cellStatus)
  if (token.isMain) selectClasses.push('quiz-main')
  select.className = selectClasses.join(' ')
  select.dataset.cellId = cellId
  select.setAttribute(
    'aria-label',
    `Row ${rowIdx + 1}, ${sentence_to_string(token.subformula)}${cellStatus ? `, ${cellStatus}` : ''}`
  )

  // Options: blank, T, F
  const options = [
    { value: '', text: '-' },
    { value: 'T', text: '\u22A4' },
    { value: 'F', text: '\u22A5' }
  ]

  options.forEach(opt => {
    const option = document.createElement('option')
    option.value = opt.value
    option.textContent = opt.text
    if ((opt.value === 'T' && userAnswer === 'T') ||
        (opt.value === 'F' && userAnswer === 'F') ||
        (opt.value === '' && userAnswer === undefined)) {
      option.selected = true
    }
    select.appendChild(option)
  })

  select.addEventListener('change', (e) => {
    const val = (e.target as HTMLSelectElement).value
    if (val === 'T') state.userAnswers.set(cellId, 'T')
    else if (val === 'F') state.userAnswers.set(cellId, 'F')
    else state.userAnswers.delete(cellId)

    // A dependent answer was based on the previous prerequisite value. Clear
    // all downstream work so locked cells cannot remain invisibly answered.
    for (const dependentKey of getTransitiveDependents(dependencies, cellKey)) {
      const dependentCellId = `${rowIdx}-${dependentKey}`
      state.userAnswers.delete(dependentCellId)
      state.cellStatuses.delete(dependentCellId)
    }

    // Clear status if answer changed after checking
    if (state.quizChecked) {
      state.cellStatuses.delete(cellId)
    }

    // Only this row can change, so rebuild it alone to unlock dependent cells
    rerenderRow()
  })

  const cell = el('span', { class: 'quiz-cell' })
  cell.appendChild(select)
  if (cellStatus) {
    // A mark as well as a colour, so the result does not depend on colour vision
    cell.appendChild(el('span', { class: `quiz-mark ${cellStatus}`, 'aria-hidden': 'true' },
      cellStatus === 'correct' ? '\u2713' : '\u2717'))
  }
  td.appendChild(cell)
  return td
}

function renderRevealedCell(
  evalResult: { value: boolean, isMain: boolean },
  classes: string[]
): HTMLElement {
  const td = el('td', { class: classes.join(' ') })
  td.appendChild(el('span', { class: `quiz-revealed${evalResult.isMain ? ' quiz-main' : ''}` },
    evalResult.value ? '\u22A4' : '\u22A5'))
  return td
}

function renderLockedCell(
  evalResult: { value: boolean, isMain: boolean },
  classes: string[]
): HTMLElement {
  const td = el('td', { class: classes.join(' ') })
  const span = document.createElement('span')
  span.className = `quiz-locked ${evalResult.isMain ? 'quiz-main' : ''}`
  span.textContent = '?'
  td.appendChild(span)
  return td
}

function renderTruthTable(result: TruthTableResult): HTMLElement {
  // In quiz mode, always show quasi-columns
  const effectiveShowQuasi = state.currentMode === 'quiz' ? true : state.showQuasiColumns

  const classes = ['truth-table']
  if (effectiveShowQuasi) classes.push('show-quasi')
  if (result.formulas.length > 1) classes.push('multi-formula')
  const table = el('table', { class: classes.join(' ') })

  const { layouts, dependencies: cellDependencies } = getTableLayout(result)

  // Header rows
  const thead = el('thead', {})

  // Number row (above formula headers) - only when quasi-columns are shown
  if (effectiveShowQuasi) {
    const numberRow = el('tr', { class: 'quasi-number-row' })

    // Empty cells for variable columns
    result.letters.forEach((_, i) => {
      const isLast = i === result.letters.length - 1
      numberRow.appendChild(el('th', isLast ? { class: 'separator' } : {}))
    })

    // Numbered cells for formula quasi-columns
    let valueNum = 1
    layouts.forEach((layout, formulaIdx) => {
      const isLastFormula = formulaIdx === layouts.length - 1
      layout.tokens.forEach((token, tokenIdx) => {
        const isLastToken = tokenIdx === layout.tokens.length - 1
        const tokenClasses: string[] = ['quasi']
        if (!isLastFormula && isLastToken) tokenClasses.push('separator')
        if (token.type === 'value') {
          numberRow.appendChild(el('th', { class: tokenClasses.join(' ') }, String(valueNum++)))
        } else {
          numberRow.appendChild(el('th', { class: tokenClasses.join(' ') }))
        }
      })
    })

    thead.appendChild(numberRow)
  }

  // Formula header row
  const headerRow = el('tr', {})

  // Variable columns
  result.letters.forEach((letter, i) => {
    const isLast = i === result.letters.length - 1
    const th = el('th', isLast ? { class: 'separator' } : {})
    th.appendChild(letter_to_html(letter))
    headerRow.appendChild(th)
  })

  // Formula columns - always use quasi-column layout for header
  layouts.forEach((layout, formulaIdx) => {
    const isLastFormula = formulaIdx === layouts.length - 1
    layout.tokens.forEach((token, tokenIdx) => {
      const isLastToken = tokenIdx === layout.tokens.length - 1
      const tokenClasses: string[] = ['quasi']
      if (!isLastFormula && isLastToken) tokenClasses.push('separator')
      const th = el('th', { class: tokenClasses.join(' ') })
      th.appendChild(token_to_html(token.text))
      headerRow.appendChild(th)
    })
  })

  thead.appendChild(headerRow)
  table.appendChild(thead)

  // Data rows
  const tbody = el('tbody', {})

  const buildRow = (rowIdx: number): HTMLElement => {
    const row = result.rows[rowIdx]
    // Row highlighting only in calculator mode
    const tr = el('tr', state.currentMode === 'calculator' && state.highlightedRows.has(rowIdx) ? { class: 'highlighted' } : {})

    // Highlight by click or keyboard, toggled in place without a re-render
    if (state.currentMode === 'calculator') {
      const toggleHighlight = () => {
        if (state.highlightedRows.has(rowIdx)) {
          state.highlightedRows.delete(rowIdx)
        } else {
          state.highlightedRows.add(rowIdx)
        }
        tr.classList.toggle('highlighted', state.highlightedRows.has(rowIdx))
      }
      tr.style.cursor = 'pointer'
      tr.tabIndex = 0
      tr.addEventListener('click', toggleHighlight)
      tr.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          toggleHighlight()
        }
      })
    }

    // Create assignment lookup function
    const lookup = makeLookup(row.assignment)

    // Variable values
    result.letters.forEach((letter, i) => {
      const isLast = i === result.letters.length - 1
      const val = row.assignment.get(letter_string(letter))!
      tr.appendChild(el('td', isLast ? { class: 'separator' } : {},
        el('span', {}, val ? '\u22A4' : '\u22A5')
      ))
    })

    // Formula values - always use quasi-column layout for cells
    layouts.forEach((layout, formulaIdx) => {
      const isLastFormula = formulaIdx === layouts.length - 1
      const evaluatedValues = evaluateLayout(layout, lookup)
      let valueIdx = 0

      layout.tokens.forEach((token, tokenIdx) => {
        const isLastToken = tokenIdx === layout.tokens.length - 1
        const cellClasses: string[] = ['quasi']
        if (!isLastFormula && isLastToken) cellClasses.push('separator')

        if (token.type === 'text') {
          // Empty cell for non-value tokens (parens, spaces)
          tr.appendChild(el('td', { class: cellClasses.join(' ') }, ''))
          return
        }

        const evalResult = evaluatedValues[valueIdx++]

        if (state.currentMode !== 'quiz' || !isQuizToken(token)) {
          // Calculator mode or atomic letter: show the computed value, but
          // only for the main connective when quasi-columns are hidden
          const showValue = effectiveShowQuasi || evalResult.isMain
          const valueClass = evalResult.isMain ? 'val-main' : ''
          tr.appendChild(el('td', { class: cellClasses.join(' ') },
            showValue ? el('span', valueClass ? { class: valueClass } : {}, evalResult.value ? '\u22A4' : '\u22A5') : ''
          ))
          return
        }

        if (state.answersRevealed) {
          tr.appendChild(renderRevealedCell(evalResult, cellClasses))
          return
        }

        // Check if dependencies are met (all prerequisite cells filled)
        const cellKey = `${formulaIdx}-${tokenIdx}`
        const deps = cellDependencies.get(cellKey) || []
        const depsAreFilled = deps.every(depKey => state.userAnswers.has(`${rowIdx}-${depKey}`))

        if (!depsAreFilled) {
          tr.appendChild(renderLockedCell(evalResult, cellClasses))
        } else {
          const cellId = `${rowIdx}-${cellKey}`
          tr.appendChild(renderQuizCell(
            cellId,
            rowIdx,
            cellKey,
            cellDependencies,
            token,
            cellClasses,
            () => rerenderRow(rowIdx, cellId)
          ))
        }
      })
    })

    return tr
  }

  // Answering a quiz cell affects only its own row and the statistics
  const rerenderRow = (rowIdx: number, focusCellId: string) => {
    const newRow = buildRow(rowIdx)
    tbody.children[rowIdx].replaceWith(newRow)
    newRow.querySelector<HTMLSelectElement>(`select[data-cell-id="${focusCellId}"]`)?.focus()
    document.querySelector('.quiz-controls')?.replaceWith(renderQuizControls())
  }

  result.rows.forEach((_row, rowIdx) => tbody.appendChild(buildRow(rowIdx)))

  table.appendChild(tbody)
  return table
}

function updateGenerateButton() {
  const btn = document.querySelector('button.generate') as HTMLButtonElement | null
  if (btn) {
    const nonEmptyFormulas = state.formulas.filter(f => f.text.trim() !== '')
    const allValid = nonEmptyFormulas.length > 0 && nonEmptyFormulas.every(f => f.parsed !== null)
    btn.disabled = !allValid
  }
}

function clearTruthTable() {
  if (state.currentResult !== null || state.outputError !== null) {
    invalidateTruthTableState()
    const outputSection = document.querySelector('.output-section')
    if (outputSection) {
      outputSection.replaceWith(renderOutputSection())
    }
  }
}

// Check if input has unnecessary outer parentheses
function hasUnnecessaryOuterParens(text: string, parsed: Sentence): boolean {
  const trimmed = text.trim()
  // Check for matching outer brackets
  const bracketPairs = [['(', ')'], ['[', ']'], ['{', '}']]
  for (const [open, close] of bracketPairs) {
    if (trimmed.startsWith(open) && trimmed.endsWith(close)) {
      // Verify the brackets match (not like "(A) & (B)")
      let depth = 0
      for (let i = 0; i < trimmed.length - 1; i++) {
        if (trimmed[i] === open) depth++
        else if (trimmed[i] === close) depth--
        if (depth === 0) return false // Closed before the end
      }
      // The outer parens wrap the whole formula
      // Only warn if it's a binary connective (those are the only valid wrapped formulas)
      return parsed.tag !== 'letter' && parsed.tag !== 'negation'
    }
  }
  return false
}

function validateFormula(index: number) {
  const formula = state.formulas[index]
  formula.warning = null

  if (formula.text.trim() === '') {
    formula.parsed = null
    formula.error = null
    return
  }

  const result = parse_sentence(formula.text)
  if (result[0]) {
    formula.parsed = result[1]
    formula.error = null
    // Check for unnecessary outer parentheses
    if (hasUnnecessaryOuterParens(formula.text, result[1])) {
      formula.warning = 'Outer parentheses not required.'
    }
  } else {
    formula.parsed = null
    formula.error = result[1]
  }
}

function calculateTruthTables() {
  // Clear highlighted rows
  state.highlightedRows.clear()
  state.outputError = null
  resetQuizState()

  // Validate all formulas
  state.formulas.forEach((_, i) => validateFormula(i))

  // Filter to valid, non-empty formulas
  const validFormulas = state.formulas
    .filter(f => f.parsed !== null)
    .map(f => f.parsed!)

  if (validFormulas.length === 0) {
    state.currentResult = null
    render()
    return
  }

  try {
    state.currentResult = generate_truth_table(validFormulas)
  } catch (error) {
    state.currentResult = null
    state.outputError = error instanceof Error ? error.message : 'Unable to generate truth table.'
  }
  render()
}

// Initial render
render()
