import { safeEndpoint } from '../../../shared/monitoring.js'

export const browserDiagnosticKinds = new Set(['javascript', 'unhandledrejection', 'resource', 'console', 'http', 'network'])
const signals = new Set(['runtime', 'resource', 'http', 'network', 'analytics', 'opaque', 'console', 'unverified'])
const errorPrefix = /^(?:Uncaught\s+(?:\(in promise\)\s+)?)?(?:TypeError|ReferenceError|SyntaxError|RangeError|URIError|EvalError|AggregateError|Error|DOMException|ChunkLoadError)\s*:/i

function parseUrl(value) {
  try {
    const url = new URL(typeof value === 'string' ? value : '')
    return ['http:', 'https:'].includes(url.protocol) ? url : null
  } catch {
    return null
  }
}

export function sanitizeUrl(value) {
  const url = parseUrl(value)
  if (!url) return '[unknown]'
  return `${url.origin}${url.pathname}`
    .replace(/\/(order|checkout|account|auth)(?:\/[^\s]*)?/gi, '/$1/[redacted]')
    .replace(/[A-Z0-9._%+-]+(?:@|%40)[A-Z0-9.-]+/gi, '[email]')
    .replace(/\b\d{6,}\b/g, '[number]').slice(0, 500)
}

export function sanitizeText(value, limit = 800) {
  return (typeof value === 'string' ? value : '')
    .replace(/https?:\/\/[^\s<>"')]+/gi, sanitizeUrl)
    .replace(/\b(?:bearer|basic)\s+[\w.+/=-]+/gi, '[authorization redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[token redacted]')
    .replace(/\brzp_(?:live|test)_[a-z0-9]+\b/gi, '[key redacted]')
    .replace(/\b(token|password|passwd|secret|otp|authorization|cookie|email|phone|api[_-]?key)["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1=[redacted]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/\b\d{4,}\b/g, '[number]').slice(0, limit)
}

function isAnalytics(url, origin) {
  if (!url) return false
  const host = url.hostname
  return /(?:^|\.)(?:google-analytics\.com|googletagmanager\.com)$/.test(host) ||
    ['analytics.google.com', 'stats.g.doubleclick.net', 'connect.facebook.net'].includes(host) ||
    (/(?:^|\.)facebook\.com$/.test(host) && /^\/tr(?:\/|$)/.test(url.pathname)) ||
    (url.origin === origin && url.pathname.startsWith('/api/v1/tracking/'))
}

function diagnosticSource(value) {
  const url = parseUrl(value)
  if (!url) return undefined
  const { origin, pathname } = url
  const endpoint = safeEndpoint(pathname)
  if (endpoint) return origin + endpoint
  if (/^\/_next\/static\/[a-z0-9_./\[\]-]+$/i.test(pathname) ||
      /^\/(?:g\/collect|collect|tr|en_US\/fbevents\.js|frontend-errors\.js)\/?$/i.test(pathname)) {
    return (origin + pathname).slice(0, 300)
  }
  return origin
}

export function sanitizeBrowserDiagnostic(value) {
  if (!browserDiagnosticKinds.has(value?.kind) || !signals.has(value.signal)) return undefined
  const position = (part) => Number.isSafeInteger(part) && part > 0 && part <= 1000000 ? part : undefined
  return {
    kind: value.kind,
    signal: value.signal,
    message: sanitizeText(value.message, 250)
      .replace(/https?:\/\/[^\s<>"')]+/gi, url => diagnosticSource(url) || '[link]')
      .replace(/[\u0000-\u001f\u007f]/g, ' ').trim() || undefined,
    source: diagnosticSource(value.source),
    line: position(value.line),
    column: position(value.column),
  }
}

export function classifyBrowserEvent(event, origin) {
  const source = parseUrl(event.source)
  const firstParty = source && origin && source.origin === origin
  const { kind, status } = event
  const exception = errorPrefix.test(event.message) || /^Uncaught\b/.test(event.message)
  let signal = 'unverified'
  let reasonCode
  let message
  if (isAnalytics(source, origin)) {
    signal = 'analytics'
  } else if (kind === 'http' && status === 0) {
    signal = 'opaque'
  } else if (kind === 'http' && firstParty && status >= 400) {
    signal = 'http'
    reasonCode = 'BROWSER_HTTP_ERROR'
  } else if (kind === 'network' && firstParty && !/\bAbortError\b/.test(event.message)) {
    signal = 'network'
    reasonCode = 'NETWORK_ERROR'
  } else if (kind === 'resource' && firstParty) {
    signal = 'resource'
    reasonCode = 'RESOURCE_LOAD_FAILED'
  } else if (kind === 'console') {
    signal = 'console'
  } else if (['javascript', 'unhandledrejection'].includes(kind) && exception && !/\bAbortError\b/.test(event.message)) {
    signal = 'runtime'
    reasonCode = 'BROWSER_ERROR'
  }
  if (kind === 'http' && status >= 400) message = `HTTP ${status}`
  if (kind === 'resource' && /^Failed to load [A-Z]+$/.test(event.message)) message = event.message
  if (['javascript', 'unhandledrejection', 'console'].includes(kind) && exception) message = event.message
  if (kind === 'network' && /^(?:XHR (?:network error|timed out)|TypeError: (?:Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.?))$/i.test(event.message)) message = event.message
  return {
    diagnostic: sanitizeBrowserDiagnostic({ ...event, signal, message }),
    reasonCode,
    status: reasonCode ? 'failure' : 'observed',
  }
}
