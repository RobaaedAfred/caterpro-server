import { z } from "zod";
import { Booking, Notification, Package, User } from "../models.js";
import { escapeRegex, FOOD_CATEGORIES } from "./rules.js";

export const httpsUrl = z.url({ protocol: /^https$/, message: "Use an https:// image link" });

export const packageInput = z.object({
  name: z.string().trim().min(3, "Give the package a name").max(80),
  description: z.string().trim().min(20, "Describe the package in at least 20 characters").max(1000),
  category: z.string().regex(/^[a-f\d]{24}$/i, "Choose a category"),
  images: z.array(httpsUrl).min(1, "Add at least one image").max(6),
  pricePerPerson: z.number().positive("Price must be above zero").max(50_000),
  minGuests: z.number().int().min(1).max(5000),
  additionalInfo: z.string().trim().max(1500).default(""),
  available: z.boolean().default(true),
  menu: z
    .array(
      z.object({
        name: z.string().trim().min(2, "Name each menu item").max(80),
        description: z.string().trim().min(3, "Describe each menu item").max(240),
        category: z.enum(FOOD_CATEGORIES),
        image: z.union([httpsUrl, z.literal("")]).optional(),
      }),
    )
    .min(1, "Add at least one menu item")
    .max(40),
});

export function notify(userId: string, title: string, body: string, link: string) {
  return Notification.create({ userId, title, body, link });
}

export async function inactiveManagerIds() {
  const users = await User.find({ $or: [{ active: false }, { role: { $ne: "manager" } }] }, { _id: 1 }).lean();
  return users.map((u) => String(u._id));
}

export const listQuery = z.object({
  search: z.string().trim().max(80).optional(),
  category: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  sort: z.enum(["newest", "price_asc", "price_desc"]).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(9),
});

/** Search, filter, sort and paginate in the database. `scope` limits what the caller may see. */
export async function searchPackages(query: z.output<typeof listQuery>, scope: Record<string, unknown>) {
  const filter: Record<string, unknown> = { isDeleted: false, ...scope };
  if (query.search) filter.name = { $regex: escapeRegex(query.search), $options: "i" };
  if (query.category) filter.category = query.category;
  if (query.minPrice !== undefined || query.maxPrice !== undefined) {
    filter.pricePerPerson = {
      ...(query.minPrice !== undefined && { $gte: query.minPrice }),
      ...(query.maxPrice !== undefined && { $lte: query.maxPrice }),
    };
  }
  const sort: Record<string, 1 | -1> =
    query.sort === "price_asc" ? { pricePerPerson: 1, _id: 1 }
    : query.sort === "price_desc" ? { pricePerPerson: -1, _id: 1 }
    : { createdAt: -1, _id: 1 };
  const [items, total] = await Promise.all([
    Package.find(filter).sort(sort).skip((query.page - 1) * query.limit).limit(query.limit).populate("category", "name").lean(),
    Package.countDocuments(filter),
  ]);
  return { items, total, page: query.page, pages: Math.max(1, Math.ceil(total / query.limit)) };
}

/** Dashboard numbers for a set of bookings, computed by one aggregation. */
export async function bookingStats(match: Record<string, unknown>) {
  const [result] = await Booking.aggregate([
    { $match: match },
    {
      $facet: {
        statuses: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
        money: [
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              revenue: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$totalAmount", 0] } },
              awaitingCount: {
                $sum: { $cond: [{ $and: [{ $eq: ["$status", "completed"] }, { $in: ["$paymentStatus", ["pending", "failed"]] }] }, 1, 0] },
              },
              awaitingAmount: {
                $sum: { $cond: [{ $and: [{ $eq: ["$status", "completed"] }, { $in: ["$paymentStatus", ["pending", "failed"]] }] }, "$totalAmount", 0] },
              },
              transactions: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] } },
            },
          },
        ],
        monthly: [
          { $match: { paymentStatus: "paid" } },
          { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$paidAt", timezone: "Asia/Dhaka" } }, revenue: { $sum: "$totalAmount" } } },
          { $sort: { _id: -1 } },
          { $limit: 12 },
          { $sort: { _id: 1 } },
        ],
        popular: [
          { $match: { status: { $nin: ["rejected", "cancelled"] } } },
          { $group: { _id: "$packageId", name: { $last: "$snapshot.name" }, bookings: { $sum: 1 } } },
          { $sort: { bookings: -1 } },
          { $limit: 5 },
        ],
      },
    },
  ]);
  const byStatus: Record<string, number> = Object.fromEntries(result.statuses.map((s: { _id: string; count: number }) => [s._id, s.count]));
  const money = result.money[0] ?? { total: 0, revenue: 0, awaitingCount: 0, awaitingAmount: 0, transactions: 0 };
  return {
    totalBookings: money.total as number,
    pending: byStatus.pending ?? 0,
    confirmed: (byStatus.confirmed ?? 0) + (byStatus.preparation ?? 0) + (byStatus.in_progress ?? 0),
    completed: byStatus.completed ?? 0,
    revenue: money.revenue as number,
    transactions: money.transactions as number,
    awaitingCount: money.awaitingCount as number,
    awaitingAmount: money.awaitingAmount as number,
    statusDistribution: result.statuses.map((s: { _id: string; count: number }) => ({ status: s._id, count: s.count })),
    monthlyRevenue: result.monthly.map((m: { _id: string; revenue: number }) => ({ month: m._id, revenue: m.revenue })),
    popularPackages: result.popular.map((p: { name: string; bookings: number }) => ({ name: p.name, bookings: p.bookings })),
  };
}
