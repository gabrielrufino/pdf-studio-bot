import type { CustomContext } from '../types/custom-context.type'
import fs from 'node:fs/promises'
import { InputFile } from 'grammy'
import { Recipe } from 'muhammara'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandEnum } from '../enums/command.enum'
import { createMockContext, createMockUserRepository, createTestPdf, testPasswordBaseHandlerBehavior } from './password-test.util'
import { PutPasswordHandler } from './put-password.handler'

describe(PutPasswordHandler.name, () => {
  let handler: PutPasswordHandler
  let ctx: CustomContext
  const mockUserRepository = createMockUserRepository()

  beforeEach(() => {
    vi.clearAllMocks()
    handler = new PutPasswordHandler(mockUserRepository)
    ctx = createMockContext()
  })

  testPasswordBaseHandlerBehavior(() => handler, () => ctx, CommandEnum.PutPassword, 'putpassword')

  describe('events', () => {
    it('should have the correct description', () => {
      expect(handler.description).toBe('🔐 Protect a PDF with a password')
    })

    it('should protect PDF on msg:text', async () => {
      const { tempDir, filePath } = await createTestPdf('putpwd')
      const encryptSpy = vi.spyOn(Recipe.prototype, 'encrypt')
      try {
        ctx.session.params = { path: filePath }
        ctx.message!.text = 'secret-password'
        await handler.events['msg:text'](ctx)
        expect(encryptSpy).toHaveBeenCalledWith({ userPassword: 'secret-password' })
        expect(ctx.reply).toHaveBeenCalledWith('putpassword_processing')
        expect(ctx.replyWithDocument).toHaveBeenCalledWith(expect.any(InputFile), { caption: 'putpassword_success' })
      }
      finally {
        encryptSpy.mockRestore()
        await fs.rm(tempDir, { recursive: true, force: true })
      }
    })

    it('should reject when the PDF writer reports an error', async () => {
      const error = new Error('Encryption failed')
      const endPdfSpy = vi.spyOn(Recipe.prototype, 'endPDF').mockImplementation((((callback?: (err?: Error) => void) => {
        callback?.(error)
        return undefined
      }) as unknown as typeof Recipe.prototype.endPDF))
      const processPDF = (handler as unknown as {
        processPDF: (input: string, output: string, password?: string) => Promise<void>
      }).processPDF.bind(handler)
      const { tempDir, filePath } = await createTestPdf('putpwd-error')

      try {
        await expect(processPDF(filePath, `${tempDir}/output.pdf`, 'secret')).rejects.toThrow('Encryption failed')
      }
      finally {
        endPdfSpy.mockRestore()
        await fs.rm(tempDir, { recursive: true, force: true })
      }
    })
  })
})
