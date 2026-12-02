import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import express from 'express'
import { createFrontendErrorsRouter } from '../src/routes/frontendErrors.js'
import { sanitizeEvent, createFrontendErrorWriter } from '../src/services/frontendErrors.js'
import { classifyBrowserEvent } from '../src/monitoring/browser-diagnostics.js'
import { browserDiagnosticDetails } from '../src/admin/monitoring-presentation.js'
import { countableActivity, isCustomerActivity, recordedReason } from '../src/monitoring/log-policy.js'
import { sanitize } from '../src/monitoring/sanitize.js'
import { readableStatus } from '../../shared/monitoring.js'
import { runInNewContext } from 'node:vm'

const event = { kind: 'javascript', message: 'RangeError: Maximum call stack size exceeded', page: 'https://tokriii.com/product/banana?token=secret' }

test('whitelists frontend fields and redacts URLs, credentials and common PII', () => {
  const result = sanitizeEvent({ ...event, cookie: 'private', message: 'failed https://tokriii.com/order/private-id?token=secret email=alice@example.com Bearer secret-token 9876543210', stack: 'https://tokriii.com/app.js?otp=123456' })
  assert.equal(result.sourceType, 'website-frontend')
  assert.equal(result.page, 'https://tokriii.com/product/banana')
  assert.equal(result.stack, 'https://tokriii.com/app.js')
  assert.doesNotMatch(JSON.stringify(result), /private-id|secret|alice|9876543210|otp|cookie/)
  assert.equal(sanitizeEvent({ ...event, kind: 'backend' }), null)
})

test('rotates private JSONL files and recovers after rejected writes', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'tokri-frontend-test-'))
  try {
    const write = createFrontendErrorWriter({ directory, maxBytes: 600 })
    await Promise.all(Array.from({ length: 12 }, () => write([sanitizeEvent(event)])))
    const files = await fs.readdir(directory)
    assert.equal(files.length, 4)
    for (const file of files) {
      const stat = await fs.stat(path.join(directory, file))
      assert.equal(stat.mode & 0o777, 0o600)
      assert.ok(stat.size <= 600)
      const lines = (await fs.readFile(path.join(directory, file), 'utf8')).trim().split('\n')
      lines.forEach((line) => assert.equal(JSON.parse(line).kind, 'javascript'))
    }
    const blocked = path.join(directory, 'blocked')
    await fs.writeFile(blocked, '')
    const recoverableWrite = createFrontendErrorWriter({ directory: blocked })
    await assert.rejects(recoverableWrite([sanitizeEvent(event)]))
    await fs.unlink(blocked)
    await recoverableWrite([sanitizeEvent(event)])
  } finally { await fs.rm(directory, { recursive: true, force: true }) }
})

test('collector enforces origin, size, schema, rate limits and stores sanitized events', async () => {
  const writes = []
  const app = express()
  app.use('/api/v1/frontend-errors', createFrontendErrorsRouter({ allowedOrigins: ['https://tokriii.com'], write: async (events) => writes.push(events), perMinute: 8 }))
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const url = `http://127.0.0.1:${server.address().port}/api/v1/frontend-errors`
  const send = (body, origin = 'https://tokriii.com') => fetch(url, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) })
  try {
    assert.equal((await send({ events: [event] }, 'https://attacker.example')).status, 403)
    assert.equal((await send({ events: [event] })).status, 204)
    assert.equal(writes[0][0].page, 'https://tokriii.com/product/banana')
    assert.equal((await send({ events: [] })).status, 400)
    assert.equal((await send({ events: [null] })).status, 400)
    assert.equal((await send('{invalid')).status, 400)
    assert.equal((await send({ events: Array(6).fill(event) })).status, 400)
    assert.equal((await send({ events: [{ ...event, message: 'x'.repeat(33000) }] })).status, 413)
    await send({ events: [event] }); await send({ events: [event] })
    const limited = await send({ events: [event] })
    assert.equal(limited.status, 429)
    assert.equal(limited.headers.get('retry-after'), '60')
  } finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)) }
})

test('legacy diagnostics expire even without a new error submission', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'tokri-legacy-retention-'))
  try {
    const filename = path.join(directory, 'website-frontend-errors.jsonl.1')
    const old = { ...sanitizeEvent(event), receivedAt: new Date(Date.now() - 91 * 86400000).toISOString(), kind: 'resource' }
    const fresh = sanitizeEvent(event)
    await fs.writeFile(filename, [old, fresh].map(row => JSON.stringify(row) + '\n').join(''))
    const write = createFrontendErrorWriter({ directory, cleanupInterval: 86400000 })
    // The first write waits behind startup cleanup.
    await write([fresh])
    assert.deepEqual((await fs.readFile(filename, 'utf8')).trim().split('\n').map(JSON.parse), [JSON.parse(JSON.stringify(fresh))])
  } finally { await fs.rm(directory, { recursive: true, force: true }) }
})

