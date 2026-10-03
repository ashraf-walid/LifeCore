// lib/mongodb.ts
// Singleton MongoDB connection — safe for Next.js serverless/hot-reload

import mongoose, { type ClientSession } from "mongoose";

const MONGODB_URI = process.env.MONGODB_URI;

if (!MONGODB_URI) {
  throw new Error("MONGODB_URI is not defined in environment variables.");
}

const uri: string = MONGODB_URI;

// Extend NodeJS global to cache connection across hot reloads in dev
declare global {
  // eslint-disable-next-line no-var
  var _mongooseCache: {
    conn: typeof mongoose | null;
    promise: Promise<typeof mongoose> | null;
  };
}

const cached = global._mongooseCache ?? { conn: null, promise: null };
global._mongooseCache = cached;

export async function connectDB(): Promise<typeof mongoose> {
  if (cached.conn) return cached.conn;

  if (!cached.promise) {
    cached.promise = mongoose.connect(uri, {
      dbName: "lifecore",
      bufferCommands: false,
    });
  }

  cached.conn = await cached.promise;
  return cached.conn;
}

// ─────────────────────────────────────────────────────────────────────────────
// withTransactionSafe
// ─────────────────────────────────────────────────────────────────────────────
// Runs `fn` inside a MongoDB multi-document transaction when the deployment
// supports it (Atlas / Replica Set / mongos).
//
// Falls back to plain sequential execution when MongoDB is running as a
// standalone node (local dev, Docker without --replSet), which throws:
//   MongoServerError code 20 — "Transaction numbers are only allowed on a
//   replica set member or mongos"
//
// This means:
//   Production (Atlas)  → full ACID atomicity: both docs commit or both roll back.
//   Local standalone    → best-effort sequential execution (same as before).
//
// Usage:
//   const result = await withTransactionSafe(async (session) => {
//     const a = await ModelA.create([payload], { session });
//     const b = await ModelB.create([payload], { session });
//     return { a: a[0], b: b[0] };
//   });
// ─────────────────────────────────────────────────────────────────────────────

// MongoDB server error code for "transactions not supported on standalone"
const STANDALONE_TX_ERROR_CODE = 20;

export async function withTransactionSafe<T>(
  fn: (session: ClientSession | null) => Promise<T>
): Promise<T> {
  const conn = await connectDB();
  const session = await conn.connection.startSession();

  try {
    let result: T;

    await session.withTransaction(async () => {
      result = await fn(session);
    });

    // result is guaranteed to be set if withTransaction resolved
    return result!;
  } catch (err: unknown) {
    const code = (err as { code?: number })?.code;
    const message = (err as { message?: string })?.message ?? "";

    const isStandaloneError =
      code === STANDALONE_TX_ERROR_CODE ||
      message.includes("Transaction numbers are only allowed on a replica set");

    if (isStandaloneError) {
      // Replica Set not available — fall back to non-transactional execution
      return fn(null);
    }

    throw err;
  } finally {
    await session.endSession();
  }
}
