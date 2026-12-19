import { randomBytes } from "node:crypto";
import Stripe from "stripe";
import { env } from "../env.js";
import { HttpError } from "../middleware.js";
import { Booking, Payment, type BookingDoc } from "../models.js";
import { canPay, type BookingStatus, type PaymentStatus } from "./rules.js";
import { notify } from "./shared.js";

let client: InstanceType<typeof Stripe> | null = null;
export function stripe() {
  if (!env.stripeKey) throw new HttpError(503, "Online payment is not configured yet.");
  return (client ??= new Stripe(env.stripeKey));
}

/** Records a session's outcome. Safe to call repeatedly, from the webhook or the return page. */
export async function settleSession(sessionId: string) {
  const session = await stripe().checkout.sessions.retrieve(sessionId);
  const payment = await Payment.findOne({ stripeSessionId: session.id });
  if (!payment) throw new HttpError(404, "Payment not found.");

  if (session.payment_status === "paid") {
    if (session.amount_total !== Math.round(payment.amount * 100) || session.currency !== "bdt") {
      throw new HttpError(409, "Paid amount does not match this booking. Contact support.");
    }
    // The status filter means only the first caller performs the transition.
    const updated = await Payment.findOneAndUpdate(
      { _id: payment._id, status: { $in: ["pending", "failed"] } },
      { status: "paid", paidAt: new Date(), stripePaymentIntentId: String(session.payment_intent ?? "") },
      { returnDocument: "after" },
    );
    if (updated) {
      await Booking.updateOne({ _id: payment.bookingId }, { paymentStatus: "paid", paidAt: updated.paidAt });
      const amount = `${updated.amount.toLocaleString("en-IN")} BDT`;
      await Promise.all([
        notify(updated.customerId, "Payment successful", `${amount} received for ${updated.packageName}.`, `/dashboard/customer/bookings/${updated.bookingId}`),
        notify(updated.managerId, "Booking paid", `${updated.customerName} paid ${amount}.`, `/dashboard/manager/bookings/${updated.bookingId}`),
      ]);
    }
  } else if (session.status === "expired") {
    const failed = await Payment.updateOne({ _id: payment._id, status: "pending" }, { status: "failed" });
    if (failed.modifiedCount) await Booking.updateOne({ _id: payment.bookingId, paymentStatus: "pending" }, { paymentStatus: "failed" });
  }
  return Payment.findById(payment._id).lean();
}

/** Returns a Stripe Checkout URL for a completed booking, reusing an open one if present. */
export async function startCheckout(booking: BookingDoc) {
  const state = { status: booking.status as BookingStatus, paymentStatus: booking.paymentStatus as PaymentStatus };
  if (booking.paymentStatus === "paid") throw new HttpError(409, "This booking is already paid.");
  if (!canPay(state)) throw new HttpError(409, "Payment opens after the event is marked Completed.");

  const open = await Payment.findOne({ bookingId: booking._id, status: "pending" });
  if (open) {
    if (open.stripeSessionId) {
      const settled = await settleSession(open.stripeSessionId);
      if (settled?.status === "paid") throw new HttpError(409, "This booking is already paid.");
      if (settled?.status === "pending" && open.checkoutUrl) return open.checkoutUrl;
    } else if (Date.now() - open.createdAt.getTime() < 60_000) {
      throw new HttpError(409, "Checkout is already being prepared. Try again in a moment.");
    } else {
      await Payment.updateOne({ _id: open._id }, { status: "failed" });
    }
  }

  // The unique index rejects a second concurrent insert for the same booking.
  const payment = await Payment.create({
    transactionId: `CP-${Date.now().toString(36).toUpperCase()}-${randomBytes(4).toString("hex").toUpperCase()}`,
    bookingId: booking._id,
    customerId: booking.customerId,
    managerId: booking.managerId,
    customerName: booking.customerName,
    packageName: booking.snapshot?.name,
    amount: booking.totalAmount,
  });
  try {
    const session = await stripe().checkout.sessions.create(
      {
        mode: "payment",
        customer_email: booking.customerEmail ?? undefined,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "bdt",
              unit_amount: Math.round(booking.totalAmount * 100),
              product_data: { name: `${booking.snapshot?.name}, ${booking.guests} guests` },
            },
          },
        ],
        metadata: { bookingId: String(booking._id), transactionId: payment.transactionId },
        success_url: `${env.clientUrl}/dashboard/customer/payment?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${env.clientUrl}/dashboard/customer/bookings/${booking._id}?payment=cancelled`,
      },
      { idempotencyKey: payment.transactionId },
    );
    payment.stripeSessionId = session.id;
    payment.checkoutUrl = session.url;
    await payment.save();
    await Booking.updateOne({ _id: booking._id }, { paymentStatus: "pending" });
    return session.url!;
  } catch (error) {
    await Payment.updateOne({ _id: payment._id }, { status: "failed" });
    throw error;
  }
}
