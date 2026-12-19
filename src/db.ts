import mongoose from "mongoose";
import { env } from "./env.js";

let connecting: Promise<unknown> | null = null;

/** Safe to call on every request (serverless cold starts reuse the promise). */
export function connectDb() {
  connecting ??= mongoose.connect(env.mongoUri, { dbName: env.mongoDb }).catch((error) => {
    connecting = null;
    throw error;
  });
  return connecting;
}
