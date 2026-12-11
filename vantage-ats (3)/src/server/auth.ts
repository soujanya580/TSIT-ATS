import { AsyncLocalStorage } from 'async_hooks';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Request } from 'express';
import { Pool } from 'pg';
import Database from 'better-sqlite3';
import { APIError, betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { fromNodeHeaders } from 'better-auth/node';
import type { AuthUser, UserRole } from '../types/ats';

export const ADMIN_SESSION_TTL_SECONDS = 8 * 60 * 60; // 8 hours
export const STANDARD_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

const IS_VERCEL = Boolean(process.env.VERCEL);
const IS_PRODUCTION = process.env.NODE_ENV === 'production' || IS_VERCEL;

export interface RegisterContextPayload {
  role: UserRole;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  companyId?: string;
  organization?: string;
}

export interface LoginContextPayload {
  expectedRole?: UserRole;
  ip?: string;
  userAgent?: string;
}

export interface AuthSessionRecord {
  id: string;
  userId: string;
  token?: string;
  expiresAt: Date | string;
  createdAt: Date | string;
  updatedAt?: Date | string;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface BetterAuthUserRecord {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
  role?: string | null;
  approvalStatus?: string | null;
  companyId?: string | null;
  organization?: string | null;
}

interface AuthEventHooks {
  onSessionCreated?: (session: AuthSessionRecord, user: BetterAuthUserRecord, meta?: LoginContextPayload) => Promise<void> | void;
  onSessionDeleted?: (session: AuthSessionRecord, user?: BetterAuthUserRecord | null) => Promise<void> | void;
}

export const registerContextStorage = new AsyncLocalStorage<RegisterContextPayload>();
export const loginContextStorage = new AsyncLocalStorage<LoginContextPayload>();

const authEventHooks: AuthEventHooks = {};

export function setAuthEventHooks(hooks: AuthEventHooks) {
  authEventHooks.onSessionCreated = hooks.onSessionCreated;
  authEventHooks.onSessionDeleted = hooks.onSessionDeleted;
}

function normalizeOrigin(raw: string | undefined): string | null {
  const val = (raw || '').trim();
  if (!val) return null;
  const withProto = /^https?:\/\//i.test(val) ? val : `https://${val}`;
  try {
    return new URL(withProto).origin;
  } catch {
    return null;
  }
}

function extractHost(raw: string | undefined): string | null {
  const origin = normalizeOrigin(raw);
  if (!origin) return null;
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}

export function getAllowedOriginsAndHosts(): {
  fallbackUrl: string;
  allowedHosts: string[];
  trustedOrigins: string[];
} {
  const envOrigins = [
    normalizeOrigin(process.env.APP_URL),
    normalizeOrigin(process.env.VERCEL_PROJECT_PRODUCTION_URL),
    normalizeOrigin(process.env.VERCEL_URL),
  ].filter((x): x is string => Boolean(x));

  const fallbackUrl =
    envOrigins[0] ||
    (IS_VERCEL ? 'https://vantage-ats.vercel.app' : 'http://localhost:3000');

  const allowedHosts = Array.from(
    new Set(
      [
        'localhost:3000',
        '127.0.0.1:3000',
        '*.vercel.app',
        '*.run.app',
        '*.onrender.com',
        extractHost(process.env.APP_URL),
        extractHost(process.env.VERCEL_PROJECT_PRODUCTION_URL),
        extractHost(process.env.VERCEL_URL),
      ].filter((x): x is string => Boolean(x))
    )
  );

  const trustedOrigins = Array.from(
    new Set([
      ...envOrigins,
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      'https://*.vercel.app',
      'https://*.run.app',
      'https://*.onrender.com',
    ])
  );

  return { fallbackUrl, allowedHosts, trustedOrigins };
}

function createDatabaseHandle(): Pool | Database.Database | undefined {
  const dbUrl = (process.env.DATABASE_URL || '').trim();
  if (dbUrl) {
    const isLocalPg = /localhost|127\.0\.0\.1/.test(dbUrl);
    const sslDisabled = /sslmode=disable/i.test(dbUrl);
    return new Pool({
      connectionString: dbUrl,
      max: 5,
      ssl: !isLocalPg && !sslDisabled ? { rejectUnauthorized: false } : undefined,
    });
  }

  if (IS_VERCEL) {
    // Do not read or write local files on Vercel; ensureAuthReady will surface a clear config error
    return undefined;
  }

  const dataDir = path.resolve(process.cwd(), '.vantage-data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const sqlitePath = path.resolve(dataDir, 'auth.db');
  const db = new Database(sqlitePath);
  db.pragma('journal_mode = WAL');
  return db;
}

const databaseHandle = createDatabaseHandle();
async function countAdminsDirect(): Promise<number> {
  if (!databaseHandle) return 0;
  if ('prepare' in databaseHandle && typeof databaseHandle.prepare === 'function') {
    const row = databaseHandle
      .prepare('SELECT COUNT(*) AS cnt FROM "user" WHERE "role" = ?')
      .get('admin') as { cnt?: number } | undefined;
    return Number(row?.cnt || 0);
  }
  const pool = databaseHandle as Pool;
  const res = await pool.query('SELECT COUNT(*)::int AS cnt FROM "user" WHERE "role" = $1', [
    'admin',
  ]);
  return Number(res.rows[0]?.cnt || 0);
}

async function findUserByIdDirect(userId: string): Promise<BetterAuthUserRecord | null> {
  if (!databaseHandle || !userId) return null;
  if ('prepare' in databaseHandle && typeof databaseHandle.prepare === 'function') {
    const row = databaseHandle
      .prepare('SELECT * FROM "user" WHERE "id" = ? LIMIT 1')
      .get(userId) as BetterAuthUserRecord | undefined;
    return row || null;
  }
  const pool = databaseHandle as Pool;
  const res = await pool.query('SELECT * FROM "user" WHERE "id" = $1 LIMIT 1', [userId]);
  return (res.rows[0] as BetterAuthUserRecord | undefined) || null;
}

const AUTH_SECRET =
  (process.env.BETTER_AUTH_SECRET || process.env.SESSION_SECRET || '').trim() ||
  crypto.randomBytes(32).toString('hex');

const { fallbackUrl, allowedHosts, trustedOrigins } = getAllowedOriginsAndHosts();

export const auth = betterAuth({
  appName: 'Vantage ATS',
  database: databaseHandle as Pool,
  secret: AUTH_SECRET,
  baseURL: {
    allowedHosts,
    fallback: fallbackUrl,
  },
  basePath: '/api/auth',
  trustedOrigins,
  disabledPaths: ['/sign-up/email', '/sign-in/email'],
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    autoSignIn: false,
  },
  user: {
    additionalFields: {
      role: {
        type: 'string',
        defaultValue: 'user',
        input: false,
      },
      approvalStatus: {
        type: 'string',
        defaultValue: 'approved',
        input: false,
      },
      companyId: {
        type: 'string',
        required: false,
        input: false,
      },
      organization: {
        type: 'string',
        required: false,
        input: false,
      },
    },
  },
  session: {
    expiresIn: STANDARD_SESSION_TTL_SECONDS,
    updateAge: 24 * 60 * 60,
  },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 60,
    customRules: {
      '/sign-in/email': { window: 60, max: 15 },
      '/sign-up/email': { window: 60, max: 15 },
    },
  },
  advanced: {
    trustedProxyHeaders: true,
    useSecureCookies: IS_PRODUCTION,
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
    },
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          const ctx = registerContextStorage.getStore();
          const role: UserRole =
            ctx?.role === 'admin' || ctx?.role === 'client' ? ctx.role : 'user';
          const approvalStatus =
            ctx?.approvalStatus || (role === 'client' ? 'pending' : 'approved');

          if (role === 'admin') {
            const adminCount = await countAdminsDirect();
            if (adminCount > 0) {
              throw new APIError('BAD_REQUEST', {
                message: 'An Admin account already exists for this workspace. Please sign in.',
              });
            }
          }

          return {
            data: {
              ...user,
              role,
              approvalStatus,
              companyId: ctx?.companyId ?? undefined,
              organization: ctx?.organization ?? undefined,
            },
          };
        },
      },
    },
    session: {
      create: {
        before: async (session) => {
          const dbUser = await findUserByIdDirect(session.userId);
          const loginCtx = loginContextStorage.getStore();
          const userRole: UserRole =
            dbUser?.role === 'admin' || dbUser?.role === 'client' ? dbUser.role : 'user';

          if (loginCtx?.expectedRole && userRole !== loginCtx.expectedRole) {
            throw new APIError('UNAUTHORIZED', {
              message: `This email is registered as ${userRole}. Please sign in on the ${userRole} portal.`,
            });
          }

          if (userRole === 'admin') {
            return {
              data: {
                ...session,
                expiresAt: new Date(Date.now() + ADMIN_SESSION_TTL_SECONDS * 1000),
              },
            };
          }

          return { data: session };
        },
        after: async (session) => {
          if (!authEventHooks.onSessionCreated) return;
          const dbUser = await findUserByIdDirect(session.userId);
          if (dbUser) {
            await authEventHooks.onSessionCreated(
              session as unknown as AuthSessionRecord,
              dbUser,
              loginContextStorage.getStore()
            );
          }
        },
      },
      delete: {
        before: async (session) => {
          if (!authEventHooks.onSessionDeleted) return;
          const dbUser = session?.userId ? await findUserByIdDirect(session.userId) : null;
          await authEventHooks.onSessionDeleted(
            session as unknown as AuthSessionRecord,
            dbUser
          );
        },
      },
    },
  },
});

