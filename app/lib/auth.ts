import jwt, { JwtPayload } from "jsonwebtoken";
import type { NextRequest } from "next/server";

export class AuthError extends Error {
  constructor(message = "Authentication error") {
    super(message);
    this.name = "AuthError";
  }
}

export class ForbiddenError extends Error {
  constructor(message = "Forbidden") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export interface AuthPayload extends JwtPayload {
  role: string;
  [key: string]: unknown;
}

// ─────────────────────────────────────────────
// JWT Secret — must be set in environment variables
// ─────────────────────────────────────────────
const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
  throw new Error("JWT_SECRET must be set in environment variables!");
}

/**
 * Extracts the auth-token cookie value from a Next.js App Router request.
 */
export function getTokenFromReq(req: NextRequest): string | null {
  // App Router: req.cookies.get(...)
  try {
    const token = req?.cookies?.get?.("auth-token")?.value ?? null;
    if (token) return token;
  } catch (_e) {}

  // Fallback: raw cookie header (useful for tests / edge cases)
  const cookieHeader = req?.headers?.get?.("cookie") ?? null;
  if (!cookieHeader) return null;
  const m = cookieHeader.match(/auth-token=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

/**
 * Verifies the JWT and returns the decoded payload, or throws AuthError.
 */
export function verifyToken(token: string | null): AuthPayload {
  if (!token) throw new AuthError("Missing token");
  try {
    const decoded = jwt.verify(token, JWT_SECRET as string) as AuthPayload;
    return decoded;
  } catch (_err) {
    throw new AuthError("Invalid token");
  }
}

/**
 * Ensures an authenticated user exists and returns the decoded payload.
 */
export function requireAuth(req: NextRequest): AuthPayload {
  const token = getTokenFromReq(req);
  return verifyToken(token);
}

/**
 * Ensures the user has an admin-level role (admin | owner | employee).
 */
export function requireAdmin(req: NextRequest): AuthPayload {
  const decoded = requireAuth(req);
  const ADMIN_ROLES = ["admin", "owner", "employee"];
  if (!ADMIN_ROLES.includes(String(decoded.role).toLowerCase())) {
    throw new ForbiddenError("Admin only");
  }
  return decoded;
}

/**
 * Ensures the user has the owner role specifically.
 */
export function requireOwner(req: NextRequest): AuthPayload {
  const decoded = requireAuth(req);
  if (String(decoded.role).toLowerCase() !== "owner") {
    throw new ForbiddenError("Owner only");
  }
  return decoded;
}

export { JWT_SECRET };