test('shows real browser diagnostics and keeps unconfirmed reports out of failure counts', () => {
  const toRow = (browserEvent) => {
    const sanitized = sanitizeEvent({ ...event, ...browserEvent })
    const { diagnostic, reasonCode, status } = classifyBrowserEvent(sanitized, 'https://tokriii.com')
    return sanitize({ event: 'frontend.error', platform: 'website', status, httpStatus: sanitized.status, reasonCode, browserDiagnostic: diagnostic })
  }
  const analytics = toRow({
    kind: 'http', status: 0, message: 'Fetch HTTP 0',
    source: 'https://www.google-analytics.com/g/collect?client_id=private',
  })
  assert.equal(readableStatus(analytics), 'Warning')
  assert.equal(isCustomerActivity(analytics), false)
  assert.equal(countableActivity(analytics), false)
  assert.equal(browserDiagnosticDetails(analytics).action, 'Background analytics diagnostic')
  assert.equal(browserDiagnosticDetails(analytics).details['Request destination or script'], 'https://www.google-analytics.com/g/collect')

  const legacy = { event: 'frontend.error', httpStatus: 400, reasonCode: 'BROWSER_ERROR', status: 'failure' }
  assert.equal(readableStatus(legacy), 'Warning')
  assert.match(browserDiagnosticDetails(legacy).why, /HTTP 400.*impact is unknown/)
  assert.equal(browserDiagnosticDetails(legacy).details['Request destination'], 'Unavailable in this earlier entry')
  assert.equal(readableStatus({ ...legacy, httpStatus: 0 }), 'Warning')

  const runtime = toRow({
    kind: 'javascript', message: 'Uncaught TypeError: Cannot read properties of null. token="private" otp=1384',
    stack: 'TypeError\n  at mount (https://tokriii.com/_next/static/chunks/home.js:47:21)',
    source: undefined,
  })
  assert.equal(readableStatus(runtime), 'Failed')
  assert.equal(countableActivity(runtime), true)
  assert.equal(recordedReason(runtime), 'BROWSER_ERROR')
  const runtimeDetails = browserDiagnosticDetails(runtime).details
  assert.match(runtimeDetails['Browser diagnostic'], /Cannot read properties of null/)
  assert.equal(runtimeDetails['Request destination or script'], 'https://tokriii.com/_next/static/chunks/home.js')
  assert.equal(runtimeDetails['Script position'], 'Line 47, column 21')
  assert.doesNotMatch(JSON.stringify(runtime), /private|1384|TypeError\\n/)
  assert.equal(readableStatus(toRow({ kind: 'javascript', message: 'Script error.' })), 'Warning')
  assert.equal(readableStatus(toRow({ kind: 'console', message: 'TypeError: a caught error' })), 'Warning')

  const http = toRow({ kind: 'http', status: 500, message: 'Fetch HTTP 500', source: 'https://tokriii.com/api/v1/home?platform=web' })
  assert.equal(readableStatus(http), 'Failed')
  assert.equal(recordedReason(http), 'BROWSER_HTTP_ERROR')
  assert.match(browserDiagnosticDetails(http).why, /HTTP 500/)
})

test('browser collector skips opaque responses, cancelled requests, and backend-logged HTTP failures', async () => {
  const script = await fs.readFile(new URL('../../public/frontend-errors.js', import.meta.url), 'utf8')
  const requests = []
  const location = new URL('https://tokriii.com/')
  const window = new EventTarget()
  const document = new EventTarget()
  document.cookie = ''
  class Xhr extends EventTarget {
    getResponseHeader() { return null }
    open() {}
    send(type, status) {
      this.status = status
      this.dispatchEvent(new Event(type))
    }
  }
  window.fetch = async (input, options) => {
    const url = new URL(input, location.href)
    if (url.pathname === '/api/v1/frontend-errors') {
      requests.push(...JSON.parse(options.body).events)
      return { status: 204 }
    }
    if (url.pathname === '/aborted') throw new DOMException('Cancelled', 'AbortError')
    if (url.hostname === 'www.google-analytics.com') return { status: 0 }
    if (url.pathname === '/api/v1/health') return { status: 503, headers: new Headers({ 'X-Tokri-Request-Id': 'backend-already-logged' }) }
    return { status: 404, headers: new Headers() }
  }
  const observer = { error: () => {} }
  runInNewContext(script, { window, document, location, XMLHttpRequest: Xhr, URL, AbortController, console: observer, Error, setTimeout: () => 1, clearTimeout: () => {} })
  await window.fetch('https://www.google-analytics.com/g/collect')
  await assert.rejects(window.fetch('/aborted'), { name: 'AbortError' })
  assert.equal((await window.fetch('/api/v1/health')).status, 503)
  observer.error('An application log line')

  const request = new Xhr()
  request.open('GET', '/cancelled-request')
  request.send('abort', 0)
  request.open('GET', '/broken-request')
  request.send('load', 400)
  request.open('GET', '/network-request')
  request.send('error', 0)
  window.dispatchEvent(new Event('pagehide'))
  assert.deepEqual(requests.map(({ kind, message }) => [kind, message]), [['http', 'XHR HTTP 400'], ['network', 'XHR network error']])
})
