import React, { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { Box, Button, H3, Text } from '@adminjs/design-system'

async function screenRequest(url, body) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...(body && { method: 'POST', body, headers: { 'X-Tokri-Welcome': '1' } }),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) throw new Error(data?.message || 'Could not load this screen. Refresh and try again.')
  return data
}

function ScreenEditor({ endpoint, title, isWebsite }) {
  const [current, setCurrent] = useState(null)
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const fileInput = useRef(null)

  useEffect(() => {
    let cancelled = false
    screenRequest(endpoint).then((state) => {
      if (!cancelled) setCurrent(state)
    }).catch((error) => {
      if (!cancelled) setMessage(error.message)
    })
    return () => { cancelled = true }
  }, [endpoint])

  useEffect(() => {
    if (!file) {
      setPreview('')
      return undefined
    }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  async function save(action) {
    setBusy(true)
    setMessage('')
    try {
      const form = new FormData()
      if (action === 'publish') form.append('file', file)
      const state = await screenRequest(`${endpoint}/${action}`, form)
      setCurrent(state)
      if (action === 'publish') {
        setFile(null)
        fileInput.current.value = ''
      }
      setMessage(state.enabled ? 'Screen is published.' : 'Screen is turned off.')
    } catch (error) {
      setMessage(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Box p="xl">
      <H3>{title}</H3>
      <Box variant="white" p="lg" maxWidth="680px">
        {current ? (
          <>
            <Text mb="lg" fontWeight="bold">{current.enabled ? 'Published' : 'Off'}</Text>
            <label htmlFor="welcome-screen-artwork">{isWebsite ? 'Popup artwork' : 'Square artwork'}</label>
            <Text color="grey60" mt="sm" mb="default">
              JPG, PNG, or WebP. Up to 5 MB. {isWebsite ? 'Recommended size 1200 × 900 px (4:3).' : 'Recommended size 1080 × 1080 px (1:1).'}
            </Text>
            <input ref={fileInput} id="welcome-screen-artwork" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
              onChange={(event) => setFile(event.target.files?.[0] || null)} />
            {preview || current.imageUrl ? (
              <Box mt="lg" mb="lg">
                <Text mb="sm">{preview ? 'Upload preview' : 'Saved artwork'}</Text>
                <img src={preview || current.imageUrl} alt="Welcome screen preview"
                  style={{ display: 'block', width: isWebsite ? 'auto' : 'min(100%, 320px)', maxWidth: '100%',
                    maxHeight: isWebsite ? 360 : undefined, aspectRatio: isWebsite ? undefined : '1',
                    objectFit: 'contain', borderRadius: 12, background: '#f3f7f5' }} />
              </Box>
            ) : null}
            <Box mt="lg" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <Button variant="primary" disabled={!file || busy} onClick={() => save('publish')}>Publish image</Button>
              {current.imageUrl ? (
                <Button variant="outlined" disabled={busy} onClick={() => save(current.enabled ? 'disable' : 'enable')}>
                  {current.enabled ? 'Turn off' : 'Publish saved image'}
                </Button>
              ) : null}
            </Box>
          </>
        ) : !message && <Text>Loading…</Text>}
        {message && <Text mt="lg" role="status">{message}</Text>}
      </Box>
    </Box>
  )
}

export default function WelcomeScreenPage() {
  const { pathname } = useLocation()
  const pageStart = pathname.lastIndexOf('/pages/')
  const isWebsite = pathname.slice(pageStart + '/pages/'.length).split('/')[0] === 'websiteScreenPopup'
  const channel = isWebsite ? 'website' : 'app'
  const root = pathname.slice(0, pageStart)
  return <ScreenEditor key={channel} endpoint={`${root}/welcome-screens/${channel}`} title={isWebsite ? 'Website Screen Popup' : 'Welcome Screen App'} isWebsite={isWebsite} />
}
