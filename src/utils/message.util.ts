function splitLongLine(line: string, maxLength: number): string[] {
  const parts: string[] = []
  let remaining = line
  while (remaining.length > maxLength) {
    parts.push(remaining.slice(0, maxLength))
    remaining = remaining.slice(maxLength)
  }
  parts.push(remaining)
  return parts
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
    if (line.length > maxLength) {
      if (currentChunk) {
        chunks.push(currentChunk)
      }
      const parts = splitLongLine(line, maxLength)
      const last = parts.pop()
      chunks.push(...parts)
      currentChunk = last ?? ''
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
