import type { CustomContext } from '../types/custom-context.type'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '../config/logger'
import { EventEnum } from '../enums/event.enum'
import { eventRepository } from '../repositories'
import { eventRecorderMiddleware } from './event-recorder.middleware'

interface TestContext {
  from?: { id: number }
  message?: {
    text?: string
    document?: {
      mime_type?: string
    }
  }
  callbackQuery?: {
    data?: string
  }
}

function createContext(overrides: TestContext): CustomContext {
  return overrides as unknown as CustomContext
}

vi.mock('../config/logger', () => ({
  logger: {
    error: vi.fn(),
  },
}))

vi.mock('../repositories', () => ({
  eventRepository: {
    create: vi.fn(),
    insertMany: vi.fn().mockResolvedValue([]),
  },
}))

describe(eventRecorderMiddleware.name, () => {
  const next = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
  })

  async function expectNoEventRecorded(overrides: TestContext) {
    await eventRecorderMiddleware(createContext(overrides), next)
    expect(next).toHaveBeenCalled()
    expect(eventRepository.insertMany).not.toHaveBeenCalled()
  }

  async function expectRecordedEvents(overrides: TestContext, expectedEvents: unknown[]) {
    await eventRecorderMiddleware(createContext(overrides), next)
    expect(next).toHaveBeenCalled()
    expect(eventRepository.insertMany).toHaveBeenCalledWith(expectedEvents)
  }

  it('should call next if ctx.from is missing', async () => {
    await expectNoEventRecorded({})
  })

  it('should skip event recording when ctx.from is missing even for commands', async () => {
    await expectNoEventRecorded({
      message: { text: '/start' },
    })
  })

  it('should only map commands and buttons that have a matching event', async () => {
    const setSpy = vi.spyOn(Map.prototype, 'set')
    try {
      vi.resetModules()
      await import('./event-recorder.middleware')
      expect(setSpy.mock.calls.some(([, event]) => event === undefined)).toBe(false)
    }
    finally {
      setSpy.mockRestore()
    }
  })

  it('should record specific CommandStart if message text starts with /start', async () => {
    await expectRecordedEvents(
      {
        from: { id: 123 },
        message: { text: '/start' },
      },
      [
        expect.objectContaining({
          event: EventEnum.CommandStart,
          telegram_user: { id: 123 },
        }),
      ],
    )
  })

  it('should record specific ButtonPro if callbackQuery data is pro', async () => {
    await expectRecordedEvents(
      {
        from: { id: 123 },
        callbackQuery: { data: 'pro' },
      },
      [
        expect.objectContaining({
          event: EventEnum.ButtonPro,
          telegram_user: { id: 123 },
        }),
      ],
    )
  })

  it('should record FileReceived if document is present', async () => {
    await expectRecordedEvents(
      {
        from: { id: 123 },
        message: {
          document: { mime_type: 'application/pdf' },
        },
      },
      [
        expect.objectContaining({
          event: EventEnum.FileReceived,
          telegram_user: { id: 123 },
          metadata: { mime_type: 'application/pdf' },
        }),
      ],
    )
  })

  it('should not record anything for unknown command', async () => {
    await expectNoEventRecorded({
      from: { id: 123 },
      message: { text: '/unknown' },
    })
  })

  it('should not record anything if no relevant update', async () => {
    await expectNoEventRecorded({
      from: { id: 123 },
      message: { text: 'hello' },
    })
  })

  it('should not treat non-command text as a command', async () => {
    await expectNoEventRecorded({
      from: { id: 123 },
      message: { text: 'xstart' },
    })
  })

  it('should not record anything for unknown callback query data', async () => {
    await expectNoEventRecorded({
      from: { id: 123 },
      callbackQuery: { data: 'unknown-action' },
    })
  })

  it('should log error if insertMany fails', async () => {
    const error = new Error('Database error')
    vi.mocked(eventRepository.insertMany).mockRejectedValueOnce(error)

    const ctx = createContext({
      from: { id: 123 },
      message: { text: '/start' },
    })

    await eventRecorderMiddleware(ctx, next)

    // Wait for the next tick to allow the catch block to execute
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(next).toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledWith({ error }, 'Failed to record events')
  })
})
