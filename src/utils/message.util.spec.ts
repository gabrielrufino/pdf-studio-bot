import { describe, expect, it } from 'vitest'
import { escapeHtml } from './format.util'
import { splitMessage } from './message.util'

describe(splitMessage.name, () => {
  it('should split a line that is longer than maxLength', () => {
    const longLine = 'B'.repeat(4500)
    const chunks = splitMessage(longLine, 4000)

    expect(chunks).toHaveLength(2)
    expect(chunks[0]).toBe('B'.repeat(4000))
    expect(chunks[1]).toBe('B'.repeat(500))
  })

  it('should handle very long lines with multiple splits', () => {
    const veryLongLine = 'C'.repeat(10000)
    const chunks = splitMessage(veryLongLine, 4000)

    expect(chunks).toHaveLength(3)
    expect(chunks[0]).toBe('C'.repeat(4000))
    expect(chunks[1]).toBe('C'.repeat(4000))
    expect(chunks[2]).toBe('C'.repeat(2000))
  })

  it('should push currentChunk if a long line is encountered', () => {
    const text = `short line\n${'B'.repeat(4500)}`
    const chunks = splitMessage(text, 4000)

    expect(chunks).toHaveLength(3)
    expect(chunks[0]).toBe('short line')
    expect(chunks[1]).toBe('B'.repeat(4000))
    expect(chunks[2]).toBe('B'.repeat(500))
  })

  it('should start a new chunk if adding a line exceeds maxLength', () => {
    const text = `${'A'.repeat(3000)}\n${'B'.repeat(1500)}`
    const chunks = splitMessage(text, 4000)

    expect(chunks).toHaveLength(2)
    expect(chunks[0]).toBe('A'.repeat(3000))
    expect(chunks[1]).toBe('B'.repeat(1500))
  })

  it('should handle Windows-style CRLF line endings', () => {
    const text = `line1\r\nline2\r\nline3`
    const chunks = splitMessage(text, 4000)

    expect(chunks).toHaveLength(1)
    expect(chunks[0]).toBe('line1\nline2\nline3')
  })

  it('should not split HTML entities across chunks', () => {
    const escaped = escapeHtml(`a${'<'.repeat(1000)}`)
    const chunks = splitMessage(escaped, 4000)

    expect(chunks).toEqual([
      `a${'&lt;'.repeat(999)}`,
      '&lt;',
    ])
  })

  it('should not split surrogate pairs across chunks', () => {
    const line = `a${'😀'.repeat(2000)}`
    const chunks = splitMessage(line, 4000)

    expect(chunks).toEqual([
      `a${'😀'.repeat(1999)}`,
      '😀',
    ])
  })

  it('should throw RangeError if maxLength is less than or equal to 0', () => {
    expect(() => splitMessage('hello', 0)).toThrow(new RangeError('maxLength must be greater than 0'))
    expect(() => splitMessage('hello', -5)).toThrow(new RangeError('maxLength must be greater than 0'))
  })

  it('should return an empty array for an empty string', () => {
    const chunks = splitMessage('', 4000)

    expect(chunks).toHaveLength(0)
  })

  it('should not split decimal HTML entities across chunks', () => {
    const chunks = splitMessage('a&#123;&#123;', 8)

    expect(chunks).toEqual(['a&#123;', '&#123;'])
  })

  it('should not split hexadecimal HTML entities across chunks', () => {
    const chunks = splitMessage('a&#x1F600;&#x1F600;', 11)

    expect(chunks).toEqual(['a&#x1F600;', '&#x1F600;'])
  })

  it('should not split named HTML entities with more than two letters across chunks', () => {
    const chunks = splitMessage('a&amp;&amp;', 7)

    expect(chunks).toEqual(['a&amp;', '&amp;'])
  })

  it('should keep an HTML entity that exactly fits maxLength together', () => {
    const chunks = splitMessage('a&amp;', 5)

    expect(chunks).toEqual(['a', '&amp;'])
  })

  it('should break down an HTML entity longer than maxLength into characters', () => {
    const chunks = splitMessage('&amp;', 4)

    expect(chunks).toEqual(['&amp', ';'])
  })

  it('should split a surrogate pair when maxLength is smaller than its length', () => {
    const chunks = splitMessage('😀', 1)

    expect(chunks).toEqual(['\uD83D', '\uDE00'])
  })

  it('should keep a surrogate pair together when it exactly fits maxLength', () => {
    const chunks = splitMessage('a😀', 2)

    expect(chunks).toEqual(['a', '😀'])
  })

  it('should keep a line and its newline together when they exactly fit maxLength', () => {
    const chunks = splitMessage('abc\ndef', 7)

    expect(chunks).toEqual(['abc\ndef'])
  })

  it('should account for the newline character when starting a new chunk', () => {
    const chunks = splitMessage('abc\ndefg', 7)

    expect(chunks).toEqual(['abc', 'defg'])
  })
})
