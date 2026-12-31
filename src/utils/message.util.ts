const HTML_ENTITY_PATTERN = /&(?:#\d+|#x[\da-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/y

function tokenizeLine(line: string, maxLength: number): string[] {
  const tokens: string[] = []

  for (let index = 0; index !== line.length;) {
    HTML_ENTITY_PATTERN.lastIndex = index
    const entity = HTML_ENTITY_PATTERN.exec(line)?.[0]
    if (entity && entity.length <= maxLength) {
      tokens.push(entity)
      index += entity.length
      continue
    }

    const codePoint = line.codePointAt(index)
    if (codePoint === undefined) {
      break
    }

    const char = String.fromCodePoint(codePoint)
    if (char.length <= maxLength) {
      tokens.push(char)
    }
    else {
      tokens.push(...char.split(''))
    }
    index += char.length
  }

  return tokens
}

function splitLongLine(line: string, maxLength: number): { parts: string[], last: string } {
  const parts: string[] = []
  let current = ''

  for (const token of tokenizeLine(line, maxLength)) {
    if (current.length + token.length > maxLength && current) {
      parts.push(current)
      current = ''
    }
    current += token
  }

  return { parts, last: current }
}

function appendToChunk(chunk: string, line: string): string {
  return chunk
    ? `${chunk}\n${line}`
    : line
}

export function splitMessage(text: string, maxLength = 4000): string[] {
  if (maxLength <= 0) {
    throw new RangeError('maxLength must be greater than 0')
  }

  const chunks: string[] = []
  let currentChunk = ''

  for (const line of text.split(/\r?\n/)) {
    // Stryker disable next-line EqualityOperator: lines exactly at maxLength behave the same in both branches
    if (line.length > maxLength) {
      if (currentChunk) {
        chunks.push(currentChunk)
      }
      const { parts, last } = splitLongLine(line, maxLength)
      chunks.push(...parts)
      currentChunk = last
      continue
    }

    const addedLength = currentChunk
      ? line.length + 1
      : line.length
    if (currentChunk.length + addedLength > maxLength) {
      chunks.push(currentChunk)
      currentChunk = line
    }
    else {
      currentChunk = appendToChunk(currentChunk, line)
    }
  }

  if (currentChunk) {
    chunks.push(currentChunk)
  }

  return chunks
}
