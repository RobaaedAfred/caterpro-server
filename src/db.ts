import mongoose from "mongoose";
import { MongoClient } from "mongodb";
import { env } from "./env.js";

/** Better Auth needs a driver handle at import time; the driver connects lazily. */
export const authClient = new MongoClient(env.mongoUri);
export const authDb = authClient.db(env.mongoDb);

let connecting: Promise<unknown> | null = null;

/** Safe to call on every request (serverless cold starts reuse the promise). */
export function connectDb() {
  connecting ??= mongoose.connect(env.mongoUri, { dbName: env.mongoDb }).catch((error) => {
    connecting = null;
    throw error;
  });
  return connecting;
}
