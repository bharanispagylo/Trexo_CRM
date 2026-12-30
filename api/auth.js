const crypto = require('crypto');
const jwt = require('jsonwebtoken');

// Login check for the whole API, and the "forgot password" codes.

// The only requests that work without a login. Everything else is refused, so new routes are protected by default.
const PUBLIC_ROUTES = new Set([
  'GET /',
  'GET /.well-known/appspecific/com.chrome.devtools.json',
  'POST /api/login',
  'POST /api/browser/login',
  'POST /api/users', // Sign-up; users.js checks the login when an Admin adds a user
  'POST /api/forgot-password/request-otp',
  'POST /api/forgot-password/verify-otp',
  'POST /api/forgot-password/reset-password',
  'GET /api/employee-documents/stream', // Checks its own short-lived token from the URL
  'GET /api/policies/document', // The same
  'GET /api/hr/offer-letter-file', // The same
  'GET /api/hr/onboarding-photo' // The same
]);

// The role of someone who has been offered a job but has not joined. They may only submit their documents
// and handle their offer letter, so every other request is refused for them here.
const PROSPECTIVE_ROLE = 'Prospective';
const isProspective = (user) => String(user?.role || '').trim().toLowerCase() === PROSPECTIVE_ROLE.toLowerCase();
const prospectMayUse = (req, userId) => {
  const path = req.path.toLowerCase();
  const own = `/api/hr/employees/${userId.toLowerCase()}`;
  return path === '/api/change-password' || path.startsWith('/api/employee-documents/') || path === own || path.startsWith(`${own}/`);
};

// A new employee is limited to their onboarding until an Admin finishes it: their own record and checklist,
// documents, the policies (to read and sign them) and the dropdown lists their profile shows
const ONBOARDING_LIFECYCLE = 'Onboarding';
const isAdminRole = (user) => String(user?.role || '').trim().toLowerCase() === 'admin';
const onboardingMayUse = (req, userId) => {
  if (prospectMayUse(req, userId)) return true;
  const key = routeKey(req).toLowerCase();
  return key === 'get /api/hr/lists' || key === 'get /api/policies' || /^get \/api\/policies\/documents\/[^/]+\/link$/.test(key);
};

// The only request a login with a temporary password may make
const PASSWORD_CHANGE_ROUTE = 'POST /api/change-password';

// Express ignores letter case and a trailing slash, so this does too
const routeKey = (req) => `${req.method === 'HEAD' ? 'GET' : req.method} ${req.path.toLowerCase().replace(/(.)\/$/, '$1')}`;
const isPublicRoute = (req) => PUBLIC_ROUTES.has(routeKey(req));

