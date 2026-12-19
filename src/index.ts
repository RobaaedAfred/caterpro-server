import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import { env } from "./env.js";

export const app = express();
app.set("trust proxy", 1);
app.use(helmet());
app.use(cors({ origin: env.clientUrl, credentials: true }));
app.use(morgan("tiny"));
app.get("/", (_req, res) => { res.json({ service: "CaterPro API", ok: true }); });

app.listen(env.port, () => console.log(`CaterPro API on http://localhost:${env.port}`));
