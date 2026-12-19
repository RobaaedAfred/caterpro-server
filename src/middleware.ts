import type { ErrorRequestHandler, Request, RequestHandler } from "express";
import { createLocalJWKSet, jwtVerify, errors as joseErrors, type JSONWebKeySet } from "jose";
import mongoose from "mongoose";
import { z } from "zod";
import { auth } from "./auth.js";
import { env } from "./env.js";
import { User } from "./models.js";

export type Role = "admin" | "manager" | "customer";
export interface AuthUser { id: string; name: string; email: string; role: Role; phone?: string | null }

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express { interface Request { user?: AuthUser } }
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

let jwks: ReturnType<typeof createLocalJWKSet> | null = null;
async function keys(refresh = false) {
  if (!jwks || refresh) jwks = createLocalJWKSet((await auth.api.getJwks()) as JSONWebKeySet);
  return jwks;
}

async function verify(token: string) {
  const options = { issuer: env.clientUrl, audience: env.clientUrl };
  try {
    return await jwtVerify(token, await keys(), options);
  } catch (error) {
    if (!(error instanceof joseErrors.JWKSNoMatchingKey)) throw error;
    return jwtVerify(token, await keys(true), options);
  }
}

/** Verifies the Better Auth JWT, then reads role and status fresh so demotion takes effect at once. */
export const requireAuth: RequestHandler = async (req, _res, next) => {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!token) throw new HttpError(401, "Sign in to continue.");
  let subject: string | undefined;
  try {
    subject = (await verify(token)).payload.sub;
  } catch {
    throw new HttpError(401, "Your session has expired. Sign in again.");
  }
  const user = subject && mongoose.isValidObjectId(subject) ? await User.findById(subject).lean() : null;
  if (!user) throw new HttpError(401, "Account not found.");
  if (user.active === false) throw new HttpError(403, "This account is deactivated.");
  req.user = { id: String(user._id), name: user.name ?? "", email: user.email ?? "", role: (user.role ?? "customer") as Role, phone: user.phone };
  next();
};

export const requireRole = (...roles: Role[]): RequestHandler => (req, _res, next) => {
  if (!req.user || !roles.includes(req.user.role)) throw new HttpError(403, "You do not have access to this.");
  next();
};

export function currentUser(req: Request): AuthUser {
  if (!req.user) throw new HttpError(401, "Sign in to continue.");
  return req.user;
}

export function parse<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  throw new HttpError(400, issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message);
}

export function objectId(value: unknown): string {
  if (typeof value !== "string" || !mongoose.isValidObjectId(value)) throw new HttpError(404, "Not found.");
  return value;
}

export function found<T>(value: T, what = "Record"): NonNullable<T> {
  if (!value) throw new HttpError(404, `${what} not found.`);
  return value as NonNullable<T>;
}

export const notFound: RequestHandler = (_req, res) => { res.status(404).json({ message: "Route not found." }); };

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof HttpError) return void res.status(error.status).json({ message: error.message });
  if (error?.code === 11000) return void res.status(409).json({ message: "That already exists." });
  if (error?.type === "entity.parse.failed") return void res.status(400).json({ message: "Invalid request body." });
  console.error(error);
  res.status(500).json({ message: "Something went wrong on our side. Try again." });
};
