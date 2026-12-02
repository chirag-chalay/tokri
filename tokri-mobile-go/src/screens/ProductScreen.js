import { useEffect, useRef, useState } from 'react'
import { Alert, Animated, Pressable, ScrollView, Share, Text, View } from 'react-native'
import { GestureDetector, useNativeGesture, usePanGesture } from 'react-native-gesture-handler'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import LoadingView from '../components/LoadingView'
import ProductCard from '../components/ProductCard'
import RemoteImage from '../components/RemoteImage'
import Icon from '../components/Icon'
import useCatalogPullBack from '../components/useCatalogPullBack'
import { useTheme, useThemedStyles } from '../context/ThemeContext'
import { fetchJson, formatPrice, normalizeProduct, resolveAssetUrl } from '../lib/api'
import { useSystemBottomInset } from '../lib/safeArea'
import { useCart } from '../context/CartContext'
import { trackCommerce } from '../lib/analytics'
import { crossedSwipeThreshold, productPosition } from '../lib/catalogBrowsing'

export default function ProductScreen({ route, navigation }) {
  const { colors } = useTheme()
  const styles = useThemedStyles(createStyles)
  const insets = useSafeAreaInsets()
  const bottomInset = useSystemBottomInset()
  const { slug, browseSlugs, browseCategory, sourceCategory } = route.params || {}
  const { addItem, updateQuantity, items, totalCount } = useCart()
  const scrollRef = useRef(null)
  const detailCache = useRef(new Map())
  const catalogCache = useRef(new Map())
  const changingQuantity = useRef(false)
  const imageTranslation = useRef(new Animated.Value(0)).current
  const [detail, setDetail] = useState(null)
  const [catalog, setCatalog] = useState(null)
  const [retry, setRetry] = useState(0)
  const [adding, setAdding] = useState(false)
  const [footerHeight, setFooterHeight] = useState(80)
  const scrollGesture = useNativeGesture({})
  const { gesture: pullBack, translation: pullTranslation, scrollOffset } = useCatalogPullBack(navigation, scrollGesture)

  const product = detail?.slug === slug ? detail.product : detailCache.current.get(slug)
  const error = detail?.slug === slug ? detail.error : null
  const selectedCategory = sourceCategory || browseCategory
  const catalogSlug = selectedCategory ?? product?.categoryId ?? product?.category?.slug ?? ''
  const catalogReady = selectedCategory != null || Boolean(product)
  const listedProducts = catalog?.slug === catalogSlug ? catalog.products : []
  const similar = listedProducts.filter((item) => item.slug !== slug).slice(0, 6)
  const sequence = Array.isArray(browseSlugs) && browseSlugs.length > 1 ? browseSlugs : listedProducts
  const { previous, next, position, total } = productPosition(sequence, slug)
  const cartQty = items.find((item) => item.slug === slug)?.quantity || 0

  useEffect(() => {
    let ignore = false
    scrollOffset.current = 0
    scrollRef.current?.scrollTo({ y: 0, animated: false })
    const cached = detailCache.current.get(slug)
    const request = cached ? Promise.resolve(cached) : fetchJson(`/products/${encodeURIComponent(slug || '')}`).then(normalizeProduct)
    request.then((data) => {
      if (ignore) return
      if (!data?.slug) throw new Error('This product is unavailable.')
      detailCache.current.set(slug, data)
      setDetail({ slug, product: data })
      trackCommerce('view_item', [{ ...data, quantity: 1 }])
    }).catch((requestError) => {
      if (!ignore) setDetail({ slug, error: requestError.message || 'Could not load this product.' })
    })
    return () => { ignore = true }
  }, [slug, retry, scrollOffset])

  useEffect(() => {
    if (!catalogReady) return undefined
    const cached = catalogCache.current.get(catalogSlug)
    if (cached) {
      setCatalog({ slug: catalogSlug, products: cached })
      return undefined
    }
    let ignore = false
    const path = catalogSlug ? `/categories/${encodeURIComponent(catalogSlug)}` : '/products?limit=12'
    fetchJson(path).then((result) => {
      if (ignore) return
      const list = (Array.isArray(result) ? result : result.products || []).map(normalizeProduct).filter((item) => item?.slug)
      catalogCache.current.set(catalogSlug, list)
      setCatalog({ slug: catalogSlug, products: list })
    }).catch(() => {})
    return () => { ignore = true }
  }, [catalogReady, catalogSlug])

  const goBack = () => {
    if (navigation.isFocused() && navigation.canGoBack()) navigation.goBack()
  }

  function showProduct(nextSlug, params = {}) {
    if (!nextSlug || nextSlug === slug || changingQuantity.current || !navigation.isFocused()) return
    navigation.setParams({ slug: nextSlug, browseCategory: catalogSlug, ...params })
  }

  const pageSwipe = usePanGesture({
    runOnJS: true,
    enabled: Boolean((previous || next) && !adding),
    activeOffsetX: [-18, 18],
    failOffsetY: [-12, 12],
    hitSlop: { left: -28, right: -28 },
    block: scrollGesture,
    maxPointers: 1,
    onUpdate: ({ translationX }) => {
      const available = translationX > 0 ? previous : next
      imageTranslation.setValue(available ? Math.max(-48, Math.min(48, translationX * 0.32)) : 0)
    },
    onDeactivate: ({ canceled, translationX, velocityX }) => {
      Animated.timing(imageTranslation, { toValue: 0, duration: 140, useNativeDriver: true }).start()
      if (canceled) return
      const direction = translationX < 0 ? -1 : 1
      if (crossedSwipeThreshold(Math.abs(translationX), velocityX * direction)) showProduct(direction < 0 ? next : previous)
    },
  })

  const changeQuantity = async (change) => {
    if (!product || changingQuantity.current) return
    changingQuantity.current = true
    setAdding(true)
    try {
      if (cartQty) await updateQuantity(slug, cartQty + change)
      else if (change > 0) await addItem(slug, 1, product)
    } catch (requestError) {
      Alert.alert('Cart', requestError.message)
    } finally {
      changingQuantity.current = false
      setAdding(false)
    }
  }

  const shareProduct = () => {
    if (!product) return
    const link = `https://tokriii.com/product/${product.slug}`
    Share.share({ message: `${product.name}\n${link}`, url: link }).catch(() => {})
  }

  const previewItems = items.slice(-3)
  const count = totalCount || items.length
  const itemLabel = `${count} ${count === 1 ? 'item' : 'items'}`
  const arrow = (target, label, icon) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !target || adding }}
      disabled={!target || adding}
      style={[styles.arrowBubble, (!target || adding) && styles.arrowDisabled]}
      onPress={() => showProduct(target)}
    >
      <Icon name={icon} size={20} color={colors.text} />
    </Pressable>
  )
  const pager = total > 1 ? (
    <View style={styles.controls}>
      {arrow(previous, 'Previous product', 'chevron-back')}
      <View style={styles.pageBubble}>
        <Text style={styles.pageText} accessibilityLabel={`Product ${position} of ${total}`} accessibilityLiveRegion="polite">
          {position} / {total}
        </Text>
      </View>
      {arrow(next, 'Next product', 'chevron-forward')}
    </View>
  ) : null

  return (
    <GestureDetector gesture={pullBack}>
      <Animated.View collapsable={false} style={[styles.stage, { transform: [{ translateY: pullTranslation }] }]}>
        {product ? (
          <GestureDetector gesture={scrollGesture}>
            <ScrollView
              ref={scrollRef}
              style={styles.container}
              bounces={false}
              overScrollMode="never"
              scrollEventThrottle={16}
              onScroll={(event) => { scrollOffset.current = event.nativeEvent.contentOffset.y }}
              contentContainerStyle={[styles.content, { paddingBottom: footerHeight + (items.length ? 36 : 4) }]}
            >
              <GestureDetector gesture={pageSwipe}>
                <Animated.View collapsable={false} style={[styles.imageStage, { transform: [{ translateX: imageTranslation }] }]}>
                  <RemoteImage uri={product.image} style={styles.image} />
                </Animated.View>
              </GestureDetector>

              {pager}

              <View style={styles.body}>
                <Text style={styles.name}>{product.name}</Text>
                {product.weight ? <Text style={styles.weight}>{product.weight}</Text> : null}
                <Text style={styles.price}>{product.price || formatPrice(product.priceValue)}</Text>
                {product.description ? (
                  <Text style={styles.description}>{product.description.replace(/<[^>]+>/g, ' ')}</Text>
                ) : null}
              </View>

              {similar.length ? (
                <View style={styles.section}>
                  <Text style={styles.sectionTitle}>Similar products</Text>
                  <View style={styles.grid}>
                    {similar.map((item) => (
                      <View key={item.slug} style={styles.cardWrap}>
                        <ProductCard
                          product={item}
                          compact
                          onPress={(nextSlug) => showProduct(nextSlug, { browseSlugs: undefined })}
                        />
                      </View>
                    ))}
                  </View>
                  <Pressable
                    style={styles.seeAllBtn}
                    onPress={() => {
                      if (sourceCategory) goBack()
                      else navigation.navigate('CategoryBrowse', catalogSlug ? { slug: catalogSlug } : undefined)
                    }}
                  >
                    <Text style={styles.seeAllText}>See all products</Text>
                  </Pressable>
                </View>
              ) : null}
            </ScrollView>
          </GestureDetector>
        ) : error ? (
          <View style={styles.errorView}>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable accessibilityRole="button" style={styles.seeAllBtn} onPress={() => { setDetail(null); setRetry((count) => count + 1) }}>
              <Text style={styles.seeAllText}>Try again</Text>
            </Pressable>
          </View>
        ) : <LoadingView />}

        {!product ? pager : null}
        <View pointerEvents="box-none" style={[styles.imageBar, { top: insets.top + 10 }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Go back" style={styles.roundBtn} onPress={goBack} hitSlop={8}>
            <Icon name="chevron-back" size={22} color="#111827" />
          </Pressable>
          <View style={styles.imageActions}>
            <Pressable accessibilityRole="button" accessibilityLabel="Search products" style={styles.roundBtn}
              onPress={() => navigation.navigate('Search', { fromProduct: true })} hitSlop={8}>
              <Icon name="search" size={20} color="#111827" />
            </Pressable>
            {product ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Share product" style={styles.roundBtn} onPress={shareProduct} hitSlop={8}>
                <Icon name="share-outline" size={20} color="#111827" />
              </Pressable>
            ) : null}
          </View>
        </View>

        {product && items.length ? (
          <Pressable
            accessibilityRole="button"
            style={[styles.viewCart, { bottom: footerHeight + 8 }]}
            onPress={() => navigation.navigate('Main', { screen: 'Cart' })}
          >
            <View style={styles.previewRow}>
              {previewItems.map((item, index) => (
                <RemoteImage
                  key={item.slug || item.id || index}
                  uri={resolveAssetUrl(item.image) || item.image}
                  style={[styles.previewImage, index > 0 && { marginLeft: -14 }]}
                />
              ))}
            </View>
            <View style={styles.viewCartText}>
              <Text style={styles.viewCartTitle} numberOfLines={1}>View cart</Text>
              <Text style={styles.viewCartCount} numberOfLines={1}>{itemLabel}</Text>
            </View>
            <Icon name="chevron-forward" size={22} color={colors.onBrand} />
          </Pressable>
        ) : null}

        {product ? (
          <View style={[styles.footer, { paddingBottom: bottomInset }]}
            onLayout={(event) => setFooterHeight(event.nativeEvent.layout.height)}>
            <View style={styles.buyRow}>
              <View style={styles.buyInfo}>
                {product.weight ? <Text style={styles.buyWeight}>{product.weight}</Text> : null}
                <Text style={styles.buyPrice}>{product.price || formatPrice(product.priceValue)}</Text>
                <Text style={styles.buyTax}>Inclusive of all taxes</Text>
              </View>
              {cartQty > 0 ? (
                <View style={styles.qtyBox}>
                  <Pressable accessibilityRole="button" accessibilityLabel="Remove one from cart" onPress={() => changeQuantity(-1)} hitSlop={8} disabled={adding}>
                    <Text style={styles.qtyBtn}>−</Text>
                  </Pressable>
                  <Text style={styles.qty}>{cartQty}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel="Add one to cart" onPress={() => changeQuantity(1)} hitSlop={8} disabled={adding}>
                    <Text style={styles.qtyBtn}>+</Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable accessibilityRole="button" style={[styles.button, adding && styles.buttonDisabled]}
                  onPress={() => changeQuantity(1)} disabled={adding}>
                  <Text style={styles.buttonText}>{adding ? 'Adding…' : 'Add to cart'}</Text>
                </Pressable>
              )}
            </View>
          </View>
        ) : null}
      </Animated.View>
    </GestureDetector>
  )
}