let migrationPromise: Promise<void> | null = null;
let legacyNoticeLogged = false;

export async function ensureAuthReady(): Promise<void> {
  if (IS_VERCEL && !(process.env.DATABASE_URL || '').trim()) {
    throw new Error('DATABASE_URL environment variable is required on Vercel for Better Auth PostgreSQL persistence.');
  }
  if (!migrationPromise) {
    migrationPromise = (async () => {
      const { runMigrations } = await getMigrations(auth.options);
      await runMigrations();
      if (!legacyNoticeLogged) {
        legacyNoticeLogged = true;
        console.log(
          '[Better Auth] Auth tables ready. Note: Legacy scrypt password accounts cannot be reused; please register new accounts.'
        );
      }
    })().catch((err) => {
      migrationPromise = null;
      throw err;
    });
  }
  await migrationPromise;
}

export function mapBetterAuthUserToAuthUser(
  raw: BetterAuthUserRecord,
  profileExtras?: Partial<AuthUser>
): AuthUser {
  const role: UserRole =
    raw.role === 'admin' || raw.role === 'client' ? raw.role : 'user';
  const approvalStatus: AuthUser['approvalStatus'] =
    raw.approvalStatus === 'pending' ||
    raw.approvalStatus === 'approved' ||
    raw.approvalStatus === 'rejected'
      ? raw.approvalStatus
      : role === 'client'
      ? 'pending'
      : 'approved';

  const createdAtIso =
    raw.createdAt instanceof Date
      ? raw.createdAt.toISOString()
      : typeof raw.createdAt === 'string'
      ? raw.createdAt
      : new Date().toISOString();

  return {
    id: raw.id,
    name: raw.name,
    email: raw.email,
    role,
    companyId: raw.companyId ?? profileExtras?.companyId,
    companyName: raw.organization ?? profileExtras?.companyName,
    approved: approvalStatus === 'approved' && role !== 'client' ? true : approvalStatus === 'approved',
    approvalStatus,
    decisionReason: profileExtras?.decisionReason,
    decidedBy: profileExtras?.decidedBy,
    decidedAt: profileExtras?.decidedAt,
    createdAt: createdAtIso,
    lastLoginAt: profileExtras?.lastLoginAt,
    lastLogoutAt: profileExtras?.lastLogoutAt,
    loginCount: profileExtras?.loginCount ?? 0,
  };
}

