/** Loads demo accounts, categories and packages. Safe to run more than once. */
import mongoose from "mongoose";
import { auth } from "../auth.js";
import { authClient, connectDb } from "../db.js";
import { Booking, Category, Package, User } from "../models.js";
import { calculateTotal } from "../lib/rules.js";

const adminPassword = process.env.SEED_ADMIN_PASSWORD;
const demoPassword = process.env.SEED_DEMO_PASSWORD;
if (!adminPassword || !demoPassword) throw new Error("Set SEED_ADMIN_PASSWORD and SEED_DEMO_PASSWORD in .env first.");

const photo = (id: string) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=1200&q=75`;
const PHOTOS = {
  chafing: photo("1555244162-803834f70033"),
  table: photo("1511795409834-ef04bbd61622"),
  spread: photo("1576842546422-60562b9242ae"),
  wooden: photo("1740047602722-b4993b79e4b7"),
  salads: photo("1769638913559-c8c6984428fe"),
  queue: photo("1773409414133-9c5d141cb4c5"),
  chef: photo("1763376360111-3597e5877517"),
  boxes: photo("1672826979217-7156a305acf5"),
  sandwiches: photo("1633424411431-5eb8d0e96488"),
};

await connectDb();

async function account(email: string, name: string, password: string, extra: Record<string, unknown>) {
  const existing = await User.findOne({ email });
  if (!existing) await auth.api.signUpEmail({ body: { email, name, password } });
  // Re-running the seed resets the demo password, so a changed .env value takes effect.
  else await auth.api.setPassword({ body: { userId: String(existing._id), newPassword: password } });
  return (await User.findOneAndUpdate({ email }, extra, { returnDocument: "after" }))!;
}

await account("admin@caterpro.test", "Platform Admin", adminPassword, { role: "admin" });
const manager = await account("manager@caterpro.test", "Nusrat Karim", demoPassword, {
  role: "manager", phone: "01700000000", businessName: "Dawat Kitchen (demo)",
  businessDescription: "A demonstration catering business for trying out CaterPro.", businessAddress: "Uttara, Dhaka",
});
const customer = await account("customer@caterpro.test", "Demo Customer", demoPassword, { phone: "01800000000" });

const categories = new Map<string, mongoose.Types.ObjectId>();
for (const [name, description, image] of [
  ["Wedding Catering", "Holud, biye and boubhat feasts served in full courses.", PHOTOS.table],
  ["Corporate Catering", "Boxed lunches and buffets for meetings and launches.", PHOTOS.boxes],
  ["Birthday Party Catering", "Snacks, mains and dessert for all ages.", PHOTOS.sandwiches],
  ["Outdoor Event Catering", "Live counters and buffets for lawns and picnics.", PHOTOS.queue],
  ["Family Gathering Catering", "Home style platters for eid, aqiqah and reunions.", PHOTOS.wooden],
]) {
  const doc = await Category.findOneAndUpdate({ name }, { name, description, image }, { upsert: true, returnDocument: "after" });
  categories.set(name, doc!._id);
}

type Item = [string, "Appetizer" | "Main Course" | "Dessert" | "Beverage", string];
const packages: [string, string, number, number, string[], string, Item[]][] = [
  ["Royal Kacchi Wedding Feast", "Wedding Catering", 850, 100, [PHOTOS.chafing, PHOTOS.table], "A full biye menu built around mutton kacchi cooked in sealed pots.", [
    ["Chicken roast", "Appetizer", "Ghee roasted quarter with fried onion."], ["Mutton kacchi biryani", "Main Course", "Kalijira rice layered with marinated mutton and potato."],
    ["Jali kabab", "Main Course", "Beef mince kabab in an egg lattice."], ["Firni", "Dessert", "Ground rice pudding set in clay cups."], ["Borhani", "Beverage", "Spiced yogurt drink with mint."]]],
  ["Holud Evening Spread", "Wedding Catering", 520, 60, [PHOTOS.spread, PHOTOS.salads], "Lighter food for a long evening of music and turmeric.", [
    ["Fuchka counter", "Appetizer", "Crisp shells filled to order."], ["Morog polao", "Main Course", "Aromatic rice with country chicken."], ["Mishti doi", "Dessert", "Sweet set yogurt."], ["Lemon mint cooler", "Beverage", "Fresh lime, mint and black salt."]]],
  ["Boardroom Lunch Box", "Corporate Catering", 320, 20, [PHOTOS.boxes], "Individually packed lunches that arrive labelled and on time.", [
    ["Garden salad", "Appetizer", "Cucumber, carrot and lemon dressing."], ["Chicken fried rice", "Main Course", "With chilli chicken and vegetables."], ["Sandesh", "Dessert", "Two pieces of fresh chhana sweet."], ["Bottled water", "Beverage", "500 ml."]]],
  ["Little Stars Birthday Table", "Birthday Party Catering", 450, 30, [PHOTOS.sandwiches, PHOTOS.boxes], "Finger food children like and a main course adults stay for.", [
    ["Mini sandwiches", "Appetizer", "Chicken mayo and egg."], ["Chicken wings", "Appetizer", "Mild honey glaze."], ["Pasta bake", "Main Course", "Creamy chicken penne."], ["Cupcakes", "Dessert", "Vanilla and chocolate."], ["Mango juice", "Beverage", "Chilled."]]],
  ["Lawn Grill Picnic", "Outdoor Event Catering", 680, 50, [PHOTOS.queue, PHOTOS.chef], "Live grill and buffet set up on your lawn or resort.", [
    ["Corn chaat", "Appetizer", "Charred corn with lime."], ["Grilled chicken", "Main Course", "Charcoal grilled, served with naan."], ["Vegetable khichuri", "Main Course", "Moong dal and seasonal vegetables."], ["Seasonal fruit", "Dessert", "Cut fresh on site."], ["Iced tea", "Beverage", "Lemon."]]],
  ["Family Dawat Platter", "Family Gathering Catering", 390, 25, [PHOTOS.wooden], "The dishes a family table expects, cooked in small batches.", [
    ["Shami kabab", "Appetizer", "Beef and chana dal patties."], ["Plain polao", "Main Course", "Chinigura rice with ghee."], ["Beef rezala", "Main Course", "Slow cooked in a yogurt gravy."], ["Payesh", "Dessert", "Date jaggery rice pudding."]]],
];

for (const [name, category, pricePerPerson, minGuests, images, description, items] of packages) {
  await Package.updateOne(
    { managerId: String(manager._id), name },
    { $setOnInsert: {
      name, description, pricePerPerson, minGuests, images, category: categories.get(category), managerId: String(manager._id), featured: true,
      additionalInfo: "Price includes cooking, serving staff and disposable tableware within Dhaka and Gazipur.",
      menu: items.map(([n, c, d]) => ({ name: n, category: c, description: d })),
    } },
    { upsert: true },
  );
}

// One completed, unpaid booking so the payment flow can be tried straight away.
if (!(await Booking.exists({ customerId: String(customer._id) }))) {
  const pkg = (await Package.findOne({ name: "Family Dawat Platter" }))!;
  await Booking.create({
    customerId: String(customer._id), customerName: customer.name, customerEmail: customer.email, contactPhone: "01800000000",
    managerId: pkg.managerId, packageId: pkg._id, eventType: "Family gathering", eventDate: new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10),
    location: "House 12, Road 4, Sector 7, Uttara", guests: 30, totalAmount: calculateTotal(pkg.pricePerPerson, 30), status: "completed",
    snapshot: { name: pkg.name, image: pkg.images[0], category: "Family Gathering Catering", description: pkg.description, pricePerPerson: pkg.pricePerPerson, minGuests: pkg.minGuests, menu: pkg.menu },
    history: ["pending", "confirmed", "preparation", "in_progress", "completed"].map((status) => ({ status, at: new Date() })),
  });
}

await mongoose.disconnect();
await authClient.close();
console.log("Seeded. Admin: admin@caterpro.test, manager: manager@caterpro.test, customer: customer@caterpro.test");
