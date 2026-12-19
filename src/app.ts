import { toNodeHandler } from "better-auth/node";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import { auth } from "./auth.js";
import { connectDb } from "./db.js";
import { env } from "./env.js";
import { errorHandler, notFound } from "./middleware.js";
import { settleSession, stripe } from "./lib/payments.js";
import { adminRouter } from "./routes/admin.js";
import { aiRouter } from "./routes/ai.js";
import { customerRouter } from "./routes/customer.js";
import { managerRouter } from "./routes/manager.js";
import { publicRouter } from "./routes/public.js";

export const app = express();
app.set("trust proxy", 1);
app.use(helmet());
app.use(cors({ origin: env.clientUrl, credentials: true }));
app.use(morgan("tiny"));
app.get("/", (_req, res) => { res.json({ service: "CaterPro API", ok: true }); });
app.use(async (_req, _res, next) => { await connectDb(); next(); });

// Both of these need the raw body, so they come before express.json().
app.all("/api/auth/{*path}", toNodeHandler(auth));
app.post("/api/payments/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  if (!env.stripeWebhookSecret) return void res.status(503).end();
  let event;
  try {
    event = stripe().webhooks.constructEvent(req.body, req.headers["stripe-signature"] as string, env.stripeWebhookSecret);
  } catch {
    return void res.status(400).json({ message: "Invalid signature." });
  }
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.expired") {
    await settleSession(event.data.object.id);
  }
  res.json({ received: true });
});

app.use(express.json({ limit: "100kb" }));
app.use("/api/ai", aiRouter);
app.use("/api/customer", customerRouter);
app.use("/api/manager", managerRouter);
app.use("/api/admin", adminRouter);
app.use("/api", publicRouter);
app.use(notFound);
app.use(errorHandler);
