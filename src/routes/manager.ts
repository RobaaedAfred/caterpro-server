import { Router } from "express";
import { z } from "zod";
import { currentUser, found, HttpError, objectId, parse, requireAuth, requireRole } from "../middleware.js";
import { Booking, Category, Package, Payment } from "../models.js";
import { canManagerMove, type BookingStatus } from "../lib/rules.js";
import { bookingStats, notify, packageInput } from "../lib/shared.js";

export const managerRouter = Router();
managerRouter.use(requireAuth, requireRole("manager"));

const ownPackage = async (id: unknown, managerId: string) =>
  found(await Package.findOne({ _id: objectId(id), managerId, isDeleted: false }), "Package");

managerRouter.get("/overview", async (req, res) => {
  const { id } = currentUser(req);
  const [stats, totalPackages, recent] = await Promise.all([
    bookingStats({ managerId: id }),
    Package.countDocuments({ managerId: id, isDeleted: false }),
    Booking.find({ managerId: id }).sort({ createdAt: -1 }).limit(5).lean(),
  ]);
  res.json({ ...stats, totalPackages, recent });
});

managerRouter.get("/packages", async (req, res) => {
  res.json(await Package.find({ managerId: currentUser(req).id, isDeleted: false }).sort({ createdAt: -1 }).populate("category", "name").lean());
});

managerRouter.post("/packages", async (req, res) => {
  const body = parse(packageInput, req.body);
  found(await Category.exists({ _id: body.category }), "Category");
  res.status(201).json(await Package.create({ ...body, managerId: currentUser(req).id }));
});

managerRouter.put("/packages/:id", async (req, res) => {
  const body = parse(packageInput, req.body);
  found(await Category.exists({ _id: body.category }), "Category");
  const pkg = await ownPackage(req.params.id, currentUser(req).id);
  pkg.set(body);
  res.json(await pkg.save());
});

// Soft delete: existing bookings keep their snapshot and reference.
managerRouter.delete("/packages/:id", async (req, res) => {
  const pkg = await ownPackage(req.params.id, currentUser(req).id);
  pkg.isDeleted = true;
  await pkg.save();
  res.json({ ok: true });
});

managerRouter.get("/bookings", async (req, res) => {
  res.json(await Booking.find({ managerId: currentUser(req).id }).sort({ createdAt: -1 }).lean());
});

managerRouter.get("/bookings/:id", async (req, res) => {
  const booking = found(await Booking.findOne({ _id: objectId(req.params.id), managerId: currentUser(req).id }).lean(), "Booking");
  res.json({ ...booking, payments: await Payment.find({ bookingId: booking._id }).sort({ createdAt: -1 }).lean() });
});

managerRouter.patch("/bookings/:id/status", async (req, res) => {
  const { id: managerId } = currentUser(req);
  const { status } = parse(z.object({ status: z.enum(["confirmed", "rejected", "preparation", "in_progress", "completed"]) }), req.body);
  const current = found(await Booking.findOne({ _id: objectId(req.params.id), managerId }), "Booking");
  if (!canManagerMove(current.status as BookingStatus, status)) {
    throw new HttpError(409, `A ${current.status.replace("_", " ")} booking cannot move to ${status.replace("_", " ")}.`);
  }
  // Filtering on the old status stops two tabs from applying conflicting updates.
  const booking = await Booking.findOneAndUpdate(
    { _id: current._id, status: current.status },
    { status, $push: { history: { status, at: new Date() } } },
    { returnDocument: "after" },
  );
  if (!booking) throw new HttpError(409, "This booking changed. Refresh and try again.");
  const titles = {
    confirmed: "Booking accepted", rejected: "Booking rejected", preparation: "Preparation started",
    in_progress: "Your event is in progress", completed: "Event completed. Payment is now open",
  };
  await notify(booking.customerId, titles[status], `${booking.snapshot?.name} on ${booking.eventDate}.`, `/dashboard/customer/bookings/${booking._id}`);
  res.json(booking);
});

managerRouter.get("/payments", async (req, res) => {
  const { id } = currentUser(req);
  const [payments, stats, awaiting] = await Promise.all([
    Payment.find({ managerId: id }).sort({ createdAt: -1 }).lean(),
    bookingStats({ managerId: id }),
    Booking.find({ managerId: id, status: "completed", paymentStatus: { $in: ["pending", "failed"] } }).sort({ eventDate: 1 }).lean(),
  ]);
  res.json({ payments, awaiting, received: stats.revenue, outstanding: stats.awaitingAmount, transactions: stats.transactions });
});
