import type { CustomContext } from '../types/custom-context.type'
import { Buffer } from 'node:buffer'

import { InputFile } from 'grammy'
import { PDFParse } from 'pdf-parse'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '../config/logger'
import { CommandEnum } from '../enums/command.enum'
import { PlanTypeEnum } from '../enums/plan-type.enum'
import { createMockContext, createMockUserRepository } from '../test/test-helpers'
import { ExtractTextHandler } from './extract-text.handler'

const { mockPDFParse } = vi.hoisted(() => ({
  mockPDFParse: vi.fn(),
}))

vi.mock('node:fs/promises', () => ({
  default: {
    readFile: vi.fn(),
    writeFile: vi.fn(),
    rm: vi.fn().mockResolvedValue(undefined),
  },
}))

vi.mock('node:os', () => ({
  default: {
    tmpdir: vi.fn().mockReturnValue('/tmp'),
  },
}))

vi.mock('pdf-parse', () => ({
  PDFParse: class {
    constructor(options: unknown) {
      mockPDFParse(options)
    }

    getText() {
      return Promise.resolve({ text: 'extracted text' })
    }
  },
}))

vi.mock('grammy', () => ({
  InputFile: vi.fn(),
}))

vi.mock('../config/logger', () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
  },
}))

describe(ExtractTextHandler.name, () => {
  let userRepository: ReturnType<typeof createMockUserRepository>
  let handler: ExtractTextHandler
  let ctx: CustomContext

  beforeEach(() => {
    userRepository = createMockUserRepository({
      incrementUsage: vi.fn().mockResolvedValue({}),
      decrementUsage: vi.fn().mockResolvedValue({}),
    })
    handler = new ExtractTextHandler(userRepository)
    ctx = createMockContext({
      planType: PlanTypeEnum.Free,
      params: {},
      fileSize: 100,
    })
    ;(ctx.user as any) = {
      id: 123,
      plan_type: PlanTypeEnum.Free,
      daily_usage_count: 0,
      is_blocked: false,
      last_usage_date: new Date(),
    }
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('should have correct command and description', () => {
    expect(handler.command).toBe(CommandEnum.ExtractText)
    expect(handler.description).toBe('📝 Extract text from a PDF')
    expect(handler.hasUsageLimits).toBe(true)
  })

  describe(ExtractTextHandler.prototype.onCommand.name, () => {
    it('should ask for file', async () => {
      await handler.onCommand(ctx)

      expect(ctx.reply).toHaveBeenCalledWith('extracttext_send_file')
      expect(ctx.session.command).toBe(handler.command)
    })
  })

  describe('events', () => {
    describe('msg:document', () => {
      it('should successfully extract text and send the document', async () => {
        const fsPromises = await import('node:fs/promises')
        vi.mocked(fsPromises.default.readFile).mockResolvedValue(Buffer.from('pdf data'))

        const downloadMock = vi.fn().mockResolvedValue('/tmp/input.pdf')
        ctx.getFile = vi.fn().mockResolvedValue({ download: downloadMock })

        await handler.events['msg:document']!(ctx)

        expect(ctx.reply).toHaveBeenCalledWith('extracttext_extracting')
        expect(mockPDFParse).toHaveBeenCalledWith({ url: '/tmp/input.pdf' })

        expect(vi.mocked(fsPromises.default.writeFile)).toHaveBeenCalledWith(expect.stringMatching(/\/tmp\/extract-text-[a-f0-9-]+\.txt/), 'extracted text')
        expect(InputFile).toHaveBeenCalledWith(expect.stringMatching(/\/tmp\/extract-text-[a-f0-9-]+\.txt/), 'extracted-text.txt')
        expect(ctx.replyWithDocument).toHaveBeenCalledWith(expect.any(Object), { caption: 'extracttext_success' })
        expect(userRepository.incrementUsage).toHaveBeenCalledWith(123, 3)
        expect(vi.mocked(fsPromises.default.rm)).toHaveBeenCalledWith('/tmp/input.pdf', { force: true, recursive: true })
        expect(vi.mocked(fsPromises.default.rm)).toHaveBeenCalledWith(expect.stringMatching(/\/tmp\/extract-text-[a-f0-9-]+\.txt/), { force: true, recursive: true })
        expect(ctx.session.command).toBeNull()
        expect(ctx.session.params).toBeNull()
      })

      it('should reply with error when user not found', async () => {
        ctx.user = null
        await handler.events['msg:document']!(ctx)

        expect(logger.error).toHaveBeenCalled()
        expect(ctx.reply).toHaveBeenCalledWith('extracttext_error')
      })

      it('should return silently on InvalidFileError', async () => {
        ctx.message!.document!.mime_type = 'image/png'
        await handler.events['msg:document']!(ctx)

        expect(ctx.reply).toHaveBeenCalledWith('invalid_pdf')
        expect(logger.error).not.toHaveBeenCalled()
        expect(ctx.reply).not.toHaveBeenCalledWith('extracttext_error')
      })

      it('should return silently on LimitExceededError', async () => {
        ctx.message!.document!.file_size = 99999999999
        await handler.events['msg:document']!(ctx)

        expect(ctx.reply).toHaveBeenCalledWith('free_limit_reached')
        expect(logger.error).not.toHaveBeenCalled()
        expect(ctx.reply).not.toHaveBeenCalledWith('extracttext_error')
      })

      it('should throw error when file download fails', async () => {
        ctx.getFile = vi.fn().mockResolvedValue({
          download: vi.fn().mockResolvedValue(undefined),
        })

        await handler.events['msg:document']!(ctx)

        expect(logger.error).toHaveBeenCalledWith(new Error('Failed to download file'))
        expect(ctx.reply).toHaveBeenCalledWith('extracttext_error')
      })

      it('should throw error when text parsing fails or returns non-string', async () => {
        const fsPromises = await import('node:fs/promises')
        vi.mocked(fsPromises.default.readFile).mockResolvedValue(Buffer.from('pdf data'))

        ctx.getFile = vi.fn().mockResolvedValue({
          download: vi.fn().mockResolvedValue('/tmp/input.pdf'),
        })

        const originalGetText = PDFParse.prototype.getText
        PDFParse.prototype.getText = vi.fn().mockResolvedValue({ text: undefined })

        try {
          await handler.events['msg:document']!(ctx)

          expect(logger.error).toHaveBeenCalledWith(new TypeError('Failed to parse text from PDF'))
          expect(ctx.reply).toHaveBeenCalledWith('extracttext_error')
          expect(vi.mocked(fsPromises.default.rm)).toHaveBeenCalledWith('/tmp/input.pdf', { force: true, recursive: true })
        }
        finally {
          PDFParse.prototype.getText = originalGetText
        }
      })

      it('should log error when fs.rm fails in finally block', async () => {
        const fsPromises = await import('node:fs/promises')
        vi.mocked(fsPromises.default.readFile).mockResolvedValue(Buffer.from('pdf data'))

        ctx.getFile = vi.fn().mockResolvedValue({
          download: vi.fn().mockResolvedValue('/tmp/input.pdf'),
        })

        const rmError = new Error('rm error')
        vi.mocked(fsPromises.default.rm).mockRejectedValue(rmError)

        await handler.events['msg:document']!(ctx)

        await new Promise(resolve => setTimeout(resolve, 0))

        expect(logger.error).toHaveBeenCalledWith(
          { error: rmError, path: '/tmp/input.pdf' },
          'Failed to remove temporary file/folder.',
        )
        expect(logger.error).toHaveBeenCalledWith(
          {
            error: rmError,
            path: expect.stringMatching(/\/tmp\/extract-text-[a-f0-9-]+\.txt/),
          },
          'Failed to remove temporary file/folder.',
        )
      })
    })
  })
})