const createStyles = (c) => ({
  container: { flex: 1, backgroundColor: c.canvas },
  stage: { flex: 1, backgroundColor: c.canvas },
  content: { paddingBottom: 28 },
  footer: {
    backgroundColor: c.panel,
    borderTopWidth: 1,
    borderTopColor: c.line,
    paddingTop: 8,
    paddingHorizontal: 16,
  },
  imageBar: {
    position: 'absolute',
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  controls: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  pageBubble: {
    height: 40,
    minWidth: 68,
    paddingHorizontal: 10,
    borderRadius: 20,
    backgroundColor: c.panel2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageText: { color: c.text, fontSize: 13, fontWeight: '700' },
  arrowBubble: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: c.line,
    backgroundColor: c.panel,
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowDisabled: { opacity: 0.35 },
  errorView: { flex: 1, justifyContent: 'center', padding: 24, gap: 14, alignItems: 'center' },
  errorText: { color: c.text, fontSize: 15, textAlign: 'center' },
  imageActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  roundBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewCart: {
    position: 'absolute',
    alignSelf: 'center',
    zIndex: 2,
    backgroundColor: c.brand,
    borderRadius: 999,
    paddingVertical: 8,
    paddingLeft: 8,
    paddingRight: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  previewRow: { flexDirection: 'row', alignItems: 'center' },
  previewImage: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: c.brand,
    backgroundColor: c.panel,
  },
  viewCartText: { flexShrink: 0 },
  viewCartTitle: { color: c.onBrand, fontWeight: '800', fontSize: 15 },
  viewCartCount: { color: c.onBrand, fontSize: 12, fontWeight: '600', opacity: 0.85 },
  buyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingBottom: 6,
  },
  qtyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: c.brand,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 10,
    minWidth: 140,
    justifyContent: 'space-between',
  },
  qtyBtn: { color: c.onBrand, fontWeight: '800', fontSize: 22, width: 28, textAlign: 'center' },
  qty: { color: c.onBrand, fontWeight: '800', fontSize: 16, minWidth: 20, textAlign: 'center' },
  buyInfo: { flex: 1 },
  buyWeight: { color: c.muted, fontSize: 13 },
  buyPrice: { color: c.text, fontSize: 18, fontWeight: '800', marginTop: 2 },
  buyTax: { color: c.muted, fontSize: 12, marginTop: 2 },
  imageStage: { width: '100%', aspectRatio: 1, backgroundColor: c.panel2 },
  image: { width: '100%', height: '100%' },
  body: { padding: 20, gap: 8 },
  name: { fontSize: 24, fontWeight: '800', color: c.text },
  weight: { fontSize: 14, color: c.muted },
  price: { fontSize: 22, fontWeight: '800', color: c.brand, marginTop: 4 },
  description: { fontSize: 14, lineHeight: 22, color: c.muted, marginTop: 8 },
  button: {
    backgroundColor: c.brand,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 22,
    alignItems: 'center',
    minWidth: 140,
  },
  buttonDisabled: { opacity: 0.7 },
  buttonText: {
    color: c.onBrand,
    fontWeight: '800',
    fontSize: 16,
  },
  section: { marginTop: 8 },
  sectionTitle: {
    color: c.text,
    fontSize: 20,
    fontWeight: '800',
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 10,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 3 },
  cardWrap: { width: '33.333%', paddingHorizontal: 3, marginBottom: 5 },
  seeAllBtn: {
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: c.brand,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  seeAllText: { color: c.brand, fontWeight: '800', fontSize: 14 },
})
