import "dotenv/config";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing environment variable ${name}. See .env.example.`);
  return value;
}

export const env = {
  port: Number(process.env.PORT ?? 5000),
  clientUrl: required("CLIENT_URL").replace(/\/$/, ""),
};
