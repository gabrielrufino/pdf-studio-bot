import type { CustomContext } from '../types/custom-context.type'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { userRepository } from '../repositories'
import { adminMiddleware } from './admin.middleware'

vi.mock('../repositories', () => ({
  userRepository: {
    findByTelegramId: vi.fn(),
  },
}))

describe(adminMiddleware.name, () => {
  let next: any
  let ctx: Partial<CustomContext> & { from: { id: number, is_bot: boolean, first_name: string }, reply: ReturnType<typeof vi.fn>, t: (key: string) => string }

  beforeEach(() => {
    next = vi.fn()
    vi.clearAllMocks()
    ctx = {
      from: { id: 123, is_bot: false, first_name: 'Admin' },
      t: (key: string) => key,
      reply: vi.fn().mockResolvedValue(undefined),
    }
  })

  it('should call next() when user is admin', async () => {
    ctx.user = { is_admin: true } as any

    await adminMiddleware(ctx as CustomContext, next)

    expect(next).toHaveBeenCalled()
    expect(ctx.reply).not.toHaveBeenCalled()
  })

  it('should load user from repository when ctx.user is not set and user is admin', async () => {
    vi.mocked(userRepository.findByTelegramId).mockResolvedValue({ is_admin: true } as any)

    await adminMiddleware(ctx as CustomContext, next)

    expect(userRepository.findByTelegramId).toHaveBeenCalledWith(123)
    expect(next).toHaveBeenCalled()
    expect(ctx.reply).not.toHaveBeenCalled()
  })

  it('should reply and not call next() when user is not admin', async () => {
    ctx.user = { is_admin: false } as any

    await adminMiddleware(ctx as CustomContext, next)

    expect(next).not.toHaveBeenCalled()
    expect(ctx.reply).toHaveBeenCalledWith('admin_access_denied')
  })

  it('should reply and not call next() when loaded user is not admin', async () => {
    vi.mocked(userRepository.findByTelegramId).mockResolvedValue({ is_admin: false } as any)

    await adminMiddleware(ctx as CustomContext, next)

    expect(next).not.toHaveBeenCalled()
    expect(ctx.reply).toHaveBeenCalledWith('admin_access_denied')
  })

  it('should reply and not call next() when user is not found in repository', async () => {
    vi.mocked(userRepository.findByTelegramId).mockResolvedValue(null)

    await adminMiddleware(ctx as CustomContext, next)

    expect(next).not.toHaveBeenCalled()
    expect(ctx.reply).toHaveBeenCalledWith('admin_access_denied')
  })

  it('should reply and not call next() when ctx.from.id is missing', async () => {
    ctx.from = undefined as any

    await adminMiddleware(ctx as CustomContext, next)

    expect(next).not.toHaveBeenCalled()
    expect(ctx.reply).toHaveBeenCalledWith('admin_access_denied')
  })
})
