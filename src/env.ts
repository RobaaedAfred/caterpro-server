import "dotenv/config";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing environment variable ${name}. See .env.example.`);
  return value;
}

export const env = {
  port: Number(process.env.PORT ?? 5000),
  clientUrl: required("CLIENT_URL").replace(/\/$/, ""),
  mongoUri: required("MONGODB_URI"),
  mongoDb: process.env.MONGODB_DB || "caterpro",
  authSecret: required("BETTER_AUTH_SECRET"),
  googleId: process.env.GOOGLE_CLIENT_ID,
  googleSecret: process.env.GOOGLE_CLIENT_SECRET,
  stripeKey: process.env.STRIPE_SECRET_KEY,
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
  geminiKey: process.env.GEMINI_API_KEY,
  geminiModel: process.env.GEMINI_MODEL || "gemini-3.8-flash",
};
console.log("Gemini key loaded:", Boolean(env.geminiKey), "model:", env.geminiModel);