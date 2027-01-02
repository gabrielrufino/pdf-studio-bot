import type { Bot } from 'grammy'
import type { UserRepository } from '../../repositories/user.repository'
import type { BroadcastParams } from '../../schemas/broadcast-params.schema'
import type { CustomContext } from '../../types/custom-context.type'
import { setTimeout } from 'node:timers/promises'
import { InlineKeyboard } from 'grammy'
import { CommandEnum } from '../../enums/command.enum'
import { LanguageEnum } from '../../enums/language.enum'
import { escapeHtml } from '../../utils/format.util'
import { splitMessage } from '../../utils/message.util'
import { BaseHandler } from '../base.handler'

const MAX_SEND_ATTEMPTS = 3

export class BroadcastHandler extends BaseHandler {
  private isBroadcasting = false

  constructor(
    private readonly userRepository: UserRepository,
    private readonly bot: Bot<CustomContext>,
  ) {
    super()
  }

  public readonly command = CommandEnum.Broadcast
  public readonly description = '📢 Broadcast message to all users'
  public readonly hasUsageLimits = false
  public readonly events = {
    'msg:text': this.handleText.bind(this),
    'callback_query': this.handleCallback.bind(this),
  }

  public async onCommand(ctx: CustomContext): Promise<void> {
    if (this.isBroadcasting) {
      return
    }

    await this.setSessionCommand(ctx)
    ctx.session.params = {
      step: 'prompt_pt',
      messages: { pt: null, en: null, es: null },
    } satisfies BroadcastParams

    await ctx.reply(ctx.t('broadcast_prompt_pt'), { parse_mode: 'HTML' })
  }

  private async handleText(ctx: CustomContext): Promise<void> {
    const params = ctx.session.params as BroadcastParams | null
    if (!params || params.step === 'confirm') {
      return
    }

    const text = ctx.message?.text
    if (!text) {
      return
    }

    if (text === '/skip' || text.startsWith('/skip@')) {
      await this.advanceStep(ctx, params, null)
      return
    }

    await this.advanceStep(ctx, params, text)
  }

  private async advanceStep(ctx: CustomContext, params: BroadcastParams, text: string | null): Promise<void> {
    switch (params.step) {
      case 'prompt_pt':
        params.messages.pt = text
        params.step = 'prompt_en'
        await ctx.reply(ctx.t('broadcast_prompt_en'), { parse_mode: 'HTML' })
        break

      case 'prompt_en':
        params.messages.en = text
        params.step = 'prompt_es'
        await ctx.reply(ctx.t('broadcast_prompt_es'), { parse_mode: 'HTML' })
        break

      case 'prompt_es':
        params.messages.es = text
        params.step = 'confirm'
        try {
          await this.showPreview(ctx, params)
        }
        catch (error) {
          params.step = 'prompt_es'
          params.preview_message_id = null
          throw error
        }
        break
    }
  }

  private async showPreview(ctx: CustomContext, params: BroadcastParams): Promise<void> {
    const parts: string[] = ['📢 <b>Broadcast Preview</b>\n']

    if (params.messages.pt) {
      parts.push(`🇧🇷 <b>Portuguese:</b>\n${escapeHtml(params.messages.pt)}\n`)
    }

    if (params.messages.en) {
      parts.push(`🇺🇸 <b>English:</b>\n${escapeHtml(params.messages.en)}\n`)
    }

    if (params.messages.es) {
      parts.push(`🇪🇸 <b>Spanish:</b>\n${escapeHtml(params.messages.es)}\n`)
    }

    const keyboard = new InlineKeyboard()
      .text('✅ Confirm', 'broadcast_confirm')
      .text('❌ Cancel', 'broadcast_cancel')

    const text = parts.join('\n')
    const chunks = splitMessage(text)

    for (let i = 0; i < chunks.length - 1; i++) {
      await ctx.reply(chunks[i], { parse_mode: 'HTML' })
    }

    const previewMessage = await ctx.reply(chunks[chunks.length - 1], {
      parse_mode: 'HTML',
      reply_markup: keyboard,
    })
    params.preview_message_id = previewMessage.message_id
  }

  private async disablePreviewKeyboard(ctx: CustomContext): Promise<void> {
    try {
      await ctx.editMessageReplyMarkup({
        reply_markup: {
          inline_keyboard: [],
        },
      })
    }
    catch (error) {
      this.logger.error({ error }, 'Failed to remove broadcast preview keyboard')
    }
  }

