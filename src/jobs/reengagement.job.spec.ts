import type { UserEntity } from '../entities/user.entity'
import cron from 'node-cron'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bot } from '../config/bot'
import { logger } from '../config/logger'
import { LanguageEnum } from '../enums/language.enum'
import { locales } from '../middlewares/i18n.middleware'
import { userRepository } from '../repositories'
import { initReengagementJob } from './reengagement.job'

vi.mock('node-cron', () => ({
  default: {
    schedule: vi.fn((_cronExp, callback) => {
      ; (globalThis as any).cronCallback = callback
    }),
  },
}))

const { setTimeoutMock } = vi.hoisted(() => ({
  setTimeoutMock: vi.fn(),
}))

vi.mock('node:timers/promises', () => ({
  setTimeout: setTimeoutMock,
}))

vi.mock('../config/bot', () => ({
  bot: {
    api: {
      sendMessage: vi.fn(),
    },
  },
}))

vi.mock('../config/logger', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
  },
}))

vi.mock('../repositories', () => ({
  userRepository: {
    findInactiveUsers: vi.fn(),
    updateById: vi.fn(),
  },
}))

function mockInactiveUsers(users: Partial<UserEntity>[]) {
  vi.mocked(userRepository.findInactiveUsers).mockResolvedValue({
    async* [Symbol.asyncIterator]() {
      for (const user of users) {
        yield user
      }
    },
  } as any)
}

async function runJob() {
  initReengagementJob()
  const callback = (globalThis as any).cronCallback
  await callback()
}

