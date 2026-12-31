import type { FeedbackRepository } from '../../repositories/feedback.repository'
import type { UserRepository } from '../../repositories/user.repository'
import type { CustomContext } from '../../types/custom-context.type'
import { CommandEnum } from '../../enums/command.enum'
import { LanguageEnum } from '../../enums/language.enum'
import { PlanTypeEnum } from '../../enums/plan-type.enum'
import { BaseHandler } from '../base.handler'

export class StatsHandler extends BaseHandler {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly feedbackRepository: FeedbackRepository,
  ) {
    super()
  }

  public readonly command = CommandEnum.Stats
  public readonly description = '📊 Show bot statistics'
  public readonly hasUsageLimits = false
  public readonly events = {}

  public async onCommand(ctx: CustomContext): Promise<void> {
    const [
      total,
      activeToday,
      blocked,
      byPlan,
      byLanguage,
      feedbackCount,
    ] = await Promise.all([
      this.userRepository.countAll(),
      this.userRepository.countActiveToday(),
      this.userRepository.countBlocked(),
      this.userRepository.countByPlanType(),
      this.userRepository.countByLanguage(),
      this.feedbackRepository.count(),
    ])

    const languageFlags: Record<LanguageEnum, string> = {
      [LanguageEnum.English]: '🇺🇸',
      [LanguageEnum.Portuguese]: '🇧🇷',
      [LanguageEnum.Spanish]: '🇪🇸',
    }

    const lines: string[] = [
      ctx.t('stats_header'),
      '',
      `👥 ${ctx.t('stats_users')}`,
      `  • ${ctx.t('stats_total')}: ${total}`,
      `  • ${ctx.t('stats_processed_today')}: ${activeToday}`,
      `  • ${ctx.t('stats_blocked')}: ${blocked}`,
      '',
      `💎 ${ctx.t('stats_plans')}`,
      `  • Free: ${byPlan[PlanTypeEnum.Free]}`,
      `  • Pro: ${byPlan[PlanTypeEnum.Pro]}`,
      '',
      `🌐 ${ctx.t('stats_languages')}`,
    ]

    for (const [lang, count] of Object.entries(byLanguage)) {
      if (count > 0) {
        const flag = languageFlags[lang as LanguageEnum] || '🌐'
        lines.push(`  • ${flag} ${lang}: ${count}`)
      }
    }

    lines.push('')
    lines.push(`💬 ${ctx.t('stats_feedbacks')}: ${feedbackCount}`)

    await ctx.reply(lines.join('\n'), { parse_mode: 'HTML' })
  }
}
