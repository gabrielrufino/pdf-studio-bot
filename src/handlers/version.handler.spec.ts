import type { CustomContext } from '../types/custom-context.type'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { version } from '../../package.json'
import { CommandEnum } from '../enums/command.enum'
import { VersionHandler } from './version.handler'

describe(VersionHandler.name, () => {
  let handler: VersionHandler
  let ctx: CustomContext

  beforeEach(() => {
    handler = new VersionHandler()
    ctx = {
      t: (key: string) => key,
      reply: vi.fn(),
    } as unknown as CustomContext
  })

  it('should have correct command, description and no usage limits', () => {
    expect(handler.command).toBe(CommandEnum.Version)
    expect(handler.description).toBe('ℹ️ Show the bot version')
    expect(handler.hasUsageLimits).toBe(false)
  })

  describe(VersionHandler.prototype.onCommand.name, () => {
    it('should reply with package version', async () => {
      ctx.t = (key: string) => (key === 'version_info'
        ? 'Version {version}'
        : key)

      await handler.onCommand(ctx)

      expect(ctx.reply).toHaveBeenCalledWith(`Version ${version}`, { parse_mode: 'HTML' })
    })
  })
})
