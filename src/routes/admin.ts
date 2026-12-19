import { Router } from "express";
import { z } from "zod";
import { auth } from "../auth.js";
import { authDb } from "../db.js";
import { currentUser, found, HttpError, objectId, parse, requireAuth, requireRole } from "../middleware.js";
import { Booking, Category, Issue, Message, Package, Payment, User } from "../models.js";
import { escapeRegex } from "../lib/rules.js";
import { bookingStats, httpsUrl, listQuery, notify, packageInput, searchPackages } from "../lib/shared.js";
import { settleSession, stripe } from "../lib/payments.js";
import { ObjectId } from "mongodb";

export const adminRouter = Router();
adminRouter.use(requireAuth, requireRole("admin"));

const userFields = "name email image phone address role active businessName businessDescription businessAddress createdAt";

adminRouter.get("/overview", async (_req, res) => {
  const [stats, customers, managers, packages, perManager, recent, openIssues] = await Promise.all([
    bookingStats({}),
    User.countDocuments({ role: "customer" }),
    User.countDocuments({ role: "manager" }),
    Package.countDocuments({ isDeleted: false }),
    Booking.aggregate([
      { $group: { _id: "$managerId", bookings: { $sum: 1 } } },
      { $sort: { bookings: -1 } },
      { $limit: 8 },
      { $lookup: { from: "user", let: { id: { $toObjectId: "$_id" } }, pipeline: [{ $match: { $expr: { $eq: ["$_id", "$$id"] } } }], as: "user" } },
      { $project: { _id: 0, bookings: 1, name: { $ifNull: [{ $first: "$user.businessName" }, { $first: "$user.name" }] } } },
    ]),
    Booking.find().sort({ createdAt: -1 }).limit(5).lean(),
    Issue.countDocuments({ status: "open" }),
  ]);
  res.json({ ...stats, customers, managers, packages, perManager, recent, openIssues });
});

/* People */
adminRouter.get("/users", async (req, res) => {
  const q = parse(z.object({ role: z.enum(["customer", "manager", "admin"]).optional(), search: z.string().max(80).optional() }), req.query);
  const filter: Record<string, unknown> = {};
  if (q.role) filter.role = q.role;
  if (q.search) {
    const regex = { $regex: escapeRegex(q.search), $options: "i" };
    filter.$or = [{ name: regex }, { email: regex }];
  }
  res.json(await User.find(filter, userFields).sort({ createdAt: -1 }).limit(200).lean());
});

adminRouter.get("/users/:id", async (req, res) => {
  const user = found(await User.findById(objectId(req.params.id), userFields).lean(), "User");
  const id = String(user._id);
  const [packages, bookings] = await Promise.all([
    Package.find({ managerId: id, isDeleted: false }, "name pricePerPerson visible available").lean(),
    Booking.find(user.role === "manager" ? { managerId: id } : { customerId: id }).sort({ createdAt: -1 }).lean(),
  ]);
  res.json({ user, packages, bookings });
});

async function guardSelf(targetId: string, adminId: string) {
  if (targetId === adminId) throw new HttpError(409, "You cannot change your own role or status.");
}

adminRouter.patch("/users/:id", async (req, res) => {
  const id = objectId(req.params.id);
  const body = parse(z.object({ role: z.enum(["customer", "manager", "admin"]).optional(), active: z.boolean().optional() }), req.body);
  await guardSelf(id, currentUser(req).id);
  const user = found(await User.findByIdAndUpdate(id, body, { returnDocument: "after", projection: userFields }).lean(), "User");
  // Ending sessions forces the next visit to pick up the new role or block.
  await authDb.collection("session").deleteMany({ userId: new ObjectId(id) });
  if (body.role) await notify(id, "Your role changed", `You are now a ${body.role}.`, "/dashboard");
  res.json(user);
});

