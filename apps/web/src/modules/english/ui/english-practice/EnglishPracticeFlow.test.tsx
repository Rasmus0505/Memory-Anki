import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  extractSpanText,
  parseParagraphSentences,
  tokenizeSpanDrillText,
} from '../../domain/english-practice/textTokenizer'
import type {
  EnglishPracticePassage,
  EnglishTextMark,
} from '../../domain/english-practice/types'
import { InteractivePassageArticle } from './InteractivePassageArticle'

describe('english practice tokenizer', () => {
  it('parses sentences, words, and cloze blanks with stable indices', () => {
    const sentences = parseParagraphSentences('Some retailers __1__ free returns. Others adapt.')
    expect(sentences).toHaveLength(2)
    const blank = sentences[0].tokens.find((t) => t.kind === 'blank')
    expect(blank).toMatchObject({ kind: 'blank', blankNumber: 1 })
    const span = extractSpanText(sentences, 0, 1)
    expect(span).toBe('Some retailers')
  })

  it('tokenizes span_select drill text into 0-based word indices', () => {
    const tokens = tokenizeSpanDrillText('Rising costs forced retailers to curb returns.')
    const words = tokens.filter((t) => t.kind === 'word')
    expect(words.map((w) => w.text)).toEqual([
      'Rising',
      'costs',
      'forced',
      'retailers',
      'to',
      'curb',
      'returns',
    ])
    expect(words[5].wordIndex).toBe(5)
  })
})

describe('InteractivePassageArticle zero-drag blind mark', () => {
  const samplePassage: EnglishPracticePassage = {
    id: 'test-p1',
    year: 2025,
    kind: 'reading',
    slot: 'Text 1',
    title: 'Sample Reading',
    paragraphs: ['Major retailers curb free returns today.'],
    questions: [
      {
        id: 'q1',
        number: 21,
        prompt: 'What do retailers do?',
        paragraphIndex: 0,
        options: [
          { id: 'A', text: 'Limit returns' },
          { id: 'B', text: 'Ban all returns' },
        ],
        answer: 'A',
      },
    ],
  }

  it('marks a tapped word immediately without dragging and allows reason selection', () => {
    const marks: EnglishTextMark[] = []
    const onChange = vi.fn((next: EnglishTextMark[]) => {
      marks.splice(0, marks.length, ...next)
    })

    const { rerender } = render(
      <InteractivePassageArticle
        passage={samplePassage}
        activeQuestionIndex={0}
        answers={{}}
        graded={false}
        revealedQuestionIds={new Set()}
        textMarks={marks}
        onSelectQuestionByBlankNumber={vi.fn()}
        onChangeTextMarks={onChange}
        onLookupWord={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'curb' }))
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(marks[0].text).toBe('curb')

    rerender(
      <InteractivePassageArticle
        passage={samplePassage}
        activeQuestionIndex={0}
        answers={{}}
        graded={false}
        revealedQuestionIds={new Set()}
        textMarks={[...marks]}
        onSelectQuestionByBlankNumber={vi.fn()}
        onChangeTextMarks={onChange}
        onLookupWord={vi.fn()}
      />,
    )

    expect(screen.getByTestId('english-mark-popover')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '熟词僻义' }))
    expect(marks[0].reasons).toContain('熟词僻义')
    // Blind-mark mode: dictionary button stays hidden before grading!
    expect(screen.queryByRole('button', { name: '查词释义' })).toBeNull()
  })
})
