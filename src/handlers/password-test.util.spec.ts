import fs from 'node:fs/promises'
import { Recipe } from 'muhammara'
import { describe, expect, it, vi } from 'vitest'
import {
  createEncryptedTestPdf,
  createMockContext,
  createMockUserRepository,
  createTestPdf,
} from './password-test.util'

describe(createMockContext.name, () => {
  it('should create context with default text', () => {
    const ctx = createMockContext()
    expect(ctx.message?.text).toBe('password123')
    expect(ctx.from?.id).toBe(123)
    expect(ctx.chat?.id).toBe(100)
    expect(ctx.session.command).toBeNull()
    expect(ctx.session.params).toEqual({ path: null })
  })

  it('should create context with custom text', () => {
    const ctx = createMockContext('custom-password')
    expect(ctx.message?.text).toBe('custom-password')
  })
})

describe(createMockUserRepository.name, () => {
  it('should create repository with mock methods', async () => {
    const repo = createMockUserRepository()
    await expect(repo.incrementUsage(1, 1)).resolves.toEqual({})
    await expect(repo.decrementUsage(1)).resolves.toEqual({})
  })
})

describe(createTestPdf.name, () => {
  it('should create a test PDF file', async () => {
    const { tempDir, filePath } = await createTestPdf('spec-test')
    try {
      const stat = await fs.stat(filePath)
      expect(stat.isFile()).toBe(true)
      expect(stat.size).toBeGreaterThan(0)
    }
    finally {
      await fs.rm(tempDir, { recursive: true, force: true })
    }
  })
})

describe(createEncryptedTestPdf.name, () => {
  it('should create encrypted PDF with default password', async () => {
    const { tempDir, filePath } = await createEncryptedTestPdf('spec-default-pwd')
    try {
      const stat = await fs.stat(filePath)
      expect(stat.isFile()).toBe(true)
      expect(stat.size).toBeGreaterThan(0)

      // Verify the PDF is actually encrypted by checking for /Encrypt entry
      const content = await fs.readFile(filePath, 'utf8')
      expect(content).toContain('/Encrypt')
    }
    finally {
      await fs.rm(tempDir, { recursive: true, force: true })
    }
  })

  it('should create encrypted PDF with custom password', async () => {
    const customPassword = 'my-secret-123'
    const { tempDir, filePath } = await createEncryptedTestPdf('spec-custom-pwd', customPassword)
    try {
      const stat = await fs.stat(filePath)
      expect(stat.isFile()).toBe(true)
      expect(stat.size).toBeGreaterThan(0)

      // Verify the PDF is encrypted by checking for /Encrypt entry
      const content = await fs.readFile(filePath, 'utf8')
      expect(content).toContain('/Encrypt')
    }
    finally {
      await fs.rm(tempDir, { recursive: true, force: true })
    }
  })

  it('should reject when encryption encounters an error', async () => {
    const error = new Error('Test encryption error')
    const endPdfSpy = vi.spyOn(Recipe.prototype, 'endPDF').mockImplementation((((callback?: (err?: Error) => void) => {
      callback?.(error)
      return undefined
    }) as unknown as typeof Recipe.prototype.endPDF))

    try {
      await expect(createEncryptedTestPdf('spec-error')).rejects.toThrow('Test encryption error')
    }
    finally {
      endPdfSpy.mockRestore()
    }
  })
})
