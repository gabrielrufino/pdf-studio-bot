import type { CustomContext } from '../types/custom-context.type'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandEnum } from '../enums/command.enum'
import { UserNotFoundError } from '../errors/user-not-found.error'
import { createMockContext, createMockUserRepository, withTempPdfFile } from '../test/test-helpers'
import { ExtractHandler } from './extract.handler'

describe(ExtractHandler.name, () => {
  let handler: ExtractHandler
  let mockUserRepository: ReturnType<typeof createMockUserRepository>
  let ctx: CustomContext

  beforeEach(() => {
    vi.restoreAllMocks()
    mockUserRepository = createMockUserRepository()
    handler = new ExtractHandler(mockUserRepository)
    ctx = createMockContext({
      params: { path: null },
    })
  })

  it('should have correct command and description', () => {
    expect(handler.command).toBe(CommandEnum.Extract)
    expect(handler.description).toBe('✂️ Extract pages from a PDF')
    expect(handler.hasUsageLimits).toBe(true)
  })

  describe(ExtractHandler.prototype.onCommand.name, () => {
    it('should set session command and ask for PDF file', async () => {
      await handler.onCommand(ctx)

      expect(ctx.reply).toHaveBeenCalledWith('extract_send_file')
      expect(ctx.session.command).toBe(CommandEnum.Extract)
      expect(ctx.session.params).toEqual({ path: null })
    })
  })

  describe('events', () => {
    describe('msg:document', () => {
      it('should save downloaded file path and ask for range', async () => {
        await handler.events['msg:document'](ctx)

        expect(ctx.getFile).toHaveBeenCalled()
        expect((ctx.session.params as any).path).toBe('/tmp/fake.pdf')
        expect(ctx.reply).toHaveBeenCalledWith('extract_send_range')
      })

      it('should handle missing download path', async () => {
        vi.mocked(ctx.getFile).mockResolvedValueOnce({
          download: vi.fn().mockResolvedValue(null),
        } as never)

        const loggerSpy = vi.spyOn((handler as any).logger, 'error')

        await handler.events['msg:document'](ctx)

        expect(loggerSpy).toHaveBeenCalledWith(new Error('Failed to download file'))
        expect(ctx.reply).toHaveBeenCalledWith('extract_error')
      })

      it('should log and reply with error when user is missing', async () => {
        ctx.user = null
        const loggerSpy = vi.spyOn((handler as any).logger, 'error')

        await handler.events['msg:document'](ctx)

        expect(loggerSpy).toHaveBeenCalledWith(expect.any(UserNotFoundError))
        expect(ctx.reply).toHaveBeenCalledWith('extract_error')
        expect(ctx.getFile).not.toHaveBeenCalled()
      })

      it('should remove previous temporary file before downloading the new one', async () => {
        ;(ctx.session.params as any).path = '/tmp/old.pdf'
        const rmSpy = vi.spyOn((await import('node:fs/promises')).default, 'rm')

        await handler.events['msg:document'](ctx)

        expect(rmSpy).toHaveBeenCalledWith('/tmp/old.pdf', { force: true, recursive: true })
        expect((ctx.session.params as any).path).toBe('/tmp/fake.pdf')
      })

      it('should log error when removing the previous temporary file fails', async () => {
        ;(ctx.session.params as any).path = '/tmp/old.pdf'
        const error = new Error('Delete failed')
        vi.spyOn((await import('node:fs/promises')).default, 'rm').mockRejectedValueOnce(error)
        const loggerSpy = vi.spyOn((handler as any).logger, 'error')

        await handler.events['msg:document'](ctx)

        expect(loggerSpy).toHaveBeenCalledWith(
          { error, path: '/tmp/old.pdf' },
          'Failed to remove previous temporary file.',
        )
        expect((ctx.session.params as any).path).toBe('/tmp/fake.pdf')
      })
    })

    describe('msg:text', () => {
      beforeEach(() => {
        ;(ctx.session.params as any).path = '/tmp/fake.pdf'
      })

      it('should ask for file if no path in session', async () => {
        ;(ctx.session.params as any).path = null
        await handler.events['msg:text'](ctx)

        expect(ctx.reply).toHaveBeenCalledWith('extract_send_file')
      })

      it('should log and reply with error when user is missing', async () => {
        ctx.user = null
        Object.defineProperty(ctx, 'message', {
          value: { text: '1-3' },
        })
        const loggerSpy = vi.spyOn((handler as any).logger, 'error')

        await handler.events['msg:text'](ctx)

        expect(loggerSpy).toHaveBeenCalledWith(expect.any(UserNotFoundError))
        expect(ctx.reply).toHaveBeenCalledWith('extract_error')
      })

      it('should reject invalid format', async () => {
        Object.defineProperty(ctx, 'message', {
          value: { text: 'invalid format' },
        })
        await handler.events['msg:text'](ctx)

        expect(ctx.reply).toHaveBeenCalledWith('extract_invalid_range')
      })

      it.each([
        ['leading text', 'abc 1-3'],
        ['trailing text', '1-3abc'],
        ['page zero', '0-1'],
        ['missing text', undefined],
      ])('should reject invalid range with %s', async (_, text) => {
        Object.defineProperty(ctx, 'message', {
          value: { text },
        })
        await handler.events['msg:text'](ctx)

        expect(ctx.reply).toHaveBeenCalledWith('extract_invalid_range')
        expect(ctx.replyWithDocument).not.toHaveBeenCalled()
      })

      it.each([
        ['single page 10', '10-10', 1],
        ['range with spaces', ' 1 - 3 ', 3],
      ])('should accept %s', async (_, range, appendCount) => {
        await withTempPdfFile(async (_tempDir, targetPath) => {
          ;(ctx.session.params as any).path = targetPath
          Object.defineProperty(ctx, 'message', {
            value: { text: range },
          })

          const muhammara = await import('muhammara')
          const mockAppend = vi.fn()
          const mockEnd = vi.fn()
          const spyWriter = vi.spyOn(muhammara.default, 'createWriter').mockReturnValue({
            createPDFCopyingContext: () => ({ appendPDFPageFromPDF: mockAppend }),
            end: mockEnd,
          } as never)

          await handler.events['msg:text'](ctx)

          expect(ctx.replyWithDocument).toHaveBeenCalledWith(
            expect.objectContaining({ filename: `extracted-${range.trim().replace(/\s/g, '')}.pdf` }),
            { caption: 'extract_success' },
          )
          expect(mockAppend).toHaveBeenCalledTimes(appendCount)
          expect(mockEnd).toHaveBeenCalled()
          expect(ctx.reply).not.toHaveBeenCalledWith('extract_invalid_range')

          spyWriter.mockRestore()
        })
      })

      it('should reject reverse range', async () => {
        Object.defineProperty(ctx, 'message', {
          value: { text: '5-1' },
        })
        await handler.events['msg:text'](ctx)

        expect(ctx.reply).toHaveBeenCalledWith('extract_invalid_range')
      })

      it('should reject ranges beyond the available pages', async () => {
        await withTempPdfFile(async (_tempDir, targetPath) => {
          ;(ctx.session.params as any).path = targetPath
          Object.defineProperty(ctx, 'message', {
            value: { text: '1-11' },
          })

          await handler.events['msg:text'](ctx)

          expect(ctx.reply).toHaveBeenCalledWith('extract_invalid_range')
          expect(ctx.replyWithDocument).not.toHaveBeenCalled()
          expect(ctx.reply).not.toHaveBeenCalledWith('extract_extracting')
        })
      })

      it('should enforce the page count limit', async () => {
        Object.defineProperty(ctx, 'message', {
          value: { text: '1-1' },
        })
        const muhammara = await import('muhammara')
        const readerSpy = vi.spyOn(muhammara.default, 'createReader').mockReturnValue({
          getPagesCount: () => 51,
        } as never)

        try {
          await handler.events['msg:text'](ctx)

          expect(ctx.reply).toHaveBeenCalledWith('free_limit_reached')
          expect(ctx.replyWithDocument).not.toHaveBeenCalled()
        }
        finally {
          readerSpy.mockRestore()
        }
      })

      it('should extract pages and send the file', async () => {
        await withTempPdfFile(async (_tempDir, targetPath) => {
          ;(ctx.session.params as any).path = targetPath
          Object.defineProperty(ctx, 'message', {
            value: { text: '1-3' },
          })

          const muhammara = await import('muhammara')
          const mockAppend = vi.fn()
          const mockEnd = vi.fn()
          const rmSpy = vi.spyOn((await import('node:fs/promises')).default, 'rm')
          const resetSpy = vi.spyOn(handler as any, 'resetSession').mockResolvedValue(undefined)
          const spyWriter = vi.spyOn(muhammara.default, 'createWriter').mockReturnValue({
            createPDFCopyingContext: () => ({ appendPDFPageFromPDF: mockAppend }),
            end: mockEnd,
          } as never)

          await handler.events['msg:text'](ctx)

          expect(ctx.reply).toHaveBeenCalledWith('extract_extracting')
          expect(mockAppend).toHaveBeenCalledTimes(3)
          expect(mockAppend).toHaveBeenNthCalledWith(1, 0)
          expect(mockAppend).toHaveBeenNthCalledWith(2, 1)
          expect(mockAppend).toHaveBeenNthCalledWith(3, 2)
          expect(mockEnd).toHaveBeenCalledTimes(1)
          expect(ctx.replyWithDocument).toHaveBeenCalledWith(
            expect.objectContaining({ filename: 'extracted-1-3.pdf' }),
            { caption: 'extract_success' },
          )
          expect(mockUserRepository.incrementUsage).toHaveBeenCalledWith(123, 3)
          expect(rmSpy).toHaveBeenCalledWith(targetPath, { force: true, recursive: true })
          expect(rmSpy).toHaveBeenCalledWith(expect.stringMatching(/extract-[a-f0-9-]+\.pdf/), { force: true, recursive: true })
          expect(resetSpy).toHaveBeenCalled()
          rmSpy.mockRestore()
          resetSpy.mockRestore()
          spyWriter.mockRestore()
        })
      })

      it('should log error if fs.rm fails in finally block for inputPath', async () => {
        await withTempPdfFile(async (_tempDir, targetPath) => {
          ;(ctx.session.params as any).path = targetPath
          Object.defineProperty(ctx, 'message', {
            value: { text: '1-3' },
          })

          const rmSpy = vi.spyOn((await import('node:fs/promises')).default, 'rm').mockImplementation(async (filePath) => {
            if (filePath === targetPath)
              throw new Error('Delete failed')
            return undefined
          })
          const loggerSpy = vi.spyOn((handler as any).logger, 'error')

          await handler.events['msg:text'](ctx)

          expect(loggerSpy).toHaveBeenCalledWith({
            error: expect.any(Error),
            path: targetPath,
          }, 'Failed to remove input file.')
          rmSpy.mockRestore()
        })
      })

      it('should log error if fs.rm fails in finally block for outputPath', async () => {
        await withTempPdfFile(async (_tempDir, targetPath) => {
          ;(ctx.session.params as any).path = targetPath
          Object.defineProperty(ctx, 'message', {
            value: { text: '1-3' },
          })

          const rmSpy = vi.spyOn((await import('node:fs/promises')).default, 'rm').mockImplementation(async (filePath) => {
            if (typeof filePath === 'string' && filePath.includes('extract-'))
              throw new Error('Delete failed')
            return undefined
          })
          const loggerSpy = vi.spyOn((handler as any).logger, 'error')

          await handler.events['msg:text'](ctx)

          expect(loggerSpy).toHaveBeenCalledWith({
            error: expect.any(Error),
            path: expect.any(String),
          }, 'Failed to remove output file.')
          expect(rmSpy).toHaveBeenCalledWith(expect.any(String), { force: true, recursive: true })
          rmSpy.mockRestore()
        })
      })

      it('should log error and reply with extract_error if generic error occurs in msg:text', async () => {
        ;(ctx.session.params as any).path = '/tmp/fake.pdf'
        Object.defineProperty(ctx, 'message', {
          value: { text: '1-3' },
        })

        const muhammara = await import('muhammara')
        const spy = vi.spyOn(muhammara.default, 'createReader').mockImplementation(() => {
          throw new Error('Fake error')
        })
        const loggerSpy = vi.spyOn((handler as any).logger, 'error')

        await handler.events['msg:text'](ctx)

        expect(loggerSpy).toHaveBeenCalledWith(new Error('Fake error'))
        expect(ctx.reply).toHaveBeenCalledWith('extract_error')
        spy.mockRestore()
      })
    })

    describe('errors', () => {
      it.each([
        {
          description: 'file size limit exceeded',
          setup: () => { ctx.message!.document!.file_size = 20 * 1024 * 1024 },
          expectedReply: 'free_limit_reached',
          expectGetFileCalled: false,
        },
        {
          description: 'file is not a PDF',
          setup: () => { ctx.message!.document!.mime_type = 'image/png' },
          expectedReply: 'invalid_pdf',
          expectGetFileCalled: true,
        },
      ])('should handle $description without replying with extract_error', async ({ setup, expectedReply, expectGetFileCalled }) => {
        const loggerSpy = vi.spyOn((handler as any).logger, 'error')
        setup()

        await handler.events['msg:document'](ctx)

        expect(ctx.reply).toHaveBeenCalledWith(expectedReply)
        expect(ctx.reply).not.toHaveBeenCalledWith('extract_error')
        expect(loggerSpy).not.toHaveBeenCalled()
        if (!expectGetFileCalled) {
          expect(ctx.getFile).not.toHaveBeenCalled()
        }
      })
    })
  })
})
