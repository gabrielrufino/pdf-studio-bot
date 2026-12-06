import type { Browser as PuppeteerBrowser } from 'puppeteer'
import process from 'node:process'
import puppeteer from 'puppeteer'

export class Browser {
  private browserPromise: Promise<PuppeteerBrowser> | null = null

  private getBrowserConfig() {
    const baseConfig = {
      args: [
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--no-sandbox',
        '--disable-setuid-sandbox',
      ],
      headless: true,
      timeout: 30000,
    }

    if (process.env.NODE_ENV === 'production') {
      return {
        ...baseConfig,
        executablePath: '/usr/bin/chromium-browser',
      }
    }

    return baseConfig
  }

  async getInstance(): Promise<PuppeteerBrowser> {
    if (!this.browserPromise) {
      this.browserPromise = puppeteer.launch(this.getBrowserConfig())
    }
    return this.browserPromise
  }

  async close(): Promise<void> {
    if (this.browserPromise) {
      const browser = await this.browserPromise
      await browser.close()
      this.browserPromise = null
    }
  }
}

export const browser = new Browser()
