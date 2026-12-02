import { Router } from 'express'
import websiteMonitoring from '../monitoring/website.js'
import { prisma } from '../lib/prisma.js'
import { activeSocialLinks } from '../utils/socialLinks.js'
import { formatPublicSettings } from '../utils/settings.js'
import { formatCategory, formatProduct, formatPage, formatBlog, formatBlogSummary, toPublicAssetUrl } from '../utils/formatters.js'
import { PRODUCT_CATEGORY_INCLUDE, categoryProductWhere } from '../utils/catalog.js'
import { optionalCustomer } from '../middleware/customerAuth.js'
import { searchAddresses } from '../services/addressSearch.js'
import { addressSearchLimit } from '../middleware/addressSearchLimit.js'
import { mapplsEnabled } from '../services/mappls.js'
import { assertPincodeServiceable, deliveryAvailability } from '../services/delivery.js'
import { pincodeSuggestions } from '../services/pincodeSuggestions.js'
import { reverseGeocode } from '../services/geocode.js'
import authRouter from './auth.js'
import accountRouter from './account.js'
import checkoutRouter from './checkout.js'
import appRouter from './app.js'
import appQrVerification from './appQrVerification.js'
import partnerRouter from './partner.js'
import trackingRouter from './tracking.js'
import homeRouter from './home.js'
import { publicWelcomeScreen } from '../services/welcomeScreens.js'
import { getProductReviews } from '../services/productReviews.js'

const router = Router()
router.get('/welcome-screen', publicWelcomeScreen('website'))
router.use('/monitoring', websiteMonitoring)

router.use(['/products', '/categories', '/search', '/account/cart', '/app/bootstrap'], (_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})

router.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'tokri-api',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    cartStorage: 'sql',
    models: {
      customer: Boolean(prisma.customer),
      cart: Boolean(prisma.cart),
      cartItem: Boolean(prisma.cartItem),
      deviceToken: Boolean(prisma.deviceToken),
      otpRequest: Boolean(prisma.otpRequest),
      user: Boolean(prisma.user),
    },
  })
})

router.use('/auth', authRouter)
router.use('/account', accountRouter)
router.use('/checkout', checkoutRouter)
router.use('/app/qr-verification', appQrVerification)
router.use('/app', appRouter)
router.use('/partner', partnerRouter)
router.use('/tracking', trackingRouter)
router.use('/home', homeRouter)

router.post('/geo/pincode', optionalCustomer, async (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  try {
    if (typeof req.body?.pincode !== 'string' || !/^\d{6}$/.test(req.body.pincode)) {
      return res.status(400).json({ message: 'Enter a valid six-digit pincode.', reasonCode: 'PINCODE_INVALID' })
    }
    const row = await assertPincodeServiceable(req.body.pincode)
    return res.json({ serviceable: true, city: row.city || null, state: row.state?.name || null })
  } catch (error) { return next(error) }
})

// POST keeps customer-entered address queries out of URL/access logs.
router.post('/addresses/search', addressSearchLimit(), async (req, res) => {
  res.set('Cache-Control', 'no-store')
  try {
    const result = await searchAddresses(req.body?.query)
    res.json({ ...result, attributionLogo: mapplsEnabled() ? process.env.MAPPLS_ATTRIBUTION_LOGO_PATH : null })
  } catch {
    // No query text or upstream URLs in failure responses.
    res.status(503).json({ message: 'Address search is unavailable. Please enter your address manually.' })
  }
})

router.get('/delivery/availability', addressSearchLimit({ limit: 60 }), async (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  try {
    const pincode = typeof req.query.pincode === 'string' ? req.query.pincode : ''
    if (!/^[1-9][0-9]{5}$/.test(pincode)) return res.status(400).json({ message: 'Enter a valid 6-digit pincode.' })
    const row = await assertPincodeServiceable(pincode)
    res.json({ pincode, delivery: deliveryAvailability(row) })
  } catch (error) {
    if (error.status === 400) return res.json({ pincode: req.query.pincode, delivery: deliveryAvailability(null) })
    next(error)
  }
})

