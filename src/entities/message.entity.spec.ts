import { describe, expect, it } from 'vitest'
import { MessageEntity } from './message.entity'

describe(MessageEntity.name, () => {
  it('should default text to an empty string', () => {
    const message = new MessageEntity()

    expect(message.text).toBe('')
  })
})
