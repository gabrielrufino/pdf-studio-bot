import type { Bot } from 'grammy'
import type { UserRepository } from '../../repositories/user.repository'
import type { BroadcastParams } from '../../schemas/broadcast-params.schema'
import type { CustomContext } from '../../types/custom-context.type'
import { setTimeout as delay } from 'node:timers/promises'
import { InlineKeyboard } from 'grammy'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { UserEntity } from '../../entities/user.entity'
import { CommandEnum } from '../../enums/command.enum'
import { LanguageEnum } from '../../enums/language.enum'
import { BroadcastHandler } from './broadcast.handler'

vi.mock('node:timers/promises', () => ({
  setTimeout: vi.fn().mockResolvedValue(undefined),
}))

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
    sendMessageMock.mockReset()
    sendMessageMock.mockResolvedValue(undefined)
    vi.mocked(userRepositoryMock.findActiveUsers).mockReset()
  })

  function createCtx(overrides: Record<string, unknown> = {}) {
    return {
      t: (key: string) => key,
      session: { command: null, params: null },
      reply: vi.fn().mockResolvedValue({ message_id: 1 }),
      ...overrides,
    } as unknown as CustomContext
  }

  function broadcastSession(params: BroadcastParams | null) {
    return { command: CommandEnum.Broadcast, params }
  }

  function createCallbackCtx(
    data: string,
    params: BroadcastParams | null,
    overrides: Record<string, unknown> = {},
    messageId = params?.preview_message_id ?? 1,
  ) {
    return createCtx({
      callbackQuery: {
        data,
        message: { message_id: messageId },
      },
      session: broadcastSession(params),
      answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
      editMessageReplyMarkup: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    })
  }

  function createHandler() {
    return new BroadcastHandler(userRepositoryMock, botMock)
  }

  async function waitForBroadcast(handler: BroadcastHandler) {
    const internals = handler as unknown as { isBroadcasting: boolean }
    await vi.waitFor(() => {
      expect(internals.isBroadcasting).toBe(false)
    }, { interval: 1 })
  }

  function createUser(id: number, language: LanguageEnum) {
    return new UserEntity({
      telegram_user: { id, is_bot: false, first_name: `User${id}` } as UserEntity['telegram_user'],
      language,
    })
  }

  function mockActiveUsers(users: UserEntity[]) {
    vi.mocked(userRepositoryMock.findActiveUsers).mockResolvedValue((async function* () {
      for (const user of users) yield user
    })())
  }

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
      const ctx = createCtx()

      await createHandler().onCommand(ctx)

      expect(ctx.session.command).toBe(CommandEnum.Broadcast)
    })

    it('should initialize broadcast params with step prompt_pt', async () => {
      const ctx = createCtx()

      await createHandler().onCommand(ctx)

      expect(ctx.session.params).toEqual({
        step: 'prompt_pt',
        messages: { pt: null, en: null, es: null },
      })
    })

    it('should reply with broadcast_prompt_pt', async () => {
      const ctx = createCtx()

      await createHandler().onCommand(ctx)

      expect(ctx.reply).toHaveBeenCalledWith('broadcast_prompt_pt', { parse_mode: 'HTML' })
    })

    it('should ignore the command when already broadcasting', async () => {
      const ctx = createCtx()
      const handler = createHandler()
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
      const ctx = createCtx({
        session: broadcastSession(params),
        message: { text: 'Mensagem em português' },
      })

      await createHandler().events['msg:text'](ctx)

      expect(params.step).toBe('prompt_en')
      expect(params.messages.pt).toBe('Mensagem em português')
      expect(ctx.reply).toHaveBeenCalledWith('broadcast_prompt_en', { parse_mode: 'HTML' })
    })

    it('should advance from prompt_en to prompt_es after receiving text', async () => {
      const params: BroadcastParams = {
        step: 'prompt_en',
        messages: { pt: 'PT', en: null, es: null },
      }
      const ctx = createCtx({
        session: broadcastSession(params),
        message: { text: 'Message in English' },
      })

      await createHandler().events['msg:text'](ctx)

      expect(params.step).toBe('prompt_es')
      expect(params.messages.en).toBe('Message in English')
      expect(ctx.reply).toHaveBeenCalledWith('broadcast_prompt_es', { parse_mode: 'HTML' })
    })

    it('should advance from prompt_es to confirm and show preview', async () => {
      const params: BroadcastParams = {
        step: 'prompt_es',
        messages: { pt: 'PT', en: 'EN', es: null },
      }
      const ctx = createCtx({
        session: broadcastSession(params),
        message: { text: 'Mensaje en español' },
      })

      await createHandler().events['msg:text'](ctx)

      expect(params.step).toBe('confirm')
      expect(params.messages.es).toBe('Mensaje en español')
      expect(params.preview_message_id).toBe(1)
      expect(ctx.reply).toHaveBeenCalledWith(
        expect.stringContaining('Broadcast Preview'),
        expect.objectContaining({ parse_mode: 'HTML' }),
      )
    })

    it.each(['/skip', '/skip@pdf_studio_bot'])('should skip step when %s is received', async (text) => {
      const params: BroadcastParams = {
        step: 'prompt_pt',
        messages: { pt: null, en: null, es: null },
      }
      const ctx = createCtx({
        session: broadcastSession(params),
        message: { text },
      })

      await createHandler().events['msg:text'](ctx)

      expect(params.step).toBe('prompt_en')
      expect(params.messages.pt).toBeNull()
    })

    it('should ignore messages when session params are null', async () => {
      const ctx = createCtx({
        session: broadcastSession(null),
        message: { text: 'test' },
      })

      await createHandler().events['msg:text'](ctx)

      expect(ctx.reply).not.toHaveBeenCalled()
    })

    it('should ignore messages when step is confirm', async () => {
      const params: BroadcastParams = {
        step: 'confirm',
        messages: { pt: 'PT', en: 'EN', es: 'ES' },
      }
      const ctx = createCtx({
        session: broadcastSession(params),
        message: { text: 'extra message' },
      })
      const handler = createHandler()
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
      const reply = vi.fn().mockResolvedValue({ message_id: 1 })
      const ctx = createCtx({
        session: broadcastSession(params),
        message: { text: 'Mensaje ES' },
        reply,
      })

      await createHandler().events['msg:text'](ctx)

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
          : Promise.resolve({ message_id: 1 })
      })

      const ctx = createCtx({
        session: broadcastSession(params),
        message: { text: esMessage },
        reply,
      })

      await createHandler().events['msg:text'](ctx)

      expect(reply).toHaveBeenCalledTimes(2)
      expect(reply.mock.calls[0][0]).toContain(ptMessage)
      expect(reply.mock.calls[0][1]).toEqual({ parse_mode: 'HTML' })
      expect(reply.mock.calls[1][0]).toContain(esMessage)
      expect(reply.mock.calls[1][1]).toEqual({
        parse_mode: 'HTML',
        reply_markup: expect.any(InlineKeyboard),
      })
    })
    it('should preserve HTML entities when splitting long previews', async () => {
      const ptMessage = `a${'<'.repeat(1000)}`
      const params: BroadcastParams = {
        step: 'prompt_es',
        messages: { pt: ptMessage, en: null, es: null },
      }
      const reply = vi.fn().mockResolvedValue({ message_id: 1 })
      const ctx = createCtx({
        session: broadcastSession(params),
        message: { text: 'ES' },
        reply,
      })

      await createHandler().events['msg:text'](ctx)

      expect(reply.mock.calls.length).toBeGreaterThan(1)
      for (const [chunk] of reply.mock.calls) {
        expect(chunk).not.toMatch(/&(?!(?:#\d+|#x[\da-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);)/)
      }
      expect(reply.mock.calls[reply.mock.calls.length - 1][1]).toEqual({
        parse_mode: 'HTML',
        reply_markup: expect.any(InlineKeyboard),
      })
    })

    it('should keep the draft editable if preview delivery fails', async () => {
      const params: BroadcastParams = {
        step: 'prompt_es',
        messages: { pt: 'PT', en: 'EN', es: null },
      }
      const reply = vi.fn().mockRejectedValueOnce(new Error('Telegram error'))
      const ctx = createCtx({
        session: broadcastSession(params),
        message: { text: 'Mensaje ES' },
        reply,
      })

      await expect(createHandler().events['msg:text'](ctx)).rejects.toThrow('Telegram error')

      expect(params.step).toBe('prompt_es')
      expect(params.messages.pt).toBe('PT')
      expect(params.messages.en).toBe('EN')
      expect(params.preview_message_id).toBeNull()
    })
  })

  describe('events[\'callback_query\']', () => {
    it('should cancel broadcast on broadcast_cancel callback', async () => {
      const ctx = createCallbackCtx('broadcast_cancel', {
        step: 'confirm',
        messages: { pt: 'PT', en: null, es: null },
        preview_message_id: 1,
      })

      await createHandler().events.callback_query(ctx)

      expect(ctx.answerCallbackQuery).toHaveBeenCalled()
      expect(ctx.editMessageReplyMarkup).toHaveBeenCalledWith({
        reply_markup: { inline_keyboard: [] },
      })
      expect(ctx.reply).toHaveBeenCalledWith('broadcast_cancelled')
      expect(ctx.session.command).toBeNull()
      expect(ctx.session.params).toBeNull()
    })

    it('should reject broadcast_confirm when no messages are provided', async () => {
      const ctx = createCallbackCtx('broadcast_confirm', {
        step: 'confirm',
        messages: { pt: null, en: null, es: null },
        preview_message_id: 1,
      })

      await createHandler().events.callback_query(ctx)

      expect(ctx.answerCallbackQuery).toHaveBeenCalled()
      expect(ctx.reply).toHaveBeenCalledWith('broadcast_no_messages')
      expect(ctx.session.command).toBeNull()
      expect(ctx.session.params).toBeNull()
      expect(sendMessageMock).not.toHaveBeenCalled()
    })

    it('should start broadcast on broadcast_confirm callback', async () => {
      mockActiveUsers([
        createUser(100, LanguageEnum.Portuguese),
        createUser(200, LanguageEnum.English),
        createUser(300, LanguageEnum.Spanish),
      ])
      const ctx = createCallbackCtx('broadcast_confirm', {
        step: 'confirm',
        messages: { pt: 'Mensagem PT', en: 'Message EN', es: 'Mensaje ES' },
        preview_message_id: 1,
      })
      const handler = createHandler()

      await handler.events.callback_query(ctx)
      await waitForBroadcast(handler)

      expect(ctx.answerCallbackQuery).toHaveBeenCalled()
      expect(ctx.editMessageReplyMarkup).toHaveBeenCalledWith({
        reply_markup: { inline_keyboard: [] },
      })
      expect(ctx.reply).toHaveBeenCalledWith('broadcast_started')
      expect(sendMessageMock).toHaveBeenCalledTimes(3)
      expect(sendMessageMock).toHaveBeenCalledWith(100, 'Mensagem PT', { parse_mode: 'HTML' })
      expect(sendMessageMock).toHaveBeenCalledWith(200, 'Message EN', { parse_mode: 'HTML' })
      expect(sendMessageMock).toHaveBeenCalledWith(300, 'Mensaje ES', { parse_mode: 'HTML' })
      expect(vi.mocked(delay).mock.calls.filter(([ms]) => ms === 50)).toHaveLength(3)
      expect(ctx.reply).toHaveBeenCalledWith(expect.stringContaining('broadcast_completed'))
    })

    it('should keep the preview keyboard when recipient lookup fails', async () => {
      const params: BroadcastParams = {
        step: 'confirm',
        messages: { pt: 'PT', en: null, es: null },
        preview_message_id: 1,
      }
      const ctx = createCallbackCtx('broadcast_confirm', params)
      vi.mocked(userRepositoryMock.findActiveUsers).mockRejectedValueOnce(new Error('Lookup failed'))
      const handler = createHandler()

      await expect(handler.events.callback_query(ctx)).rejects.toThrow('Lookup failed')

      expect(ctx.answerCallbackQuery).toHaveBeenCalled()
      expect(ctx.editMessageReplyMarkup).not.toHaveBeenCalled()
      expect(ctx.reply).not.toHaveBeenCalled()
      expect(ctx.session.command).toBe(CommandEnum.Broadcast)
      expect(ctx.session.params).toBe(params)
      const internals = handler as unknown as { isBroadcasting: boolean }
      expect(internals.isBroadcasting).toBe(false)
    })

    it('should allow retrying after recipient lookup fails', async () => {
      const params: BroadcastParams = {
        step: 'confirm',
        messages: { pt: 'PT', en: null, es: null },
        preview_message_id: 1,
      }
      const ctx = createCallbackCtx('broadcast_confirm', params)
      vi.mocked(userRepositoryMock.findActiveUsers)
        .mockRejectedValueOnce(new Error('Lookup failed'))
        .mockResolvedValueOnce((async function* () {
          yield createUser(100, LanguageEnum.Portuguese)
        })())
      const handler = createHandler()

      await expect(handler.events.callback_query(ctx)).rejects.toThrow('Lookup failed')
      await handler.events.callback_query(ctx)
      await waitForBroadcast(handler)

      expect(ctx.editMessageReplyMarkup).toHaveBeenCalledWith({
        reply_markup: { inline_keyboard: [] },
      })
      expect(sendMessageMock).toHaveBeenCalledTimes(1)
      expect(ctx.session.command).toBeNull()
      expect(ctx.session.params).toBeNull()
    })

    it('should keep the preview keyboard when another broadcast is running', async () => {
      const params: BroadcastParams = {
        step: 'confirm',
        messages: { pt: 'PT', en: null, es: null },
        preview_message_id: 1,
      }
      const ctx = createCallbackCtx('broadcast_confirm', params)
      const handler = createHandler()
      const internals = handler as unknown as { isBroadcasting: boolean }
      internals.isBroadcasting = true

      await handler.events.callback_query(ctx)

      expect(ctx.answerCallbackQuery).toHaveBeenCalled()
      expect(ctx.editMessageReplyMarkup).not.toHaveBeenCalled()
      expect(ctx.reply).not.toHaveBeenCalled()
      expect(ctx.session.command).toBe(CommandEnum.Broadcast)
      expect(ctx.session.params).toBe(params)
      expect(userRepositoryMock.findActiveUsers).not.toHaveBeenCalled()
    })

    it('should reset the session and finish the update before delivery completes', async () => {
      let resolveSend: (() => void) | undefined
      sendMessageMock.mockImplementationOnce(() => new Promise<void>((resolve) => {
        resolveSend = resolve
      }))
      mockActiveUsers([
        createUser(100, LanguageEnum.Portuguese),
      ])
      const ctx = createCallbackCtx('broadcast_confirm', {
        step: 'confirm',
        messages: { pt: 'PT', en: null, es: null },
        preview_message_id: 1,
      })
      const handler = createHandler()

      await handler.events.callback_query(ctx)

      expect(ctx.reply).toHaveBeenCalledWith('broadcast_started')
      expect(ctx.session.command).toBeNull()
      expect(ctx.session.params).toBeNull()
      expect(sendMessageMock).toHaveBeenCalledTimes(1)
      const internals = handler as unknown as { isBroadcasting: boolean }
      expect(internals.isBroadcasting).toBe(true)

      ctx.session.command = CommandEnum.Language
      ctx.session.language = LanguageEnum.Spanish
      resolveSend?.()
      await waitForBroadcast(handler)

      expect(ctx.session.command).toBe(CommandEnum.Language)
      expect(ctx.session.language).toBe(LanguageEnum.Spanish)
    })

    it('should retry only the failing chunk after retry_after on 429', async () => {
      mockActiveUsers([
        createUser(100, LanguageEnum.English),
      ])
      const longMessage = `${'a'.repeat(4000)}b`
      sendMessageMock
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce({
          error_code: 429,
          parameters: { retry_after: 2 },
        })
        .mockResolvedValueOnce(undefined)
      const ctx = createCallbackCtx(
        'broadcast_confirm',
        {
          step: 'confirm',
          messages: { pt: longMessage, en: null, es: null },
          preview_message_id: 1,
        },
        {
          t: (key: string) => key === 'broadcast_completed'
            ? '{sent}|{failed}|{blocked}'
            : key,
        },
      )
      const handler = createHandler()

      await handler.events.callback_query(ctx)
      await waitForBroadcast(handler)

      expect(sendMessageMock).toHaveBeenCalledTimes(3)
      expect(sendMessageMock.mock.calls.map(call => call[1])).toEqual([
        'a'.repeat(4000),
        'b',
        'b',
      ])
      expect(vi.mocked(delay)).toHaveBeenNthCalledWith(1, 2000)
      expect(ctx.reply).toHaveBeenCalledWith('1|0|0')
    })

    it('should stop retrying after the attempt limit on persistent 429', async () => {
      mockActiveUsers([
        createUser(100, LanguageEnum.English),
      ])
      const rateLimitError = {
        error_code: 429,
        parameters: { retry_after: 1 },
      }
      sendMessageMock
        .mockRejectedValueOnce(rateLimitError)
        .mockRejectedValueOnce(rateLimitError)
        .mockRejectedValueOnce(rateLimitError)
      const ctx = createCallbackCtx(
        'broadcast_confirm',
        {
          step: 'confirm',
          messages: { pt: 'PT', en: 'EN', es: null },
          preview_message_id: 1,
        },
        {
          t: (key: string) => key === 'broadcast_completed'
            ? '{sent}|{failed}|{blocked}'
            : key,
        },
      )
      const handler = createHandler()

      await handler.events.callback_query(ctx)
      await waitForBroadcast(handler)

      expect(sendMessageMock).toHaveBeenCalledTimes(3)
      expect(vi.mocked(delay).mock.calls.filter(([ms]) => ms === 1000)).toHaveLength(2)
      expect(ctx.reply).toHaveBeenCalledWith('0|1|0')
    })

    it('should reject confirm callbacks from an older preview', async () => {
      const params: BroadcastParams = {
        step: 'confirm',
        messages: { pt: 'PT', en: null, es: null },
        preview_message_id: 2,
      }
      const ctx = createCallbackCtx('broadcast_confirm', params, {}, 1)
      const handler = createHandler()
      const startBroadcastSpy = vi.fn()
      const internals = handler as unknown as { startBroadcast: typeof startBroadcastSpy }
      internals.startBroadcast = startBroadcastSpy

      await handler.events.callback_query(ctx)

      expect(ctx.answerCallbackQuery).toHaveBeenCalledTimes(1)
      expect(startBroadcastSpy).not.toHaveBeenCalled()
      expect(ctx.reply).not.toHaveBeenCalled()
      expect(ctx.editMessageReplyMarkup).toHaveBeenCalledWith({
        reply_markup: { inline_keyboard: [] },
      })
      expect(ctx.session.params).toBe(params)
    })

    it('should reject cancel callbacks from an older preview', async () => {
      const params: BroadcastParams = {
        step: 'confirm',
        messages: { pt: 'PT', en: null, es: null },
        preview_message_id: 2,
      }
      const ctx = createCallbackCtx('broadcast_cancel', params, {}, 1)

      await createHandler().events.callback_query(ctx)

      expect(ctx.answerCallbackQuery).toHaveBeenCalledTimes(1)
      expect(ctx.reply).not.toHaveBeenCalled()
      expect(ctx.editMessageReplyMarkup).toHaveBeenCalledWith({
        reply_markup: { inline_keyboard: [] },
      })
      expect(ctx.session.command).toBe(CommandEnum.Broadcast)
      expect(ctx.session.params).toBe(params)
    })

    it('should mark users as blocked on 403 errors', async () => {
      mockActiveUsers([
        createUser(100, LanguageEnum.Portuguese),
        createUser(200, LanguageEnum.English),
      ])

      sendMessageMock
        .mockRejectedValueOnce({ error_code: 403, message: 'bot was blocked by the user' })
        .mockResolvedValueOnce(undefined)

      const replyMock = vi.fn().mockResolvedValue(undefined)
      const ctx = createCallbackCtx(
        'broadcast_confirm',
        {
          step: 'confirm',
          messages: { pt: 'PT', en: 'EN', es: null },
          preview_message_id: 1,
        },
        {
          t: (key: string) => key === 'broadcast_completed'
            ? '✅ Sent: {sent}, Failed: {failed}, Blocked: {blocked}'
            : key,
          reply: replyMock,
        },
      )
      const handler = createHandler()

      await handler.events.callback_query(ctx)
      await waitForBroadcast(handler)

      const summaryCall = replyMock.mock.calls.find(
        call => typeof call[0] === 'string' && call[0].includes('Sent:'),
      )
      expect(summaryCall).toBeDefined()
      expect(summaryCall?.[0]).toBe('✅ Sent: 1, Failed: 0, Blocked: 1')
    })

    it('should preserve surrogate pairs when splitting broadcast messages', async () => {
      mockActiveUsers([
        createUser(100, LanguageEnum.Portuguese),
      ])

      const ctx = createCallbackCtx('broadcast_confirm', {
        step: 'confirm',
        messages: { pt: `a${'😀'.repeat(2000)}`, en: null, es: null },
        preview_message_id: 1,
      })
      const handler = createHandler()

      await handler.events.callback_query(ctx)
      await waitForBroadcast(handler)

      expect(sendMessageMock.mock.calls.map(call => call[1])).toEqual([
        `a${'😀'.repeat(1999)}`,
        '😀',
      ])
    })

    it('should use fallback language when user language message is not available', async () => {
      mockActiveUsers([
        createUser(100, LanguageEnum.Portuguese),
      ])

      const ctx = createCallbackCtx('broadcast_confirm', {
        step: 'confirm',
        messages: { pt: null, en: 'English fallback', es: null },
        preview_message_id: 1,
      })
      const handler = createHandler()

      await handler.events.callback_query(ctx)
      await waitForBroadcast(handler)

      expect(sendMessageMock).toHaveBeenCalledWith(
        100,
        'English fallback',
        { parse_mode: 'HTML' },
      )
    })

    it('should answer callback query for unknown callback data', async () => {
      const ctx = createCallbackCtx('some_other_callback', null)

      await createHandler().events.callback_query(ctx)

      expect(ctx.answerCallbackQuery).toHaveBeenCalled()
      expect(ctx.editMessageReplyMarkup).not.toHaveBeenCalled()
      expect(ctx.reply).not.toHaveBeenCalled()
    })

    it('should reject callbacks without a message id', async () => {
      const params: BroadcastParams = {
        step: 'confirm',
        messages: { pt: 'PT', en: null, es: null },
        preview_message_id: 1,
      }
      const ctx = createCtx({
        callbackQuery: { data: 'broadcast_confirm' },
        session: broadcastSession(params),
        answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
        editMessageReplyMarkup: vi.fn().mockResolvedValue(undefined),
      })

      await createHandler().events.callback_query(ctx)

      expect(ctx.answerCallbackQuery).toHaveBeenCalledTimes(1)
      expect(ctx.editMessageReplyMarkup).toHaveBeenCalledWith({
        reply_markup: { inline_keyboard: [] },
      })
      expect(ctx.reply).not.toHaveBeenCalled()
    })

    it('should reject callbacks whose preview id is missing', async () => {
      const params: BroadcastParams = {
        step: 'confirm',
        messages: { pt: 'PT', en: null, es: null },
      }
      const ctx = createCtx({
        callbackQuery: { data: 'broadcast_cancel' },
        session: broadcastSession(params),
        answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
        editMessageReplyMarkup: vi.fn().mockResolvedValue(undefined),
      })

      await createHandler().events.callback_query(ctx)

      expect(ctx.answerCallbackQuery).toHaveBeenCalledTimes(1)
      expect(ctx.editMessageReplyMarkup).toHaveBeenCalledWith({
        reply_markup: { inline_keyboard: [] },
      })
      expect(ctx.reply).not.toHaveBeenCalled()
      expect(ctx.session.command).toBe(CommandEnum.Broadcast)
      expect(ctx.session.params).toBe(params)
    })

    it('should reject callbacks when session is not in confirm step even if preview matches', async () => {
      const params: BroadcastParams = {
        step: 'prompt_pt',
        messages: { pt: null, en: null, es: null },
        preview_message_id: 1,
      }
      const ctx = createCallbackCtx('broadcast_cancel', params)

      await createHandler().events.callback_query(ctx)

      expect(ctx.answerCallbackQuery).toHaveBeenCalledTimes(1)
      expect(ctx.editMessageReplyMarkup).toHaveBeenCalledWith({
        reply_markup: { inline_keyboard: [] },
      })
      expect(ctx.reply).not.toHaveBeenCalled()
      expect(ctx.session.command).toBe(CommandEnum.Broadcast)
      expect(ctx.session.params).toBe(params)
    })

    it('should log error when disabling the preview keyboard fails', async () => {
      const error = new Error('Edit failed')
      const ctx = createCallbackCtx('broadcast_cancel', {
        step: 'confirm',
        messages: { pt: 'PT', en: null, es: null },
        preview_message_id: 1,
      }, {
        editMessageReplyMarkup: vi.fn().mockRejectedValue(error),
      })
      const handler = createHandler()
      const loggerSpy = vi.spyOn((handler as unknown as { logger: { error: typeof vi.fn } }).logger, 'error')

      await handler.events.callback_query(ctx)

      expect(loggerSpy).toHaveBeenCalledWith(
        { error },
        'Failed to remove broadcast preview keyboard',
      )
      expect(ctx.reply).toHaveBeenCalledWith('broadcast_cancelled')
    })

    it('should log delivery failures from the background task', async () => {
      const error = new Error('Summary failed')
      mockActiveUsers([])
      const ctx = createCallbackCtx('broadcast_confirm', {
        step: 'confirm',
        messages: { pt: 'PT', en: null, es: null },
        preview_message_id: 1,
      }, {
        reply: vi.fn()
          .mockResolvedValueOnce({ message_id: 1 })
          .mockRejectedValueOnce(error),
      })
      const handler = createHandler()
      const loggerSpy = vi.spyOn((handler as unknown as { logger: { error: typeof vi.fn } }).logger, 'error')

      await handler.events.callback_query(ctx)
      await waitForBroadcast(handler)

      await vi.waitFor(() => {
        expect(loggerSpy).toHaveBeenCalledWith(
          { error },
          'Broadcast delivery failed',
        )
      }, { interval: 1 })
    })

    it('should count users without any message as failed', async () => {
      mockActiveUsers([
        createUser(100, LanguageEnum.Portuguese),
      ])
      const params: BroadcastParams = {
        step: 'confirm',
        messages: { pt: null, en: null, es: null },
        preview_message_id: 1,
      }
      const reply = vi.fn().mockResolvedValue({ message_id: 1 })
      const ctx = createCallbackCtx('broadcast_confirm', params, {
        reply,
        t: (key: string) => key === 'broadcast_completed'
          ? '{sent}|{failed}|{blocked}'
          : key,
      })
      const handler = createHandler()
      const startBroadcast = (handler as unknown as {
        startBroadcast: (ctx: CustomContext) => Promise<void>
      }).startBroadcast.bind(handler)

      await startBroadcast(ctx)
      await waitForBroadcast(handler)

      expect(sendMessageMock).not.toHaveBeenCalled()
      expect(reply).toHaveBeenCalledWith('0|1|0')
    })

    it('should classify blocked and failed delivery errors', async () => {
      mockActiveUsers([
        createUser(100, LanguageEnum.Portuguese),
        createUser(200, LanguageEnum.English),
        createUser(300, LanguageEnum.Spanish),
      ])
      const forbiddenError = { error_code: 403 }
      const blockedError = { message: 'bot was blocked by the user' }
      const genericError = { message: 'Some other error' }
      sendMessageMock
        .mockRejectedValueOnce(forbiddenError)
        .mockRejectedValueOnce(blockedError)
        .mockRejectedValueOnce(genericError)
      const ctx = createCallbackCtx('broadcast_confirm', {
        step: 'confirm',
        messages: { pt: 'PT', en: 'EN', es: 'ES' },
        preview_message_id: 1,
      }, {
        t: (key: string) => key === 'broadcast_completed'
          ? '{sent}|{failed}|{blocked}'
          : key,
      })
      const handler = createHandler()
      const loggerSpy = vi.spyOn((handler as unknown as { logger: { error: typeof vi.fn } }).logger, 'error')

      await handler.events.callback_query(ctx)
      await waitForBroadcast(handler)

      expect(ctx.reply).toHaveBeenCalledWith('0|1|2')
      expect(loggerSpy).toHaveBeenCalledWith(
        { error: genericError, userId: 300 },
        'Failed to send broadcast message',
      )
    })

    it('should ignore invalid errors when extracting retry delay', async () => {
      const handler = createHandler()
      const getRetryAfterSeconds = (handler as unknown as {
        getRetryAfterSeconds: (error: unknown) => number | null
      }).getRetryAfterSeconds.bind(handler)

      expect(getRetryAfterSeconds(undefined)).toBeNull()
      expect(getRetryAfterSeconds(null)).toBeNull()
      expect(getRetryAfterSeconds('error')).toBeNull()
      expect(getRetryAfterSeconds({
        error_code: 403,
        parameters: { retry_after: 2 },
      })).toBeNull()
      expect(getRetryAfterSeconds({
        error_code: 429,
        parameters: { retry_after: -1 },
      })).toBeNull()
      expect(getRetryAfterSeconds({
        error_code: 429,
        parameters: { retry_after: 0 },
      })).toBe(0)
    })

    it('should not start broadcast when session is not ready', async () => {
      const params: BroadcastParams = {
        step: 'prompt_pt',
        messages: { pt: null, en: null, es: null },
        preview_message_id: 1,
      }
      const ctx = createCtx({
        session: broadcastSession(params),
      })
      const handler = createHandler()
      const startBroadcast = (handler as unknown as {
        startBroadcast: (ctx: CustomContext) => Promise<void>
      }).startBroadcast.bind(handler)

      await startBroadcast(ctx)

      expect(userRepositoryMock.findActiveUsers).not.toHaveBeenCalled()
      expect(ctx.reply).not.toHaveBeenCalled()
    })

    it('should ignore callbacks without data', async () => {
      const answerCallbackQuery = vi.fn().mockResolvedValue(undefined)
      const ctx = createCtx({
        callbackQuery: {},
        session: broadcastSession(null),
        answerCallbackQuery,
      })

      await createHandler().events.callback_query(ctx)

      expect(answerCallbackQuery).not.toHaveBeenCalled()
    })

    it('should ignore broadcast_confirm when session is not in confirm step', async () => {
      const params: BroadcastParams = {
        step: 'prompt_pt',
        messages: { pt: null, en: null, es: null },
      }
      const answerCallbackQuery = vi.fn().mockResolvedValue(undefined)
      const reply = vi.fn().mockResolvedValue(undefined)
      const ctx = createCallbackCtx('broadcast_confirm', params, {
        answerCallbackQuery,
        reply,
      })
      const handler = createHandler()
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
      const ctx = createCallbackCtx('some_other_callback', params)

      await createHandler().events.callback_query(ctx)

      expect(ctx.answerCallbackQuery).toHaveBeenCalled()
      expect(ctx.reply).not.toHaveBeenCalled()
      expect(ctx.session.command).toBe(CommandEnum.Broadcast)
      expect(ctx.session.params).toBe(params)
    })

    it('should ignore broadcast_cancel when session params are null', async () => {
      const ctx = createCallbackCtx('broadcast_cancel', null)

      await createHandler().events.callback_query(ctx)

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
      const ctx = createCallbackCtx('broadcast_cancel', params)

      await createHandler().events.callback_query(ctx)

      expect(ctx.answerCallbackQuery).toHaveBeenCalledTimes(1)
      expect(ctx.reply).not.toHaveBeenCalled()
      expect(ctx.session.command).toBe(CommandEnum.Broadcast)
      expect(ctx.session.params).toBe(params)
    })
  })
})
