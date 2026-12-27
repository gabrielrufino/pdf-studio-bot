import type { NextFunction } from 'grammy'
import type { CustomContext } from '../types/custom-context.type'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { UserEntity } from '../entities/user.entity'
import { userRepository } from '../repositories'
import { adminMiddleware } from './admin.middleware'

vi.mock('../repositories', () => ({
  userRepository: {
    findByTelegramId: vi.fn(),
  },
}))

describe(adminMiddleware.name, () => {
  let next: NextFunction
  let ctx: Partial<CustomContext> & { from?: { id: number, is_bot: boolean, first_name: string }, reply: ReturnType<typeof vi.fn>, t: (key: string) => string }

  beforeEach(() => {
    next = vi.fn<NextFunction>()
    vi.clearAllMocks()
    ctx = {
      from: { id: 123, is_bot: false, first_name: 'Admin' },
      t: (key: string) => key,
      reply: vi.fn().mockResolvedValue(undefined),
    }
  })

  it('should call next() when user is admin', async () => {
    ctx.user = new UserEntity({ is_admin: true })

    await adminMiddleware(ctx as CustomContext, next)

    expect(next).toHaveBeenCalled()
    expect(ctx.reply).not.toHaveBeenCalled()
  })

  it('should load user from repository when ctx.user is not set and user is admin', async () => {
    vi.mocked(userRepository.findByTelegramId).mockResolvedValue(new UserEntity({ is_admin: true }))

    await adminMiddleware(ctx as CustomContext, next)

    expect(userRepository.findByTelegramId).toHaveBeenCalledWith(123)
    expect(next).toHaveBeenCalled()
    expect(ctx.reply).not.toHaveBeenCalled()
  })

  it('should reply and not call next() when user is not admin', async () => {
    ctx.user = new UserEntity({ is_admin: false })

    await adminMiddleware(ctx as CustomContext, next)

    expect(next).not.toHaveBeenCalled()
    expect(ctx.reply).toHaveBeenCalledWith('admin_access_denied')
  })

  it('should reply and not call next() when loaded user is not admin', async () => {
    vi.mocked(userRepository.findByTelegramId).mockResolvedValue(new UserEntity({ is_admin: false }))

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
    delete ctx.from

    await adminMiddleware(ctx as CustomContext, next)

    expect(next).not.toHaveBeenCalled()
    expect(ctx.reply).toHaveBeenCalledWith('admin_access_denied')
  })
})