router.get('/delivery/pincodes', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store')
    res.json({ suggestions: await pincodeSuggestions(req.query.q) })
  } catch (error) {
    next(error)
  }
})

router.get('/geo/reverse', async (req, res, next) => {
  try {
    const address = await reverseGeocode(req.query.lat, req.query.lng)
    res.json({ address })
  } catch (error) {
    next(error)
  }
})

router.get('/settings/social-links', async (_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  try {
    const setting = await prisma.setting.findUnique({ where: { id: 1 }, select: { socialLinks: true } })
    res.json(activeSocialLinks(setting?.socialLinks))
  } catch (error) {
    next(error)
  }
})

router.get('/settings/public', async (_req, res, next) => {
  try {
    const settings = await prisma.setting.findUnique({ where: { id: 1 } })
    res.json(formatPublicSettings(settings))
  } catch (error) {
    next(error)
  }
})

router.get('/categories', async (_req, res, next) => {
  try {
    const categories = await prisma.category.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
      include: { _count: { select: { productLinks: true } } },
    })

    res.json(categories.map((c) => formatCategory(c)))
  } catch (error) {
    next(error)
  }
})

router.get('/categories/:slug', async (req, res, next) => {
  try {
    const category = await prisma.category.findFirst({
      where: { slug: req.params.slug, isActive: true },
    })

    if (!category) {
      return res.status(404).json({ message: 'Category not found', reasonCode: 'RESOURCE_NOT_FOUND' })
    }

    const products = await prisma.product.findMany({
      where: { isActive: true, ...categoryProductWhere(category.id) },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
      include: PRODUCT_CATEGORY_INCLUDE,
    })

    res.json(formatCategory({ ...category, products, _count: { productLinks: products.length } }, { includeProducts: true }))
  } catch (error) {
    next(error)
  }
})

router.get('/products', async (req, res, next) => {
  try {
    const { flag, category, limit, page: pageQuery } = req.query
    const pageSize = limit ? Math.min(Number(limit) || 20, 100) : undefined
    const page = pageQuery ? Math.max(1, Number(pageQuery) || 1) : null

    const where = { isActive: true }

    if (flag === 'bestSeller') where.isBestSeller = true
    if (flag === 'imported') where.isImported = true
    if (flag === 'featured') where.isFeatured = true

    if (category) {
      const cat = await prisma.category.findUnique({ where: { slug: String(category) } })
      if (cat) Object.assign(where, categoryProductWhere(cat.id))
      else if (page) {
        return res.json({
          products: [],
          total: 0,
          page: 1,
          pageSize: pageSize || 24,
          hasMore: false,
        })
      }
    }

    // Paginated response when ?page= is provided (category browse / infinite scroll)
    if (page) {
      const take = pageSize || 24
      const skip = (page - 1) * take
      const [rows, total] = await Promise.all([
        prisma.product.findMany({
          where,
          take,
          skip,
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
          include: PRODUCT_CATEGORY_INCLUDE,
        }),
        prisma.product.count({ where }),
      ])

      return res.json({
        products: rows.map(formatProduct),
        total,
        page,
        pageSize: take,
        hasMore: skip + rows.length < total,
      })
    }

    const products = await prisma.product.findMany({
      where,
      take: pageSize,
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
      include: PRODUCT_CATEGORY_INCLUDE,
    })

    res.json(products.map(formatProduct))
  } catch (error) {
    next(error)
  }
})