// People who must choose their own password at their next sign-in, such as a new employee with a temporary one.
// A separate table, so the users table and its Prisma model stay as they are.
let passwordChangeSchema = null;
function ensurePasswordChangeSchema(prisma) {
  if (!passwordChangeSchema) {
    passwordChangeSchema = (async () => {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS public.password_change_required (
          user_id TEXT PRIMARY KEY,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`);
      // Only this server may use it, not Supabase's public API
      await prisma.$executeRawUnsafe('ALTER TABLE public.password_change_required ENABLE ROW LEVEL SECURITY');
    })().catch(error => {
      passwordChangeSchema = null;
      throw error;
    });
  }
  return passwordChangeSchema;
}

async function requirePasswordChange(prisma, userId) {
  await ensurePasswordChangeSchema(prisma);
  await prisma.$executeRaw`INSERT INTO public.password_change_required (user_id) VALUES (${userId}) ON CONFLICT (user_id) DO NOTHING`;
}

async function isPasswordChangeRequired(prisma, userId) {
  await ensurePasswordChangeSchema(prisma);
  const rows = await prisma.$queryRaw`SELECT 1 FROM public.password_change_required WHERE user_id = ${userId}`;
  return rows.length > 0;
}

async function clearPasswordChange(prisma, userId) {
  await ensurePasswordChangeSchema(prisma);
  await prisma.$executeRaw`DELETE FROM public.password_change_required WHERE user_id = ${userId}`;
}

// Easy to read and type: no 0/O, 1/l/I
const PASSWORD_CHARACTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
const createTemporaryPassword = () =>
  Array.from({ length: 10 }, () => PASSWORD_CHARACTERS[crypto.randomInt(PASSWORD_CHARACTERS.length)]).join('');

function createLoginGate(prisma, JWT_SECRET) {
  return async (req, res, next) => {
    // Handlers read this header to know who is calling, so only the login below may set it
    delete req.headers['x-user-id'];
    if (isPublicRoute(req)) return next();

    const header = req.headers.authorization || '';
    let payload = null;
    try {
      payload = header.startsWith('Bearer ') ? jwt.verify(header.slice(7).trim(), JWT_SECRET) : null;
    } catch (_) { /* handled below */ }

    let user = null;
    let lifecycle = null;
    // Document links are signed with the same key; `purpose` marks them as not being a login
    if (payload?.userId && !payload.purpose) {
      try {
        const [found, profile] = await Promise.all([
          prisma.user.findUnique({ where: { id: payload.userId }, select: { id: true, status: true, role: true } }),
          prisma.employeeProfile.findUnique({ where: { userId: payload.userId }, select: { lifecycle: true } }).catch(() => null) // The table may not exist yet
        ]);
        user = found;
        lifecycle = profile?.lifecycle || null;
      } catch (error) {
        // Not a 401: that would sign the user out because of a database outage
        console.error('[Auth] Could not check the login:', error.message);
        return res.status(503).json({ error: 'The database is not available. Please try again shortly.' });
      }
    }
    if (!user || user.status !== 'Active') {
      return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
    }
    // Signed in with a temporary password: nothing else until they choose their own
    if (payload.mustChangePassword && routeKey(req) !== PASSWORD_CHANGE_ROUTE) {
      return res.status(403).json({ error: 'Choose a new password before continuing.', code: 'PASSWORD_CHANGE_REQUIRED' });
    }
    if (isProspective(user) && !prospectMayUse(req, user.id)) {
      return res.status(403).json({ error: 'This is not available until you join.', code: 'PROSPECTIVE_EMPLOYEE' });
    }
    if (lifecycle === ONBOARDING_LIFECYCLE && !isAdminRole(user) && !onboardingMayUse(req, user.id)) {
      return res.status(403).json({ error: 'Finish your onboarding first. The rest of the CRM opens once your Admin completes it.', code: 'ONBOARDING_REQUIRED' });
    }
    req.mustChangePassword = Boolean(payload.mustChangePassword);
    req.headers['x-user-id'] = user.id;
    next();
  };
}

const CODE_MINUTES = 10;
const RESET_MINUTES = 5;
const MAX_GUESSES = 5;
const MAX_CODES_PER_HOUR = 5;
const MIN_PASSWORD_LENGTH = 6;

let schemaReady = null;
function ensurePasswordResetSchema(prisma) {
  if (!schemaReady) {
    schemaReady = (async () => {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "public"."password_resets" (
          "email" TEXT PRIMARY KEY,
          "code_hash" TEXT,
          "token_hash" TEXT,
          "guesses" INTEGER NOT NULL DEFAULT 0,
          "codes_sent" INTEGER NOT NULL DEFAULT 1,
          "window_start" TIMESTAMPTZ NOT NULL DEFAULT now(),
          "expires_at" TIMESTAMPTZ NOT NULL
        )
      `);
      // Only this server may read it, not Supabase's public API
      await prisma.$executeRawUnsafe('ALTER TABLE "public"."password_resets" ENABLE ROW LEVEL SECURITY');
    })().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

/**
 * Kept in the database rather than in memory, so the limits hold across server instances and restarts.
 * Each step is a single SQL statement, so parallel requests cannot get extra guesses.
 *
 * @param deps.hashPassword  (plain) => hash
 * @param deps.sendOtpEmail  (to, code) => true when sent
 */
function registerPasswordResetRoutes(app, prisma, { JWT_SECRET, hashPassword, sendOtpEmail }) {
  const hash = (value) => crypto.createHmac('sha256', JWT_SECRET).update(value).digest('hex');
  const normalizeEmail = (email) => String(email ?? '').trim().toLowerCase();

  const route = (path, handler) => app.post(`/api/forgot-password/${path}`, async (req, res) => {
    try {
      await ensurePasswordResetSchema(prisma);
      await handler(req, res);
    } catch (error) {
      console.error(`POST /api/forgot-password/${path} error:`, error);
      res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
  });

  route('request-otp', async (req, res) => {
    const email = normalizeEmail(req.body.email);
    if (!email) return res.status(400).json({ error: 'Email is required' });

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) return res.status(404).json({ error: 'User with this email does not exist.' });

    const code = crypto.randomInt(100000, 1000000).toString();
    // Replaces any earlier code. Changes nothing once the hourly limit is reached.
    const saved = await prisma.$queryRaw`
      INSERT INTO "public"."password_resets" AS r ("email", "code_hash", "expires_at")
      VALUES (${email}, ${hash(`${email}:${code}`)}, now() + make_interval(mins => ${CODE_MINUTES}::int))
      ON CONFLICT ("email") DO UPDATE SET
        "code_hash" = EXCLUDED."code_hash",
        "token_hash" = NULL,
        "guesses" = 0,
        "expires_at" = EXCLUDED."expires_at",
        "codes_sent" = CASE WHEN r."window_start" < now() - interval '1 hour' THEN 1 ELSE r."codes_sent" + 1 END,
        "window_start" = CASE WHEN r."window_start" < now() - interval '1 hour' THEN now() ELSE r."window_start" END
      WHERE r."codes_sent" < ${MAX_CODES_PER_HOUR} OR r."window_start" < now() - interval '1 hour'
      RETURNING "email"
    `;
    if (!saved.length) {
      return res.status(429).json({ error: 'Too many codes requested for this email. Please try again in an hour.' });
    }

    if (!await sendOtpEmail(user.email, code)) {
      return res.status(500).json({ error: 'Failed to send OTP email. Please try again.' });
    }
    res.json({ message: 'OTP verification code has been sent to your email.' });
  });

  route('verify-otp', async (req, res) => {
    const email = normalizeEmail(req.body.email);
    const code = String(req.body.otp ?? '').trim();
    if (!email || !code) return res.status(400).json({ error: 'Email and OTP are required' });

    // Counts the guess before checking it
    const [entry] = await prisma.$queryRaw`
      UPDATE "public"."password_resets" SET "guesses" = "guesses" + 1
      WHERE "email" = ${email} AND "code_hash" IS NOT NULL AND "expires_at" > now() AND "guesses" < ${MAX_GUESSES}
      RETURNING "code_hash" AS "codeHash", "guesses"
    `;
    if (!entry) {
      return res.status(400).json({ error: 'This code has expired or was entered wrongly too many times. Please request a new one.' });
    }
    if (!crypto.timingSafeEqual(Buffer.from(entry.codeHash), Buffer.from(hash(`${email}:${code}`)))) {
      const left = MAX_GUESSES - entry.guesses;
      return res.status(400).json({
        error: left > 0
          ? `Invalid OTP code. You have ${left} ${left === 1 ? 'try' : 'tries'} left.`
          : 'Invalid OTP code. Please request a new one.'
      });
    }

    // The code works once. Only the browser that entered it gets the token needed to set the password.
    const resetToken = crypto.randomBytes(32).toString('hex');
    const used = await prisma.$executeRaw`
      UPDATE "public"."password_resets"
      SET "code_hash" = NULL, "token_hash" = ${hash(resetToken)}, "expires_at" = now() + make_interval(mins => ${RESET_MINUTES}::int)
      WHERE "email" = ${email} AND "code_hash" = ${entry.codeHash}
    `;
    if (!used) return res.status(400).json({ error: 'This code was already used. Please request a new one.' });
    res.json({ message: 'OTP verified successfully. You can now reset your password.', resetToken });
  });

  route('reset-password', async (req, res) => {
    const email = normalizeEmail(req.body.email);
    const { newPassword, confirmPassword, resetToken } = req.body;
    if (!email || !newPassword || !confirmPassword) {
      return res.status(400).json({ error: 'Email, new password, and confirm password are required' });
    }
    if (newPassword !== confirmPassword) return res.status(400).json({ error: 'Passwords do not match.' });
    if (typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` });
    }

    const used = await prisma.$executeRaw`
      DELETE FROM "public"."password_resets"
      WHERE "email" = ${email} AND "token_hash" = ${hash(String(resetToken ?? ''))} AND "expires_at" > now()
    `;
    if (!used) {
      return res.status(400).json({ error: 'Your code is no longer valid. Please start the process again.' });
    }

    const user = await prisma.user.update({ where: { email }, data: { password: await hashPassword(newPassword) } });
    await clearPasswordChange(prisma, user.id); // They chose their own password, so a temporary one is no longer in use
    res.json({ message: 'Password has been successfully reset.' });
  });
}

/**
 * First sign-in with a temporary password: the person chooses their own.
 *
 * @param deps.hashPassword    (plain) => hash
 * @param deps.verifyPassword  (plain, hash) => true when they match
 * @param deps.signToken       (user) => a normal login token
 */
function registerPasswordChangeRoute(app, prisma, { hashPassword, verifyPassword, signToken }) {
  app.post('/api/change-password', async (req, res) => {
    try {
      const userId = req.headers['x-user-id']; // Set by the login check
      const { newPassword, confirmPassword } = req.body || {};
      if (!req.mustChangePassword || !await isPasswordChangeRequired(prisma, userId)) {
        return res.status(400).json({ error: 'Your password has already been set. Please sign in again.' });
      }
      if (typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD_LENGTH) {
        return res.status(400).json({ error: `Your new password needs at least ${MIN_PASSWORD_LENGTH} characters.` });
      }
      if (newPassword !== confirmPassword) return res.status(400).json({ error: 'The passwords do not match.' });

      const user = await prisma.user.findUnique({ where: { id: userId } });
      if (await verifyPassword(newPassword, user.password)) {
        return res.status(400).json({ error: 'Choose a password that is different from the temporary one.' });
      }
      await prisma.user.update({ where: { id: userId }, data: { password: await hashPassword(newPassword) } });
      await clearPasswordChange(prisma, userId);
      res.json({ token: signToken(user) });
    } catch (error) {
      console.error('POST /api/change-password error:', error);
      res.status(500).json({ error: 'Your password could not be changed. Please try again.' });
    }
  });
}

module.exports = {
  createLoginGate,
  registerPasswordResetRoutes,
  registerPasswordChangeRoute,
  requirePasswordChange,
  isPasswordChangeRequired,
  createTemporaryPassword,
  PROSPECTIVE_ROLE,
  isProspective
};