  private async handleCallback(ctx: CustomContext): Promise<void> {
    const callbackQuery = ctx.callbackQuery
    if (!callbackQuery?.data) {
      return
    }
    const data = callbackQuery.data

    if (data !== 'broadcast_confirm' && data !== 'broadcast_cancel') {
      await ctx.answerCallbackQuery()
      return
    }

    const params = ctx.session.params as BroadcastParams | null
    const callbackMessageId = callbackQuery.message?.message_id
    if (
      !params
      || params.step !== 'confirm'
      || typeof callbackMessageId !== 'number'
      || params.preview_message_id !== callbackMessageId
    ) {
      await ctx.answerCallbackQuery()
      await this.disablePreviewKeyboard(ctx)
      return
    }

    await ctx.answerCallbackQuery()

    if (data === 'broadcast_cancel') {
      await this.disablePreviewKeyboard(ctx)
      await ctx.reply(ctx.t('broadcast_cancelled'))
      await this.resetSession(ctx)
      return
    }

    const hasMessages = params.messages.pt || params.messages.en || params.messages.es
    if (!hasMessages) {
      await this.disablePreviewKeyboard(ctx)
      await ctx.reply(ctx.t('broadcast_no_messages'))
      await this.resetSession(ctx)
      return
    }

    await this.startBroadcast(ctx)
  }

  private async startBroadcast(ctx: CustomContext): Promise<void> {
    if (this.isBroadcasting) {
      return
    }

    const params = ctx.session.params as BroadcastParams | null
    if (!params || params.step !== 'confirm') {
      return
    }

    this.isBroadcasting = true
    const usersArray: Array<{ id: number, language: LanguageEnum }> = []

    try {
      const activeUsers = await this.userRepository.findActiveUsers()

      for await (const user of activeUsers) {
        if (user.telegram_user?.id) {
          usersArray.push({
            id: user.telegram_user.id,
            language: user.language || LanguageEnum.English,
          })
        }
      }

      await ctx.reply(ctx.t('broadcast_started'))
      await this.disablePreviewKeyboard(ctx)
      await this.resetSession(ctx)
    }
    catch (error) {
      this.isBroadcasting = false
      throw error
    }

    void this.deliverBroadcast(ctx, params, usersArray).catch((error: unknown) => {
      this.logger.error({ error }, 'Broadcast delivery failed')
    })
  }

  private async deliverBroadcast(
    ctx: CustomContext,
    params: BroadcastParams,
    users: Array<{ id: number, language: LanguageEnum }>,
  ): Promise<void> {
    try {
      const stats = { sent: 0, failed: 0, blocked: 0 }

      for (const user of users) {
        const rawMessage = params.messages[user.language] || params.messages.en || params.messages.pt || params.messages.es

        if (!rawMessage) {
          stats.failed++
          continue
        }

        const message = escapeHtml(rawMessage)
        const chunks = splitMessage(message)

        try {
          for (const chunk of chunks) {
            await this.sendChunkWithRetry(user.id, chunk)
          }
          stats.sent++
        }
        catch (error: unknown) {
          const errorObj = error as { error_code?: number, message?: string } | undefined
          if (errorObj?.error_code === 403 || errorObj?.message?.includes('bot was blocked by the user')) {
            stats.blocked++
          }
          else {
            stats.failed++
            this.logger.error({ error, userId: user.id }, 'Failed to send broadcast message')
          }
        }
        finally {
          await setTimeout(50)
        }
      }

      const summary = ctx.t('broadcast_completed')
        .replace('{sent}', stats.sent.toString())
        .replace('{failed}', stats.failed.toString())
        .replace('{blocked}', stats.blocked.toString())

      await ctx.reply(summary)
    }
    finally {
      this.isBroadcasting = false
    }
  }

  private async sendChunkWithRetry(userId: number, chunk: string): Promise<void> {
    for (let attempt = 1; attempt <= MAX_SEND_ATTEMPTS; attempt++) {
      try {
        await this.bot.api.sendMessage(userId, chunk, { parse_mode: 'HTML' })
        return
      }
      catch (error: unknown) {
        const retryAfterSeconds = this.getRetryAfterSeconds(error)
        if (retryAfterSeconds === null || attempt === MAX_SEND_ATTEMPTS) {
          throw error
        }
        await setTimeout(retryAfterSeconds * 1000)
      }
    }
  }

  private getRetryAfterSeconds(error: unknown): number | null {
    if (typeof error !== 'object' || error === null) {
      return null
    }

    const errorObj = error as { error_code?: number, parameters?: { retry_after?: number } }
    if (errorObj.error_code !== 429) {
      return null
    }

    const retryAfter = errorObj.parameters?.retry_after
    if (typeof retryAfter !== 'number' || !Number.isFinite(retryAfter) || retryAfter < 0) {
      return null
    }

    return retryAfter
  }
}