adminRouter.post("/managers", async (req, res) => {
  const body = parse(
    z.object({
      email: z.email("Enter a valid email"),
      businessName: z.string().trim().min(2, "Enter the business name").max(80),
      name: z.string().trim().max(80).optional(),
      password: z.string().max(128).optional(),
    }),
    req.body,
  );
  const email = body.email.toLowerCase();
  let user = await User.findOne({ email });
  if (user?.role === "admin") throw new HttpError(409, "That account is an admin.");
  if (!user) {
    if (!body.name || !body.password) throw new HttpError(400, "No account uses that email. Add a name and temporary password to create one.");
    try {
      await auth.api.signUpEmail({ body: { email, name: body.name, password: body.password } });
    } catch (error) {
      throw new HttpError(400, error instanceof Error ? error.message : "Could not create the account.");
    }
    user = found(await User.findOne({ email }), "User");
  }
  user.role = "manager";
  user.active = true;
  user.businessName = body.businessName;
  await user.save();
  await notify(String(user._id), "Manager access granted", "You can now publish catering packages.", "/dashboard/manager");
  res.status(201).json({ id: String(user._id) });
});

/* Packages */
adminRouter.get("/packages", async (req, res) => {
  res.json(await searchPackages(parse(listQuery, req.query), {}));
});

adminRouter.get("/packages/:id", async (req, res) => {
  res.json(found(await Package.findOne({ _id: objectId(req.params.id), isDeleted: false }).populate("category", "name").lean(), "Package"));
});

adminRouter.put("/packages/:id", async (req, res) => {
  const body = parse(packageInput, req.body);
  const pkg = found(await Package.findOne({ _id: objectId(req.params.id), isDeleted: false }), "Package");
  pkg.set(body);
  res.json(await pkg.save());
});

adminRouter.patch("/packages/:id", async (req, res) => {
  const body = parse(z.object({ visible: z.boolean().optional(), featured: z.boolean().optional() }), req.body);
  res.json(found(await Package.findByIdAndUpdate(objectId(req.params.id), body, { returnDocument: "after" }), "Package"));
});

adminRouter.delete("/packages/:id", async (req, res) => {
  const pkg = found(await Package.findByIdAndUpdate(objectId(req.params.id), { isDeleted: true }), "Package");
  await notify(pkg.managerId, "Package removed", `${pkg.name} was removed by CaterPro.`, "/dashboard/manager/packages");
  res.json({ ok: true });
});

/* Categories */
const categoryInput = z.object({
  name: z.string().trim().min(3, "Name the category").max(60),
  description: z.string().trim().min(10, "Describe the category").max(240),
  image: httpsUrl,
});

adminRouter.post("/categories", async (req, res) => {
  res.status(201).json(await Category.create(parse(categoryInput, req.body)));
});
adminRouter.put("/categories/:id", async (req, res) => {
  res.json(found(await Category.findByIdAndUpdate(objectId(req.params.id), parse(categoryInput, req.body), { returnDocument: "after" }), "Category"));
});
adminRouter.delete("/categories/:id", async (req, res) => {
  const id = objectId(req.params.id);
  if (await Package.exists({ category: id, isDeleted: false })) throw new HttpError(409, "Move or remove its packages first.");
  found(await Category.findByIdAndDelete(id), "Category");
  res.json({ ok: true });
});

/* Bookings */
adminRouter.get("/bookings", async (req, res) => {
  const q = parse(
    z.object({
      search: z.string().max(80).optional(), managerId: z.string().max(40).optional(), eventDate: z.string().max(10).optional(),
      status: z.string().max(20).optional(), paymentStatus: z.string().max(20).optional(),
    }),
    req.query,
  );
  const filter: Record<string, unknown> = {};
  if (q.search) filter.customerName = { $regex: escapeRegex(q.search), $options: "i" };
  for (const key of ["managerId", "eventDate", "status", "paymentStatus"] as const) if (q[key]) filter[key] = q[key];
  res.json(await Booking.find(filter).sort({ createdAt: -1 }).limit(300).lean());
});

