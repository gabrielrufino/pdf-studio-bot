import type { NextFunction } from 'grammy'
import type { CustomContext } from '../types/custom-context.type'
import { userRepository } from '../repositories'

export async function adminMiddleware(ctx: CustomContext, next: NextFunction) {
  const userId = ctx.from?.id
  if (!userId) {
    await ctx.reply(ctx.t('admin_access_denied'))
    return
  }

  if (!ctx.user) {
    ctx.user = await userRepository.findByTelegramId(userId)
  }

  if (!ctx.user?.is_admin) {
    await ctx.reply(ctx.t('admin_access_denied'))
    return
  }

  return next()
}