export async function getBetterAuthSessionFromRequest(req: Request): Promise<{
  user: BetterAuthUserRecord;
  session: AuthSessionRecord;
} | null> {
  await ensureAuthReady();
  const result = await auth.api.getSession({
    headers: fromNodeHeaders(req.headers),
  });
  if (!result || !result.user || !result.session) return null;
  return {
    user: result.user as unknown as BetterAuthUserRecord,
    session: result.session as unknown as AuthSessionRecord,
  };
}

export async function countBetterAuthAdmins(): Promise<number> {
  await ensureAuthReady();
  const authCtx = await auth.$context;
  return await authCtx.adapter.count({
    model: 'user',
    where: [{ field: 'role', value: 'admin' }],
  });
}

export async function findBetterAuthUserByEmail(
  email: string
): Promise<BetterAuthUserRecord | null> {
  await ensureAuthReady();
  const authCtx = await auth.$context;
  return (await authCtx.adapter.findOne({
    model: 'user',
    where: [{ field: 'email', value: email.trim().toLowerCase() }],
  })) as BetterAuthUserRecord | null;
}

export async function findBetterAuthUserById(
  id: string
): Promise<BetterAuthUserRecord | null> {
  await ensureAuthReady();
  const authCtx = await auth.$context;
  return (await authCtx.adapter.findOne({
    model: 'user',
    where: [{ field: 'id', value: id }],
  })) as BetterAuthUserRecord | null;
}

export async function listAllBetterAuthUsers(): Promise<BetterAuthUserRecord[]> {
  await ensureAuthReady();
  const authCtx = await auth.$context;
  const rows = await authCtx.adapter.findMany({
    model: 'user',
    limit: 5000,
  });
  return rows as unknown as BetterAuthUserRecord[];
}

export async function updateBetterAuthUserApproval(
  userId: string,
  approvalStatus: 'pending' | 'approved' | 'rejected'
): Promise<void> {
  await ensureAuthReady();
  const authCtx = await auth.$context;
  await authCtx.adapter.update({
    model: 'user',
    where: [{ field: 'id', value: userId }],
    update: { approvalStatus },
  });
}

export async function revokeAllBetterAuthSessions(): Promise<number> {
  await ensureAuthReady();
  const authCtx = await auth.$context;
  return await authCtx.adapter.deleteMany({
    model: 'session',
    where: [],
  });
}

export function rewriteAdminCookieMaxAge(
  setCookieHeaders: string[],
  role: UserRole
): string[] {
  if (role !== 'admin') return setCookieHeaders;
  return setCookieHeaders.map((cookieStr) => {
    if (!/session_token/i.test(cookieStr)) return cookieStr;
    if (/Max-Age=\d+/i.test(cookieStr)) {
      return cookieStr.replace(/Max-Age=\d+/gi, `Max-Age=${ADMIN_SESSION_TTL_SECONDS}`);
    }
    return `${cookieStr}; Max-Age=${ADMIN_SESSION_TTL_SECONDS}`;
  });
}
