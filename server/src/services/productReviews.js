export async function getProductReviews(prisma, slug) {
  const where = {
    product: { slug, isActive: true },
    isApproved: true,
    rating: { gte: 1, lte: 5 },
  }
  const [summary, items] = await prisma.$transaction([
    prisma.review.aggregate({ where, _avg: { rating: true }, _count: { _all: true } }),
    prisma.review.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 6,
      select: { id: true, rating: true, title: true, content: true, name: true },
    }),
  ])

  return { average: summary._avg.rating, count: summary._count._all, items }
}
