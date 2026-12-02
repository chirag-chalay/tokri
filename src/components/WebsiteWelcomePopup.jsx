'use client'

import { useEffect, useRef, useState } from 'react'
import { API_BASE_URL } from '../lib/api'

const SESSION_KEY = 'tokriii_welcome_popup_shown'
const WINDOW_MS = 1800
let shownInDocument = false

function alreadyShown() {
  try {
    return shownInDocument || sessionStorage.getItem(SESSION_KEY) === '1'
  } catch {
    return shownInDocument
  }
}

export default function WebsiteWelcomePopup() {
  const [imageUrl, setImageUrl] = useState(null)
  const dialogRef = useRef(null)

  useEffect(() => {
    if (alreadyShown()) return undefined
    const controller = new AbortController()
    const image = new window.Image()
    let cancelled = false
    const deadline = window.setTimeout(() => {
      cancelled = true
      controller.abort()
    }, WINDOW_MS)
    image.onload = () => {
      if (cancelled || document.visibilityState !== 'visible' || document.querySelector('dialog[open], [aria-modal="true"]')) return
      setImageUrl(image.src)
    }
    fetch(`${API_BASE_URL}/welcome-screen`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => {
        if (!cancelled && data?.welcome?.imageUrl) image.src = data.welcome.imageUrl
      }).catch(() => {})
    return () => {
      cancelled = true
      image.onload = null
      window.clearTimeout(deadline)
      controller.abort()
    }
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!imageUrl || !dialog || dialog.open || typeof dialog.showModal !== 'function') return
    dialog.showModal()
    shownInDocument = true
    try { sessionStorage.setItem(SESSION_KEY, '1') } catch { /* Private mode can restrict storage. */ }
  }, [imageUrl])

  if (!imageUrl) return null
  return (
    <dialog
      ref={dialogRef}
      aria-label="Tokriii welcome"
      className="fixed inset-0 m-auto w-fit max-w-none overflow-visible rounded-2xl bg-transparent p-0 backdrop:bg-black/75"
      onClose={() => setImageUrl(null)}
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close() }}
    >
      <div className="relative">
        <img className="block h-auto max-h-[72dvh] w-auto max-w-[min(92vw,40rem)] rounded-2xl object-contain" src={imageUrl} alt="Tokriii welcome artwork" />
        <button type="button" autoFocus className="absolute right-3 top-3 rounded-full bg-black/75 px-3 py-2 text-sm font-semibold text-white"
          onClick={() => dialogRef.current?.close()}>
          Close
        </button>
      </div>
    </dialog>
  )
}
