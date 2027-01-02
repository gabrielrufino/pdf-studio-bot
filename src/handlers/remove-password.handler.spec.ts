import type { CustomContext } from '../types/custom-context.type'
import fs from 'node:fs/promises'
import { InputFile } from 'grammy'
import muhammara from 'muhammara'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandEnum } from '../enums/command.enum'
import { createEncryptedTestPdf, createMockContext, createMockUserRepository, testPasswordBaseHandlerBehavior } from './password-test.util'
import { RemovePasswordHandler } from './remove-password.handler'

describe(RemovePasswordHandler.name, () => {
  let handler: RemovePasswordHandler
  let ctx: CustomContext
  const mockUserRepository = createMockUserRepository()

  beforeEach(() => {
    vi.clearAllMocks()
    handler = new RemovePasswordHandler(mockUserRepository)
    ctx = createMockContext()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  testPasswordBaseHandlerBehavior(() => handler, () => ctx, CommandEnum.RemovePassword, 'removepassword')

  function getProcessPDF() {
    return (handler as unknown as {
      processPDF: (input: string, output: string, password?: string) => Promise<void>
    }).processPDF.bind(handler)
  }

  describe('events', () => {
    it('should have the correct description', () => {
      expect(handler.description).toBe('🔓 Remove password from a PDF')
    })

    it('should remove password on msg:text', async () => {
      const { tempDir, filePath } = await createEncryptedTestPdf('rempwd')
      try {
        ctx.session.params = { path: filePath }
        await handler.events['msg:text'](ctx)
        expect(ctx.reply).toHaveBeenCalledWith('removepassword_processing')
        expect(ctx.replyWithDocument).toHaveBeenCalledWith(expect.any(InputFile), { caption: 'removepassword_success' })
      }
      finally {
        await fs.rm(tempDir, { recursive: true, force: true })
      }
    })

    it('should allow successful retry after failure', async () => {
      const { tempDir, filePath } = await createEncryptedTestPdf('rempwd-retry', 'correct_password')
      try {
        ctx.session.params = { path: filePath }
        ctx.session.command = CommandEnum.RemovePassword

        // 1. First attempt with wrong password
        ctx.message!.text = 'wrong_password'
        await handler.events['msg:text'](ctx)
        expect(ctx.reply).toHaveBeenCalledWith('removepassword_error')
        expect(ctx.session.command).toBe(CommandEnum.RemovePassword)

        // 2. Second attempt with correct password
        ctx.message!.text = 'correct_password'
        await handler.events['msg:text'](ctx)

        expect(ctx.replyWithDocument).toHaveBeenCalledWith(expect.any(InputFile), { caption: 'removepassword_success' })
        // Session should be reset after success
        expect(ctx.session.command).toBeNull()
        expect(ctx.session.params).toBeNull()
      }
      finally {
        await fs.rm(tempDir, { recursive: true, force: true })
      }
    })

    it('should append pages with the password and close the writer', async () => {
      const appendMock = vi.fn()
      const endMock = vi.fn()
      vi.spyOn(muhammara, 'createWriter').mockReturnValue({
        appendPDFPagesFromPDF: appendMock,
        end: endMock,
      } as unknown as ReturnType<typeof muhammara.createWriter>)

      await getProcessPDF()('/tmp/input.pdf', '/tmp/output.pdf', 'secret')

      expect(appendMock).toHaveBeenCalledWith('/tmp/input.pdf', { password: 'secret' })
      expect(endMock).toHaveBeenCalledTimes(1)
    })

    it('should close the writer before rethrowing append errors', async () => {
      const error = new Error('Wrong password')
      const endMock = vi.fn()
      vi.spyOn(muhammara, 'createWriter').mockReturnValue({
        appendPDFPagesFromPDF: vi.fn().mockImplementation(() => {
          throw error
        }),
        end: endMock,
      } as unknown as ReturnType<typeof muhammara.createWriter>)

      await expect(getProcessPDF()('/tmp/input.pdf', '/tmp/output.pdf', 'wrong')).rejects.toThrow('Wrong password')
      expect(endMock).toHaveBeenCalledTimes(1)
    })

    it('should log cleanup errors while rethrowing append errors', async () => {
      const error = new Error('Wrong password')
      const cleanupError = new Error('End failed')
      const loggerSpy = vi.spyOn((handler as unknown as { logger: { error: typeof vi.fn } }).logger, 'error')
      vi.spyOn(muhammara, 'createWriter').mockReturnValue({
        appendPDFPagesFromPDF: vi.fn().mockImplementation(() => {
          throw error
        }),
        end: vi.fn().mockImplementation(() => {
          throw cleanupError
        }),
      } as unknown as ReturnType<typeof muhammara.createWriter>)

      await expect(getProcessPDF()('/tmp/input.pdf', '/tmp/output.pdf', 'wrong')).rejects.toThrow('Wrong password')
      expect(loggerSpy).toHaveBeenCalledWith(
        { error: cleanupError },
        'Failed to close PDF writer during cleanup.',
      )
    })
  })
})