adminRouter.get("/bookings/:id", async (req, res) => {
  const booking = found(await Booking.findById(objectId(req.params.id)).lean(), "Booking");
  const [payments, issues] = await Promise.all([
    Payment.find({ bookingId: booking._id }).sort({ createdAt: -1 }).lean(),
    Issue.find({ bookingId: booking._id }).sort({ createdAt: -1 }).lean(),
  ]);
  res.json({ ...booking, payments, issues });
});

adminRouter.patch("/bookings/:id/cancel", async (req, res) => {
  const { reason } = parse(z.object({ reason: z.string().trim().min(5, "Give a reason").max(300) }), req.body);
  // Close any open checkout first, so a cancelled booking cannot be paid from an old tab.
  const open = await Payment.findOne({ bookingId: objectId(req.params.id), status: "pending" });
  if (open?.stripeSessionId) {
    await stripe().checkout.sessions.expire(open.stripeSessionId).catch(() => undefined);
    await settleSession(open.stripeSessionId);
  }
  const booking = await Booking.findOneAndUpdate(
    { _id: objectId(req.params.id), paymentStatus: { $ne: "paid" }, status: { $nin: ["cancelled", "rejected"] } },
    { status: "cancelled", $push: { history: { status: "cancelled", at: new Date(), note: `Cancelled by admin: ${reason}` } } },
    { returnDocument: "after" },
  );
  if (!booking) throw new HttpError(409, "Paid or closed bookings cannot be cancelled. Refund a paid booking instead.");
  await notify(booking.customerId, "Booking cancelled by CaterPro", reason, `/dashboard/customer/bookings/${booking._id}`);
  res.json(booking);
});

adminRouter.patch("/issues/:id", async (req, res) => {
  const { resolution } = parse(z.object({ resolution: z.string().trim().min(5, "Say how it was resolved").max(500) }), req.body);
  const issue = found(await Issue.findByIdAndUpdate(objectId(req.params.id), { status: "resolved", resolution }, { returnDocument: "after" }), "Issue");
  if (issue.customerId) await notify(issue.customerId, "Issue resolved", resolution, `/dashboard/customer/bookings/${issue.bookingId}`);
  res.json(issue);
});

/* Money */
adminRouter.get("/transactions", async (_req, res) => {
  const [payments, stats, awaiting] = await Promise.all([
    Payment.find().sort({ createdAt: -1 }).limit(300).lean(),
    bookingStats({}),
    Booking.find({ status: "completed", paymentStatus: { $in: ["pending", "failed"] } }).sort({ eventDate: 1 }).lean(),
  ]);
  const managers = await User.find({ role: "manager" }, "name businessName").lean();
  const names = new Map(managers.map((m) => [String(m._id), m.businessName || m.name]));
  res.json({ payments: payments.map((p) => ({ ...p, managerName: names.get(p.managerId) ?? "Unknown" })), awaiting, revenue: stats.revenue });
});

adminRouter.post("/transactions/:id/refund", async (req, res) => {
  const payment = found(await Payment.findById(objectId(req.params.id)), "Payment");
  if (payment.status !== "paid" || !payment.stripePaymentIntentId) throw new HttpError(409, "Only a successful payment can be refunded.");
  await stripe().refunds.create({ payment_intent: payment.stripePaymentIntentId }, { idempotencyKey: `refund-${payment.transactionId}` });
  payment.status = "refunded";
  await payment.save();
  await Booking.updateOne({ _id: payment.bookingId }, { paymentStatus: "refunded" });
  await notify(payment.customerId, "Payment refunded", `${payment.amount.toLocaleString("en-IN")} BDT for ${payment.packageName}.`, `/dashboard/customer/bookings/${payment.bookingId}`);
  res.json(payment);
});

adminRouter.get("/messages", async (_req, res) => {
  res.json(await Message.find().sort({ createdAt: -1 }).limit(100).lean());
});
