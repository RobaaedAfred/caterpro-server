import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";

export const app = express();
app.set("trust proxy", 1);
app.use(helmet());
app.use(cors({ origin: "http://localhost:3000", credentials: true }));
app.use(morgan("tiny"));
app.get("/", (_req, res) => { res.json({ service: "CaterPro API", ok: true }); });

app.listen(5000, () => console.log(`CaterPro API on http://localhost:5000`));
