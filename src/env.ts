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
};
