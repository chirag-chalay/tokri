export function productSlugs(products) {
  return [...new Set(products.map((item) => typeof item === 'string' ? item : item?.slug)
    .map((slug) => typeof slug === 'string' ? slug.trim() : '')
    .filter(Boolean))]
}

export function productPosition(products, slug) {
  const slugs = productSlugs(products)
  if (slug && !slugs.includes(slug)) slugs.unshift(slug)
  const index = slugs.indexOf(slug)
  return {
    previous: slugs[index - 1] || null,
    next: index >= 0 ? slugs[index + 1] || null : null,
    position: index + 1,
    total: slugs.length,
  }
}

export function pullDirection(deltaX, deltaY) {
  if (deltaY < -10 || (Math.abs(deltaX) > 16 && Math.abs(deltaX) >= deltaY)) return 'fail'
  if (deltaY >= 14 && deltaY > Math.abs(deltaX) * 1.3) return 'pull'
  return null
}

export function crossedSwipeThreshold(distance, velocity) {
  return distance >= 80 || (distance >= 36 && velocity >= 650)
}
