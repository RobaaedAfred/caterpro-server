import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { jwt } from "better-auth/plugins";
import { ObjectId } from "mongodb";
import { authDb } from "./db.js";
import { env } from "./env.js";

const profileField = { type: "string", required: false } as const;

export const auth = betterAuth({
  appName: "CaterPro",
  baseURL: env.clientUrl,
  secret: env.authSecret,
  trustedOrigins: [env.clientUrl],
  database: mongodbAdapter(authDb),
  emailAndPassword: { enabled: true, minPasswordLength: 8, maxPasswordLength: 128 },
  socialProviders:
    env.googleId && env.googleSecret ? { google: { clientId: env.googleId, clientSecret: env.googleSecret } } : {},
  user: {
    additionalFields: {
      // input: false stops anyone choosing their own role from the client.
      role: { type: "string", defaultValue: "customer", input: false },
      active: { type: "boolean", defaultValue: true, input: false },
      phone: profileField,
      address: profileField,
      businessName: profileField,
      businessDescription: profileField,
      businessImage: profileField,
      businessAddress: profileField,
    },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      const body = (ctx.body ?? {}) as Record<string, unknown>;
      const newPassword = ctx.path === "/sign-up/email" ? body.password : ctx.path === "/change-password" ? body.newPassword : null;
      if (typeof newPassword === "string" && !(/[a-z]/.test(newPassword) && /[A-Z]/.test(newPassword) && /\d/.test(newPassword))) {
        throw new APIError("BAD_REQUEST", { message: "Password needs an uppercase letter, a lowercase letter and a number." });
      }
      if (ctx.path === "/sign-up/email" || ctx.path === "/update-user") {
        if (typeof body.name === "string" && body.name.trim().length < 2) {
          throw new APIError("BAD_REQUEST", { message: "Enter your full name." });
        }
        for (const key of ["image", "businessImage"]) {
          const url = body[key];
          if (typeof url === "string" && url && !/^https:\/\//.test(url)) {
            throw new APIError("BAD_REQUEST", { message: "Image links must start with https://" });
          }
        }
      }
    }),
  },
  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          const user = await authDb.collection("user").findOne({ _id: new ObjectId(session.userId) });
          if (user?.active === false) {
            throw new APIError("FORBIDDEN", { message: "This account is deactivated. Contact CaterPro support." });
          }
        },
      },
    },
  },
  plugins: [
    jwt({
      jwt: {
        expirationTime: "15m",
        definePayload: ({ user }) => ({ email: user.email, role: (user as { role?: string }).role }),
      },
    }),
  ],
});
