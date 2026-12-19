import type { ErrorRequestHandler, RequestHandler } from "express";

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const notFound: RequestHandler = (_req, res) => { res.status(404).json({ message: "Route not found." }); };

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof HttpError) return void res.status(error.status).json({ message: error.message });
  if (error?.code === 11000) return void res.status(409).json({ message: "That already exists." });
  if (error?.type === "entity.parse.failed") return void res.status(400).json({ message: "Invalid request body." });
  console.error(error);
  res.status(500).json({ message: "Something went wrong on our side. Try again." });
};
