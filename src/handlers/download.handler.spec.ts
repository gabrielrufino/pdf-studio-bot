import type fs from 'node:fs/promises'
import type { HTTPRequest } from 'puppeteer'
import type { Browser } from '../config/browser'
import type { UserRepository } from '../repositories/user.repository'
import type { CustomContext } from '../types/custom-context.type'
import { Buffer } from 'node:buffer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandEnum } from '../enums/command.enum'
import { SessionValidationError } from '../errors/session-validation.error'
import { DownloadHandler } from './download.handler'

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof fs>()
  const mocked = {
    ...actual,
    mkdtemp: vi.fn().mockResolvedValue('/tmp/pdf-studio-bot-download-test-'),
    chmod: vi.fn().mockResolvedValue(undefined),
    writeFile: vi.fn().mockResolvedValue(undefined),
    rm: vi.fn().mockResolvedValue(undefined),
  }
  return {
    ...mocked,
    default: mocked,
  }
})

vi.mock('node:dns/promises', () => {
  const ip = ['1', '1', '1', '1'].join('.')
  return {
    lookup: vi.fn().mockResolvedValue([
      { address: ip, family: 4 },
    ]),
    default: {
      lookup: vi.fn().mockResolvedValue([
        { address: ip, family: 4 },
      ]),
    },
  }
})

