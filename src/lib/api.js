import { normalizeBrowserAsset } from '../../shared/assets.js'
import { recordWebsiteDebug } from './websiteMonitoring'
import { visitHeaders } from './logVisit'
const FETCH_TIMEOUT_MS = 15000

function stripTrailingSlash(value) {
  return String(value || '').replace(/\/+$/, '')
}

function resolveApiBaseUrl() {
  if (typeof window !== 'undefined') {
    const { hostname, origin } = window.location
    const configured = stripTrailingSlash(import.meta.env.TOKRIII_BROWSER_API_BASE_URL)
    if (configured) return new URL(configured, origin).href

    if (hostname === 'www.tokriii.com' || hostname === 'tokriii.com') {
      return 'https://tokriii.com/api/v1'
    }

    // Staging and any other deployed host share API on the same origin.
    return `${origin}/api/v1`
  }

  const configured = stripTrailingSlash(import.meta.env.VITE_API_BASE_URL)
  if (configured) return configured

  return 'http://localhost:5223/api/v1'
}

export const API_BASE_URL = resolveApiBaseUrl()
const ASSET_BASE_URL = API_BASE_URL.replace(/\/api\/v1$/, '') || API_BASE_URL

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)

  try {
    return await fetch(url, { ...options, headers: visitHeaders(options.headers), signal: controller.signal })
  } catch (error) {
    if (url.startsWith(API_BASE_URL + '/checkout/') && (error?.name === 'AbortError' || error instanceof TypeError)) {
      recordWebsiteDebug('checkout.network.failed')
    }
    if (error?.name === 'AbortError') {
      throw new Error(`Request timed out for ${url}`)
    }
    throw error
  } finally {
    window.clearTimeout(timer)
  }
}

export async function fetchJson(path) {
  const response = await fetchWithTimeout(`${API_BASE_URL}${path}`)

  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.message || `Request failed (${response.status})`)
  }

  return response.json()
}

export async function postJson(path, body) {
  const response = await fetchWithTimeout(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: checkoutPostBody(path, body),
  })

  const data = await response.json().catch(() => ({}))

  if (!response.ok) {
    throw Object.assign(new Error(data.message || `Request failed (${response.status})`), { status: response.status })
  }

  return data
}

function authHeaders(user) {
  const headers = { 'Content-Type': 'application/json' }
  if (user?.token) headers.Authorization = `Bearer ${user.token}`
  if (user?.phone) headers['X-User-Phone'] = user.phone
  return headers
}

export async function authGet(path, user) {
  const response = await fetchWithTimeout(`${API_BASE_URL}${path}`, {
    headers: authHeaders(user),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.message || `Request failed (${response.status})`)
  return data
}

function checkoutPostBody(path, body) {
  return JSON.stringify(['/checkout/quote', '/checkout/preview-coupon', '/checkout/create-order'].includes(path)
    ? { ...body, smallCartPricing: 1 }
    : body)
}

export async function authPost(path, user, body) {
  const response = await fetchWithTimeout(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: authHeaders(user),
    body: checkoutPostBody(path, body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw Object.assign(new Error(data.message || `Request failed (${response.status})`), { status: response.status, code: data.code })
  return data
}

export async function authPut(path, user, body) {
  const response = await fetchWithTimeout(`${API_BASE_URL}${path}`, {
    method: 'PUT',
    headers: authHeaders(user),
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw Object.assign(new Error(data.message || `Request failed (${response.status})`), { status: response.status, code: data.code })
  return data
}

export async function authPatch(path, user, body) {
  const response = await fetchWithTimeout(`${API_BASE_URL}${path}`, {
    method: 'PATCH',
    headers: authHeaders(user),
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.message || `Request failed (${response.status})`)
  return data
}

export async function authDelete(path, user) {
  const response = await fetchWithTimeout(`${API_BASE_URL}${path}`, {
    method: 'DELETE',
    headers: authHeaders(user),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.message || `Request failed (${response.status})`)
  return data
}

export async function authDownloadBlob(path, user) {
  const headers = {}
  if (user?.token) headers.Authorization = `Bearer ${user.token}`
  if (user?.phone) headers['X-User-Phone'] = user.phone

  const response = await fetchWithTimeout(`${API_BASE_URL}${path}`, {
    headers,
  })
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw new Error(data.message || `Download failed (${response.status})`)
  }
  return response.blob()
}

export async function downloadOrderInvoice(orderNo, user) {
  const blob = await authDownloadBlob(`/account/orders/${orderNo}/invoice?download=1`, user)
  const url = window.URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `invoice-${orderNo}.pdf`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  window.URL.revokeObjectURL(url)
}

export function resolveAssetUrl(value) {
  if (!value) return ''
  value = normalizeBrowserAsset(value, typeof window !== 'undefined' ? window.location.hostname : '')
  let resolved = value
  if (/^(https?:|data:|blob:)/.test(value)) {
    resolved = value
  } else if (value.startsWith('/')) {
    if (typeof window !== 'undefined') {
      const { hostname, origin } = window.location
      if (hostname === 'www.tokriii.com' || hostname === 'tokriii.com') {
        resolved = `https://tokriii.com${value}`
      } else {
        // Staging / localhost / other hosts: serve uploads from the current origin
        resolved = `${origin}${value}`
      }
    } else {
      resolved = `${ASSET_BASE_URL}${value}`
    }
  }

  return resolved
}

/**
 * Staging often has new uploads locally, while older catalog images still live on
 * production. If a staging upload 404s, retry the same path on tokriii.com.
 */
export function installUploadFallback() {
  if (typeof document === 'undefined' || window.__tokriUploadFallback) return
  window.__tokriUploadFallback = true

  document.addEventListener(
    'error',
    (event) => {
      const el = event.target
      if (!(el instanceof HTMLImageElement)) return

      if (el.dataset.uploadFallbackTried === '1') {
        if (el.dataset.fallbackApplied !== '1') {
          el.dataset.fallbackApplied = '1'
          el.hidden = true
        }
        return
      }

      const src = el.currentSrc || el.getAttribute('src') || el.src || ''
      if (src.includes('://server.tokriii.com/uploads/')) {
        el.dataset.uploadFallbackTried = '1'
        el.src = src.replace('://server.tokriii.com/', '://tokriii.com/')
        return
      }

      if (el.dataset.fallbackApplied !== '1') {
        el.dataset.fallbackApplied = '1'
        el.hidden = true
      }
    },
    true,
  )
}

export function normalizeProduct(product) {
  return {
    ...product,
    id: product.slug || product.id,
    image: resolveAssetUrl(product.image),
  }
}

export function normalizeProducts(products) {
  return products.map(normalizeProduct)
}

export function getApiBaseUrl() {
  return API_BASE_URL
}
