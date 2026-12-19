import { z } from "zod";
import { Package, User } from "../models.js";
import { escapeRegex } from "./rules.js";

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
