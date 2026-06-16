// Fetch the active products from the shared Postgres (same DATABASE_URL as
// ClassA-Store) and cache for 60s so a flood of ticket-panel clicks
// doesn't hammer the DB.
//
// We pull the lowest-sort_order image with each product so the ticket
// embed can show a thumbnail. Soft-fail on DB error: return the last
// successful list (stale) instead of breaking the modal.

const { PrismaClient } = require("@prisma/client")
const { PrismaPg } = require("@prisma/adapter-pg")
const pg = require("pg")

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
const adapter = new PrismaPg(pool)
const prisma = new PrismaClient({ adapter })

const TTL_MS = 60_000
let cached = null
let cachedAt = 0

// product_images.url in the DB is typically just a filename (e.g.
// "abc.jpg"). Discord won't fetch a bare filename so we prepend the
// public uploads URL. If product_images.url is already absolute
// (https://…) we pass it through unchanged.
const IMG_BASE = (process.env.NEXT_PUBLIC_BASE_URL_IMG || "https://aclassstore.com/").replace(
    /\/?$/,
    "/",
)

function resolveImageUrl(filename) {
    if (!filename) return null
    if (filename.startsWith("http://") || filename.startsWith("https://")) return filename
    return `${IMG_BASE}${filename.replace(/^\/+/, "")}`
}

async function listProducts() {
    const now = Date.now()
    if (cached && now - cachedAt < TTL_MS) return cached
    try {
        const rows = await prisma.products.findMany({
            where: { is_active: true },
            select: {
                id: true,
                slug: true,
                name_en: true,
                name_th: true,
                price: true,
                product_images: {
                    select: { url: true },
                    orderBy: { sort_order: "asc" },
                    take: 1,
                },
            },
            orderBy: { name_en: "asc" },
        })
        // Flatten so the modal/embed code never has to think about
        // Prisma's Decimal type or the images relation shape.
        cached = rows.map((p) => ({
            id: p.id,
            slug: p.slug,
            nameEn: p.name_en,
            nameTh: p.name_th,
            price: Number(p.price),
            imageUrl: resolveImageUrl(p.product_images[0]?.url),
        }))
        cachedAt = now
        return cached
    } catch (err) {
        console.error("[products] DB fetch failed:", err.message)
        if (cached) {
            console.warn(
                "[products] serving stale cache from",
                new Date(cachedAt).toISOString(),
            )
            return cached
        }
        throw err
    }
}

function productById(id) {
    if (!cached) return null
    return cached.find((p) => p.id === id) || null
}

async function disconnect() {
    await prisma.$disconnect()
}

module.exports = { listProducts, productById, disconnect }
