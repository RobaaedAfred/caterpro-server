import { toNodeHandler } from "better-auth/node";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import { auth } from "./auth.js";
import { connectDb } from "./db.js";
import { env } from "./env.js";
import { errorHandler, notFound } from "./middleware.js";
import { customerRouter } from "./routes/customer.js";
import { publicRouter } from "./routes/public.js";

export const app = express();
app.set("trust proxy", 1);
app.use(helmet());
app.use(cors({ origin: env.clientUrl, credentials: true }));
app.use(morgan("tiny"));
app.get("/", (_req, res) => { res.json({ service: "CaterPro API", ok: true }); });
app.use(async (_req, _res, next) => { await connectDb(); next(); });

app.all("/api/auth/{*path}", toNodeHandler(auth));

app.use(express.json({ limit: "100kb" }));
app.use("/api/customer", customerRouter);
app.use("/api", publicRouter);
app.use(notFound);
app.use(errorHandler);