describe('reengagementJob', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should schedule the job', () => {
    initReengagementJob()
    expect(cron.schedule).toHaveBeenCalledWith('0 9 * * 1', expect.any(Function))
  })

  it('should send re-engagement messages to inactive users', async () => {
    mockInactiveUsers([
      {
        _id: 'user1' as any,
        telegram_user: { id: 123 } as any,
        language: LanguageEnum.English,
      },
      {
        _id: 'user2' as any,
        telegram_user: { id: 456 } as any,
        language: LanguageEnum.Portuguese,
      },
    ])

    await runJob()

    expect(userRepository.findInactiveUsers).toHaveBeenCalledWith(30)
    expect(bot.api.sendMessage).toHaveBeenCalledTimes(2)
    expect(bot.api.sendMessage).toHaveBeenCalledWith(123, locales.en.reengagement_message, { parse_mode: 'HTML' })
    expect(bot.api.sendMessage).toHaveBeenCalledWith(456, locales.pt.reengagement_message, { parse_mode: 'HTML' })
    expect(logger.info).toHaveBeenCalledWith('Running re-engagement job...')
    expect(logger.info).toHaveBeenCalledWith('Re-engagement job finished')
    expect(setTimeoutMock).toHaveBeenCalledTimes(2)
    expect(setTimeoutMock).toHaveBeenCalledWith(50)
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('should skip users without telegram id and fall back to English translations', async () => {
    mockInactiveUsers([
      {
        _id: 'user1' as any,
        telegram_user: null,
        language: LanguageEnum.English,
      },
      {
        _id: 'user2' as any,
        telegram_user: { id: 789 } as any,
        language: 'unknown' as LanguageEnum,
      },
    ])

    await runJob()

    expect(bot.api.sendMessage).toHaveBeenCalledTimes(1)
    expect(bot.api.sendMessage).toHaveBeenCalledWith(789, locales.en.reengagement_message, { parse_mode: 'HTML' })
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('should log an error and continue if sending a message fails', async () => {
    const error = new Error('Telegram API Error')
    vi.mocked(bot.api.sendMessage).mockRejectedValueOnce(error).mockResolvedValueOnce({} as any)

    mockInactiveUsers([
      {
        _id: 'user1' as any,
        telegram_user: { id: 123 } as any,
        language: LanguageEnum.English,
      },
      {
        _id: 'user2' as any,
        telegram_user: { id: 456 } as any,
        language: LanguageEnum.Portuguese,
      },
    ])

    await runJob()

    expect(bot.api.sendMessage).toHaveBeenCalledTimes(2)
    expect(bot.api.sendMessage).toHaveBeenNthCalledWith(1, 123, locales.en.reengagement_message, { parse_mode: 'HTML' })
    expect(bot.api.sendMessage).toHaveBeenNthCalledWith(2, 456, locales.pt.reengagement_message, { parse_mode: 'HTML' })
    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalledWith(
      { error, userId: 123 },
      'Failed to send re-engagement message',
    )
  })

  it('should mark the user as bot blocked when Telegram returns error_code 403', async () => {
    const error = { error_code: 403 }
    vi.mocked(bot.api.sendMessage).mockRejectedValueOnce(error)
    vi.mocked(userRepository.updateById).mockResolvedValueOnce({} as any)

    mockInactiveUsers([
      {
        _id: 'user1' as any,
        telegram_user: { id: 123 } as any,
        language: LanguageEnum.English,
      },
    ])

    await runJob()

    expect(logger.info).toHaveBeenCalledWith(
      { userId: 123 },
      'User blocked the bot, marking as inactive for re-engagement',
    )
    expect(userRepository.updateById).toHaveBeenCalledWith('user1', { is_bot_blocked: true })
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('should mark the user as bot blocked when the error message says the bot was blocked', async () => {
    const error = new Error('Forbidden: bot was blocked by the user')
    vi.mocked(bot.api.sendMessage).mockRejectedValueOnce(error)
    vi.mocked(userRepository.updateById).mockResolvedValueOnce({} as any)

    mockInactiveUsers([
      {
        _id: 'user1' as any,
        telegram_user: { id: 123 } as any,
        language: LanguageEnum.English,
      },
    ])

    await runJob()

    expect(logger.info).toHaveBeenCalledWith(
      { userId: 123 },
      'User blocked the bot, marking as inactive for re-engagement',
    )
    expect(userRepository.updateById).toHaveBeenCalledWith('user1', { is_bot_blocked: true })
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('should log an error if updating is_bot_blocked fails', async () => {
    const error = { error_code: 403 }
    const dbError = new Error('Database error')
    vi.mocked(bot.api.sendMessage).mockRejectedValueOnce(error)
    vi.mocked(userRepository.updateById).mockRejectedValueOnce(dbError)

    mockInactiveUsers([
      {
        _id: 'user1' as any,
        telegram_user: { id: 123 } as any,
        language: LanguageEnum.English,
      },
    ])

    await runJob()

    expect(logger.error).toHaveBeenCalledWith(
      { dbError, userId: 123 },
      'Failed to update is_bot_blocked status',
    )
  })

  it('should handle null errors without throwing', async () => {
    vi.mocked(bot.api.sendMessage).mockRejectedValueOnce(null)

    mockInactiveUsers([
      {
        _id: 'user1' as any,
        telegram_user: { id: 123 } as any,
        language: LanguageEnum.English,
      },
    ])

    await runJob()

    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalledWith(
      { error: null, userId: 123 },
      'Failed to send re-engagement message',
    )
  })

  it('should handle errors without a message property without throwing', async () => {
    const error = { error_code: 500 }
    vi.mocked(bot.api.sendMessage).mockRejectedValueOnce(error)

    mockInactiveUsers([
      {
        _id: 'user1' as any,
        telegram_user: { id: 123 } as any,
        language: LanguageEnum.English,
      },
    ])

    await runJob()

    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalledWith(
      { error, userId: 123 },
      'Failed to send re-engagement message',
    )
  })

  it('should log an error if finding inactive users fails', async () => {
    const error = new Error('Database error')
    vi.mocked(userRepository.findInactiveUsers).mockRejectedValueOnce(error)

    await runJob()

    expect(logger.error).toHaveBeenCalledWith({ error }, 'Error in re-engagement job')
  })
})
