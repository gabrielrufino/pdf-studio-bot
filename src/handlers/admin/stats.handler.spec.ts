import type { FeedbackRepository } from '../../repositories/feedback.repository'
import type { UserRepository } from '../../repositories/user.repository'
import type { CustomContext } from '../../types/custom-context.type'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandEnum } from '../../enums/command.enum'
import { LanguageEnum } from '../../enums/language.enum'
import { PlanTypeEnum } from '../../enums/plan-type.enum'
import { StatsHandler } from './stats.handler'

describe(StatsHandler.name, () => {
  const userRepositoryMock = {
    countAll: vi.fn(),
    countActiveToday: vi.fn(),
    countBlocked: vi.fn(),
    countByPlanType: vi.fn(),
    countByLanguage: vi.fn(),
  } as unknown as UserRepository

  const feedbackRepositoryMock = {
    count: vi.fn(),
  } as unknown as FeedbackRepository

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should have correct command and no usage limits', () => {
    const handler = new StatsHandler(userRepositoryMock, feedbackRepositoryMock)
    expect(handler.command).toBe(CommandEnum.Stats)
    expect(handler.hasUsageLimits).toBe(false)
  })

  it('should have no events', () => {
    const handler = new StatsHandler(userRepositoryMock, feedbackRepositoryMock)
    expect(handler.events).toEqual({})
  })

  describe(StatsHandler.prototype.onCommand.name, () => {
    it('should call all repository count methods', async () => {
      vi.mocked(userRepositoryMock.countAll).mockResolvedValueOnce(100)
      vi.mocked(userRepositoryMock.countActiveToday).mockResolvedValueOnce(10)
      vi.mocked(userRepositoryMock.countBlocked).mockResolvedValueOnce(5)
      vi.mocked(userRepositoryMock.countByPlanType).mockResolvedValueOnce({
        [PlanTypeEnum.Free]: 80,
        [PlanTypeEnum.Pro]: 20,
      })
      vi.mocked(userRepositoryMock.countByLanguage).mockResolvedValueOnce({
        [LanguageEnum.Portuguese]: 60,
        [LanguageEnum.English]: 30,
        [LanguageEnum.Spanish]: 10,
      })
      vi.mocked(feedbackRepositoryMock.count).mockResolvedValueOnce(15)

      const ctx = {
        t: (key: string) => key,
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      await new StatsHandler(userRepositoryMock, feedbackRepositoryMock).onCommand(ctx)

      expect(userRepositoryMock.countAll).toHaveBeenCalled()
      expect(userRepositoryMock.countActiveToday).toHaveBeenCalled()
      expect(userRepositoryMock.countBlocked).toHaveBeenCalled()
      expect(userRepositoryMock.countByPlanType).toHaveBeenCalled()
      expect(userRepositoryMock.countByLanguage).toHaveBeenCalled()
      expect(feedbackRepositoryMock.count).toHaveBeenCalled()
    })

    it('should format and send stats message', async () => {
      vi.mocked(userRepositoryMock.countAll).mockResolvedValueOnce(1000)
      vi.mocked(userRepositoryMock.countActiveToday).mockResolvedValueOnce(56)
      vi.mocked(userRepositoryMock.countBlocked).mockResolvedValueOnce(89)
      vi.mocked(userRepositoryMock.countByPlanType).mockResolvedValueOnce({
        [PlanTypeEnum.Free]: 800,
        [PlanTypeEnum.Pro]: 200,
      })
      vi.mocked(userRepositoryMock.countByLanguage).mockResolvedValueOnce({
        [LanguageEnum.Portuguese]: 500,
        [LanguageEnum.English]: 300,
        [LanguageEnum.Spanish]: 200,
      })
      vi.mocked(feedbackRepositoryMock.count).mockResolvedValueOnce(42)

      const replyMock = vi.fn().mockResolvedValue(undefined)

      const ctx = {
        t: (key: string) => key,
        reply: replyMock,
      } as unknown as CustomContext

      await new StatsHandler(userRepositoryMock, feedbackRepositoryMock).onCommand(ctx)

      expect(replyMock).toHaveBeenCalledTimes(1)
      const [message, options] = replyMock.mock.calls[0]

      expect(message).toContain('stats_header')
      expect(message).toContain('1000')
      expect(message).toContain('56')
      expect(message).toContain('89')
      expect(message).toContain('800')
      expect(message).toContain('200')
      expect(message).toContain('500')
      expect(message).toContain('300')
      expect(message).toContain('200')
      expect(message).toContain('42')
      expect(options).toEqual({ parse_mode: 'HTML' })
    })

    it('should only show languages with count greater than zero', async () => {
      vi.mocked(userRepositoryMock.countAll).mockResolvedValueOnce(100)
      vi.mocked(userRepositoryMock.countActiveToday).mockResolvedValueOnce(10)
      vi.mocked(userRepositoryMock.countBlocked).mockResolvedValueOnce(5)
      vi.mocked(userRepositoryMock.countByPlanType).mockResolvedValueOnce({
        [PlanTypeEnum.Free]: 80,
        [PlanTypeEnum.Pro]: 20,
      })
      vi.mocked(userRepositoryMock.countByLanguage).mockResolvedValueOnce({
        [LanguageEnum.Portuguese]: 100,
        [LanguageEnum.English]: 0,
        [LanguageEnum.Spanish]: 0,
      })
      vi.mocked(feedbackRepositoryMock.count).mockResolvedValueOnce(10)

      const replyMock = vi.fn().mockResolvedValue(undefined)

      const ctx = {
        t: (key: string) => key,
        reply: replyMock,
      } as unknown as CustomContext

      await new StatsHandler(userRepositoryMock, feedbackRepositoryMock).onCommand(ctx)

      const [message] = replyMock.mock.calls[0]
      expect(message).toContain('100')
      expect(message).not.toContain('🇺🇸')
      expect(message).not.toContain('🇪🇸')
    })
  })
})