describe(DownloadHandler.name, () => {
  let handler: DownloadHandler
  let ctx: CustomContext
  let mockBrowser: Browser
  let mockUserRepository: UserRepository

  beforeEach(async () => {
    vi.clearAllMocks()

    // Ensure the DNS mock always returns a public IP by default, regardless of previous test modifications.
    const dns = await import('node:dns/promises')
    ;(vi.mocked(dns.default.lookup) as ReturnType<typeof vi.fn>).mockResolvedValue([
      { address: '1.1.1.1', family: 4 },
    ])

    mockBrowser = {
      getInstance: vi.fn().mockResolvedValue({
        newPage: vi.fn().mockResolvedValue({
          setRequestInterception: vi.fn().mockResolvedValue(undefined),
          on: vi.fn(),
          goto: vi.fn().mockResolvedValue({}),
          pdf: vi.fn().mockResolvedValue(Buffer.from('test pdf content')),
          title: vi.fn().mockResolvedValue('test title'),
          close: vi.fn().mockResolvedValue({}),
        }),
        close: vi.fn().mockResolvedValue({}),
      }),
    } as unknown as Browser

    mockUserRepository = {
      incrementUsage: vi.fn().mockResolvedValue({}),
      decrementUsage: vi.fn().mockResolvedValue({}),
    } as unknown as UserRepository

    handler = new DownloadHandler(mockBrowser, mockUserRepository)
    ctx = {
      t: (key: string) => key,
      from: { id: 123 },
      session: {
        command: null,
        params: { url: null },
      },
      message: {
        text: 'https://example.com',
      },
      reply: vi.fn(),
      replyWithDocument: vi.fn(),
    } as unknown as CustomContext
  })

  const setUrl = (url: string) => {
    if (ctx.message) {
      ctx.message.text = url
    }
  }

  const createDirectPdfResponse = (): Response => ({
    ok: true,
    status: 200,
    statusText: 'OK',
    headers: new Headers(),
    redirected: false,
    type: 'basic' as Response['type'],
    url: '',
    bodyUsed: false,
    arrayBuffer: () => Promise.resolve(Buffer.from('pdf bytes').buffer),
    blob: () => Promise.resolve(new Blob()),
    formData: () => Promise.resolve(new FormData()),
    json: () => Promise.resolve({}),
    text: () => Promise.resolve(Buffer.from('pdf bytes').toString()),
    bytes: () => Promise.resolve(Buffer.from('pdf bytes')),
    clone: () => createDirectPdfResponse(),
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(Buffer.from('pdf bytes'))
        controller.close()
      },
    }),
  })

  const mockFetch = (response: Parameters<ReturnType<typeof vi.fn>['mockResolvedValue']>[0]) => {
    const fetchMock = vi.fn().mockResolvedValue(response)
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  const runEvent = () => handler.events['msg:text'](ctx)

  afterEach(async () => {
    vi.unstubAllGlobals()

    // Reset DNS mock state left over from tests that override it.
    const dns = await import('node:dns/promises')
    ;(vi.mocked(dns.default.lookup) as ReturnType<typeof vi.fn>).mockResolvedValue([
      { address: '1.1.1.1', family: 4 },
    ])
  })

  it('should have correct command and description', () => {
    expect(handler.command).toBe(CommandEnum.Download)
    expect(handler.description).toBe('🌐 Download a PDF from a URL')
    expect(handler.hasUsageLimits).toBe(true)
  })

  describe(DownloadHandler.prototype.onCommand.name, () => {
    it('should set session command and ask for URL', async () => {
      await handler.onCommand(ctx)

      expect(ctx.reply).toHaveBeenCalledWith('download_send_url')
      expect(ctx.session.command).toBe(CommandEnum.Download)
      expect(ctx.session.params).toEqual({ url: null })
    })
  })

  describe('events', () => {
    describe('msg:text', () => {
      describe('direct PDF download', () => {
        it.each([
          ['direct PDF', 'https://example.com/document.pdf', 'document.pdf'],
          ['uppercase PDF', 'https://example.com/document.PDF', 'document.PDF'],
          ['PDF with query params', 'https://example.com/report.pdf?v=1&token=abc', 'report.pdf'],
        ])('should download %s', async (_, url, expectedFilename) => {
          setUrl(url)
          const fetchMock = mockFetch(createDirectPdfResponse())

          await runEvent()

          expect(fetchMock).toHaveBeenCalledWith(url, expect.objectContaining({ redirect: 'manual' }))
          expect(mockBrowser.getInstance).not.toHaveBeenCalled()
          expect(ctx.replyWithDocument).toHaveBeenCalledWith(
            expect.objectContaining({ filename: expectedFilename }),
          )
          expect(mockUserRepository.incrementUsage).toHaveBeenCalledWith(123, 3)
        })
      })

      it('should sanitize special characters from direct PDF filenames', async () => {
        setUrl('https://example.com/report(1).pdf')
        mockFetch(createDirectPdfResponse())
        const fs = await import('node:fs/promises')

        await runEvent()

        expect(vi.mocked(fs.default.mkdtemp)).toHaveBeenCalledWith('/tmp/pdffromlink-')
        expect(vi.mocked(fs.default.chmod)).toHaveBeenCalledWith('/tmp/pdf-studio-bot-download-test-', 0o700)
        expect(vi.mocked(fs.default.writeFile)).toHaveBeenCalledWith(
          '/tmp/pdf-studio-bot-download-test-/file.pdf',
          expect.any(Buffer),
        )
        expect(ctx.replyWithDocument).toHaveBeenCalledWith(
          expect.objectContaining({ filename: 'report1.pdf' }),
        )
      })

      it('should allow downloads at the maximum file size', async () => {
        setUrl('https://example.com/limit.pdf')
        const maxSize = String(50 * 1024 * 1024)
        mockFetch({
          ...createDirectPdfResponse(),
          headers: new Headers({ 'content-length': maxSize }),
        } as Response)

        await runEvent()

        expect(ctx.replyWithDocument).toHaveBeenCalled()
        expect(ctx.reply).not.toHaveBeenCalledWith('download_error')
      })

      it('should reject non-ok responses even when they have a body', async () => {
        setUrl('https://example.com/missing.pdf')
        mockFetch({
          ...createDirectPdfResponse(),
          ok: false,
          status: 404,
          statusText: 'Not Found',
        } as Response)

        await runEvent()

        expect(ctx.reply).toHaveBeenCalledWith('download_error')
        expect(ctx.replyWithDocument).not.toHaveBeenCalled()
      })

      describe('redirect handling', () => {
        it('should follow a single HTTP redirect for PDF download', async () => {
          setUrl('https://example.com/redirect.pdf')
          const firstResponse = {
            ok: true,
            status: 302,
            headers: new Map<string, string>([
              ['location', 'https://cdn.example.com/final.pdf'],
            ]),
          }
          const secondResponse = {
            ok: true,
            arrayBuffer: vi.fn().mockResolvedValue(Buffer.from('pdf bytes')),
            headers: new Map(),
            status: 200,
          }
          const fetchMock = vi.fn().mockResolvedValueOnce(firstResponse).mockResolvedValueOnce(secondResponse)
          vi.stubGlobal('fetch', fetchMock)

          await runEvent()

          expect(fetchMock).toHaveBeenCalledTimes(2)
          expect(fetchMock).toHaveBeenLastCalledWith('https://cdn.example.com/final.pdf', expect.objectContaining({ redirect: 'manual' }))
          expect(mockBrowser.getInstance).not.toHaveBeenCalled()
          expect(ctx.replyWithDocument).toHaveBeenCalled()
          expect(mockUserRepository.incrementUsage).toHaveBeenCalledTimes(1)
        })

        it('should reply with error when too many redirects occur', async () => {
          setUrl('https://example.com/chase.pdf')
          const redirectUrl = 'https://example.com/loop.pdf'
          const redirectResponse = {
            ok: true,
            status: 302,
            headers: new Map<string, string>([
              ['location', redirectUrl],
            ]),
          }
          const fetchMock = vi.fn().mockResolvedValue(redirectResponse)
          vi.stubGlobal('fetch', fetchMock)
          // @ts-expect-error logger is protected
          vi.spyOn(handler.logger, 'error')

          await runEvent()

          expect(fetchMock).toHaveBeenCalledTimes(5)
          // @ts-expect-error logger is protected
          expect(handler.logger.error).toHaveBeenCalledWith(new Error('Too many redirects'))
          expect(ctx.reply).toHaveBeenCalledWith('download_error')
          expect(mockBrowser.getInstance).not.toHaveBeenCalled()
        })

        it('should reject downloads with non-HTTP(S) redirect targets', async () => {
          setUrl('https://example.com/redirect.pdf')
          const fetchMock = mockFetch({
            ok: true,
            status: 302,
            headers: new Map<string, string>([
              ['location', 'ftp://evil.com/file.pdf'],
            ]),
          })

          await runEvent()

          expect(fetchMock).toHaveBeenCalledTimes(1)
          expect(ctx.reply).toHaveBeenCalledWith('download_error')
          expect(mockBrowser.getInstance).not.toHaveBeenCalled()
        })

        it('should reject downloads exceeding max file size', async () => {
          setUrl('https://example.com/huge.pdf')
          mockFetch({
            ok: true,
            headers: new Map<string, string>([
              ['content-length', '60000000'],
            ]),
            status: 200,
          })

          await runEvent()

          expect(ctx.reply).toHaveBeenCalledWith('download_error')
          expect(mockBrowser.getInstance).not.toHaveBeenCalled()
        })

        it('should reply with error when direct PDF download fails', async () => {
          setUrl('https://example.com/missing.pdf')
          mockFetch({
            ok: false,
            statusText: 'Not Found',
            headers: new Map(),
            status: 404,
          })

          await runEvent()

          expect(ctx.reply).toHaveBeenCalledWith('download_error')
          expect(mockBrowser.getInstance).not.toHaveBeenCalled()
        })
      })

      describe('ssrf protection for direct PDF downloads', () => {
        it('should reject .pdf URLs with private IP host', async () => {
          setUrl('https://127.0.0.1/file.pdf')
          // Set up a fetch mock; validateUrl will reject the direct IP before fetch is called.
          mockFetch(createDirectPdfResponse())

          await runEvent()

          // validateUrl rejects direct private IPs before fetch is called.
          expect(ctx.reply).toHaveBeenCalledWith('download_error')
          expect(mockBrowser.getInstance).not.toHaveBeenCalled()
        })

        it('should reject .pdf URL that resolves to private IP', async () => {
          setUrl('https://private-host.com/file.pdf')
          const dns = await import('node:dns/promises')
          ;(vi.mocked(dns.default.lookup) as ReturnType<typeof vi.fn>).mockResolvedValue([
            { address: '10.0.0.1', family: 4 },
          ])
          mockFetch(createDirectPdfResponse())

          await runEvent()

          expect(ctx.reply).toHaveBeenCalledWith('download_error')
          expect(mockBrowser.getInstance).not.toHaveBeenCalled()
        })

        it('should reject public .pdf URL that redirects to private target', async () => {
          setUrl('https://example.com/redirect.pdf')
          const redirectResponse = {
            ok: true,
            status: 302,
            headers: new Map<string, string>([
              ['location', 'http://127.0.0.1/malicious.pdf'],
            ]),
          }
          const fetchMock = vi.fn().mockResolvedValue(redirectResponse)
          vi.stubGlobal('fetch', fetchMock)

          await runEvent()

          expect(fetchMock).toHaveBeenCalledTimes(1)
          expect(ctx.reply).toHaveBeenCalledWith('download_error')
          expect(mockBrowser.getInstance).not.toHaveBeenCalled()
        })

        it('should reject .pdf URL that redirects through multiple hops to a private IP', async () => {
          setUrl('https://example.com/final.pdf')
          const firstRedirect = {
            ok: true,
            status: 302,
            headers: new Map<string, string>([
              ['location', 'https://cdn.example.com/step.pdf'],
            ]),
          }
          const secondRedirect = {
            ok: true,
            status: 302,
            headers: new Map<string, string>([
              ['location', 'http://192.168.0.1/internal.pdf'],
            ]),
          }
          const fetchMock = vi.fn().mockResolvedValueOnce(firstRedirect).mockResolvedValueOnce(secondRedirect)
          vi.stubGlobal('fetch', fetchMock)

          await runEvent()

          expect(fetchMock).toHaveBeenCalledTimes(2)
          expect(ctx.reply).toHaveBeenCalledWith('download_error')
          expect(mockBrowser.getInstance).not.toHaveBeenCalled()
        })

        it('should reject .pdf URL whose redirect host resolves to a private IP', async () => {
          setUrl('https://public-host.com/download.pdf')
          const redirectResponse = {
            ok: true,
            status: 302,
            headers: new Map<string, string>([
              ['location', 'https://resolved-private.com/file.pdf'],
            ]),
          }
          const fetchMock = vi.fn().mockResolvedValue(redirectResponse)
          vi.stubGlobal('fetch', fetchMock)

          // Override DNS to resolve resolved-private.com to a private IP while keeping public-host.com public.
          const dnsModule = await import('node:dns/promises')
          ;(vi.mocked(dnsModule.default.lookup) as ReturnType<typeof vi.fn>).mockImplementation(async (hostname: string) => {
            if (hostname === 'resolved-private.com') {
              return [
                { address: '10.10.10.10', family: 4 },
              ]
            }
            return [
              { address: '1.1.1.1', family: 4 },
            ]
          })

          await runEvent()

          expect(fetchMock).toHaveBeenCalledTimes(1)
          expect(ctx.reply).toHaveBeenCalledWith('download_error')
          expect(mockBrowser.getInstance).not.toHaveBeenCalled()
        })
      })

      describe('validation errors', () => {
        it('should reply with error if session is invalid', async () => {
          ctx.session.params = null

          await runEvent()

          expect(ctx.reply).toHaveBeenCalledWith('download_error')
        })

        it.each([
          ['invalid protocol', 'file:///etc/passwd'],
          ['malformed URL', 'http://'],
        ])('should reply with error for %s', async (_, url) => {
          setUrl(url)

          await runEvent()

          expect(ctx.reply).toHaveBeenCalledWith('download_error')
        })
      })

      describe('browser-based download', () => {
        it('should work with http protocol', async () => {
          setUrl('http://example.com')
          const mockPage = await (await mockBrowser.getInstance()).newPage()
          await runEvent()

          expect(ctx.replyWithDocument).toHaveBeenCalled()
          expect(mockPage.setRequestInterception).toHaveBeenCalledWith(true)
          expect(mockPage.goto).toHaveBeenCalledWith('http://example.com', { waitUntil: 'networkidle0' })
          expect(mockPage.pdf).toHaveBeenCalledWith({
            path: '/tmp/pdf-studio-bot-download-test-/file.pdf',
            format: 'A4',
            margin: {
              top: '1cm',
              right: '1cm',
              bottom: '1cm',
              left: '1cm',
            },
            printBackground: true,
          })
        })

        it('should sanitize the page title for the document filename', async () => {
          const mockPage = await (await mockBrowser.getInstance()).newPage()
          vi.spyOn(mockPage, 'title').mockResolvedValue('  My: PDF |?  ')
          await runEvent()
          expect(ctx.replyWithDocument).toHaveBeenCalledWith(
            expect.objectContaining({ filename: 'My PDF.pdf' }),
          )
        })

        it('should handle errors during conversion', async () => {
          const error = new Error('Navigation failed')
          const mockPage = await (await mockBrowser.getInstance()).newPage()
          vi.spyOn(mockPage, 'goto').mockRejectedValue(error)
          // @ts-expect-error logger is protected
          vi.spyOn(handler.logger, 'error')

          await runEvent()

          // @ts-expect-error logger is protected
          expect(handler.logger.error).toHaveBeenCalledWith(error)
          expect(ctx.reply).toHaveBeenCalledWith('download_error')
          expect(mockPage.close).toHaveBeenCalled()
          expect(mockUserRepository.decrementUsage).toHaveBeenCalledWith(123)
        })

        it('should abort the fetch when the timeout elapses', async () => {
          const timeoutSpy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(
            ((callback: () => void) => {
              callback()
              return 1
            }) as unknown as typeof setTimeout,
          )
          const clearSpy = vi.spyOn(globalThis, 'clearTimeout').mockImplementation(() => {})
          try {
            setUrl('https://example.com/document.pdf')
            const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
              if (init?.signal?.aborted) {
                return Promise.reject(new Error('Aborted'))
              }
              return Promise.resolve(createDirectPdfResponse())
            })
            vi.stubGlobal('fetch', fetchMock)

            await runEvent()

            expect(ctx.reply).toHaveBeenCalledWith('download_error')
            expect(ctx.replyWithDocument).not.toHaveBeenCalled()
          }
          finally {
            timeoutSpy.mockRestore()
            clearSpy.mockRestore()
          }
        })

        it('should clear the fetch timeout after receiving a response', async () => {
          const timeoutSpy = vi.spyOn(globalThis, 'setTimeout').mockReturnValue(4242 as unknown as ReturnType<typeof setTimeout>)
          const clearSpy = vi.spyOn(globalThis, 'clearTimeout').mockImplementation(() => {})
          try {
            setUrl('https://example.com/document.pdf')
            mockFetch(createDirectPdfResponse())

            await runEvent()

            expect(clearSpy).toHaveBeenCalledWith(4242)
            expect(ctx.replyWithDocument).toHaveBeenCalled()
          }
          finally {
            timeoutSpy.mockRestore()
            clearSpy.mockRestore()
          }
        })

        it('should handle page.close error', async () => {
          const mockPage = await (await mockBrowser.getInstance()).newPage()
          vi.spyOn(mockPage, 'close').mockRejectedValue(new Error('Close failed'))
          // @ts-expect-error logger is protected
          vi.spyOn(handler.logger, 'error')
          await runEvent()
          // @ts-expect-error logger is protected
          expect(handler.logger.error).toHaveBeenCalledWith(
            expect.objectContaining({
              error: expect.any(Error),
            }),
            'Failed to close page.',
          )
        })

        it('should fallback to document if title is fully sanitized away', async () => {
          const mockPage = await (await mockBrowser.getInstance()).newPage()
          vi.spyOn(mockPage, 'title').mockResolvedValue('*?()')
          await runEvent()
          expect(ctx.replyWithDocument).toHaveBeenCalledWith(
            expect.objectContaining({ filename: 'document.pdf' }),
          )
        })

        it('should fail on generic dns resolution errors', async () => {
          setUrl('http://unknown-host.com')
          const dns = await import('node:dns/promises')
          ;(vi.mocked(dns.default.lookup) as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('ENOTFOUND'))
          await runEvent()
          expect(ctx.reply).toHaveBeenCalledWith('download_error')
          expect(ctx.replyWithDocument).not.toHaveBeenCalled()
        })

        describe('ssrf protection', () => {
          it.each([
            ['private IP hostname', '127.0.0.1'],
            ['IPv6 private IP hostname', '[fc00::1]'],
            ['localhost IPv6 hostname', '[::1]'],
            ['IPv4 mapped IPv6 private addresses', '[::ffff:127.0.0.1]'],
            ['malformed IPv6 brackets gracefully (starting but not ending)', '[127.0.0.1'],
          ])('should block %s', async (_, host) => {
            setUrl(`http://${host}`)

            await runEvent()

            expect(ctx.reply).toHaveBeenCalledWith('download_error')
          })

          it.each([
            ['private IP', '10.0.0.1', 4],
            ['IPv6 private IP', 'fd00::1', 6],
          ])('should block URL that resolves to %s', async (_, ip, family) => {
            setUrl('http://private-host.com')
            const dns = await import('node:dns/promises')
            ;(vi.mocked(dns.default.lookup) as ReturnType<typeof vi.fn>).mockResolvedValue([
              { address: ip, family },
            ])

            await runEvent()

            expect(ctx.reply).toHaveBeenCalledWith('download_error')
          })

          it.each([
            ['Private IP rejection', '127.0.0.1'],
            ['linkLocal addresses', '169.254.1.1'],
            ['unspecified addresses', '0.0.0.0'],
          ])('should log error for %s', async (_, ip) => {
            setUrl(`http://${ip}`)
            // @ts-expect-error logger is protected
            vi.spyOn(handler.logger, 'error')
            await runEvent()
            // @ts-expect-error logger is protected
            expect(handler.logger.error).toHaveBeenCalledWith(new Error('Private IP addresses are not allowed'))
          })

          it('should block private/local IPs and allow public IPs during request interception', async () => {
            let requestHandler: ((req: HTTPRequest) => void | Promise<void>) | undefined
            const mockPage = await (await mockBrowser.getInstance()).newPage()
            vi.spyOn(mockPage, 'on').mockImplementation((event, callback) => {
              if (event === 'request') {
                requestHandler = callback as (req: HTTPRequest) => void | Promise<void>
              }
              return mockPage
            })

            await runEvent()

            expect(requestHandler).toBeDefined()
            if (requestHandler) {
              // Case 1: Private IP hostname
              const mockAbort = vi.fn().mockResolvedValue(undefined)
              const mockContinue = vi.fn().mockResolvedValue(undefined)
              const mockRequestPrivate = {
                url: () => 'http://127.0.0.1/logo.png',
                abort: mockAbort,
                continue: mockContinue,
              }
              requestHandler(mockRequestPrivate as unknown as HTTPRequest)
              expect(mockAbort).toHaveBeenCalledWith('aborted')
              expect(mockContinue).not.toHaveBeenCalled()

              // Case 2: Public IP hostname but resolves to private IP
              const mockAbortDns = vi.fn().mockResolvedValue(undefined)
              const mockContinueDns = vi.fn().mockResolvedValue(undefined)
              const mockRequestDns = {
                url: () => 'http://malicious-local.com/logo.png',
                abort: mockAbortDns,
                continue: mockContinueDns,
              }
              const dns = await import('node:dns/promises')
              // Mock dns lookup to return a private IP
              ;(vi.mocked(dns.default.lookup) as ReturnType<typeof vi.fn>).mockResolvedValue([
                { address: '10.0.0.1', family: 4 },
              ])

              requestHandler(mockRequestDns as unknown as HTTPRequest)
              // Wait for microtasks
              await new Promise(resolve => setTimeout(resolve, 10))

              expect(mockAbortDns).toHaveBeenCalledWith('aborted')
              expect(mockContinueDns).not.toHaveBeenCalled()

              // Case 3: Safe public IP
              const mockAbortSafe = vi.fn().mockResolvedValue(undefined)
              const mockContinueSafe = vi.fn().mockResolvedValue(undefined)
              const mockRequestSafe = {
                url: () => 'http://safe-public.com/logo.png',
                abort: mockAbortSafe,
                continue: mockContinueSafe,
              }
              // Mock dns lookup to return a public IP
              ;(vi.mocked(dns.default.lookup) as ReturnType<typeof vi.fn>).mockResolvedValue([
                { address: '8.8.8.8', family: 4 },
              ])

              requestHandler(mockRequestSafe as unknown as HTTPRequest)
              // Wait for microtasks
              await new Promise(resolve => setTimeout(resolve, 10))

              expect(mockAbortSafe).not.toHaveBeenCalled()
              expect(mockContinueSafe).toHaveBeenCalled()

              // Case 4: HTTPS safe public IP
              const mockAbortHttps = vi.fn().mockResolvedValue(undefined)
              const mockContinueHttps = vi.fn().mockResolvedValue(undefined)
              const mockRequestHttps = {
                url: () => 'https://safe-public-https.com/logo.png',
                abort: mockAbortHttps,
                continue: mockContinueHttps,
              }
              requestHandler(mockRequestHttps as unknown as HTTPRequest)
              await new Promise(resolve => setTimeout(resolve, 10))

              expect(mockAbortHttps).not.toHaveBeenCalled()
              expect(mockContinueHttps).toHaveBeenCalled()

              // Case 5: Non-HTTP protocol
              const mockAbortProtocol = vi.fn().mockResolvedValue(undefined)
              const mockContinueProtocol = vi.fn().mockResolvedValue(undefined)
              const mockRequestProtocol = {
                url: () => 'ftp://example.com/file.pdf',
                abort: mockAbortProtocol,
                continue: mockContinueProtocol,
              }
              requestHandler(mockRequestProtocol as unknown as HTTPRequest)
              await new Promise(resolve => setTimeout(resolve, 10))

              expect(mockAbortProtocol).toHaveBeenCalledWith('aborted')
              expect(mockContinueProtocol).not.toHaveBeenCalled()

              // Case 6: Mixed public and private resolved addresses
              const mockAbortMixed = vi.fn().mockResolvedValue(undefined)
              const mockContinueMixed = vi.fn().mockResolvedValue(undefined)
              const mockRequestMixed = {
                url: () => 'https://mixed-addresses.com/logo.png',
                abort: mockAbortMixed,
                continue: mockContinueMixed,
              }
              ;(vi.mocked(dns.default.lookup) as ReturnType<typeof vi.fn>).mockResolvedValue([
                { address: '8.8.8.8', family: 4 },
                { address: '10.0.0.1', family: 4 },
              ])
              requestHandler(mockRequestMixed as unknown as HTTPRequest)
              await new Promise(resolve => setTimeout(resolve, 10))

              expect(mockAbortMixed).toHaveBeenCalledWith('aborted')
              expect(mockContinueMixed).not.toHaveBeenCalled()

              // Case 7: DNS resolution failure
              const mockAbortError = vi.fn().mockResolvedValue(undefined)
              const mockContinueError = vi.fn().mockResolvedValue(undefined)
              const mockRequestError = {
                url: () => 'https://dns-error.com/logo.png',
                abort: mockAbortError,
                continue: mockContinueError,
              }
              ;(vi.mocked(dns.default.lookup) as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('ENOTFOUND'))
              requestHandler(mockRequestError as unknown as HTTPRequest)
              await new Promise(resolve => setTimeout(resolve, 10))

              expect(mockAbortError).toHaveBeenCalledWith('aborted')
              expect(mockContinueError).not.toHaveBeenCalled()

              // Case 8: Invalid request URL
              const mockAbortInvalid = vi.fn().mockResolvedValue(undefined)
              const mockContinueInvalid = vi.fn().mockResolvedValue(undefined)
              const mockRequestInvalid = {
                url: () => 'http://[',
                abort: mockAbortInvalid,
                continue: mockContinueInvalid,
              }
              requestHandler(mockRequestInvalid as unknown as HTTPRequest)
              await new Promise(resolve => setTimeout(resolve, 10))

              expect(mockAbortInvalid).toHaveBeenCalledWith('aborted')
              expect(mockContinueInvalid).not.toHaveBeenCalled()
            }
          })
        })
      })
    })
  })

  describe('parsing and SSRF helpers', () => {
    const createResponse = (overrides: Record<string, unknown> = {}) => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Headers(),
      body: undefined,
      arrayBuffer: () => Promise.resolve(Uint8Array.from(Buffer.from('ok')).buffer),
      ...overrides,
    }) as unknown as Response

    const maxSize = 50 * 1024 * 1024

    const getRedirectUrl = (response: Response, parsed: URL) => {
      const fn = (handler as unknown as {
        getRedirectUrl: (response: Response, parsed: URL) => URL | null
      }).getRedirectUrl
      return fn.call(handler, response, parsed)
    }

    const validateResponse = (response: Response) => {
      const fn = (handler as unknown as {
        validateResponse: (response: Response) => void
      }).validateResponse
      return fn.call(handler, response)
    }

    const readBodyWithLimit = (response: Response) => {
      const fn = (handler as unknown as {
        readBodyWithLimit: (response: Response) => Promise<Buffer>
      }).readBodyWithLimit
      return fn.call(handler, response)
    }

    const readFromStream = (body: ReadableStream<Uint8Array>) => {
      const fn = (handler as unknown as {
        readFromStream: (body: ReadableStream<Uint8Array>) => Promise<Buffer>
      }).readFromStream
      return fn.call(handler, body)
    }

    const isPrivateIP = (ip: string) => {
      const fn = (handler as unknown as {
        isPrivateIP: (ip: string) => boolean
      }).isPrivateIP
      return fn.call(handler, ip)
    }

    const parseUrl = (text?: string) => {
      const fn = (handler as unknown as {
        parseUrl: (text?: string) => string
      }).parseUrl
      return fn.call(handler, text)
    }

    const validateUrl = (url: string) => {
      const fn = (handler as unknown as {
        validateUrl: (url: string) => Promise<void>
      }).validateUrl
      return fn.call(handler, url)
    }

    function createStreamReader(chunks: Array<{ done?: boolean, value?: Uint8Array }>) {
      const read = vi.fn()
      for (const chunk of chunks) {
        read.mockResolvedValueOnce(chunk)
      }
      const releaseLock = vi.fn()
      const body = {
        getReader: () => ({ read, releaseLock }),
      } as unknown as ReadableStream<Uint8Array>
      return { body, releaseLock }
    }

    describe('parseUrl', () => {
      it('should accept HTTP and HTTPS URLs', () => {
        expect(parseUrl('http://example.com/file.pdf')).toBe('http://example.com/file.pdf')
        expect(parseUrl('https://example.com/file.pdf')).toBe('https://example.com/file.pdf')
      })

      it.each([
        undefined,
        '',
        'not a url',
        'file:///etc/passwd',
      ])('should reject invalid URL %s', (url) => {
        expect(() => parseUrl(url)).toThrow(SessionValidationError)
      })
    })

    describe('getRedirectUrl', () => {
      const parsed = new URL('https://example.com/start.pdf')
      const redirectResponse = (status: number, location?: string) =>
        createResponse({
          status,
          headers: new Headers(location
            ? { location }
            : {}),
        })

      it('should resolve absolute and relative redirect locations', () => {
        expect(getRedirectUrl(redirectResponse(300, 'https://next.example.com/a.pdf'), parsed)?.href)
          .toBe('https://next.example.com/a.pdf')
        expect(getRedirectUrl(redirectResponse(399, '/next.pdf'), parsed)?.href)
          .toBe('https://example.com/next.pdf')
        expect(getRedirectUrl(redirectResponse(302, 'http://next.example.com/a.pdf'), parsed)?.href)
          .toBe('http://next.example.com/a.pdf')
      })

      it('should ignore non-redirect statuses and missing locations', () => {
        expect(getRedirectUrl(redirectResponse(299, 'https://next.example.com'), parsed)).toBeNull()
        expect(getRedirectUrl(redirectResponse(400, 'https://next.example.com'), parsed)).toBeNull()
        expect(getRedirectUrl(redirectResponse(302), parsed)).toBeNull()
      })

      it('should return null for malformed locations', () => {
        expect(getRedirectUrl(redirectResponse(302, 'http://['), parsed)).toBeNull()
      })

      it('should reject non-HTTP(S) redirect targets', () => {
        expect(() => getRedirectUrl(redirectResponse(302, 'ftp://evil.com/file.pdf'), parsed))
          .toThrow('Only HTTP/HTTPS redirects are allowed')
      })
    })

    describe('validateResponse', () => {
      it('should allow content length at the limit', () => {
        expect(() => validateResponse(createResponse({
          headers: new Headers({
            'content-length': String(maxSize),
          }),
        }))).not.toThrow()
      })

      it('should reject content length above the limit', () => {
        expect(() => validateResponse(createResponse({
          headers: new Headers({
            'content-length': String(maxSize + 1),
          }),
        }))).toThrow('PDF download exceeds maximum allowed size')
      })

      it('should reject non-ok responses', () => {
        expect(() => validateResponse(createResponse({
          ok: false,
          status: 404,
          statusText: 'Not Found',
        }))).toThrow('Failed to fetch PDF: Not Found')
      })

      it('should allow ok responses without content length', () => {
        expect(() => validateResponse(createResponse())).not.toThrow()
      })
    })

    describe('readBodyWithLimit', () => {
      it('should reject declared content length above the limit', async () => {
        const response = createResponse({
          headers: new Headers({
            'content-length': String(maxSize + 1),
          }),
        })
        await expect(readBodyWithLimit(response)).rejects.toThrow('PDF download exceeds maximum allowed size')
      })

      it('should allow declared content length at the limit', async () => {
        const response = createResponse({
          headers: new Headers({
            'content-length': String(maxSize),
          }),
        })
        await expect(readBodyWithLimit(response)).resolves.toEqual(Buffer.from('ok'))
      })

      it('should prefer the response body stream over arrayBuffer', async () => {
        const response = createResponse({
          arrayBuffer: () => Promise.resolve(Buffer.from('fallback').buffer),
          body: new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(Buffer.from('stream bytes'))
              controller.close()
            },
          }),
        })
        await expect(readBodyWithLimit(response)).resolves.toEqual(Buffer.from('stream bytes'))
      })
    })

    describe('readFromStream', () => {
      it('should concatenate chunks and release the reader lock', async () => {
        const { body, releaseLock } = createStreamReader([
          {
            value: Buffer.from('ab'),
          },
          {
            value: Buffer.from('cd'),
          },
          { done: true },
        ])

        await expect(readFromStream(body)).resolves.toEqual(Buffer.from('abcd'))
        expect(releaseLock).toHaveBeenCalled()
      })

      it('should reject streams exceeding the size limit', async () => {
        const { body, releaseLock } = createStreamReader([
          {
            value: { length: maxSize + 1 } as Uint8Array,
          },
        ])

        await expect(readFromStream(body)).rejects.toThrow('PDF download exceeds maximum allowed size')
        expect(releaseLock).toHaveBeenCalled()
      })

      it('should allow streams at the size limit', async () => {
        const chunk = { length: maxSize } as Uint8Array
        const concatSpy = vi.spyOn(Buffer, 'concat').mockReturnValue(Buffer.from('ok'))
        try {
          const { body, releaseLock } = createStreamReader([
            { value: chunk },
            { done: true },
          ])

          await expect(readFromStream(body)).resolves.toEqual(Buffer.from('ok'))
          expect(concatSpy).toHaveBeenCalledWith([chunk], maxSize)
          expect(releaseLock).toHaveBeenCalled()
        }
        finally {
          concatSpy.mockRestore()
        }
      })
    })

    describe('isPrivateIP', () => {
      it('should handle bracketed and malformed IP addresses', () => {
        expect(isPrivateIP('127.0.0.1')).toBe(true)
        expect(isPrivateIP('[::ffff:127.0.0.1]')).toBe(true)
        expect(isPrivateIP('[127.0.0.1X')).toBe(false)
        expect(isPrivateIP('X127.0.0.1]')).toBe(false)
        expect(isPrivateIP('not-an-ip')).toBe(false)
      })
    })

    describe('validateUrl', () => {
      it('should reject URLs resolving to a private IP', async () => {
        const dns = await import('node:dns/promises')
        ;(vi.mocked(dns.default.lookup) as ReturnType<typeof vi.fn>).mockResolvedValue([
          { address: '10.0.0.1', family: 4 },
        ])

        await expect(validateUrl('https://public-host.com/file.pdf'))
          .rejects
          .toThrow('URL resolves to a private IP address')
      })
    })
  })
})
