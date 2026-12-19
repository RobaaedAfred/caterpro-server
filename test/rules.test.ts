import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateTotal, canManagerMove, canPay, daysUntil, BOOKING_STATUSES, PAYMENT_STATUSES } from "../src/lib/rules.js";

test("total is price per person times guests", () => {
  assert.equal(calculateTotal(500, 100), 50_000);
  assert.equal(calculateTotal(349.99, 3), 1049.97);
});

test("manager follows the event workflow in order", () => {
  assert.ok(canManagerMove("pending", "confirmed"));
  assert.ok(canManagerMove("pending", "rejected"));
  assert.ok(canManagerMove("confirmed", "preparation"));
  assert.ok(canManagerMove("preparation", "in_progress"));
  assert.ok(canManagerMove("in_progress", "completed"));
});

test("manager cannot skip, reverse, or revive a booking", () => {
  assert.equal(canManagerMove("pending", "completed"), false);
  assert.equal(canManagerMove("confirmed", "completed"), false);
  assert.equal(canManagerMove("completed", "in_progress"), false);
  assert.equal(canManagerMove("cancelled", "confirmed"), false);
});

test("payment opens only for completed, unpaid bookings", () => {
  for (const status of BOOKING_STATUSES)
    for (const paymentStatus of PAYMENT_STATUSES)
      assert.equal(
        canPay({ status, paymentStatus }),
        status === "completed" && (paymentStatus === "pending" || paymentStatus === "failed"),
        `${status}/${paymentStatus}`,
      );
});

test("notice period is counted in Dhaka time", () => {
  const lateEveningUtc = new Date("2026-12-17T20:00:00Z"); // already the 18th in Dhaka
  assert.equal(daysUntil("2026-12-21", lateEveningUtc), 3);
});
