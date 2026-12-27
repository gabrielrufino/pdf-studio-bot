import type { UserRepository } from '../../repositories/user.repository'
import type { CustomContext } from '../../types/custom-context.type'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandEnum } from '../../enums/command.enum'
import { BroadcastHandler } from './broadcast.handler'

describe(BroadcastHandler.name, () => {
  const userRepositoryMock = {
    findActiveUsers: vi.fn(),
    updateById: vi.fn(),
  } as unknown as UserRepository

  const botMock = {
    api: {
      sendMessage: vi.fn().mockResolvedValue(undefined),
    },
  } as any

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should have correct command and no usage limits', () => {
    const handler = new BroadcastHandler(userRepositoryMock, botMock)
    expect(handler.command).toBe(CommandEnum.Broadcast)
    expect(handler.hasUsageLimits).toBe(false)
  })

  it('should have msg:text and callback_query events', () => {
    const handler = new BroadcastHandler(userRepositoryMock, botMock)
    expect(handler.events).toHaveProperty('msg:text')
    expect(handler.events).toHaveProperty('callback_query')
  })

  describe(BroadcastHandler.prototype.onCommand.name, () => {
    it('should set session command to Broadcast', async () => {
      const ctx: any = {
        t: (key: string) => key,
        session: { command: null, params: null },
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      await new BroadcastHandler(userRepositoryMock, botMock).onCommand(ctx)

      expect(ctx.session.command).toBe(CommandEnum.Broadcast)
    })

    it('should initialize broadcast params with step prompt_pt', async () => {
      const ctx: any = {
        t: (key: string) => key,
        session: { command: null, params: null },
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      await new BroadcastHandler(userRepositoryMock, botMock).onCommand(ctx)

      expect(ctx.session.params).toEqual({
        step: 'prompt_pt',
        messages: { pt: null, en: null, es: null },
      })
    })

    it('should reply with broadcast_prompt_pt', async () => {
      const ctx: any = {
        t: (key: string) => key,
        session: { command: null, params: null },
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      await new BroadcastHandler(userRepositoryMock, botMock).onCommand(ctx)

      expect(ctx.reply).toHaveBeenCalledWith('broadcast_prompt_pt', { parse_mode: 'HTML' })
    })
  })

  describe('events[\'msg:text\']', () => {
    it('should advance from prompt_pt to prompt_en after receiving text', async () => {
      const ctx: any = {
        t: (key: string) => key,
        session: {
          command: CommandEnum.Broadcast,
          params: {
            step: 'prompt_pt',
            messages: { pt: null, en: null, es: null },
          },
        },
        message: { text: 'Mensagem em português' },
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events['msg:text'](ctx)

      expect(ctx.session.params.step).toBe('prompt_en')
      expect(ctx.session.params.messages.pt).toBe('Mensagem em português')
      expect(ctx.reply).toHaveBeenCalledWith('broadcast_prompt_en', { parse_mode: 'HTML' })
    })

    it('should advance from prompt_en to prompt_es after receiving text', async () => {
      const ctx: any = {
        t: (key: string) => key,
        session: {
          command: CommandEnum.Broadcast,
          params: {
            step: 'prompt_en',
            messages: { pt: 'PT', en: null, es: null },
          },
        },
        message: { text: 'Message in English' },
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events['msg:text'](ctx)

      expect(ctx.session.params.step).toBe('prompt_es')
      expect(ctx.session.params.messages.en).toBe('Message in English')
      expect(ctx.reply).toHaveBeenCalledWith('broadcast_prompt_es', { parse_mode: 'HTML' })
    })

    it('should advance from prompt_es to confirm and show preview', async () => {
      const ctx: any = {
        t: (key: string) => key,
        session: {
          command: CommandEnum.Broadcast,
          params: {
            step: 'prompt_es',
            messages: { pt: 'PT', en: 'EN', es: null },
          },
        },
        message: { text: 'Mensaje en español' },
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events['msg:text'](ctx)

      expect(ctx.session.params.step).toBe('confirm')
      expect(ctx.session.params.messages.es).toBe('Mensaje en español')
      expect(ctx.reply).toHaveBeenCalledWith(
        expect.stringContaining('Broadcast Preview'),
        expect.objectContaining({ parse_mode: 'HTML' }),
      )
    })

    it('should skip step when /skip is received', async () => {
      const ctx: any = {
        t: (key: string) => key,
        session: {
          command: CommandEnum.Broadcast,
          params: {
            step: 'prompt_pt',
            messages: { pt: null, en: null, es: null },
          },
        },
        message: { text: '/skip' },
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events['msg:text'](ctx)

      expect(ctx.session.params.step).toBe('prompt_en')
      expect(ctx.session.params.messages.pt).toBeNull()
    })

    it('should ignore messages when session params are null', async () => {
      const ctx: any = {
        t: (key: string) => key,
        session: { command: CommandEnum.Broadcast, params: null },
        message: { text: 'test' },
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events['msg:text'](ctx)

      expect(ctx.reply).not.toHaveBeenCalled()
    })

    it('should ignore messages when step is confirm', async () => {
      const ctx: any = {
        t: (key: string) => key,
        session: {
          command: CommandEnum.Broadcast,
          params: {
            step: 'confirm',
            messages: { pt: 'PT', en: 'EN', es: 'ES' },
          },
        },
        message: { text: 'extra message' },
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events['msg:text'](ctx)

      expect(ctx.reply).not.toHaveBeenCalled()
    })
  })

  describe('events[\'callback_query\']', () => {
    it('should cancel broadcast on broadcast_cancel callback', async () => {
      const ctx: any = {
        t: (key: string) => key,
        callbackQuery: { data: 'broadcast_cancel' },
        session: {
          command: CommandEnum.Broadcast,
          params: {
            step: 'confirm',
            messages: { pt: 'PT', en: null, es: null },
          },
        },
        answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events.callback_query(ctx)

      expect(ctx.answerCallbackQuery).toHaveBeenCalled()
      expect(ctx.reply).toHaveBeenCalledWith('broadcast_cancelled')
      expect(ctx.session.command).toBeNull()
      expect(ctx.session.params).toBeNull()
    })

    it('should start broadcast on broadcast_confirm callback', async () => {
      const mockUsers = [
        {
          telegram_user: { id: 100 },
          language: 'pt',
        },
        {
          telegram_user: { id: 200 },
          language: 'en',
        },
        {
          telegram_user: { id: 300 },
          language: 'es',
        },
      ]

      vi.mocked(userRepositoryMock.findActiveUsers).mockResolvedValue((async function* () {
        for (const u of mockUsers) yield u as any
      })())

      const ctx: any = {
        t: (key: string) => key,
        callbackQuery: { data: 'broadcast_confirm' },
        session: {
          command: CommandEnum.Broadcast,
          params: {
            step: 'confirm',
            messages: { pt: 'Mensagem PT', en: 'Message EN', es: 'Mensaje ES' },
          },
        },
        answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events.callback_query(ctx)

      expect(ctx.answerCallbackQuery).toHaveBeenCalled()
      expect(ctx.reply).toHaveBeenCalledWith('broadcast_started')
      expect(botMock.api.sendMessage).toHaveBeenCalledTimes(3)
      expect(ctx.reply).toHaveBeenCalledWith(expect.stringContaining('broadcast_completed'))
    })

    it('should mark users as blocked on 403 errors', async () => {
      const mockUsers = [
        {
          telegram_user: { id: 100 },
          language: 'pt',
        },
        {
          telegram_user: { id: 200 },
          language: 'en',
        },
      ]

      vi.mocked(userRepositoryMock.findActiveUsers).mockResolvedValue((async function* () {
        for (const u of mockUsers) yield u as any
      })())

      botMock.api.sendMessage
        .mockRejectedValueOnce({ error_code: 403, message: 'bot was blocked by the user' })
        .mockResolvedValueOnce(undefined)

      const ctx: any = {
        t: (key: string) => key === 'broadcast_completed'
          ? '✅ Sent: {sent}, Failed: {failed}, Blocked: {blocked}'
          : key,
        callbackQuery: { data: 'broadcast_confirm' },
        session: {
          command: CommandEnum.Broadcast,
          params: {
            step: 'confirm',
            messages: { pt: 'PT', en: 'EN', es: null },
          },
        },
        answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events.callback_query(ctx)

      const summaryCall = ctx.reply.mock.calls.find(
        (call: any[]) => typeof call[0] === 'string' && call[0].includes('Sent:'),
      )
      expect(summaryCall).toBeDefined()
      expect(summaryCall[0]).toBe('✅ Sent: 1, Failed: 0, Blocked: 1')
    })

    it('should use fallback language when user language message is not available', async () => {
      const mockUsers = [
        {
          telegram_user: { id: 100 },
          language: 'pt',
        },
      ]

      vi.mocked(userRepositoryMock.findActiveUsers).mockResolvedValue((async function* () {
        for (const u of mockUsers) yield u as any
      })())

      const ctx: any = {
        t: (key: string) => key,
        callbackQuery: { data: 'broadcast_confirm' },
        session: {
          command: CommandEnum.Broadcast,
          params: {
            step: 'confirm',
            messages: { pt: null, en: 'English fallback', es: null },
          },
        },
        answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events.callback_query(ctx)

      expect(botMock.api.sendMessage).toHaveBeenCalledWith(
        100,
        'English fallback',
        { parse_mode: 'HTML' },
      )
    })

    it('should answer callback query for unknown callback data', async () => {
      const ctx: any = {
        t: (key: string) => key,
        callbackQuery: { data: 'some_other_callback' },
        session: { command: CommandEnum.Broadcast, params: null },
        answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events.callback_query(ctx)

      expect(ctx.answerCallbackQuery).toHaveBeenCalled()
      expect(ctx.reply).not.toHaveBeenCalled()
    })
  })
})
