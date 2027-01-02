import type { UserRepository } from '../repositories/user.repository'
import type { CustomContext } from '../types/custom-context.type'
import { Buffer } from 'node:buffer'
import fs from 'node:fs/promises'
import { InlineKeyboard } from 'grammy'
import { PDFDocument } from 'pdf-lib'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandEnum } from '../enums/command.enum'
import { LimitExceededError } from '../errors/limit-exceeded.error'
import { UserNotFoundError } from '../errors/user-not-found.error'
import { RotateHandler } from './rotate.handler'

const { mockSetRotation } = vi.hoisted(() => {
  return {
    mockSetRotation: vi.fn(),
  }
})

vi.mock('pdf-lib', () => ({
  degrees: vi.fn(val => val),
  PDFDocument: {
    load: vi.fn().mockResolvedValue({
      getPageCount: vi.fn().mockReturnValue(1),
      getPages: vi.fn().mockReturnValue([
        {
          getRotation: vi.fn().mockReturnValue({ angle: 0 }),
          setRotation: mockSetRotation,
        },
      ]),
      save: vi.fn().mockResolvedValue(Buffer.from('test')),
    }),
  },
}))

vi.mock('node:fs/promises', () => ({
  default: {
    readFile: vi.fn().mockResolvedValue(Buffer.from('test')),
    writeFile: vi.fn().mockResolvedValue(undefined),
    rm: vi.fn().mockResolvedValue(undefined),
  },
}))

vi.mock('grammy', async () => {
  const actual = await vi.importActual<typeof import('grammy')>('grammy')
  return {
    ...actual,
    InputFile: class {
      constructor(public path: string, public name: string) {}
    },
  }
})