router.get('/search', async (req, res, next) => {
  try {
    const term = String(req.query.q || '').trim()
    const page = Math.max(1, Number(req.query.page) || 1)
    const pageSize = Math.min(Math.max(Number(req.query.limit) || 12, 1), 48)

    if (!term) {
      return res.json({
        query: '',
        total: 0,
        page: 1,
        pageSize,
        hasMore: false,
        products: [],
        suggestions: [],
      })
    }

    const where = {
      isActive: true,
      OR: [
        { name: { contains: term } },
        { description: { contains: term } },
        { badge: { contains: term } },
        { category: { is: { label: { contains: term } } } },
        { categoryLinks: { some: { category: { is: { label: { contains: term } } } } } },
      ],
    }

    const [total, products] = await Promise.all([
      prisma.product.count({ where }),
      prisma.product.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: [{ isBestSeller: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'desc' }],
        include: PRODUCT_CATEGORY_INCLUDE,
      }),
    ])

    let suggestions = []
    if (page === 1) {
      const suggested = await prisma.product.findMany({
        where: { isActive: true, name: { contains: term } },
        take: 5,
        orderBy: [{ isBestSeller: 'desc' }, { name: 'asc' }],
        include: PRODUCT_CATEGORY_INCLUDE,
      })
      suggestions = suggested.map(formatProduct)
    }

    res.json({
      query: term,
      total,
      page,
      pageSize,
      hasMore: page * pageSize < total,
      products: products.map(formatProduct),
      suggestions,
    })
  } catch (error) {
    next(error)
  }
})

router.get('/products/:slug', async (req, res, next) => {
  try {
    const product = await prisma.product.findFirst({
      where: { slug: req.params.slug, isActive: true },
      include: PRODUCT_CATEGORY_INCLUDE,
    })

    if (!product) {
      return res.status(404).json({ message: 'Product not found', reasonCode: 'RESOURCE_NOT_FOUND' })
    }

    res.json(formatProduct(product))
  } catch (error) {
    next(error)
  }
})

router.get('/products/:slug/reviews', async (req, res, next) => {
  try {
    res.json(await getProductReviews(prisma, req.params.slug))
  } catch (error) {
    next(error)
  }
})

router.get('/reviews', async (_req, res, next) => {
  try {
    const reviews = await prisma.review.findMany({
      where: { isApproved: true },
      orderBy: { createdAt: 'desc' },
      take: 20,
    })

    res.json(reviews.map((review) => ({ ...review, image: toPublicAssetUrl(review.image) })))
  } catch (error) {
    next(error)
  }
})

router.get('/blogs', async (req, res, next) => {
  try {
    const limitRaw = Number(req.query.limit)
    const offsetRaw = Number(req.query.offset)
    const limit = Number.isFinite(limitRaw) ? Math.min(50, Math.max(1, Math.floor(limitRaw))) : 18
    const offset = Number.isFinite(offsetRaw) ? Math.max(0, Math.floor(offsetRaw)) : 0
    const where = { isPublished: true }
    const [posts, total] = await Promise.all([
      prisma.blogPost.findMany({
        where,
        orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
        skip: offset,
        take: limit,
      }),
      prisma.blogPost.count({ where }),
    ])
    res.json({ posts: posts.map(formatBlogSummary), total })
  } catch (error) {
    next(error)
  }
})

router.get('/blogs/:slug', async (req, res, next) => {
  try {
    const post = await prisma.blogPost.findFirst({
      where: {
        slug: String(req.params.slug || '').trim(),
        isPublished: true,
      },
    })
    if (!post) return res.status(404).json({ message: 'Blog post not found', reasonCode: 'RESOURCE_NOT_FOUND' })
    res.json(formatBlog(post))
  } catch (error) {
    next(error)
  }
})

router.get('/pages/:slug', async (req, res, next) => {
  try {
    const page = await prisma.page.findFirst({
      where: {
        slug: String(req.params.slug || '').trim(),
        isPublished: true,
      },
    })

    if (!page) {
      return res.status(404).json({ message: 'Page not found', reasonCode: 'RESOURCE_NOT_FOUND' })
    }

    res.json(formatPage(page))
  } catch (error) {
    next(error)
  }
})

export default router
