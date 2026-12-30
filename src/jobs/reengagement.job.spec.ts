import type { User } from 'grammy/types'
import { ObjectId } from 'mongodb'
import cron from 'node-cron'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bot } from '../config/bot'
import { logger } from '../config/logger'
import { UserEntity } from '../entities/user.entity'
import { LanguageEnum } from '../enums/language.enum'
import { locales } from '../middlewares/i18n.middleware'
import { userRepository } from '../repositories'
import { initReengagementJob } from './reengagement.job'

const firstUserId = new ObjectId('000000000000000000000001')
const secondUserId = new ObjectId('000000000000000000000002')

const { cronCallback, setTimeoutMock } = vi.hoisted(() => ({
  cronCallback: { current: undefined as (() => Promise<void>) | undefined },
  setTimeoutMock: vi.fn(),
}))

vi.mock('node-cron', () => ({
  default: {
    schedule: vi.fn((_cronExp: string, callback: () => Promise<void>) => {
      cronCallback.current = callback
    }),
  },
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

function telegramUser(id: number): User {
  return {
    id,
    is_bot: false,
    first_name: `User ${id}`,
  }
}

function inactiveUser(overrides: Partial<UserEntity> = {}): UserEntity {
  return new UserEntity({
    _id: firstUserId,
    telegram_user: telegramUser(123),
    language: LanguageEnum.English,
    ...overrides,
  })
}

function mockInactiveUsers(users: UserEntity[]) {
  vi.mocked(userRepository.findInactiveUsers).mockResolvedValue((async function* () {
    for (const user of users) {
      yield user
    }
  })())
}

async function runJob() {
  initReengagementJob()
  const callback = cronCallback.current
  if (!callback) {
    throw new Error('Cron callback was not registered')
  }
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
      inactiveUser(),
      inactiveUser({
        _id: secondUserId,
        telegram_user: telegramUser(456),
        language: LanguageEnum.Portuguese,
      }),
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
      inactiveUser({ telegram_user: null }),
      inactiveUser({
        _id: secondUserId,
        telegram_user: telegramUser(789),
        language: 'unknown' as LanguageEnum,
      }),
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
      inactiveUser(),
      inactiveUser({
        _id: secondUserId,
        telegram_user: telegramUser(456),
        language: LanguageEnum.Portuguese,
      }),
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

  it.each([
    [
      'error_code 403',
      { error_code: 403 },
    ],
    [
      'the blocked message',
      new Error('Forbidden: bot was blocked by the user'),
    ],
  ])('should mark the user as bot blocked when Telegram returns %s', async (_label, error) => {
    vi.mocked(bot.api.sendMessage).mockRejectedValueOnce(error)
    vi.mocked(userRepository.updateById).mockResolvedValueOnce(null)

    mockInactiveUsers([
      inactiveUser(),
    ])

    await runJob()

    expect(logger.info).toHaveBeenCalledWith(
      { userId: 123 },
      'User blocked the bot, marking as inactive for re-engagement',
    )
    expect(userRepository.updateById).toHaveBeenCalledWith(firstUserId, { is_bot_blocked: true })
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('should log an error if updating is_bot_blocked fails', async () => {
    const error = { error_code: 403 }
    const dbError = new Error('Database error')
    vi.mocked(bot.api.sendMessage).mockRejectedValueOnce(error)
    vi.mocked(userRepository.updateById).mockRejectedValueOnce(dbError)

    mockInactiveUsers([
      inactiveUser(),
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
      inactiveUser(),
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
      inactiveUser(),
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