describe(RotateHandler.name, () => {
  let userRepository: UserRepository
  let handler: RotateHandler
  let ctx: CustomContext

  beforeEach(() => {
    userRepository = {
      incrementUsage: vi.fn().mockResolvedValue({}),
      decrementUsage: vi.fn().mockResolvedValue({}),
    } as unknown as UserRepository

    handler = new RotateHandler(userRepository)
    // @ts-expect-error logger is protected
    handler.logger = {
      error: vi.fn(),
    } as any

    ctx = {
      session: { command: CommandEnum.Rotate, params: null },
      t: vi.fn(key => key),
      user: { id: 1 },
      from: { id: 1 },
      reply: vi.fn().mockResolvedValue(undefined),
      replyWithDocument: vi.fn().mockResolvedValue(undefined),
      editMessageText: vi.fn().mockResolvedValue(undefined),
      answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
      getFile: vi.fn().mockResolvedValue({
        download: vi.fn().mockResolvedValue('/tmp/test.pdf'),
        file_size: 100,
      }),
      api: {
        getFile: vi.fn().mockResolvedValue({
          download: vi.fn().mockResolvedValue('/tmp/test.pdf'),
          file_size: 100,
        }),
      },
      message: {
        document: { file_id: 'doc-id', file_size: 100, mime_type: 'application/pdf' },
      },
      callbackQuery: { data: 'rotate_90' },
    } as unknown as CustomContext

    vi.clearAllMocks()
  })

  describe('instantiation', () => {
    it('should match command and description', () => {
      expect(handler.command).toBe(CommandEnum.Rotate)
      expect(handler.description).toBe('🔄 Rotate a PDF file')
    })
  })

  describe(RotateHandler.prototype.onCommand.name, () => {
    it('should prompt for file', async () => {
      ctx.session.command = null
      await handler.onCommand(ctx)
      expect(ctx.session.command).toBe(CommandEnum.Rotate)
      expect(ctx.reply).toHaveBeenCalledWith('rotate_send_file')
    })
  })

  describe('msg:document', () => {
    it('should save file_id and show inline keyboard', async () => {
      await handler.events['msg:document'](ctx)
      expect(ctx.session.params).toEqual({ file_id: 'doc-id' })
      const expectedKeyboard = new InlineKeyboard()
        .text('90°', 'rotate_90')
        .text('180°', 'rotate_180')
        .text('-90°', 'rotate_-90')
      expect(ctx.reply).toHaveBeenCalledWith('rotate_choose_degrees', {
        reply_markup: expectedKeyboard,
      })
    })

    it('should throw UserNotFoundError if no user', async () => {
      ctx.user = null as any
      await handler.events['msg:document'](ctx)
      expect((handler as any).logger.error).toHaveBeenCalledWith(expect.any(UserNotFoundError))
      expect(ctx.reply).toHaveBeenCalledWith('rotate_error')
    })

    it('should return silently on InvalidFileError', async () => {
      ctx.message!.document!.mime_type = 'image/png'
      await handler.events['msg:document'](ctx)
      expect(ctx.reply).toHaveBeenCalledWith('invalid_pdf')
      expect(ctx.reply).not.toHaveBeenCalledWith('rotate_error')
      expect((handler as any).logger.error).not.toHaveBeenCalled()
    })
  })

  describe('callback_query', () => {
    it('should download, rotate, and send document', async () => {
      ctx.session.params = { file_id: 'doc-id' }
      await handler.events.callback_query(ctx)

      expect(ctx.answerCallbackQuery).toHaveBeenCalled()
      expect(ctx.editMessageText).toHaveBeenCalledWith('rotate_rotating')
      expect(ctx.replyWithDocument).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'rotated.pdf',
          path: expect.stringMatching(/rotate-[a-f0-9-]+\.pdf$/),
        }),
        { caption: 'rotate_success' },
      )

      expect(mockSetRotation).toHaveBeenCalledWith(90)
      expect(fs.writeFile).toHaveBeenCalledWith(expect.stringMatching(/rotate-[a-f0-9-]+\.pdf$/), expect.any(Buffer))
      expect(fs.rm).toHaveBeenCalledWith('/tmp/test.pdf', { force: true })
      expect(fs.rm).toHaveBeenCalledWith(expect.stringMatching(/rotate-[a-f0-9-]+\.pdf$/), { force: true })

      expect(userRepository.incrementUsage).toHaveBeenCalledWith(1, 3)
      expect(ctx.session.command).toBeNull()
      expect(ctx.session.params).toBeNull()
    })

    it('should rotate with negative degrees correctly', async () => {
      ctx.session.params = { file_id: 'doc-id' }
      ctx.callbackQuery!.data = 'rotate_-90'
      await handler.events.callback_query(ctx)

      expect(ctx.answerCallbackQuery).toHaveBeenCalled()
      expect(ctx.editMessageText).toHaveBeenCalledWith('rotate_rotating')
      expect(mockSetRotation).toHaveBeenCalledWith(270)
    })

    it('should rotate with 180 degrees correctly', async () => {
      ctx.session.params = { file_id: 'doc-id' }
      ctx.callbackQuery!.data = 'rotate_180'
      await handler.events.callback_query(ctx)

      expect(ctx.answerCallbackQuery).toHaveBeenCalled()
      expect(ctx.editMessageText).toHaveBeenCalledWith('rotate_rotating')
      expect(mockSetRotation).toHaveBeenCalledWith(180)
    })

    it('should throw UserNotFoundError if no user in callback', async () => {
      ctx.user = null as any
      ctx.session.params = { file_id: 'doc-id' }
      await handler.events.callback_query(ctx)
      expect((handler as any).logger.error).toHaveBeenCalledWith(expect.any(UserNotFoundError))
      expect(ctx.reply).toHaveBeenCalledWith('rotate_error')
      expect(ctx.replyWithDocument).not.toHaveBeenCalled()
    })

    it('should default missing file size to zero before checking limits', async () => {
      ctx.session.params = { file_id: 'doc-id' }
      vi.mocked(ctx.api.getFile).mockResolvedValueOnce({
        download: vi.fn().mockResolvedValue('/tmp/test.pdf'),
      } as any)
      const checkLimitsSpy = vi.spyOn(handler as any, 'checkLimits')

      await handler.events.callback_query(ctx)

      expect(checkLimitsSpy).toHaveBeenNthCalledWith(1, ctx, { fileSize: 0 })
    })

    it('should enforce the page count limit', async () => {
      ctx.session.params = { file_id: 'doc-id' }
      vi.mocked(PDFDocument.load).mockResolvedValueOnce({
        getPageCount: vi.fn().mockReturnValue(51),
        getPages: vi.fn().mockReturnValue([
          {
            getRotation: vi.fn().mockReturnValue({ angle: 0 }),
            setRotation: vi.fn(),
          },
        ]),
        save: vi.fn().mockResolvedValue(Buffer.from('test')),
      } as unknown as PDFDocument)

      await handler.events.callback_query(ctx)

      expect(ctx.reply).toHaveBeenCalledWith('free_limit_reached')
      expect(ctx.replyWithDocument).not.toHaveBeenCalled()
    })

    it('should log and reply with error when download fails', async () => {
      ctx.session.params = { file_id: 'doc-id' }
      vi.mocked(ctx.api.getFile).mockResolvedValueOnce({
        download: vi.fn().mockResolvedValue(undefined),
        file_size: 100,
      } as any)

      await handler.events.callback_query(ctx)

      expect((handler as any).logger.error).toHaveBeenCalledWith(new Error('Failed to download file'))
      expect(ctx.reply).toHaveBeenCalledWith('rotate_error')
      expect(ctx.replyWithDocument).not.toHaveBeenCalled()
      expect(userRepository.decrementUsage).toHaveBeenCalledWith(1)
    })

    it('should ignore LimitExceededError gracefully', async () => {
      ctx.session.params = { file_id: 'doc-id' }
      vi.spyOn(handler as any, 'checkLimits').mockRejectedValueOnce(new LimitExceededError())

      await handler.events.callback_query(ctx)

      expect(ctx.reply).not.toHaveBeenCalledWith('rotate_error')
    })

    it('should handle fs.rm errors', async () => {
      ctx.session.params = { file_id: 'doc-id' }
      const err1 = new Error('rm input error')
      const err2 = new Error('rm output error')

      vi.mocked(fs.rm).mockRejectedValueOnce(err1).mockRejectedValueOnce(err2)

      await handler.events.callback_query(ctx)

      expect((handler as any).logger.error).toHaveBeenCalledWith({ error: err1, path: '/tmp/test.pdf' }, 'Failed to remove input file.')
      expect((handler as any).logger.error).toHaveBeenCalledWith(
        {
          error: err2,
          path: expect.stringMatching(/rotate-[a-f0-9-]+\.pdf$/),
        },
        'Failed to remove output file.',
      )
    })

    it.each([
      ['non-rotate callback', 'other'],
      ['prefix mismatch', 'foo_90'],
      ['missing degrees', 'rotate_'],
      ['invalid degrees', 'rotate_45'],
    ])('should ignore %s', async (_, data) => {
      ctx.callbackQuery!.data = data
      await handler.events.callback_query(ctx)
      expect(ctx.answerCallbackQuery).not.toHaveBeenCalled()
      expect(ctx.editMessageText).not.toHaveBeenCalled()
      expect(ctx.replyWithDocument).not.toHaveBeenCalled()
    })
  })
})
