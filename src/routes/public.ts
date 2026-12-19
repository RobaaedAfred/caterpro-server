import { Router } from "express";
import { z } from "zod";
import { currentUser, found, objectId, parse, requireAuth } from "../middleware.js";
import { Category, Message, Notification, Package, Review, User } from "../models.js";
import { inactiveManagerIds, listQuery, searchPackages } from "../lib/shared.js";

export const publicRouter = Router();
const publicScope = async () => ({ visible: true, available: true, managerId: { $nin: await inactiveManagerIds() } });

publicRouter.get("/categories", async (_req, res) => {
  res.json(await Category.find().sort({ name: 1 }).lean());
});

publicRouter.get("/packages", async (req, res) => {
  res.json(await searchPackages(parse(listQuery, req.query), await publicScope()));
});

publicRouter.get("/packages/featured", async (_req, res) => {
  const items = await Package.find({ isDeleted: false, ...(await publicScope()) })
    .sort({ featured: -1, createdAt: -1 }).limit(6).populate("category", "name").lean();
  res.json(items);
});

publicRouter.get("/packages/:id", async (req, res) => {
  const item = found(
    await Package.findOne({ _id: objectId(req.params.id), isDeleted: false, ...(await publicScope()) }).populate("category", "name").lean(),
    "Package",
  );
  const [manager, reviews] = await Promise.all([
    User.findById(item.managerId, "name businessName businessDescription businessImage businessAddress phone").lean(),
    Review.find({ packageId: item._id }, "customerName rating comment createdAt").sort({ createdAt: -1 }).limit(20).lean(),
  ]);
  res.json({ ...item, manager, reviews });
});

publicRouter.get("/testimonials", async (_req, res) => {
  res.json(await Review.find({ rating: { $gte: 4 } }, "customerName rating comment createdAt").sort({ createdAt: -1 }).limit(3).lean());
});

publicRouter.post("/contact", async (req, res) => {
  const body = parse(
    z.object({
      name: z.string().trim().min(2, "Enter your name").max(80),
      email: z.email("Enter a valid email"),
      topic: z.enum(["general", "partner", "support"]),
      message: z.string().trim().min(10, "Write at least 10 characters").max(2000),
    }),
    req.body,
  );
  await Message.create(body);
  res.status(201).json({ message: "Message sent." });
});

publicRouter.get("/notifications", requireAuth, async (req, res) => {
  const { id } = currentUser(req);
  const [items, unread] = await Promise.all([
    Notification.find({ userId: id }).sort({ createdAt: -1 }).limit(20).lean(),
    Notification.countDocuments({ userId: id, read: false }),
  ]);
  res.json({ items, unread });
});

publicRouter.patch("/notifications/read", requireAuth, async (req, res) => {
  await Notification.updateMany({ userId: currentUser(req).id, read: false }, { read: true });
  res.json({ ok: true });
});
