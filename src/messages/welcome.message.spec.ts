import type { CustomContext } from '../types/custom-context.type'
import { describe, expect, it, vi } from 'vitest'
import { WelcomeMessage } from './welcome.message'

describe(WelcomeMessage.name, () => {
  const ctx = {
    t: vi.fn((key: string) => key),
  } as unknown as CustomContext

  it('should return the welcome message', () => {
    const result = new WelcomeMessage(ctx).build()
    expect(ctx.t).toHaveBeenCalledWith('welcome')
    expect(result).toBe('welcome')
  })
})
