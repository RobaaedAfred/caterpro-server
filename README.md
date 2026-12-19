# CaterPro (server)

Express and MongoDB API for CaterPro, a catering service management platform.

**Live URL:** add after deployment

## Key features
- Better Auth with the MongoDB adapter; JWT verified on every protected route
- Role middleware for admin, manager and customer, with ownership checks on every record
- Booking total calculated from the database price; strict status workflow
- Stripe Checkout with server-side verification; one active payment per booking (unique index)
- Aggregation pipelines for dashboard statistics
- Gemini assistant limited to published packages

## npm packages
express, mongoose, mongodb, better-auth, jose, stripe, @google/genai, zod, cors, helmet, morgan, express-rate-limit, dotenv, typescript, tsx

## Run locally
```bash
cp .env.example .env      # fill in the values
npm install
npm run seed              # demo accounts, categories, packages
npm run dev               # http://localhost:5000
npm test
```
Seed passwords need 8+ characters with upper case, lower case and a number.

Demo logins: `admin@caterpro.test`, `manager@caterpro.test`, `customer@caterpro.test`.

## Setup notes
- **MongoDB:** a free Atlas cluster works. In Network Access, allow your host's IPs.
- **CLIENT_URL:** the exact site origin, with no trailing slash. Sign-in fails if it differs.
- **Google:** authorised redirect URI is `CLIENT_URL/api/auth/callback/google`.
- **Stripe:** use a test key. Test card `4242 4242 4242 4242`, any future date and CVC. Payments are verified when the customer returns. Also add a webhook to `SERVER_URL/api/payments/webhook` (events `checkout.session.completed`, `checkout.session.expired`) so a closed tab does not lose the update.
- **Gemini:** create a key in Google AI Studio. Change `GEMINI_MODEL` if that model is unavailable to you.

## Design decisions
- The brief mentions quotations but also forbids quoting and negotiation. Here the "quotation" is the automatic total, and the customer is notified of it on booking.
- Online bookings are capped at 9,99,999 BDT because of Stripe's amount limit.
- Deleting a package hides it; bookings keep a frozen copy of the price and menu.
- Manager accounts are granted only by an admin.

## Deploy (Vercel)
Import the repository, add the variables from `.env.example`, and deploy. Run `npm run seed` once from your machine against the production database, with `CLIENT_URL` set to the live site.
