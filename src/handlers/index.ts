import type { BaseHandler } from './base.handler'
import { bot } from '../config/bot'
import { browser } from '../config/browser'
import { configurationRepository, feedbackRepository, paymentRepository, userRepository } from '../repositories'
import { BroadcastHandler } from './admin/broadcast.handler'
import { StatsHandler } from './admin/stats.handler'
import { CompressHandler } from './compress.handler'
import { DownloadHandler } from './download.handler'
import { ExtractTextHandler } from './extract-text.handler'
import { ExtractHandler } from './extract.handler'
import { FeedbackHandler } from './feedback.handler'
import { HelpHandler } from './help.handler'
import { JoinHandler } from './join.handler'
import { LanguageHandler } from './language.handler'
import { PdfToImagesHandler } from './pdf-to-images.handler'
import { ProHandler } from './pro.handler'
import { PutPasswordHandler } from './put-password.handler'
import { RemovePasswordHandler } from './remove-password.handler'
import { RotateHandler } from './rotate.handler'
import { SplitHandler } from './split.handler'
import { StartHandler } from './start.handler'
import { VersionHandler } from './version.handler'

const coreHandlers: Array<BaseHandler> = [
  new CompressHandler(userRepository),
  new DownloadHandler(browser, userRepository),
  new FeedbackHandler(feedbackRepository),
  new JoinHandler(userRepository),
  new LanguageHandler(userRepository),
  new PdfToImagesHandler(userRepository),
  new ProHandler(userRepository, paymentRepository, configurationRepository),
  new PutPasswordHandler(userRepository),
  new RemovePasswordHandler(userRepository),
  new RotateHandler(userRepository),
  new ExtractHandler(userRepository),
  new ExtractTextHandler(userRepository),
  new SplitHandler(userRepository),
  new StartHandler(userRepository),
  new VersionHandler(),
]

export const adminHandlers: Array<BaseHandler> = [
  new BroadcastHandler(userRepository, bot),
  new StatsHandler(userRepository, feedbackRepository),
]

const helpHandler = new HelpHandler(coreHandlers)

export const handlers: Array<BaseHandler> = [
  helpHandler,
  ...coreHandlers,
]
