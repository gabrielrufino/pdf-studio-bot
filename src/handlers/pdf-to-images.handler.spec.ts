import type { InputMediaPhoto } from 'grammy/types'
import type { UserRepository } from '../repositories/user.repository'
import type { CustomContext } from '../types/custom-context.type'
import { Buffer } from 'node:buffer'
import fs from 'node:fs/promises'
import { pdf } from 'pdf-to-img'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandEnum } from '../enums/command.enum'
import { PlanTypeEnum } from '../enums/plan-type.enum'
import { UserNotFoundError } from '../errors/user-not-found.error'
import { PdfToImagesHandler } from './pdf-to-images.handler'

const { mockSetTimeout } = vi.hoisted(() => ({
  mockSetTimeout: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('node:timers/promises', () => ({
  setTimeout: mockSetTimeout,
}))

vi.mock('node:fs/promises', () => ({
  default: {
    rm: vi.fn().mockResolvedValue(undefined),
    mkdtemp: vi.fn().mockResolvedValue('/tmp/pdf-studio-bot-pdf-to-images-test'),
    chmod: vi.fn().mockResolvedValue(undefined),
    writeFile: vi.fn().mockResolvedValue(undefined),
    stat: vi.fn().mockResolvedValue({ size: 100 }),
  },
}))
vi.mock('pdf-to-img')
vi.mock('muhammara', () => ({
  default: {
    createReader: vi.fn().mockReturnValue({
      getPagesCount: vi.fn().mockReturnValue(2),
    }),
  },
}))

describe(PdfToImagesHandler.name, () => {
  let handler: PdfToImagesHandler
  let ctx: CustomContext
  let mockUserRepository: UserRepository

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(fs.rm).mockResolvedValue(undefined)
    vi.mocked(fs.mkdtemp).mockResolvedValue('/tmp/pdf-studio-bot-pdf-to-images-test')
    vi.mocked(fs.chmod).mockResolvedValue(undefined)
    vi.mocked(fs.writeFile).mockResolvedValue(undefined)
    mockSetTimeout.mockResolvedValue(undefined)

    mockUserRepository = {
      incrementUsage: vi.fn().mockResolvedValue({}),
      decrementUsage: vi.fn().mockResolvedValue({}),
      findByTelegramId: vi.fn().mockResolvedValue({ plan_type: PlanTypeEnum.Pro }),
    } as unknown as UserRepository

    handler = new PdfToImagesHandler(mockUserRepository)
    ctx = {
      t: (key: string) => key,
      from: { id: 123 },
      user: { plan_type: PlanTypeEnum.Pro },
      chat: { id: 456 },
      session: {
        command: null,
      },
      message: {
        document: {
          mime_type: 'application/pdf',
        },
      },
      getFile: vi.fn().mockResolvedValue({
        download: vi.fn().mockResolvedValue('/tmp/test.pdf'),
      }),
      reply: vi.fn(),
      replyWithPhoto: vi.fn(),
      replyWithDocument: vi.fn(),
      api: {
        sendMediaGroup: vi.fn(),
      },
    } as unknown as CustomContext
  })

  it('should have correct command and description', () => {
    expect(handler.command).toBe(CommandEnum.PdfToImages)
    expect(handler.description).toBe('🖼️ Convert PDF pages to images')
    expect(handler.hasUsageLimits).toBe(true)
  })

  function createMockDocument(pageCount: number) {
    const images = Array.from({ length: pageCount }, (_, index) => Buffer.from([index + 1]))
    return {
      length: pageCount,
      [Symbol.asyncIterator]: vi.fn().mockReturnValue(images[Symbol.iterator]()),
    }
  }

  describe('sendImageChunks', () => {
    it('should split images into chunks of ten with captions and delays between chunks', async () => {
      const images = Array.from({ length: 25 }, (_, index) => `/tmp/page-${index + 1}.png`)
      const sendImageChunks = (handler as unknown as {
        sendImageChunks: (ctx: CustomContext, images: string[], totalPages: number) => Promise<void>
      }).sendImageChunks.bind(handler)

      await sendImageChunks(ctx, images, 25)

      expect(ctx.api.sendMediaGroup).toHaveBeenCalledTimes(3)
      const calls = vi.mocked(ctx.api.sendMediaGroup).mock.calls

      const firstGroup = calls[0][1] as InputMediaPhoto[]
      expect(calls[0][0]).toBe(456)
      expect(firstGroup).toHaveLength(10)
      expect(firstGroup[0]).toEqual({
        type: 'photo',
        media: expect.objectContaining({ filename: 'page-1.png' }),
        caption: '🖼️ Pages 1-10 of 25',
      })
      expect(firstGroup[1]).toEqual(expect.objectContaining({ caption: undefined }))
      expect(firstGroup[9]).toEqual(expect.objectContaining({
        media: expect.objectContaining({ filename: 'page-10.png' }),
      }))

      const secondGroup = calls[1][1] as InputMediaPhoto[]
      expect(secondGroup).toHaveLength(10)
      expect(secondGroup[0]).toEqual({
        type: 'photo',
        media: expect.objectContaining({ filename: 'page-11.png' }),
        caption: '🖼️ Pages 11-20 of 25',
      })

      const thirdGroup = calls[2][1] as InputMediaPhoto[]
      expect(thirdGroup).toHaveLength(5)
      expect(thirdGroup[0]).toEqual({
        type: 'photo',
        media: expect.objectContaining({ filename: 'page-21.png' }),
        caption: '🖼️ Pages 21-25 of 25',
      })
      expect(thirdGroup[4]).toEqual(expect.objectContaining({
        media: expect.objectContaining({ filename: 'page-25.png' }),
      }))

      expect(mockSetTimeout).toHaveBeenCalledTimes(2)
      expect(mockSetTimeout).toHaveBeenNthCalledWith(1, 1000)
      expect(mockSetTimeout).toHaveBeenNthCalledWith(2, 1000)
    })

    it('should send a single photo for a single image in a later chunk', async () => {
      const images = Array.from({ length: 11 }, (_, index) => `/tmp/page-${index + 1}.png`)
      const sendImageChunks = (handler as unknown as {
        sendImageChunks: (ctx: CustomContext, images: string[], totalPages: number) => Promise<void>
      }).sendImageChunks.bind(handler)

      await sendImageChunks(ctx, images, 11)

      expect(ctx.api.sendMediaGroup).toHaveBeenCalledTimes(1)
      expect(ctx.replyWithPhoto).toHaveBeenCalledWith(
        expect.objectContaining({ filename: 'page-11.png' }),
        { caption: '🖼️ Page 11 of 11' },
      )
      expect(mockSetTimeout).toHaveBeenCalledTimes(1)
    })
  })

  describe(PdfToImagesHandler.prototype.onCommand.name, () => {
    it('should set session command and ask for PDF', async () => {
      await handler.onCommand(ctx)

      expect(ctx.reply).toHaveBeenCalledWith('pdftoimages_send_file')
      expect(ctx.session.command).toBe(CommandEnum.PdfToImages)
    })
  })

  describe('events', () => {
    describe('msg:document', () => {
      it('should return early if command is not PdfToImages', async () => {
        ctx.session.command = CommandEnum.Split

        await handler.events['msg:document'](ctx)

        expect(ctx.getFile).not.toHaveBeenCalled()
      })

      it('should convert PDF to images and send them as a media group', async () => {
        ctx.session.command = CommandEnum.PdfToImages
        const mockImages = [
          Buffer.from([1]),
          Buffer.from([2]),
        ]
        vi.mocked(pdf).mockResolvedValue(createMockDocument(2) as any)

        await handler.events['msg:document'](ctx)

        expect(ctx.getFile).toHaveBeenCalled()
        expect(pdf).toHaveBeenCalledWith('/tmp/test.pdf')
        expect(ctx.reply).toHaveBeenCalledWith('pdftoimages_converting')
        expect(fs.mkdtemp).toHaveBeenCalledWith(expect.stringContaining('pdf-studio-bot-pdf-to-images-'))
        expect(fs.chmod).toHaveBeenCalledWith('/tmp/pdf-studio-bot-pdf-to-images-test', 0o700)
        expect(fs.writeFile).toHaveBeenCalledWith('/tmp/pdf-studio-bot-pdf-to-images-test/page-1.png', mockImages[0])
        expect(fs.writeFile).toHaveBeenCalledWith('/tmp/pdf-studio-bot-pdf-to-images-test/page-2.png', mockImages[1])
        expect(ctx.api.sendMediaGroup).toHaveBeenCalledWith(456, expect.any(Array))
        expect(fs.rm).toHaveBeenCalledWith('/tmp/pdf-studio-bot-pdf-to-images-test', { force: true, recursive: true })
        expect(fs.rm).toHaveBeenCalledWith('/tmp/test.pdf', { force: true })
        expect(mockUserRepository.incrementUsage).toHaveBeenCalledWith(123, 50)
      })

      it('should convert PDF to images and send them as a photo if only one page', async () => {
        ctx.session.command = CommandEnum.PdfToImages
        vi.mocked(pdf).mockResolvedValue(createMockDocument(1) as any)

        await handler.events['msg:document'](ctx)

        expect(ctx.replyWithPhoto).toHaveBeenCalledWith(
          expect.objectContaining({ filename: 'page-1.png' }),
          { caption: '🖼️ Page 1 of 1' },
        )
        expect(mockUserRepository.incrementUsage).toHaveBeenCalledWith(123, 50)
      })

      it('should log and reply with error when user is missing', async () => {
        ctx.session.command = CommandEnum.PdfToImages
        ctx.user = null
        const loggerSpy = vi.spyOn((handler as any).logger, 'error')

        await handler.events['msg:document'](ctx)

        expect(loggerSpy).toHaveBeenCalledWith(expect.any(UserNotFoundError))
        expect(ctx.reply).toHaveBeenCalledWith('pdftoimages_error')
        expect(ctx.getFile).not.toHaveBeenCalled()
      })

      it('should log and reply with error when download fails', async () => {
        ctx.session.command = CommandEnum.PdfToImages
        ctx.getFile = vi.fn().mockResolvedValue({
          download: vi.fn().mockResolvedValue(undefined),
        })
        const loggerSpy = vi.spyOn((handler as any).logger, 'error')

        await handler.events['msg:document'](ctx)

        expect(loggerSpy).toHaveBeenCalledWith(new Error('Failed to download file'))
        expect(ctx.reply).toHaveBeenCalledWith('pdftoimages_error')
        expect(pdf).not.toHaveBeenCalled()
      })

      it('should enforce the page count limit', async () => {
        ctx.session.command = CommandEnum.PdfToImages
        ctx.user = { plan_type: PlanTypeEnum.Free } as any
        vi.mocked(pdf).mockResolvedValue(createMockDocument(51) as any)

        await handler.events['msg:document'](ctx)

        expect(ctx.reply).toHaveBeenCalledWith('free_limit_reached')
        expect(ctx.replyWithDocument).not.toHaveBeenCalled()
        expect(mockUserRepository.incrementUsage).not.toHaveBeenCalled()
      })

      it('should default missing file size to zero before checking limits', async () => {
        ctx.session.command = CommandEnum.PdfToImages
        vi.mocked(pdf).mockResolvedValue(createMockDocument(1) as any)
        const checkLimitsSpy = vi.spyOn(handler as any, 'checkLimits')

        await handler.events['msg:document'](ctx)

        expect(checkLimitsSpy).toHaveBeenNthCalledWith(1, ctx, { fileSize: 0 })
      })

      it('should notify limit exceeded for free users', async () => {
        ctx.session.command = CommandEnum.PdfToImages
        ctx.user = { plan_type: PlanTypeEnum.Free } as any
        ctx.message!.document!.file_size = 20 * 1024 * 1024 // > 10MB

        await handler.events['msg:document'](ctx)

        expect(ctx.reply).toHaveBeenCalledWith('free_limit_reached')
      })

      it('should log error if removing temporary files fails', async () => {
        ctx.session.command = CommandEnum.PdfToImages
        vi.mocked(pdf).mockResolvedValue(createMockDocument(1) as any)

        const rmError = new Error('rm failed')
        vi.mocked(fs.rm).mockImplementation(async (path) => {
          if (path === '/tmp/pdf-studio-bot-pdf-to-images-test') {
            throw rmError
          }
        })
        const loggerSpy = vi.spyOn((handler as any).logger, 'error')

        await handler.events['msg:document'](ctx)

        expect(loggerSpy).toHaveBeenCalledWith(
          { error: rmError, path: '/tmp/pdf-studio-bot-pdf-to-images-test' },
          'Failed to remove temporary folder.',
        )
      })

      it('should log error if removing input file fails', async () => {
        ctx.session.command = CommandEnum.PdfToImages
        vi.mocked(pdf).mockResolvedValue(createMockDocument(1) as any)

        const rmError = new Error('rm input failed')
        vi.mocked(fs.rm).mockImplementation(async (path) => {
          if (path === '/tmp/test.pdf') {
            throw rmError
          }
        })
        const loggerSpy = vi.spyOn((handler as any).logger, 'error')

        await handler.events['msg:document'](ctx)

        expect(loggerSpy).toHaveBeenCalledWith(
          { error: rmError, path: '/tmp/test.pdf' },
          'Failed to remove input file.',
        )
      })

      it('should handle errors during conversion', async () => {
        ctx.session.command = CommandEnum.PdfToImages
        const error = new Error('Conversion failed')
        vi.mocked(pdf).mockRejectedValue(error)
        const loggerSpy = vi.spyOn((handler as any).logger, 'error')

        await handler.events['msg:document'](ctx)

        expect(loggerSpy).toHaveBeenCalledWith(error)
        expect(ctx.reply).toHaveBeenCalledWith('pdftoimages_error')
      })

      it('should handle writeFile failure and still clean up temp dir (no race condition)', async () => {
        ctx.session.command = CommandEnum.PdfToImages
        const mockImages = [
          Buffer.from([1, 2, 3]),
          Buffer.from([4, 5, 6]),
        ]
        const mockDocument = {
          length: 2,
          [Symbol.asyncIterator]: vi.fn().mockReturnValue(mockImages[Symbol.iterator]()),
        }
        vi.mocked(pdf).mockResolvedValue(mockDocument as any)

        const fs = await import('node:fs/promises')
        vi.mocked(fs.default.writeFile).mockRejectedValue(new Error('Disk full'))

        await handler.events['msg:document'](ctx)

        // Should report generic error to user
        expect(ctx.reply).toHaveBeenCalledWith('pdftoimages_error')
        // Cleanup must still have happened
        expect(fs.default.rm).toHaveBeenCalledWith(
          '/tmp/pdf-studio-bot-pdf-to-images-test',
          expect.objectContaining({ recursive: true }),
        )
        // Usage must have been reserved and then decremented on failure
        expect(mockUserRepository.incrementUsage).toHaveBeenCalled()
        expect(mockUserRepository.decrementUsage).toHaveBeenCalled()
      })

      it('should not reply with generic error if file is not a PDF (InvalidFileError)', async () => {
        ctx.session.command = CommandEnum.PdfToImages
        ctx.message!.document!.mime_type = 'image/png'

        await handler.events['msg:document'](ctx)

        expect(ctx.reply).toHaveBeenCalledWith('invalid_pdf')
        expect(ctx.reply).not.toHaveBeenCalledWith('pdftoimages_error')
      })
    })
  })
})
