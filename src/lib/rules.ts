/** Pure business rules. No database or network access, so they are unit tested directly. */

export const BOOKING_STATUSES = [
  "pending", "confirmed", "preparation", "in_progress", "completed", "rejected", "cancelled",
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const PAYMENT_STATUSES = ["pending", "paid", "failed", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const EVENT_TYPES = ["Wedding", "Holud", "Corporate", "Birthday", "Family gathering", "Outdoor", "Other"] as const;
export const FOOD_CATEGORIES = ["Appetizer", "Main Course", "Dessert", "Beverage"] as const;

/** Stripe accepts at most eight digits in paisa. */
export const MAX_TOTAL_BDT = 999_999;
export const MIN_NOTICE_DAYS = 3;

export function calculateTotal(pricePerPerson: number, guests: number) {
  return Math.round(pricePerPerson * guests * 100) / 100;
}

/** What the catering manager may move a booking to from each status. */
const MANAGER_TRANSITIONS: Partial<Record<BookingStatus, BookingStatus[]>> = {
  pending: ["confirmed", "rejected"],
  confirmed: ["preparation"],
  preparation: ["in_progress"],
  in_progress: ["completed"],
};

export function canManagerMove(from: BookingStatus, to: BookingStatus) {
  return MANAGER_TRANSITIONS[from]?.includes(to) ?? false;
}

export function canPay(booking: { status: BookingStatus; paymentStatus: PaymentStatus }) {
  return booking.status === "completed" && (booking.paymentStatus === "pending" || booking.paymentStatus === "failed");
}

/** Today in Bangladesh as YYYY-MM-DD. */
export function dhakaToday(now = new Date()) {
  return new Date(now.getTime() + 6 * 3600_000).toISOString().slice(0, 10);
}

export function daysUntil(eventDate: string, now = new Date()) {
  return Math.round((Date.parse(eventDate) - Date.parse(dhakaToday(now))) / 86_400_000);
}

export function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
