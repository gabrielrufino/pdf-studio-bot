import type { Bot } from 'grammy'
import type { UserRepository } from '../../repositories/user.repository'
import type { BroadcastParams } from '../../schemas/broadcast-params.schema'
import type { CustomContext } from '../../types/custom-context.type'
import { InlineKeyboard } from 'grammy'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { UserEntity } from '../../entities/user.entity'
import { CommandEnum } from '../../enums/command.enum'
import { LanguageEnum } from '../../enums/language.enum'
import { BroadcastHandler } from './broadcast.handler'

describe(BroadcastHandler.name, () => {
  const userRepositoryMock = {
    findActiveUsers: vi.fn(),
    updateById: vi.fn(),
  } as unknown as UserRepository

  const sendMessageMock = vi.fn().mockResolvedValue(undefined)

  const botMock = {
    api: {
      sendMessage: sendMessageMock,
    },
  } as unknown as Bot<CustomContext>

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should have correct command and no usage limits', () => {
    const handler = new BroadcastHandler(userRepositoryMock, botMock)
    expect(handler.command).toBe(CommandEnum.Broadcast)
    expect(handler.hasUsageLimits).toBe(false)
  })

  it('should have the correct description', () => {
    const handler = new BroadcastHandler(userRepositoryMock, botMock)
    expect(handler.description).toBe('📢 Broadcast message to all users')
  })

  it('should have msg:text and callback_query events', () => {
    const handler = new BroadcastHandler(userRepositoryMock, botMock)
    expect(handler.events).toHaveProperty('msg:text')
    expect(handler.events).toHaveProperty('callback_query')
  })

  describe(BroadcastHandler.prototype.onCommand.name, () => {
    it('should set session command to Broadcast', async () => {
      const ctx = {
        t: (key: string) => key,
        session: { command: null, params: null },
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      await new BroadcastHandler(userRepositoryMock, botMock).onCommand(ctx)

      expect(ctx.session.command).toBe(CommandEnum.Broadcast)
    })

    it('should initialize broadcast params with step prompt_pt', async () => {
      const ctx = {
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
      const ctx = {
        t: (key: string) => key,
        session: { command: null, params: null },
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      await new BroadcastHandler(userRepositoryMock, botMock).onCommand(ctx)

      expect(ctx.reply).toHaveBeenCalledWith('broadcast_prompt_pt', { parse_mode: 'HTML' })
    })

    it('should ignore the command when already broadcasting', async () => {
      const ctx = {
        t: (key: string) => key,
        session: { command: null, params: null },
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      const internals = handler as unknown as { isBroadcasting: boolean }
      internals.isBroadcasting = true

      await handler.onCommand(ctx)

      expect(ctx.reply).not.toHaveBeenCalled()
      expect(ctx.session.command).toBeNull()
      expect(ctx.session.params).toBeNull()
    })
  })

  describe('events[\'msg:text\']', () => {
    it('should advance from prompt_pt to prompt_en after receiving text', async () => {
      const params: BroadcastParams = {
        step: 'prompt_pt',
        messages: { pt: null, en: null, es: null },
      }
      const ctx = {
        t: (key: string) => key,
        session: { command: CommandEnum.Broadcast, params },
        message: { text: 'Mensagem em português' },
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events['msg:text'](ctx)

      expect(params.step).toBe('prompt_en')
      expect(params.messages.pt).toBe('Mensagem em português')
      expect(ctx.reply).toHaveBeenCalledWith('broadcast_prompt_en', { parse_mode: 'HTML' })
    })

    it('should advance from prompt_en to prompt_es after receiving text', async () => {
      const params: BroadcastParams = {
        step: 'prompt_en',
        messages: { pt: 'PT', en: null, es: null },
      }
      const ctx = {
        t: (key: string) => key,
        session: { command: CommandEnum.Broadcast, params },
        message: { text: 'Message in English' },
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events['msg:text'](ctx)

      expect(params.step).toBe('prompt_es')
      expect(params.messages.en).toBe('Message in English')
      expect(ctx.reply).toHaveBeenCalledWith('broadcast_prompt_es', { parse_mode: 'HTML' })
    })

    it('should advance from prompt_es to confirm and show preview', async () => {
      const params: BroadcastParams = {
        step: 'prompt_es',
        messages: { pt: 'PT', en: 'EN', es: null },
      }
      const ctx = {
        t: (key: string) => key,
        session: { command: CommandEnum.Broadcast, params },
        message: { text: 'Mensaje en español' },
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events['msg:text'](ctx)

      expect(params.step).toBe('confirm')
      expect(params.messages.es).toBe('Mensaje en español')
      expect(ctx.reply).toHaveBeenCalledWith(
        expect.stringContaining('Broadcast Preview'),
        expect.objectContaining({ parse_mode: 'HTML' }),
      )
    })

    it('should skip step when /skip is received', async () => {
      const params: BroadcastParams = {
        step: 'prompt_pt',
        messages: { pt: null, en: null, es: null },
      }
      const ctx = {
        t: (key: string) => key,
        session: { command: CommandEnum.Broadcast, params },
        message: { text: '/skip' },
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events['msg:text'](ctx)

      expect(params.step).toBe('prompt_en')
      expect(params.messages.pt).toBeNull()
    })

    it('should skip step when /skip@botname is received', async () => {
      const params: BroadcastParams = {
        step: 'prompt_pt',
        messages: { pt: null, en: null, es: null },
      }
      const ctx = {
        t: (key: string) => key,
        session: { command: CommandEnum.Broadcast, params },
        message: { text: '/skip@pdf_studio_bot' },
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events['msg:text'](ctx)

      expect(params.step).toBe('prompt_en')
      expect(params.messages.pt).toBeNull()
    })

    it('should ignore messages when session params are null', async () => {
      const ctx = {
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
      const params: BroadcastParams = {
        step: 'confirm',
        messages: { pt: 'PT', en: 'EN', es: 'ES' },
      }
      const ctx = {
        t: (key: string) => key,
        session: { command: CommandEnum.Broadcast, params },
        message: { text: 'extra message' },
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      const advanceStepSpy = vi.fn()
      const internals = handler as unknown as { advanceStep: typeof advanceStepSpy }
      internals.advanceStep = advanceStepSpy

      await handler.events['msg:text'](ctx)

      expect(ctx.reply).not.toHaveBeenCalled()
      expect(advanceStepSpy).not.toHaveBeenCalled()
    })

    it('should include all provided language messages in the preview', async () => {
      const params: BroadcastParams = {
        step: 'prompt_es',
        messages: { pt: 'Mensagem <b>PT</b>', en: 'Message EN', es: null },
      }
      const reply = vi.fn().mockResolvedValue(undefined)
      const ctx = {
        t: (key: string) => key,
        session: { command: CommandEnum.Broadcast, params },
        message: { text: 'Mensaje ES' },
        reply,
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events['msg:text'](ctx)

      const expectedPreview = [
        '📢 <b>Broadcast Preview</b>\n',
        '🇧🇷 <b>Portuguese:</b>\nMensagem &lt;b&gt;PT&lt;/b&gt;\n',
        '🇺🇸 <b>English:</b>\nMessage EN\n',
        '🇪🇸 <b>Spanish:</b>\nMensaje ES\n',
      ].join('\n')

      expect(reply).toHaveBeenCalledTimes(1)
      expect(reply).toHaveBeenCalledWith(expectedPreview, {
        parse_mode: 'HTML',
        reply_markup: expect.any(InlineKeyboard),
      })

      const options = reply.mock.calls[0][1] as { reply_markup: InlineKeyboard }
      const buttons = options.reply_markup.inline_keyboard[0]
      expect(buttons).toEqual([
        { text: '✅ Confirm', callback_data: 'broadcast_confirm' },
        { text: '❌ Cancel', callback_data: 'broadcast_cancel' },
      ])
    })

    it('should split long previews across multiple messages and attach keyboard only to the last', async () => {
      const ptMessage = 'a'.repeat(3900)
      const esMessage = 'b'.repeat(200)
      const params: BroadcastParams = {
        step: 'prompt_es',
        messages: { pt: ptMessage, en: null, es: null },
      }

      let replyCount = 0
      const reply = vi.fn().mockImplementation(() => {
        replyCount += 1
        return replyCount > 2
          ? Promise.reject(new Error('Unexpected extra reply'))
          : Promise.resolve()
      })

      const ctx = {
        t: (key: string) => key,
        session: { command: CommandEnum.Broadcast, params },
        message: { text: esMessage },
        reply,
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events['msg:text'](ctx)

      expect(reply).toHaveBeenCalledTimes(2)
      expect(reply.mock.calls[0][0]).toContain(ptMessage)
      expect(reply.mock.calls[0][1]).toEqual({ parse_mode: 'HTML' })
      expect(reply.mock.calls[1][0]).toContain(esMessage)
      expect(reply.mock.calls[1][1]).toEqual({
        parse_mode: 'HTML',
        reply_markup: expect.any(InlineKeyboard),
      })
    })
  })

  describe('events[\'callback_query\']', () => {
    it('should cancel broadcast on broadcast_cancel callback', async () => {
      const ctx = {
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

    it('should reject broadcast_confirm when no messages are provided', async () => {
      const ctx = {
        t: (key: string) => key,
        callbackQuery: { data: 'broadcast_confirm' },
        session: {
          command: CommandEnum.Broadcast,
          params: {
            step: 'confirm',
            messages: { pt: null, en: null, es: null },
          },
        },
        answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events.callback_query(ctx)

      expect(ctx.answerCallbackQuery).toHaveBeenCalled()
      expect(ctx.reply).toHaveBeenCalledWith('broadcast_no_messages')
      expect(ctx.session.command).toBeNull()
      expect(ctx.session.params).toBeNull()
      expect(sendMessageMock).not.toHaveBeenCalled()
    })

    it('should start broadcast on broadcast_confirm callback', async () => {
      const mockUsers = [
        new UserEntity({
          telegram_user: { id: 100, is_bot: false, first_name: 'User1' } as UserEntity['telegram_user'],
          language: LanguageEnum.Portuguese,
        }),
        new UserEntity({
          telegram_user: { id: 200, is_bot: false, first_name: 'User2' } as UserEntity['telegram_user'],
          language: LanguageEnum.English,
        }),
        new UserEntity({
          telegram_user: { id: 300, is_bot: false, first_name: 'User3' } as UserEntity['telegram_user'],
          language: LanguageEnum.Spanish,
        }),
      ]

      vi.mocked(userRepositoryMock.findActiveUsers).mockResolvedValue((async function* () {
        for (const u of mockUsers) yield u
      })())

      const ctx = {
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
      expect(sendMessageMock).toHaveBeenCalledTimes(3)
      expect(ctx.reply).toHaveBeenCalledWith(expect.stringContaining('broadcast_completed'))
    })

    it('should mark users as blocked on 403 errors', async () => {
      const mockUsers = [
        new UserEntity({
          telegram_user: { id: 100, is_bot: false, first_name: 'User1' } as UserEntity['telegram_user'],
          language: LanguageEnum.Portuguese,
        }),
        new UserEntity({
          telegram_user: { id: 200, is_bot: false, first_name: 'User2' } as UserEntity['telegram_user'],
          language: LanguageEnum.English,
        }),
      ]

      vi.mocked(userRepositoryMock.findActiveUsers).mockResolvedValue((async function* () {
        for (const u of mockUsers) yield u
      })())

      sendMessageMock
        .mockRejectedValueOnce({ error_code: 403, message: 'bot was blocked by the user' })
        .mockResolvedValueOnce(undefined)

      const replyMock = vi.fn().mockResolvedValue(undefined)

      const ctx = {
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
        reply: replyMock,
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events.callback_query(ctx)

      const summaryCall = replyMock.mock.calls.find(
        call => typeof call[0] === 'string' && call[0].includes('Sent:'),
      )
      expect(summaryCall).toBeDefined()
      expect(summaryCall?.[0]).toBe('✅ Sent: 1, Failed: 0, Blocked: 1')
    })

    it('should use fallback language when user language message is not available', async () => {
      const mockUsers = [
        new UserEntity({
          telegram_user: { id: 100, is_bot: false, first_name: 'User1' } as UserEntity['telegram_user'],
          language: LanguageEnum.Portuguese,
        }),
      ]

      vi.mocked(userRepositoryMock.findActiveUsers).mockResolvedValue((async function* () {
        for (const u of mockUsers) yield u
      })())

      const ctx = {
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

      expect(sendMessageMock).toHaveBeenCalledWith(
        100,
        'English fallback',
        { parse_mode: 'HTML' },
      )
    })

    it('should answer callback query for unknown callback data', async () => {
      const ctx = {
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

    it('should ignore callbacks without data', async () => {
      const answerCallbackQuery = vi.fn().mockResolvedValue(undefined)
      const ctx = {
        t: (key: string) => key,
        callbackQuery: {},
        session: { command: CommandEnum.Broadcast, params: null },
        answerCallbackQuery,
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events.callback_query(ctx)

      expect(answerCallbackQuery).not.toHaveBeenCalled()
    })

    it('should ignore broadcast_confirm when session is not in confirm step', async () => {
      const params: BroadcastParams = {
        step: 'prompt_pt',
        messages: { pt: null, en: null, es: null },
      }
      const answerCallbackQuery = vi.fn().mockResolvedValue(undefined)
      const reply = vi.fn().mockResolvedValue(undefined)
      const ctx = {
        t: (key: string) => key,
        callbackQuery: { data: 'broadcast_confirm' },
        session: { command: CommandEnum.Broadcast, params },
        answerCallbackQuery,
        reply,
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      const startBroadcastSpy = vi.fn()
      const internals = handler as unknown as { startBroadcast: typeof startBroadcastSpy }
      internals.startBroadcast = startBroadcastSpy

      await handler.events.callback_query(ctx)

      expect(answerCallbackQuery).toHaveBeenCalledTimes(1)
      expect(startBroadcastSpy).not.toHaveBeenCalled()
      expect(reply).not.toHaveBeenCalled()
    })

    it('should not cancel broadcast for unknown callback with valid params', async () => {
      const params: BroadcastParams = {
        step: 'confirm',
        messages: { pt: 'PT', en: null, es: null },
      }
      const ctx = {
        t: (key: string) => key,
        callbackQuery: { data: 'some_other_callback' },
        session: { command: CommandEnum.Broadcast, params },
        answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events.callback_query(ctx)

      expect(ctx.answerCallbackQuery).toHaveBeenCalled()
      expect(ctx.reply).not.toHaveBeenCalled()
      expect(ctx.session.command).toBe(CommandEnum.Broadcast)
      expect(ctx.session.params).toBe(params)
    })

    it('should ignore broadcast_cancel when session params are null', async () => {
      const ctx = {
        t: (key: string) => key,
        callbackQuery: { data: 'broadcast_cancel' },
        session: { command: CommandEnum.Broadcast, params: null },
        answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events.callback_query(ctx)

      expect(ctx.answerCallbackQuery).toHaveBeenCalledTimes(1)
      expect(ctx.reply).not.toHaveBeenCalled()
      expect(ctx.session.command).toBe(CommandEnum.Broadcast)
      expect(ctx.session.params).toBeNull()
    })

    it('should ignore broadcast_cancel when session is not in confirm step', async () => {
      const params: BroadcastParams = {
        step: 'prompt_pt',
        messages: { pt: null, en: null, es: null },
      }
      const ctx = {
        t: (key: string) => key,
        callbackQuery: { data: 'broadcast_cancel' },
        session: { command: CommandEnum.Broadcast, params },
        answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
        reply: vi.fn().mockResolvedValue(undefined),
      } as unknown as CustomContext

      const handler = new BroadcastHandler(userRepositoryMock, botMock)
      await handler.events.callback_query(ctx)

      expect(ctx.answerCallbackQuery).toHaveBeenCalledTimes(1)
      expect(ctx.reply).not.toHaveBeenCalled()
      expect(ctx.session.command).toBe(CommandEnum.Broadcast)
      expect(ctx.session.params).toBe(params)
    })
  })
})
