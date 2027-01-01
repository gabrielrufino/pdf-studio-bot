import type { CustomContext } from '../types/custom-context.type'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandEnum } from '../enums/command.enum'
import { UserNotFoundError } from '../errors/user-not-found.error'
import { createMockContext, createMockUserRepository, withTempPdfFile } from '../test/test-helpers'
import { SplitHandler } from './split.handler'

vi.mock('node:timers/promises', () => ({
  setTimeout: vi.fn().mockResolvedValue(undefined),
}))

describe(SplitHandler.name, () => {
  let handler: SplitHandler
  let mockUserRepository: ReturnType<typeof createMockUserRepository>
  let ctx: CustomContext

  beforeEach(() => {
    vi.restoreAllMocks()
    mockUserRepository = createMockUserRepository()
    handler = new SplitHandler(mockUserRepository)
    ctx = createMockContext()
  })

  it('should have correct command and description', () => {
    expect(handler.command).toBe(CommandEnum.Split)
    expect(handler.description).toBe('✂️ Split a PDF into individual pages')
    expect(handler.hasUsageLimits).toBe(true)
  })

  describe(SplitHandler.prototype.onCommand.name, () => {
    it('should set session command and ask for PDF file', async () => {
      await handler.onCommand(ctx)

      expect(ctx.reply).toHaveBeenCalledWith('split_send_file')
      expect(ctx.session.command).toBe(CommandEnum.Split)
    })
  })

  describe('events', () => {
    describe('msg:document', () => {
      it('should split PDF into individual pages and send them', async () => {
        await withTempPdfFile(async (_tempDir, targetPath) => {
          vi.mocked(ctx.getFile).mockResolvedValueOnce({
            download: vi.fn().mockResolvedValue(targetPath),
          } as never)

          await handler.events['msg:document'](ctx)

          expect(ctx.getFile).toHaveBeenCalled()
          expect(ctx.reply).toHaveBeenCalledWith('split_splitting')
          expect(mockUserRepository.incrementUsage).toHaveBeenCalledWith(123, 3)

          for (let i = 0; i < 10; i++) {
            expect(ctx.replyWithDocument).toHaveBeenCalledWith(
              expect.objectContaining({
                filename: `page-${i + 1}.pdf`,
              }),
              {
                caption: `📄 Page ${i + 1} of 10`,
              },
            )
          }
        })
      })

      it('should handle errors during splitting', async () => {
        vi.mocked(ctx.getFile).mockRejectedValue(new Error('Download failed'))
        const loggerSpy = vi.spyOn((handler as any).logger, 'error')

        await handler.events['msg:document'](ctx)

        expect(loggerSpy).toHaveBeenCalled()
        expect(ctx.reply).toHaveBeenCalledWith('split_error')
      })

      it('should log and reply with error when user is missing', async () => {
        ctx.user = null
        const loggerSpy = vi.spyOn((handler as any).logger, 'error')

        await handler.events['msg:document'](ctx)

        expect(loggerSpy).toHaveBeenCalledWith(expect.any(UserNotFoundError))
        expect(ctx.reply).toHaveBeenCalledWith('split_error')
      })

      it('should split pages in order, send them with captions and clean up paths', async () => {
        vi.spyOn((await import('node:fs/promises')).default, 'mkdtemp').mockResolvedValue('/tmp/split-output')
        vi.spyOn((await import('node:fs/promises')).default, 'chmod').mockResolvedValue(undefined)
        const rmSpy = vi.spyOn((await import('node:fs/promises')).default, 'rm').mockResolvedValue(undefined)

        const muhammara = await import('muhammara')
        const appendMock = vi.fn()
        const endMock = vi.fn()
        const createWriterSpy = vi.spyOn(muhammara.default, 'createWriter').mockReturnValue({
          createPDFCopyingContext: () => ({ appendPDFPageFromPDF: appendMock }),
          end: endMock,
        } as never)
        const createReaderSpy = vi.spyOn(muhammara.default, 'createReader').mockReturnValue({
          getPagesCount: () => 2,
        } as never)

        await handler.events['msg:document'](ctx)

        expect(createWriterSpy).toHaveBeenCalledWith('/tmp/split-output/page-001.pdf')
        expect(createWriterSpy).toHaveBeenCalledWith('/tmp/split-output/page-002.pdf')
        expect(appendMock).toHaveBeenCalledTimes(2)
        expect(appendMock).toHaveBeenNthCalledWith(1, 0)
        expect(appendMock).toHaveBeenNthCalledWith(2, 1)
        expect(endMock).toHaveBeenCalledTimes(2)
        expect(ctx.replyWithDocument).toHaveBeenCalledTimes(2)
        expect(ctx.replyWithDocument).toHaveBeenNthCalledWith(
          1,
          expect.objectContaining({ filename: 'page-1.pdf' }),
          { caption: '📄 Page 1 of 2' },
        )
        expect(ctx.replyWithDocument).toHaveBeenNthCalledWith(
          2,
          expect.objectContaining({ filename: 'page-2.pdf' }),
          { caption: '📄 Page 2 of 2' },
        )
        const delay = await import('node:timers/promises')
        expect(vi.mocked(delay.setTimeout)).toHaveBeenCalledTimes(1)
        expect(vi.mocked(delay.setTimeout)).toHaveBeenCalledWith(1000)
        expect(rmSpy).toHaveBeenCalledWith('/tmp/split-output', { force: true, recursive: true })
        expect(rmSpy).toHaveBeenCalledWith('/tmp/fake.pdf', { force: true, recursive: true })

        createWriterSpy.mockRestore()
        createReaderSpy.mockRestore()
      })

      it('should not delay when there is only one page', async () => {
        vi.spyOn((await import('node:fs/promises')).default, 'mkdtemp').mockResolvedValue('/tmp/split-output')
        vi.spyOn((await import('node:fs/promises')).default, 'chmod').mockResolvedValue(undefined)
        vi.spyOn((await import('node:fs/promises')).default, 'rm').mockResolvedValue(undefined)
        const muhammara = await import('muhammara')
        const createWriterSpy = vi.spyOn(muhammara.default, 'createWriter').mockReturnValue({
          createPDFCopyingContext: () => ({
            appendPDFPageFromPDF: vi.fn(),
          }),
          end: vi.fn(),
        } as never)
        const createReaderSpy = vi.spyOn(muhammara.default, 'createReader').mockReturnValue({
          getPagesCount: () => 1,
        } as never)
        const delay = await import('node:timers/promises')

        await handler.events['msg:document'](ctx)

        expect(ctx.replyWithDocument).toHaveBeenCalledTimes(1)
        expect(vi.mocked(delay.setTimeout)).not.toHaveBeenCalled()
        createWriterSpy.mockRestore()
        createReaderSpy.mockRestore()
      })

      it('should not decrement usage when a failure happens after a page was delivered', async () => {
        vi.spyOn((await import('node:fs/promises')).default, 'mkdtemp').mockResolvedValue('/tmp/split-output')
        vi.spyOn((await import('node:fs/promises')).default, 'chmod').mockResolvedValue(undefined)
        vi.spyOn((await import('node:fs/promises')).default, 'rm').mockResolvedValue(undefined)
        const muhammara = await import('muhammara')
        const createWriterSpy = vi.spyOn(muhammara.default, 'createWriter').mockReturnValue({
          createPDFCopyingContext: () => ({
            appendPDFPageFromPDF: vi.fn(),
          }),
          end: vi.fn(),
        } as never)
        const createReaderSpy = vi.spyOn(muhammara.default, 'createReader').mockReturnValue({
          getPagesCount: () => 2,
        } as never)
        const sendError = new Error('Send failed')
        vi.mocked(ctx.replyWithDocument)
          .mockResolvedValueOnce({} as never)
          .mockRejectedValueOnce(sendError)

        await handler.events['msg:document'](ctx)

        expect(ctx.reply).toHaveBeenCalledWith('split_error')
        expect(mockUserRepository.decrementUsage).not.toHaveBeenCalled()
        createWriterSpy.mockRestore()
        createReaderSpy.mockRestore()
      })

      it('should log error if fs.rm fails to remove temporary folder', async () => {
        const error = new Error('Directory delete failed')
        const fakeOutputDir = '/tmp/fake-output-dir'

        const mkdtempSpy = vi.spyOn((await import('node:fs/promises')).default, 'mkdtemp').mockResolvedValue(fakeOutputDir)
        vi.spyOn((await import('node:fs/promises')).default, 'chmod').mockResolvedValue(undefined)
        vi.mocked(ctx.getFile).mockRejectedValue(new Error('Download failed'))

        const rmSpy = vi.spyOn((await import('node:fs/promises')).default, 'rm').mockRejectedValue(error)
        const loggerSpy = vi.spyOn((handler as any).logger, 'error')

        await handler.events['msg:document'](ctx)

        expect(rmSpy).toHaveBeenCalledWith(fakeOutputDir, { force: true, recursive: true })
        expect(loggerSpy).toHaveBeenCalledWith({ error, path: fakeOutputDir }, 'Failed to remove temporary folder.')

        mkdtempSpy.mockRestore()
        rmSpy.mockRestore()
      })

      it('should log error if fs.rm fails in finally block', async () => {
        const error = new Error('Delete failed')
        const rmSpy = vi.spyOn((await import('node:fs/promises')).default, 'rm').mockRejectedValue(error)
        const loggerSpy = vi.spyOn((handler as any).logger, 'error')

        vi.mocked(ctx.getFile).mockResolvedValue({
          download: vi.fn().mockResolvedValue('/tmp/fake-input.pdf'),
        } as never)

        await handler.events['msg:document'](ctx)

        expect(rmSpy).toHaveBeenCalled()
        expect(loggerSpy).toHaveBeenCalledWith({ error, path: '/tmp/fake-input.pdf' }, 'Failed to remove input file.')
        rmSpy.mockRestore()
      })

      it('should throw error if download fails (inputPath is null)', async () => {
        vi.mocked(ctx.getFile).mockResolvedValueOnce({
          download: vi.fn().mockResolvedValue(null),
        } as never)
        const loggerSpy = vi.spyOn((handler as any).logger, 'error')

        await handler.events['msg:document'](ctx)

        expect(loggerSpy).toHaveBeenCalledWith(new Error('Failed to download file'))
        expect(ctx.reply).toHaveBeenCalledWith('split_error')
      })

      it('should notify limit exceeded and not reply with split_error when file size limit exceeded', async () => {
        ctx.message!.document!.file_size = 20 * 1024 * 1024
        const loggerSpy = vi.spyOn((handler as any).logger, 'error')

        await handler.events['msg:document'](ctx)

        expect(ctx.reply).toHaveBeenCalledWith('free_limit_reached')
        expect(ctx.reply).not.toHaveBeenCalledWith('split_error')
        expect(loggerSpy).not.toHaveBeenCalled()
        expect(ctx.getFile).not.toHaveBeenCalled()
      })

      it('should notify limit exceeded and not reply with split_error when page limit exceeded', async () => {
        await withTempPdfFile(async (_tempDir, targetPath) => {
          vi.mocked(ctx.getFile).mockResolvedValueOnce({
            download: vi.fn().mockResolvedValue(targetPath),
          } as never)

          const muhammara = await import('muhammara')
          const createReaderSpy = vi.spyOn(muhammara.default, 'createReader').mockReturnValueOnce({
            getPagesCount: () => 51,
          } as never)
          const loggerSpy = vi.spyOn((handler as any).logger, 'error')

          await handler.events['msg:document'](ctx)

          expect(ctx.reply).toHaveBeenCalledWith('free_limit_reached')
          expect(ctx.reply).not.toHaveBeenCalledWith('split_error')
          expect(loggerSpy).not.toHaveBeenCalled()

          createReaderSpy.mockRestore()
        })
      })

      it('should not reply with generic error if file is not a PDF (InvalidFileError)', async () => {
        ctx.message!.document!.mime_type = 'image/png'

        await handler.events['msg:document'](ctx)

        expect(ctx.reply).toHaveBeenCalledWith('invalid_pdf')
        expect(ctx.reply).not.toHaveBeenCalledWith('split_error')
        expect(ctx.session.command).toBeNull()
      })
    })
  })
})
