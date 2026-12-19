import { Router } from "express";
import { z } from "zod";
import { currentUser, found, HttpError, objectId, parse, requireAuth, requireRole } from "../middleware.js";
import { Booking, Issue, Package, Payment, Review } from "../models.js";
import { calculateTotal, daysUntil, EVENT_TYPES, MAX_TOTAL_BDT, MIN_NOTICE_DAYS } from "../lib/rules.js";
import { bookingStats, inactiveManagerIds, notify } from "../lib/shared.js";
import { settleSession, startCheckout } from "../lib/payments.js";

export const customerRouter = Router();
customerRouter.use(requireAuth, requireRole("customer"));

// Unknown keys such as totalAmount are stripped, so the client cannot influence the price.
const bookingInput = z.object({
  packageId: z.string().regex(/^[a-f\d]{24}$/i, "Choose a package"),
  eventType: z.enum(EVENT_TYPES),
  eventDate: z.iso.date("Choose an event date"),
  location: z.string().trim().min(8, "Enter the full venue address").max(240),
  guests: z.number().int("Guest count must be a whole number").min(1).max(10_000),
  contactPhone: z.string().trim().regex(/^\+?[\d\s-]{10,16}$/, "Enter a valid phone number"),
  instructions: z.string().trim().max(1000).default(""),
});

/** Every lookup includes customerId, so one customer can never reach another's booking. */
const mine = async (id: unknown, customerId: string) =>
  found(await Booking.findOne({ _id: objectId(id), customerId }), "Booking");

customerRouter.get("/overview", async (req, res) => {
  const { id } = currentUser(req);
  const [stats, recent] = await Promise.all([
    bookingStats({ customerId: id }),
    Booking.find({ customerId: id }).sort({ createdAt: -1 }).limit(5).lean(),
  ]);
  res.json({ ...stats, recent });
});

customerRouter.get("/bookings", async (req, res) => {
  res.json(await Booking.find({ customerId: currentUser(req).id }).sort({ createdAt: -1 }).lean());
});

customerRouter.post("/bookings", async (req, res) => {
  const user = currentUser(req);
  const body = parse(bookingInput, req.body);
  const pkg = found(
    await Package.findOne({ _id: body.packageId, isDeleted: false, visible: true, available: true, managerId: { $nin: await inactiveManagerIds() } })
      .populate<{ category: { name: string } | null }>("category", "name"),
    "Package",
  );
  if (body.guests < pkg.minGuests) throw new HttpError(400, `This package needs at least ${pkg.minGuests} guests.`);
  if (daysUntil(body.eventDate) < MIN_NOTICE_DAYS) throw new HttpError(400, `Choose a date at least ${MIN_NOTICE_DAYS} days from today.`);
  const totalAmount = calculateTotal(pkg.pricePerPerson, body.guests);
  if (totalAmount > MAX_TOTAL_BDT) throw new HttpError(400, "Online bookings are limited to 9,99,999 BDT. Contact us for larger events.");

  const booking = await Booking.create({
    ...body,
    customerId: user.id,
    customerName: user.name,
    customerEmail: user.email,
    managerId: pkg.managerId,
    packageId: pkg._id,
    totalAmount,
    snapshot: {
      name: pkg.name, image: pkg.images[0], category: pkg.category?.name, description: pkg.description,
      pricePerPerson: pkg.pricePerPerson, minGuests: pkg.minGuests, menu: pkg.menu,
    },
    history: [{ status: "pending", at: new Date() }],
  });
  const total = `${totalAmount.toLocaleString("en-IN")} BDT`;
  await Promise.all([
    notify(user.id, "Quotation ready", `${pkg.name} for ${body.guests} guests comes to ${total}.`, `/dashboard/customer/bookings/${booking._id}`),
    notify(pkg.managerId, "New booking request", `${user.name} requested ${pkg.name} on ${body.eventDate}.`, `/dashboard/manager/bookings/${booking._id}`),
  ]);
  res.status(201).json(booking);
});

customerRouter.get("/bookings/:id", async (req, res) => {
  const booking = await mine(req.params.id, currentUser(req).id);
  const [payments, review] = await Promise.all([
    Payment.find({ bookingId: booking._id }).sort({ createdAt: -1 }).lean(),
    Review.findOne({ bookingId: booking._id }).lean(),
  ]);
  res.json({ ...booking.toObject(), payments, review });
});

customerRouter.patch("/bookings/:id/cancel", async (req, res) => {
  const { id } = currentUser(req);
  const booking = await Booking.findOneAndUpdate(
    { _id: objectId(req.params.id), customerId: id, status: "pending" },
    { status: "cancelled", $push: { history: { status: "cancelled", at: new Date(), note: "Cancelled by customer" } } },
    { returnDocument: "after" },
  );
  if (!booking) throw new HttpError(409, "Only a pending request can be cancelled.");
  await notify(booking.managerId, "Request cancelled", `${booking.customerName} cancelled ${booking.snapshot?.name}.`, `/dashboard/manager/bookings/${booking._id}`);
  res.json(booking);
});

customerRouter.post("/bookings/:id/review", async (req, res) => {
  const user = currentUser(req);
  const body = parse(z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().min(10, "Write at least 10 characters").max(600) }), req.body);
  const booking = await mine(req.params.id, user.id);
  if (booking.status !== "completed") throw new HttpError(409, "You can review a booking once it is completed.");
  if (await Review.exists({ bookingId: booking._id })) throw new HttpError(409, "You already reviewed this booking.");
  res.status(201).json(await Review.create({ ...body, bookingId: booking._id, packageId: booking.packageId, customerId: user.id, customerName: user.name }));
});

customerRouter.post("/bookings/:id/issue", async (req, res) => {
  const user = currentUser(req);
  const body = parse(z.object({ message: z.string().trim().min(10, "Describe the problem").max(1000) }), req.body);
  const booking = await mine(req.params.id, user.id);
  await Issue.create({ ...body, bookingId: booking._id, customerId: user.id, customerName: user.name });
  res.status(201).json({ message: "Issue reported." });
});

customerRouter.post("/bookings/:id/checkout", async (req, res) => {
  const booking = await mine(req.params.id, currentUser(req).id);
  res.json({ url: await startCheckout(booking) });
});

customerRouter.post("/payments/confirm", async (req, res) => {
  const { sessionId } = parse(z.object({ sessionId: z.string().startsWith("cs_").max(200) }), req.body);
  found(await Payment.exists({ stripeSessionId: sessionId, customerId: currentUser(req).id }), "Payment");
  res.json(await settleSession(sessionId));
});

customerRouter.get("/payments", async (req, res) => {
  res.json(await Payment.find({ customerId: currentUser(req).id }).sort({ createdAt: -1 }).lean());
});
