import { useEffect, useRef, useState } from 'react'
import { AppState, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { Image } from 'expo-image'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { API_BASE_URL } from '../config'
import { fetchJson } from '../lib/api'

const CACHE_KEY = `tokri-welcome-screen:${API_BASE_URL}`
const CACHE_AGE_MS = 30 * 60 * 1000
const LAUNCH_WINDOW_MS = 1800
const STARTUP_LIMIT_MS = 7000
const DISPLAY_MS = 3500

async function loadWelcomeImage() {
  let response
  try {
    response = await fetchJson('/app/welcome-screen', { timeoutMs: 950 })
  } catch (error) {
    if (error.status === 404) return null
    const cached = JSON.parse(await AsyncStorage.getItem(CACHE_KEY))
    if (!cached?.imageUrl || Date.now() >= cached.validUntil) return null
    return (await Image.getCachePathAsync(cached.imageUrl)) ? cached.imageUrl : null
  }

  const imageUrl = response?.welcome?.imageUrl
  if (!imageUrl) {
    await AsyncStorage.removeItem(CACHE_KEY)
    return null
  }

  if (!await Image.prefetch(imageUrl, 'disk')) return null
  await AsyncStorage.setItem(CACHE_KEY, JSON.stringify({ imageUrl, validUntil: Date.now() + CACHE_AGE_MS })).catch(() => {})
  return imageUrl
}

export default function WelcomeScreen({ enabled }) {
  const [imageUrl, setImageUrl] = useState(null)
  const attempted = useRef(false)
  const launchDeadline = useRef(Date.now() + STARTUP_LIMIT_MS)
  const { width, height } = useWindowDimensions()
  const size = Math.max(1, Math.min(width - 32, height - 116, 560))

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') return
      launchDeadline.current = 0
      setImageUrl(null)
    })
    return () => subscription.remove()
  }, [])

  useEffect(() => {
    if (!enabled) {
      setImageUrl(null)
      return undefined
    }
    if (attempted.current) return undefined

    attempted.current = true
    if (AppState.currentState === 'background' || AppState.currentState === 'inactive') return undefined
    let cancelled = false
    const showBy = Date.now() + LAUNCH_WINDOW_MS
    loadWelcomeImage().then((url) => {
      if (!cancelled && url && Date.now() < Math.min(showBy, launchDeadline.current)) setImageUrl(url)
    }).catch(() => {})
    return () => {
      cancelled = true
    }
  }, [enabled])

  useEffect(() => {
    if (!imageUrl) return undefined
    const timer = setTimeout(() => setImageUrl(null), DISPLAY_MS)
    return () => clearTimeout(timer)
  }, [imageUrl])

  if (!enabled || !imageUrl) return null
  return (
    <Modal transparent animationType="fade" onRequestClose={() => setImageUrl(null)}>
      <View style={styles.overlay} accessibilityViewIsModal>
        <Image
          source={imageUrl}
          style={[styles.image, { width: size, height: size }]}
          contentFit="contain"
          cachePolicy="disk"
          accessibilityLabel="Tokriii welcome artwork"
          accessible
          onError={() => setImageUrl(null)}
        />
        <Pressable accessibilityRole="button" onPress={() => setImageUrl(null)} style={styles.skip}>
          <Text style={styles.skipText}>Skip</Text>
        </Pressable>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(6, 24, 16, 0.93)' },
  image: { borderRadius: 18, backgroundColor: '#022c22' },
  skip: { marginTop: 14, paddingHorizontal: 24, paddingVertical: 12 },
  skipText: { color: '#fff', fontSize: 16, fontWeight: '700' },
})
