import type { CommandEnum } from '../enums/command.enum'
import type { UserRepository } from '../repositories/user.repository'
import type { CustomContext } from '../types/custom-context.type'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { vi } from 'vitest'
import { PlanTypeEnum } from '../enums/plan-type.enum'

export function createMockUserRepository(overrides: Partial<UserRepository> = {}): UserRepository {
  return {
    findByTelegramId: vi.fn().mockResolvedValue({ plan_type: PlanTypeEnum.Free }),
    incrementUsage: vi.fn().mockResolvedValue({}),
    decrementUsage: vi.fn().mockResolvedValue({}),
    ...overrides,
  } as unknown as UserRepository
}

export interface MockContextOverrides {
  userId?: number
  planType?: PlanTypeEnum
  command?: CommandEnum | null
  params?: Record<string, unknown> | null
  mimeType?: string
  fileSize?: number
  fileName?: string
  downloadPath?: string | null
  sessionCommand?: CommandEnum | null
  t?: (key: string) => string
  text?: string
  user?: unknown
  [key: string]: unknown
}

export interface MockUserOverrides {
  id?: number
  plan_type?: PlanTypeEnum
  daily_usage_count?: number
  is_blocked?: boolean
  last_usage_date?: Date
  [key: string]: unknown
}

export function createMockUser(overrides: MockUserOverrides = {}) {
  return {
    id: overrides.id ?? 123,
    plan_type: overrides.plan_type ?? PlanTypeEnum.Free,
    daily_usage_count: overrides.daily_usage_count ?? 0,
    is_blocked: overrides.is_blocked ?? false,
    last_usage_date: overrides.last_usage_date ?? new Date(),
  }
}

export function createMockContext(overrides: MockContextOverrides = {}): CustomContext {
  const userId = overrides.userId ?? 123
  const planType = overrides.planType ?? PlanTypeEnum.Free
  const downloadPath = overrides.downloadPath ?? '/tmp/fake.pdf'

  return {
    t: overrides.t ?? ((key: string) => key),
    from: { id: userId },
    user: overrides.user ?? { plan_type: planType },
    session: {
      command: overrides.sessionCommand ?? overrides.command ?? null,
      params: overrides.params !== undefined
        ? overrides.params
        : {},
    },
    message: {
      document: {
        mime_type: overrides.mimeType ?? 'application/pdf',
        file_size: overrides.fileSize,
        file_name: overrides.fileName,
      },
      text: overrides.text,
    },
    getFile: vi.fn().mockResolvedValue({
      download: vi.fn().mockResolvedValue(downloadPath),
    }),
    reply: vi.fn(),
    replyWithDocument: vi.fn(),
    replyWithPhoto: vi.fn(),
    ...overrides,
  } as unknown as CustomContext
}

export async function withTempPdfFile(callback: (tempDir: string, targetPath: string) => Promise<void>): Promise<void> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pdf-studio-bot-test-'))
  const targetPath = path.join(tempDir, 'test.pdf')

  try {
    await fs.copyFile(`${process.cwd()}/assets/lorem-ipsum.pdf`, targetPath)
    await callback(tempDir, targetPath)
  }
  finally {
    await fs.rm(tempDir, { recursive: true, force: true })
  }
}
