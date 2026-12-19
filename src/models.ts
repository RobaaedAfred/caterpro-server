import mongoose, { Schema, type InferSchemaType } from "mongoose";
import { BOOKING_STATUSES, FOOD_CATEGORIES, PAYMENT_STATUSES } from "./lib/rules.js";

const { ObjectId } = Schema.Types;
const opts = { timestamps: true } as const;

/** Better Auth owns this collection; the model only reads and updates it. */
const userSchema = new Schema(
  {
    name: String, email: String, image: String, phone: String, address: String,
    role: { type: String, enum: ["admin", "manager", "customer"], default: "customer" },
    active: { type: Boolean, default: true },
    businessName: String, businessDescription: String, businessImage: String, businessAddress: String,
    createdAt: Date,
  },
  { collection: "user", versionKey: false },
);

const categorySchema = new Schema(
  { name: { type: String, required: true, unique: true }, description: { type: String, required: true }, image: { type: String, required: true } },
  opts,
);

const menuItemSchema = new Schema(
  {
    name: { type: String, required: true },
    description: { type: String, required: true },
    category: { type: String, enum: FOOD_CATEGORIES, required: true },
    image: String,
  },
  { _id: true },
);

const packageSchema = new Schema(
  {
    managerId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    description: { type: String, required: true },
    category: { type: ObjectId, ref: "Category", required: true },
    images: { type: [String], required: true },
    pricePerPerson: { type: Number, required: true, min: 1 },
    minGuests: { type: Number, required: true, min: 1 },
    menu: { type: [menuItemSchema], default: [] },
    additionalInfo: { type: String, default: "" },
    available: { type: Boolean, default: true },
    visible: { type: Boolean, default: true },
    featured: { type: Boolean, default: false },
    isDeleted: { type: Boolean, default: false },
  },
  opts,
);

const bookingSchema = new Schema(
  {
    customerId: { type: String, required: true, index: true },
    managerId: { type: String, required: true, index: true },
    packageId: { type: ObjectId, ref: "Package", required: true },
    /** Frozen copy of what the customer agreed to, so later package edits never rewrite history. */
    snapshot: {
      name: String, image: String, category: String, description: String,
      pricePerPerson: Number, minGuests: Number, menu: [menuItemSchema],
    },
    customerName: String, customerEmail: String, contactPhone: String,
    eventType: { type: String, required: true },
    eventDate: { type: String, required: true },
    location: { type: String, required: true },
    guests: { type: Number, required: true },
    instructions: { type: String, default: "" },
    totalAmount: { type: Number, required: true },
    status: { type: String, enum: BOOKING_STATUSES, default: "pending", index: true },
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, default: "pending" },
    paidAt: Date,
    history: [{ _id: false, status: String, at: Date, note: String }],
  },
  opts,
);

const paymentSchema = new Schema(
  {
    transactionId: { type: String, required: true, unique: true },
    bookingId: { type: ObjectId, ref: "Booking", required: true },
    customerId: { type: String, required: true, index: true },
    managerId: { type: String, required: true, index: true },
    customerName: String,
    packageName: String,
    amount: { type: Number, required: true },
    method: { type: String, default: "Card (Stripe)" },
    status: { type: String, enum: PAYMENT_STATUSES, default: "pending" },
    stripeSessionId: { type: String, index: true },
    stripePaymentIntentId: String,
    checkoutUrl: String,
    paidAt: Date,
  },
  opts,
);
/** At most one open or successful payment per booking, enforced by the database. */
paymentSchema.index(
  { bookingId: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ["pending", "paid"] } } },
);

const reviewSchema = new Schema(
  {
    bookingId: { type: ObjectId, required: true, unique: true },
    packageId: { type: ObjectId, required: true, index: true },
    customerId: String, customerName: String,
    rating: { type: Number, min: 1, max: 5, required: true },
    comment: { type: String, required: true },
  },
  opts,
);

const notificationSchema = new Schema(
  { userId: { type: String, required: true, index: true }, title: String, body: String, link: String, read: { type: Boolean, default: false } },
  opts,
);

const issueSchema = new Schema(
  {
    bookingId: { type: ObjectId, ref: "Booking", required: true },
    customerId: String, customerName: String,
    message: { type: String, required: true },
    status: { type: String, enum: ["open", "resolved"], default: "open" },
    resolution: String,
  },
  opts,
);

const messageSchema = new Schema({ name: String, email: String, topic: String, message: String }, opts);

export const User = mongoose.model("User", userSchema);
export const Category = mongoose.model("Category", categorySchema);
export const Package = mongoose.model("Package", packageSchema);
export const Booking = mongoose.model("Booking", bookingSchema);
export const Payment = mongoose.model("Payment", paymentSchema);
export const Review = mongoose.model("Review", reviewSchema);
export const Notification = mongoose.model("Notification", notificationSchema);
export const Issue = mongoose.model("Issue", issueSchema);
export const Message = mongoose.model("Message", messageSchema);

export type BookingDoc = mongoose.HydratedDocument<InferSchemaType<typeof bookingSchema>>;
