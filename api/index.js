require('dotenv').config();

const fs = require('fs');
const path = require('path');

process.on('uncaughtException', (err) => {
  const logMessage = `[${new Date().toISOString()}] Uncaught Exception: ${err.message}\n${err.stack}\n\n`;
  fs.appendFileSync(path.join(__dirname, 'crash.log'), logMessage);
  console.error(logMessage);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  const logMessage = `[${new Date().toISOString()}] Unhandled Rejection: ${reason}\n\n`;
  fs.appendFileSync(path.join(__dirname, 'crash.log'), logMessage);
  console.error(logMessage);
});

if (!process.env.VERCEL) {
  try {
    console.log('[Startup] Generating Prisma Client...');
    require('child_process').execSync('npx prisma generate', { cwd: __dirname, stdio: 'inherit' });
    console.log('[Startup] Prisma Client successfully regenerated!');
  } catch (err) {
    console.error('[Startup] Prisma generate warning:', err.message);
  }

  // NOTE: db push (port 5432 direct) is skipped - handled by self-healing block below via pooler (port 6543)
  // To manually sync schema, use: Supabase Dashboard → SQL Editor
}

const express = require('express');
const cors = require('cors');
const { PrismaClient } = require('@prisma/client');
const { sendNotificationEmail, sendOtpEmail, sendLoginEmail, sendBrandedEmail } = require('./emailSender');
const { getAppUrl } = require('./appUrl');
const { hashPassword, verifyPassword } = require('./cryptoUtils');
const jwt = require('jsonwebtoken');
const {
  ensureEmployeeDocumentSchema,
  addRequiredDocumentsForEmployee,
  toVisibleDocuments,
  computeEmployeeDocumentStatus,
  registerEmployeeDocumentRoutes
} = require('./employeeDocuments');
const {
  getProfileJoinDates,
  saveJoinDate,
  deleteEmployeeRecords,
  registerEmployeeRoutes
} = require('./employees');
const { omitPassword, createUserRecord, registerUserRoutes } = require('./users');
const {
  createLoginGate,
  registerPasswordResetRoutes,
  registerPasswordChangeRoute,
  requirePasswordChange,
  isPasswordChangeRequired,
  createTemporaryPassword,
  isProspective
} = require('./auth');
const { registerAccessRules } = require('./accessRules');
const { registerPolicyRoutes } = require('./policies');
const {
  ensureLeaveAssignmentSchema,
  postAutoAccruals,
  recordManualEntry,
  createLeaveAuth,
  getLedgerStartYear,
  getAssignmentsByUser,
  getCarryoverLimits,
  withCompOff,
  getLeaveRecord,
  assignInitialRule,
  getCompOffAvailable,
  registerLeaveAssignmentRoutes
} = require('./leaveAssignments');
const { EXPIRY_MONTHS: COMP_OFF_EXPIRY_MONTHS, limitCarryOver } = require('./compOff');

const JWT_SECRET = process.env.JWT_SECRET || 'spagylo-browser-ext-secret-2024';
if (!process.env.JWT_SECRET) {
  console.error('[Security] JWT_SECRET is not set, so logins are signed with a key that is visible in the source code. Set it before going live.');
}
const JWT_EXPIRES_IN = '30d';

// A login with a temporary password may only choose a new password (see auth.js), so it is short-lived
function signBrowserToken(user, mustChangePassword = false) {
  return jwt.sign(
    { userId: user.id, email: user.email, role: user.role, ...(mustChangePassword && { mustChangePassword: true }) },
    JWT_SECRET,
    { expiresIn: mustChangePassword ? '1h' : JWT_EXPIRES_IN }
  );
}

async function verifyBrowserToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid authorization header' });
  }
  try {
    const token = authHeader.slice(7);
    const payload = jwt.verify(token, JWT_SECRET);
    const user = await prisma.user.findUnique({ where: { id: payload.userId } });
    if (!user || user.status !== 'Active') {
      return res.status(401).json({ error: 'User not found or inactive' });
    }
    req.browserUser = user;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

const app = express();

// ── Prisma singleton (prevents connection pool exhaustion in Vercel serverless) ──
if (!global._prismaClient) {
  const dbUrl = (process.env.DATABASE_URL || '');
  // For Vercel serverless, use connection_limit=1. For dedicated server, use connection_limit=10.
  const poolLimit = process.env.VERCEL ? '1' : (process.env.DB_POOL_LIMIT || '15');
  const poolTimeout = process.env.DB_POOL_TIMEOUT || '30';
  let dbUrlWithLimit = dbUrl.includes('connection_limit')
    ? dbUrl.replace(/connection_limit=\d+/, `connection_limit=${poolLimit}`)
    : dbUrl + (dbUrl.includes('?') ? '&' : '?') + `connection_limit=${poolLimit}`;
  dbUrlWithLimit = dbUrlWithLimit.includes('pool_timeout')
    ? dbUrlWithLimit.replace(/pool_timeout=\d+/, `pool_timeout=${poolTimeout}`)
    : `${dbUrlWithLimit}&pool_timeout=${poolTimeout}`;
  global._prismaClient = new PrismaClient({
    datasources: { db: { url: dbUrlWithLimit } },
    log: process.env.VERCEL ? [] : ['warn', 'error'],
  });
}
const prisma = global._prismaClient;

// Lightweight task projection for list views (omits heavy attachments blob; full task loads on click)
const TASK_LIST_SELECT = {
  id: true,
  taskNo: true,
  title: true,
  description: true,
  taskType: true,
  projectId: true,
  clientId: true,
  assignees: true,
  dueDate: true,
  status: true,
  priority: true,
  tag: true,
  assignedDate: true,
  deliveredDate: true,
  isBillable: true,
  billableAmount: true,
  estimatedHours: true,
  approvedHours: true,
  actualHours: true,
  employeeHours: true,
  taskListId: true,
  createdAt: true,
  createdBy: true,
  creatorId: true,
  recurringTemplateId: true,
  recurrenceFrequency: true,
  recurrenceDetail: true,
  nextOccurrence: true,
  lastOccurrence: true,
  parentId: true
};

// Ultra-light projection for list views (omits description and detail-only billing/client fields, keeps recurrence metadata for filtering)
const {
  description: _omitDesc,
  clientId: _omitClientId,
  assignedDate: _omitAssignedDate,
  isBillable: _omitIsBillable,
  billableAmount: _omitBillableAmt,
  employeeHours: _omitEmpHrs,
  nextOccurrence: _omitNextOcc,
  lastOccurrence: _omitLastOcc,
  ...TASK_COMPACT_SELECT
} = TASK_LIST_SELECT;

// Minimal projection for Dashboard summary views
const TASK_DASHBOARD_SELECT = {
  id: true,
  taskNo: true,
  title: true,
  taskType: true,
  projectId: true,
  assignees: true,
  dueDate: true,
  status: true,
  priority: true,
  parentId: true
};

// Kept as a no-op helper so existing callers stay compatible; GET endpoints always return live DB data
function clearApiCache() {}

function formatProjectDetail(p, unassignedForP, userId) {
  const existingLists = (p.taskLists || []).map(list => {
    const favoritedByArr = list.favoritedBy ? list.favoritedBy.split(',').map(id => id.trim()).filter(Boolean) : [];
    return {
      ...list,
      isFavorite: userId ? favoritedByArr.includes(userId) : false
    };
  });

  if (unassignedForP && unassignedForP.length > 0) {
    const genId = `gen_${p.id}`;
    const genListExists = existingLists.some(l => l.id === genId || l.name === 'General Tasks');
    if (!genListExists) {
      existingLists.push({
        id: genId,
        name: 'General Tasks',
        projectId: p.id,
        project: { id: p.id, name: p.name },
        tasks: unassignedForP,
        createdAt: p.createdAt || new Date(),
        updatedAt: new Date()
      });
    } else {
      const genList = existingLists.find(l => l.id === genId || l.name === 'General Tasks');
      if (genList) {
        const existingIds = new Set((genList.tasks || []).map(t => t.id));
        unassignedForP.forEach(t => {
          if (!existingIds.has(t.id)) {
            genList.tasks.push(t);
          }
        });
      }
    }
  }

  const projFavArr = p.favoritedBy ? p.favoritedBy.split(',').map(id => id.trim()).filter(Boolean) : [];
  return {
    ...p,
    isFavorite: userId ? projFavArr.includes(userId) : false,
    queries: (p.queries || []).map(q => ({ ...q, sentTo: q.sentToId })),
    taskLists: existingLists
  };
}

const PORT = process.env.PORT || 5001;


// Self-healing database column verification — skip on Vercel (runs on every cold start, wastes connections)
let selfHealingPromise = Promise.resolve();
if (!process.env.VERCEL) {
  selfHealingPromise = prisma.$connect()
    .then(async () => {
    console.log('[Self-Healing] Database connected, verifying columns...');

    // All columns that may be missing from the tasks table due to schema drift
    const taskColumnFixes = [
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS task_no TEXT;',
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS delivered_date TIMESTAMP;',
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS "startDate" TIMESTAMP;',
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS "endDate" TIMESTAMP;',
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS "assignedDate" TIMESTAMP;',
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS task_type TEXT;',
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS tag TEXT;',
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS "isBillable" BOOLEAN DEFAULT false;',
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS billable_amount FLOAT DEFAULT 0;',
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS estimated_hours FLOAT DEFAULT 0;',
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS "approvedHours" FLOAT DEFAULT 0;',
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS "actualHours" FLOAT DEFAULT 0;',
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS attachments TEXT;',
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS "taskListId" TEXT;',
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS parent_id TEXT;',
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS created_by TEXT;',
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS creator_id TEXT;',
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS recurring_template_id TEXT;',
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS recurrence_frequency TEXT;',
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS recurrence_detail TEXT;',
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS next_occurrence TIMESTAMP;',
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS last_occurrence TIMESTAMP;',
    ];

    for (const sql of taskColumnFixes) {
      try {
        await prisma.$executeRawUnsafe(sql);
        const colName = sql.match(/ADD COLUMN IF NOT EXISTS "?(\w+)"?/i)?.[1];
        console.log(`[Self-Healing] Column ${colName} verified/added successfully.`);
      } catch (e) {
        console.warn(`[Self-Healing] Warning for: ${sql.substring(0, 60)}...`, e.message);
      }
    }

    // All columns that may be missing from the task_lists table due to schema drift
    const taskListColumnFixes = [
      'ALTER TABLE task_lists ADD COLUMN IF NOT EXISTS is_favorite BOOLEAN DEFAULT false;',
      'ALTER TABLE task_lists ADD COLUMN IF NOT EXISTS favorited_by TEXT;',
      'CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON tasks (project_id);',
      'CREATE INDEX IF NOT EXISTS idx_tasks_task_list_id ON tasks ("taskListId");',
      'CREATE INDEX IF NOT EXISTS idx_task_lists_project_id ON task_lists ("projectId");',
      'CREATE INDEX IF NOT EXISTS idx_project_queries_project_id ON project_queries ("projectId");',
      'CREATE INDEX IF NOT EXISTS idx_project_attachments_project_id ON project_attachments ("projectId");',
    ];

    for (const sql of taskListColumnFixes) {
      try {
        await prisma.$executeRawUnsafe(sql);
        const colName = sql.match(/ADD COLUMN IF NOT EXISTS "?(\w+)"?/i)?.[1];
        console.log(`[Self-Healing] TaskList column ${colName} verified/added successfully.`);
      } catch (e) {
        console.warn(`[Self-Healing] Warning for: ${sql.substring(0, 60)}...`, e.message);
      }
    }

    // All columns that may be missing from the attendance table due to schema drift
    try {
      const tableExists = await prisma.$queryRaw`
        SELECT EXISTS (
          SELECT FROM pg_tables 
          WHERE schemaname = 'public' 
          AND tablename = 'attendance'
        );
      `;

      if (tableExists?.[0]?.exists) {
        const attendanceColumnFixes = [
          'ALTER TABLE attendance ADD COLUMN IF NOT EXISTS photo_url TEXT;',
          'ALTER TABLE attendance ADD COLUMN IF NOT EXISTS location TEXT;',
          'ALTER TABLE attendance ADD COLUMN IF NOT EXISTS out_photo_url TEXT;',
          'ALTER TABLE attendance ADD COLUMN IF NOT EXISTS out_location TEXT;',
        ];

        for (const sql of attendanceColumnFixes) {
          try {
            await prisma.$executeRawUnsafe(sql);
            const colName = sql.match(/ADD COLUMN IF NOT EXISTS "?(\w+)"?/i)?.[1];
            console.log(`[Self-Healing] Attendance Column ${colName} verified/added successfully.`);
          } catch (e) {
            console.warn(`[Self-Healing] Warning for: ${sql.substring(0, 60)}...`, e.message);
          }
        }
      } else {
        await prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS attendance (
            id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
            name TEXT NOT NULL,
            emp_id TEXT,
            role TEXT,
            destination TEXT,
            date DATE NOT NULL,
            "checkIn" TEXT,
            "checkOut" TEXT,
            break_time TEXT,
            total_working_hrs TEXT,
            out_time_hrs TEXT,
            status TEXT DEFAULT 'Present',
            photo_url TEXT,
            location TEXT,
            out_photo_url TEXT,
            out_location TEXT,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
          );
        `);
        console.log('[Self-Healing] Attendance table created successfully.');
      }
    } catch (e) {
      console.warn('[Self-Healing] Failed to check/create attendance table:', e.message);
    }

    // Ensure teams table has role and designation columns
    const teamsColumnFixes = [
      'ALTER TABLE teams ADD COLUMN IF NOT EXISTS role TEXT DEFAULT \'Employee\';',
      'ALTER TABLE teams ADD COLUMN IF NOT EXISTS designation TEXT;',
    ];
    for (const sql of teamsColumnFixes) {
      try {
        await prisma.$executeRawUnsafe(sql);
        const colName = sql.match(/ADD COLUMN IF NOT EXISTS "?(\w+)"?/i)?.[1];
        console.log(`[Self-Healing] Teams column ${colName} verified/added successfully.`);
      } catch (e) {
        console.warn(`[Self-Healing] Warning for: ${sql.substring(0, 60)}...`, e.message);
      }
    }

    // Ensure users table has firstName, lastName, and fullName columns
    const usersColumnFixes = [
      'ALTER TABLE users ADD COLUMN IF NOT EXISTS "firstName" TEXT;',
      'ALTER TABLE users ADD COLUMN IF NOT EXISTS "lastName" TEXT;',
      'ALTER TABLE users ADD COLUMN IF NOT EXISTS "fullName" TEXT;',
    ];
    for (const sql of usersColumnFixes) {
      try {
        await prisma.$executeRawUnsafe(sql);
        const colName = sql.match(/ADD COLUMN IF NOT EXISTS "?(\w+)"?/i)?.[1];
        console.log(`[Self-Healing] Users column ${colName} verified/added successfully.`);
      } catch (e) {
        console.warn(`[Self-Healing] Warning for: ${sql.substring(0, 60)}...`, e.message);
      }
    }

    try {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "wishlists" (
          "id" TEXT NOT NULL,
          "list_id" TEXT NOT NULL,
          "description" TEXT NOT NULL,
          "project_id" TEXT,
          "project" TEXT,
          "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
          "created_by" TEXT,
          "creator_id" TEXT,
          "status" TEXT DEFAULT 'Open',
          "taken_by" TEXT,
          "taken_by_id" TEXT,
          "task_id" TEXT,
          "sort_order" INTEGER DEFAULT 0,
          CONSTRAINT "wishlists_pkey" PRIMARY KEY ("id")
        );
      `);
      await prisma.$executeRawUnsafe('ALTER TABLE wishlists ADD COLUMN IF NOT EXISTS "task_id" TEXT;');
      await prisma.$executeRawUnsafe('ALTER TABLE wishlists ADD COLUMN IF NOT EXISTS "sort_order" INTEGER DEFAULT 0;');
      await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_wishlists_list_id" ON "wishlists"("list_id");');
      await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_wishlists_project_id" ON "wishlists"("project_id");');
      await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_wishlists_status" ON "wishlists"("status");');
      await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_wishlists_sort_order" ON "wishlists"("sort_order");');
      await prisma.$executeRawUnsafe(`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'wishlists_project_id_fkey') THEN
            ALTER TABLE "wishlists" ADD CONSTRAINT "wishlists_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
          END IF;
        END $$;
      `);
      console.log('[Self-Healing] Wishlists table verified/created successfully.');
    } catch (e) {
      console.warn('[Self-Healing] Wishlists table verification warning:', e.message);
    }

    try {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "project_access_requests" (
          "id" TEXT NOT NULL,
          "project_id" TEXT NOT NULL,
          "user_id" TEXT NOT NULL,
          "status" TEXT NOT NULL DEFAULT 'Pending',
          "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
          "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "project_access_requests_pkey" PRIMARY KEY ("id")
        );
      `);
      await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_project_access_requests_project_id" ON "project_access_requests"("project_id");');
      await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_project_access_requests_user_id" ON "project_access_requests"("user_id");');
      await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_project_access_requests_status" ON "project_access_requests"("status");');
      await prisma.$executeRawUnsafe(`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_access_requests_project_id_fkey') THEN
            ALTER TABLE "project_access_requests" ADD CONSTRAINT "project_access_requests_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
          END IF;
        END $$;
      `);
      await prisma.$executeRawUnsafe(`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_access_requests_user_id_fkey') THEN
            ALTER TABLE "project_access_requests" ADD CONSTRAINT "project_access_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
          END IF;
        END $$;
      `);
      console.log('[Self-Healing] ProjectAccessRequests table verified/created successfully.');
    } catch (e) {
      console.warn('[Self-Healing] ProjectAccessRequests table verification warning:', e.message);
    }

    try {
      await prisma.task.deleteMany({ where: { clientId: '' } });
      await prisma.project.deleteMany({ where: { clientId: '' } });
      await prisma.estimation.deleteMany({ where: { clientId: '' } });
      await prisma.client.deleteMany({ where: { id: '' } });
      console.log('[Self-Healing] Cleared all database records with empty client ID.');
    } catch (e) {
      console.warn('[Self-Healing] Database clean empty client ID warning:', e.message);
    }
    })
    .catch(console.error);
}



// Helper to create notifications for multiple users
const createNotification = async (userIds, title, message) => {
  if (!userIds || !prisma.notification) return;
  const usersOrNames = (typeof userIds === 'string' ? userIds.split(',') : userIds).map(u => u.trim()).filter(Boolean);
  
  if (usersOrNames.length === 0) return;

  try {
    const validUserIds = [];
    const isUUID = (str) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str);
    
    for (const item of usersOrNames) {
      if (isUUID(item)) {
        validUserIds.push(item);
      } else {
        const nameWithSpaces = item.replace(/_/g, ' ');
        const nameParts = nameWithSpaces.split(' ').filter(Boolean);
        const orConditions = [
          { fullName: { contains: nameWithSpaces, mode: 'insensitive' } },
          { firstName: { contains: nameWithSpaces, mode: 'insensitive' } },
          { lastName: { contains: nameWithSpaces, mode: 'insensitive' } },
          { email: { contains: item, mode: 'insensitive' } }
        ];
        // If name has multiple parts (e.g. "Mano Sebastin"), also match firstName+lastName
        if (nameParts.length >= 2) {
          orConditions.push({
            AND: [
              { firstName: { contains: nameParts[0], mode: 'insensitive' } },
              { lastName: { contains: nameParts[nameParts.length - 1], mode: 'insensitive' } }
            ]
          });
        }
        const foundUser = await prisma.user.findFirst({
          where: { OR: orConditions }
        });
        if (foundUser) validUserIds.push(foundUser.id);
      }
    }

    // De-duplicate validUserIds
    const uniqueUserIds = [...new Set(validUserIds)];

    for (const uid of uniqueUserIds) {
      await prisma.notification.create({
        data: { userId: uid, title, message }
      });
    }

  } catch (err) {
    console.error('[Notification Error]', err.message);
  }
};

const notifyAdmins = async (title, message) => {
  try {
    const admins = await prisma.user.findMany({ where: { role: 'Admin' } });
    const adminNames = admins.map(a => a.fullName || `${a.firstName} ${a.lastName}`.trim());
    await createNotification(adminNames, title, message);
  } catch (err) {}
};

const filterBugRecipients = async (recipients, assignees, creatorId) => {
  if (!assignees || !recipients) return recipients || [];
  const rawAssignees = (typeof assignees === 'string' ? assignees.split(',') : assignees).map(a => a.trim()).filter(Boolean);
  if (rawAssignees.length === 0) return recipients;

  try {
    const assigneeUsers = await prisma.user.findMany({
      where: {
        OR: rawAssignees.map(a => ({
          OR: [
            { id: a },
            { fullName: { equals: a, mode: 'insensitive' } },
            { email: { equals: a, mode: 'insensitive' } }
          ]
        }))
      },
      select: { id: true }
    });
    const assigneeIds = new Set(assigneeUsers.map(u => u.id));

    return recipients.filter(id => {
      if (!id) return false;
      if (assigneeIds.has(id) && id !== creatorId) {
        return false;
      }
      return true;
    });
  } catch (e) {
    return recipients;
  }
};

const notifyEmailsByNames = async (userIds, subject, message, type) => {
  if (!userIds) return;
  const names = (typeof userIds === 'string' ? userIds.split(',') : userIds).map(u => u.trim()).filter(Boolean);
  if (names.length === 0) return;
  try {
    const users = await prisma.user.findMany({
      where: {
        OR: names.map(name => {
          const nameWithSpaces = name.replace(/_/g, ' ');
          const nameParts = nameWithSpaces.split(' ').filter(Boolean);
          const orConditions = [
            { id: name },
            { fullName: { contains: nameWithSpaces, mode: 'insensitive' } },
            { firstName: { contains: nameWithSpaces, mode: 'insensitive' } },
            { lastName: { contains: nameWithSpaces, mode: 'insensitive' } },
            { email: { contains: name, mode: 'insensitive' } }
          ];
          // If name has multiple parts (e.g. "Mano Sebastin"), also match firstName+lastName
          if (nameParts.length >= 2) {
            orConditions.push({
              AND: [
                { firstName: { contains: nameParts[0], mode: 'insensitive' } },
                { lastName: { contains: nameParts[nameParts.length - 1], mode: 'insensitive' } }
              ]
            });
          }
          return { OR: orConditions };
        })
      }
    });

    console.log(`[notifyEmailsByNames] Looking up recipient users for: [${names.join(', ')}]`);
    const frontendUrl = getAppUrl(); // This environment's address (see appUrl.js)

    if (users.length === 0) {
      console.warn(`[notifyEmailsByNames] No matching users found in DB for identifiers: [${names.join(', ')}]`);
    } else {
      console.log(`[notifyEmailsByNames] Found ${users.length} recipient user(s):`, users.map(u => `${u.fullName || u.firstName || 'User'} <${u.email}>`).join(', '));
    }

    for (const u of users) {
      if (u.email) {
        // Determine the correct route based on notification type, with deep-link to specific item
        let route = '/';
        if (type === 'task' || type === 'comment') {
          route = message.taskId ? `/tasks/${message.taskId}` : '/tasks';
        } else if (type === 'project') {
          route = message.projectName ? `/projects/${message.projectName.replace(/ /g, '-')}` : '/projects';
        }

        const userContext = {
          ...message,
          buttonLink: `${frontendUrl}${route}`
        };
        await sendNotificationEmail(u.email, subject, userContext, type);
      } else {
        console.warn(`[notifyEmailsByNames] User ${u.id} (${u.fullName}) has no email address configured in DB.`);
      }
    }
  } catch (err) {
    console.error('[Email Notification Error]', err.message);
  }
};

const getTaskDisplayId = (task) => {
  if (!task) return '';
  const no = task.taskNo || (task.id ? `TSK-${task.id.substring(0, 6).toUpperCase()}` : '');
  const digits = no.replace(/\D/g, '');
  if (!digits) return no;
  if (task.parentId) {
    return `S${digits}`;
  }
  let prefix = 'T';
  const type = (task.taskType || '').toLowerCase();
  if (type === 'bug') {
    prefix = 'B';
  } else if (type === 'calls/meetings') {
    prefix = 'C';
  } else if (no && /^[A-Za-z]/.test(no) && !no.startsWith('TSK-')) {
    prefix = no.charAt(0).toUpperCase();
  }
  return `${prefix}${digits}`;
};

const getTaskDetailsForEmail = async (task) => {
  let taskListName = task.status || 'To Do';
  let projectName = task.projectName || 'General';

  if (task.taskListId) {
    try {
      const tl = await prisma.taskList.findUnique({
        where: { id: task.taskListId }
      });
      if (tl) taskListName = tl.name;
    } catch (e) {
      console.error('Error fetching task list name:', e.message);
    }
  }

  if (!task.projectName && task.projectId) {
    try {
      const proj = await prisma.project.findUnique({
        where: { id: task.projectId }
      });
      if (proj) projectName = proj.name;
    } catch (e) {
      console.error('Error fetching project name:', e.message);
    }
  }

  return { taskListName, projectName };
};

const sanitizeTaskData = (taskData) => {
  if (!prisma.task || !prisma.task.fields) return taskData;
  const sanitized = {};
  Object.keys(taskData).forEach(key => {
    if (key in prisma.task.fields) {
      let val = taskData[key];
      if (key === 'clientId' || key === 'projectId' || key === 'taskListId' || key === 'parentId') {
        if (!val || val === '' || val === 'null' || val === 'undefined' || val === 'unassigned' || val === 'unassigned_proj' || String(val).startsWith('gen_')) {
          val = null;
        }
      }
      sanitized[key] = val;
    }
  });
  return sanitized;
};

const validateTaskForeignKeys = async (taskData) => {
  if (taskData.taskListId) {
    const tlExists = await prisma.taskList.findUnique({ where: { id: taskData.taskListId }, select: { id: true } });
    if (!tlExists) taskData.taskListId = null;
  }
  if (taskData.projectId) {
    const pExists = await prisma.project.findUnique({ where: { id: taskData.projectId }, select: { id: true } });
    if (!pExists) taskData.projectId = null;
  }
  if (taskData.clientId) {
    const cExists = await prisma.client.findUnique({ where: { id: taskData.clientId }, select: { id: true } });
    if (!cExists) taskData.clientId = null;
  }
  if (taskData.parentId) {
    const ptExists = await prisma.task.findUnique({ where: { id: taskData.parentId }, select: { id: true } });
    if (!ptExists) taskData.parentId = null;
  }
  return taskData;
};

const sanitizeLeaveData = (leaveData) => {
  const allowedKeys = ['name', 'type', 'period', 'days', 'dates', 'reason', 'status', 'attachments'];
  const sanitized = {};
  Object.keys(leaveData).forEach(key => {
    if (allowedKeys.includes(key)) {
      sanitized[key] = leaveData[key];
    }
  });
  return sanitized;
};

const compression = require('compression');

app.use(compression());
app.use(cors());
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// Clean up empty string ID on POST requests so that default generator works
app.use((req, res, next) => {
  if (req.method === 'POST' && req.body && req.body.id === '') {
    delete req.body.id;
  }
  next();
});

// In-memory buffer for tracking API performance metrics (response times in ms)
const performanceLogsBuffer = [];
const MAX_PERF_LOGS = 200;

// Request logging & Performance tracking middleware in ms format
app.use((req, res, next) => {
  if (req.url.startsWith('/api/api/')) {
    req.url = req.url.replace(/^\/api\/api\//, '/api/');
  }

  const startMs = performance.now();
  const startTimeISO = new Date().toISOString();

  res.on('finish', () => {
    const durationMs = Number((performance.now() - startMs).toFixed(2));
    const status = res.statusCode;
    const url = req.originalUrl || req.url;
    
    // Log in ms format: e.g., 2026-08-10T17:36:00.000Z - GET /api/users 200 in 45.2ms
    console.log(`${startTimeISO} - ${req.method} ${url} ${status} in ${durationMs}ms`);

    // Buffer performance metrics for reports (excluding performance report endpoint)
    if (!url.includes('/api/performance-report')) {
      performanceLogsBuffer.push({
        timestamp: startTimeISO,
        method: req.method,
        url: url,
        status: status,
        durationMs: durationMs,
        durationFormatted: `${durationMs}ms`
      });
      if (performanceLogsBuffer.length > MAX_PERF_LOGS) {
        performanceLogsBuffer.shift();
      }
    }
  });

  next();
});

// Everything below needs a login, apart from the public routes listed in auth.js
app.use(createLoginGate(prisma, JWT_SECRET));
// Project access and task archiving limits (see accessRules.js)
registerAccessRules(app, prisma);

// GET /api/performance-report - API endpoint to generate performance report in ms format
app.get('/api/performance-report', (req, res) => {
  const totalRequests = performanceLogsBuffer.length;
  if (totalRequests === 0) {
    return res.json({
      summary: {
        totalRequests: 0,
        averageDuration: '0ms',
        p95Duration: '0ms',
        slowestDuration: '0ms'
      },
      logs: []
    });
  }

  const durations = performanceLogsBuffer.map(l => l.durationMs).sort((a, b) => a - b);
  const sum = durations.reduce((a, b) => a + b, 0);
  const avg = (sum / totalRequests).toFixed(2);
  const p95Idx = Math.floor(totalRequests * 0.95);
  const p95 = durations[p95Idx] || durations[durations.length - 1];
  const max = durations[durations.length - 1];

  res.json({
    summary: {
      totalRequests,
      averageDuration: `${avg}ms`,
      p95Duration: `${p95}ms`,
      slowestDuration: `${max}ms`
    },
    logs: [...performanceLogsBuffer].reverse()
  });
});

// Root route to check API status
app.get('/', (req, res) => {
  res.json({ message: 'Trexo CRM API is running successfully!' });
});

// Chrome DevTools well-known integration endpoint to prevent console 404 errors
app.get('/.well-known/appspecific/com.chrome.devtools.json', (req, res) => {
  res.json({});
});

// --- ROUTES ---

// Users and role permissions (see users.js)
registerUserRoutes(app, prisma, {
  JWT_SECRET,
  hashPassword,
  // `documents` is undefined when the caller did not choose any, which means the standard list
  assignDocuments: (userId, documents, adminId) =>
    addRequiredDocumentsForEmployee(prisma, userId, documents === undefined ? null : documents, adminId),
  assignLeaveRule: assignLeaveRuleToNewEmployee,
  deleteEmployeeRecords: (userId) => deleteEmployeeRecords(prisma, userId),
  syncWishlistFromTask
});

app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;
  const inputEmail = (email || '').trim().toLowerCase();
  console.log(`Login attempt for email: ${inputEmail}`);

  try {
    let user = null;
    let localDbWorked = true;

    try {
      user = await prisma.user.findFirst({
        where: {
          OR: [
            { email: { equals: inputEmail, mode: 'insensitive' } },
            { email: inputEmail }
          ]
        }
      });
    } catch (dbErr) {
      console.warn('[Login] Local DB unreachable:', dbErr.message);
      localDbWorked = false;
    }

    if (localDbWorked && user) {
      const isMatch = await verifyPassword(password, user.password);
      if (!isMatch) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      if (user.status !== 'Active') {
        return res.status(403).json({ error: 'Your account is pending admin approval or has been deactivated.' });
      }

      const mustChangePassword = await isPasswordChangeRequired(prisma, user.id);
      return res.json({
        ...omitPassword(user),
        token: signBrowserToken(user, mustChangePassword),
        ...(mustChangePassword && { mustChangePassword })
      });
    }

    // ── FALLBACK FOR LOCAL DEVELOPMENT (When local PostgreSQL is offline) ──
    // 1. Try production remote authentication
    try {
      const prodRes = await fetch('https://crm.spagylo.com/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: inputEmail, password })
      });
      if (prodRes.ok) {
        const prodUser = await prodRes.json();
        console.log('[Login] Production remote authentication succeeded for:', prodUser.email);
        return res.json({
          ...omitPassword(prodUser),
          token: prodUser.token || signBrowserToken(prodUser)
        });
      }
      // If user typed bharanidharan@gmail.com, retry with bharani@spagylo.com
      if (inputEmail.includes('bharani')) {
        const retryRes = await fetch('https://crm.spagylo.com/api/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'bharani@spagylo.com', password })
        });
        if (retryRes.ok) {
          const retryUser = await retryRes.json();
          console.log('[Login] Production remote authentication succeeded for alias:', retryUser.email);
          return res.json({
            ...omitPassword(retryUser),
            token: retryUser.token || signBrowserToken(retryUser)
          });
        }
      }
    } catch (remoteErr) {
      console.warn('[Login] Remote auth failed:', remoteErr.message);
    }

    return res.status(401).json({ error: 'Invalid email or password' });
  } catch (error) {
    console.error('POST /api/login error:', error);
    res.status(500).json({ 
      error: 'Login failed', 
      details: error.message,
      code: error.code
    });
  }
});

// Forgot password (see auth.js)
registerPasswordResetRoutes(app, prisma, { JWT_SECRET, hashPassword, sendOtpEmail });

// First sign-in with a temporary password
registerPasswordChangeRoute(app, prisma, { hashPassword, verifyPassword, signToken: (user) => signBrowserToken(user) });

// Emails a new temporary password to the employee's personal email. Only once it is sent are the
// password replaced and a new one required at sign-in, so a failed email leaves the old password working.
async function issueTemporaryPassword(user, personalEmail, { prospective = false } = {}) {
  const password = createTemporaryPassword();
  const sent = await sendLoginEmail(personalEmail, {
    name: user.firstName || user.fullName,
    workEmail: user.email,
    password,
    loginUrl: getAppUrl(),
    prospective
  });
  if (!sent) return false;
  await requirePasswordChange(prisma, user.id);
  await prisma.user.update({ where: { id: user.id }, data: { password: await hashPassword(password) } });
  return true;
}

// 1. Employees
app.get('/api/employees', async (req, res) => {
  try {
    const employees = await prisma.employee.findMany({
      orderBy: { createdAt: 'desc' }
    });
    res.json(employees);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/employees', async (req, res) => {
  try {
    const { dept, ...employeeData } = req.body;
    const employee = await prisma.employee.create({
      data: employeeData
    });
    notifyAdmins(`New Employee Added`, `${employee.name} has been added to the system.`);
    createNotification([employee.name], `Welcome!`, `Your employee profile has been created.`);
    res.json(employee);
  } catch (error) {
    console.error('POST /api/employees error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/employees/:id', async (req, res) => {
  try {
    const employee = await prisma.employee.update({
      where: { id: req.params.id },
      data: req.body
    });
    createNotification([employee.name], `Profile Updated`, `Your employee profile was updated.`);
    res.json(employee);
  } catch (error) {
    console.error('PUT /api/employees error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/employees/:id', async (req, res) => {
  try {
    await prisma.employee.delete({
      where: { id: req.params.id }
    });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 2. Salaries
app.get('/api/salaries', async (req, res) => {
  try {
    const salaries = await prisma.salary.findMany({
      orderBy: { createdAt: 'desc' }
    });
    res.json(salaries);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/salaries', async (req, res) => {
  try {
    const salary = await prisma.salary.create({
      data: req.body
    });
    res.json(salary);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 3. Leaves are handled in Section 4c (Leave Management & Balances) with offline persistence

// 4. Attendance
const LOCAL_ATTENDANCE_FILE = path.join(__dirname, 'attendance_local.json');

function getLocalAttendance() {
  try {
    if (fs.existsSync(LOCAL_ATTENDANCE_FILE)) {
      const raw = fs.readFileSync(LOCAL_ATTENDANCE_FILE, 'utf8');
      return JSON.parse(raw);
    }
  } catch (e) {
    console.error('[Attendance] Error reading local fallback file:', e.message);
  }
  return [];
}

function saveLocalAttendance(list) {
  try {
    fs.writeFileSync(LOCAL_ATTENDANCE_FILE, JSON.stringify(list, null, 2), 'utf8');
  } catch (e) {
    console.error('[Attendance] Error writing local fallback file:', e.message);
  }
}

function calculateWorkingHours(checkInStr, checkOutStr) {
  if (!checkInStr || !checkOutStr) return '--';
  const parseTime = (str) => {
    const m = str.match(/(\d+):(\d+)(?:\s*(AM|PM))?/i);
    if (!m) return null;
    let h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    const ampm = m[3];
    if (ampm) {
      if (ampm.toUpperCase() === 'PM' && h < 12) h += 12;
      if (ampm.toUpperCase() === 'AM' && h === 12) h = 0;
    }
    return h * 60 + min;
  };
  const inMin = parseTime(checkInStr);
  const outMin = parseTime(checkOutStr);
  if (inMin === null || outMin === null) return '--';
  let diffMin = outMin - inMin;
  if (diffMin < 0) diffMin += 24 * 60; // crossed midnight
  const hrs = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

// ── REVERSE GEOCODE PROXY (for high accuracy attendance location) ──
const https = require('https');
app.get('/api/geocode/reverse', (req, res) => {
  const { lat, lng } = req.query;
  if (!lat || !lng) {
    return res.status(400).json({ error: 'lat and lng required' });
  }

  const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&zoom=18&addressdetails=1`;
  const options = {
    headers: {
      'User-Agent': 'SpagyloCRM-Attendance/1.0 (contact@spagylo.com)',
      'Accept-Language': 'en'
    },
    timeout: 7000
  };

  const reqObj = https.get(url, options, (apiRes) => {
    let data = '';
    apiRes.on('data', chunk => data += chunk);
    apiRes.on('end', () => {
      try {
        const json = JSON.parse(data);
        const a = json.address || {};
        const place = json.name || a.amenity || a.building || a.office || a.shop || '';
        const houseRoad = [a.house_number, a.road || a.pedestrian || a.footway].filter(Boolean).join(' ');
        const locality = a.neighbourhood || a.quarter || a.residential || a.hamlet || '';
        const suburb = a.suburb || a.city_district || '';
        const city = a.city || a.town || a.village || a.county || '';
        const statePin = `${a.state || ''} ${a.postcode || ''}`.trim();
        const country = a.country || 'India';

        const rawParts = [place, houseRoad, locality, suburb, city, statePin, country].filter(Boolean);
        const deduped = [];
        const seen = new Set();
        for (const p of rawParts) {
          const norm = p.trim().toLowerCase();
          if (norm && !seen.has(norm)) {
            seen.add(norm);
            deduped.push(p.trim());
          }
        }
        const formatted = deduped.length > 1 ? deduped.join(', ') : (json.display_name || '');

        return res.json({
          displayName: formatted || json.display_name || '',
          rawDisplayName: json.display_name || '',
          address: a,
          lat: parseFloat(lat),
          lng: parseFloat(lng)
        });
      } catch (err) {
        return res.status(500).json({ error: 'Failed to parse geocode data' });
      }
    });
  });

  reqObj.on('error', (err) => {
    console.warn('[Geocode Proxy Error]:', err.message);
    res.status(502).json({ error: err.message });
  });

  reqObj.on('timeout', () => {
    reqObj.destroy();
    res.status(504).json({ error: 'Geocode request timed out' });
  });
});

app.get('/api/geocode/search', (req, res) => {
  const { q } = req.query;
  if (!q) return res.json([]);
  const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&addressdetails=1&limit=5`;
  const options = {
    headers: {
      'User-Agent': 'SpagyloCRM-Attendance/1.0 (contact@spagylo.com)',
      'Accept-Language': 'en'
    },
    timeout: 6000
  };
  const r = https.get(url, options, (apiRes) => {
    let data = '';
    apiRes.on('data', chunk => data += chunk);
    apiRes.on('end', () => {
      try {
        const list = JSON.parse(data);
        res.json(list.map(item => ({
          displayName: item.display_name,
          lat: parseFloat(item.lat),
          lng: parseFloat(item.lon)
        })));
      } catch (err) {
        res.status(500).json({ error: 'Parse failed' });
      }
    });
  });
  r.on('error', err => res.status(502).json({ error: err.message }));
});

const ATTENDANCE_PHOTO_RETENTION_DAYS = 7;
let lastAttendancePhotoCleanupAt = 0;

function getAttendancePhotoCutoffDate() {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - ATTENDANCE_PHOTO_RETENTION_DAYS);
  cutoff.setHours(0, 0, 0, 0);
  return cutoff;
}

function isAttendancePhotoExpired(dateValue) {
  if (!dateValue) return false;
  const parsed = new Date(dateValue);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed < getAttendancePhotoCutoffDate();
}

async function cleanupExpiredAttendancePhotos(force = false) {
  const now = Date.now();
  if (!force && now - lastAttendancePhotoCleanupAt < 15 * 60 * 1000) {
    return;
  }
  lastAttendancePhotoCleanupAt = now;
  const cutoff = getAttendancePhotoCutoffDate();
  const cutoffKey = cutoff.toISOString().slice(0, 10);

  try {
    if (prisma.attendance) {
      await prisma.attendance.updateMany({
        where: {
          date: { lt: cutoff },
          OR: [{ photoUrl: { not: null } }, { outPhotoUrl: { not: null } }]
        },
        data: { photoUrl: null, outPhotoUrl: null }
      });
    }
  } catch (err) {
    console.warn('[Attendance] Photo retention cleanup failed in DB:', err.message);
  }

  try {
    const list = getLocalAttendance();
    if (list.length > 0) {
      let changed = false;
      const updated = list.map(rec => {
        const recKey = String(rec.date || '').slice(0, 10);
        if ((rec.photoUrl || rec.outPhotoUrl) && recKey && recKey < cutoffKey) {
          changed = true;
          return { ...rec, photoUrl: null, outPhotoUrl: null };
        }
        return rec;
      });
      if (changed) saveLocalAttendance(updated);
    }
  } catch (err) {
    console.warn('[Attendance] Photo retention cleanup failed in local storage:', err.message);
  }
}

app.get('/api/attendance', async (req, res) => {
  try {
    await cleanupExpiredAttendancePhotos();
    const { empId, startDate, endDate, month, year, compact } = req.query;
    const isCompact = compact === 'true';
    let whereClause = {};

    if (empId) {
      whereClause.empId = empId;
    }

    if (startDate && endDate) {
      const start = new Date(startDate);
      start.setHours(0, 0, 0, 0);
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      whereClause.date = { gte: start, lte: end };
    } else if (month && year) {
      const start = new Date(parseInt(year), parseInt(month) - 1, 1);
      const end = new Date(parseInt(year), parseInt(month), 0, 23, 59, 59, 999);
      whereClause.date = { gte: start, lte: end };
    }

    try {
      if (prisma.attendance) {
        const attendance = await prisma.attendance.findMany({
          where: Object.keys(whereClause).length > 0 ? whereClause : undefined,
          ...(isCompact ? {
            select: {
              id: true,
              name: true,
              empId: true,
              role: true,
              destination: true,
              date: true,
              checkIn: true,
              checkOut: true,
              breakTime: true,
              totalWorkingHrs: true,
              outTimeHrs: true,
              status: true,
              location: true,
              outLocation: true,
              createdAt: true
            }
          } : {}),
          orderBy: { date: 'desc' }
        });
        return res.json(attendance);
      }
    } catch (dbErr) {
      console.warn('[Attendance] DB query failed, falling back to local file storage:', dbErr.message);
    }

    // Local file fallback
    let list = getLocalAttendance();
    if (empId) {
      list = list.filter(a => a.empId === empId);
    }
    if (startDate && endDate) {
      const s = new Date(startDate).getTime();
      const e = new Date(endDate).getTime();
      list = list.filter(a => {
        const t = new Date(a.date).getTime();
        return t >= s && t <= e;
      });
    }
    list.sort((a, b) => new Date(b.date) - new Date(a.date));
    res.json(list);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/attendance/:id/photo', async (req, res) => {
  try {
    const id = req.params.id;
    if (prisma.attendance) {
      const rec = await prisma.attendance.findUnique({
        where: { id },
        select: { id: true, date: true, photoUrl: true, outPhotoUrl: true }
      });
      if (rec) {
        if (isAttendancePhotoExpired(rec.date)) {
          if (rec.photoUrl || rec.outPhotoUrl) {
            await prisma.attendance.update({
              where: { id },
              data: { photoUrl: null, outPhotoUrl: null }
            }).catch(() => {});
          }
          return res.json({ id: rec.id, photoUrl: null, outPhotoUrl: null, expired: true });
        }
        return res.json({ id: rec.id, photoUrl: rec.photoUrl || null, outPhotoUrl: rec.outPhotoUrl || null, expired: false });
      }
    }
    const list = getLocalAttendance();
    const foundIndex = list.findIndex(a => a.id === id);
    if (foundIndex === -1) return res.status(404).json({ error: 'Attendance record not found' });
    const found = list[foundIndex];
    if (isAttendancePhotoExpired(found.date)) {
      if (found.photoUrl || found.outPhotoUrl) {
        list[foundIndex] = { ...found, photoUrl: null, outPhotoUrl: null };
        saveLocalAttendance(list);
      }
      return res.json({ id: found.id, photoUrl: null, outPhotoUrl: null, expired: true });
    }
    res.json({ id: found.id, photoUrl: found.photoUrl || null, outPhotoUrl: found.outPhotoUrl || null, expired: false });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

const ATTENDANCE_DB_FIELDS = [
  'name', 'empId', 'role', 'destination', 'date',
  'checkIn', 'checkOut', 'breakTime', 'totalWorkingHrs',
  'outTimeHrs', 'status', 'photoUrl', 'location',
  'outPhotoUrl', 'outLocation'
];

function pickAttendanceDbData(raw) {
  const clean = {};
  for (const key of ATTENDANCE_DB_FIELDS) {
    if (raw[key] !== undefined) {
      clean[key] = raw[key];
    }
  }
  return clean;
}

app.post('/api/attendance', async (req, res) => {
  try {
    const data = { ...req.body };
    if (data.checkIn && data.checkOut && !data.totalWorkingHrs) {
      data.totalWorkingHrs = calculateWorkingHours(data.checkIn, data.checkOut);
    }

    try {
      if (prisma.attendance) {
        const dbData = pickAttendanceDbData(data);
        dbData.date = new Date(data.date || new Date());
        const record = await prisma.attendance.create({
          data: dbData
        });
        clearApiCache('attendance');
        return res.json(record);
      }
    } catch (dbErr) {
      console.warn('[Attendance] DB create failed, saving to local file storage:', dbErr.message);
    }

    // Local fallback
    const list = getLocalAttendance();
    const newRecord = {
      id: 'att_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
      name: data.name || 'Employee',
      empId: data.empId || '',
      role: data.role || 'Employee',
      destination: data.destination || '',
      date: new Date(data.date || new Date()).toISOString().split('T')[0],
      checkIn: data.checkIn || null,
      checkOut: data.checkOut || null,
      breakTime: data.breakTime || '',
      totalWorkingHrs: data.totalWorkingHrs || '',
      outTimeHrs: data.outTimeHrs || '',
      status: data.status || 'Present',
      photoUrl: data.photoUrl || null,
      location: data.location || null,
      outPhotoUrl: data.outPhotoUrl || null,
      outLocation: data.outLocation || null,
      createdAt: new Date().toISOString()
    };
    list.unshift(newRecord);
    saveLocalAttendance(list);
    clearApiCache('attendance');
    res.json(newRecord);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/attendance/:id', async (req, res) => {
  try {
    const id = req.params.id;
    let updateData = { ...req.body };
    if (updateData.date) {
      updateData.date = new Date(updateData.date);
    }

    try {
      if (prisma.attendance) {
        const dbUpdateData = pickAttendanceDbData(updateData);
        // Auto-calculate working hours if checkOut is set and totalWorkingHrs is missing
        if (dbUpdateData.checkOut && !dbUpdateData.totalWorkingHrs) {
          const existing = await prisma.attendance.findUnique({ where: { id } }).catch(() => null);
          if (existing && existing.checkIn) {
            dbUpdateData.totalWorkingHrs = calculateWorkingHours(existing.checkIn, dbUpdateData.checkOut);
          }
        }

        const attendance = await prisma.attendance.update({
          where: { id },
          data: dbUpdateData
        });
        clearApiCache('attendance');
        return res.json(attendance);
      }
    } catch (dbErr) {
      console.warn('[Attendance] DB update failed, saving to local file storage:', dbErr.message);
    }

    // Local fallback
    const list = getLocalAttendance();
    const index = list.findIndex(a => a.id === id);
    if (index === -1) {
      return res.status(404).json({ error: 'Attendance record not found' });
    }

    const existing = list[index];
    if (updateData.checkOut && !updateData.totalWorkingHrs && existing.checkIn) {
      updateData.totalWorkingHrs = calculateWorkingHours(existing.checkIn, updateData.checkOut);
    }

    list[index] = {
      ...existing,
      ...updateData,
      date: updateData.date ? new Date(updateData.date).toISOString().split('T')[0] : existing.date
    };
    saveLocalAttendance(list);
    clearApiCache('attendance');
    res.json(list[index]);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/attendance/:id', async (req, res) => {
  try {
    const id = req.params.id;
    try {
      if (prisma.attendance) {
        await prisma.attendance.delete({ where: { id } });
        clearApiCache('attendance');
        return res.json({ success: true });
      }
    } catch (dbErr) {
      console.warn('[Attendance] DB delete failed, removing from local file storage:', dbErr.message);
    }

    const list = getLocalAttendance();
    const filtered = list.filter(a => a.id !== id);
    saveLocalAttendance(filtered);
    clearApiCache('attendance');
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 4b. Company Calendar & Custom Holidays (Supabase PostgreSQL via Prisma)
app.get('/api/holidays', async (req, res) => {
  try {
    const list = await prisma.holiday.findMany({
      orderBy: { date: 'asc' }
    });
    res.json(list);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Holiday calendars are maintained for two years at most: the current year and the next.
// Other years are view-only; their holidays are kept because attendance history reads them.
const isManagedHolidayDate = (date) => {
  const thisYear = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(new Date()));
  const match = /^(\d{4})-\d{2}-\d{2}$/.exec(String(date));
  return !!match && [thisYear, thisYear + 1].includes(Number(match[1]));
};
const HOLIDAY_YEAR_ERROR = 'Holidays can only be changed for the current year and the next year.';

app.post('/api/holidays', async (req, res) => {
  try {
    const data = req.body;
    if (!data.date || !data.name) {
      return res.status(400).json({ error: 'Date and Name are required.' });
    }
    if (!isManagedHolidayDate(data.date)) {
      return res.status(400).json({ error: HOLIDAY_YEAR_ERROR });
    }
    await prisma.holiday.deleteMany({
      where: {
        date: String(data.date),
        isWorkingDay: true
      }
    });
    const newHoliday = await prisma.holiday.create({
      data: {
        id: 'hol_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
        date: String(data.date),
        name: String(data.name),
        category: data.category || 'Company Holiday',
        icon: data.icon || '🏢',
        description: data.description || '',
        isLeave: data.isLeave !== false,
        isWorkingDay: !!data.isWorkingDay,
        isOverride: !!data.isOverride
      }
    });
    res.json(newHoliday);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/holidays/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const data = req.body;
    const existing = await prisma.holiday.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Holiday not found.' });
    }
    if (!isManagedHolidayDate(existing.date) || !isManagedHolidayDate(data.date || existing.date)) {
      return res.status(400).json({ error: HOLIDAY_YEAR_ERROR });
    }
    const updated = await prisma.holiday.update({
      where: { id },
      data: {
        date: data.date || existing.date,
        name: data.name !== undefined ? data.name : existing.name,
        category: data.category || existing.category,
        icon: data.icon || existing.icon,
        description: data.description !== undefined ? data.description : existing.description,
        isLeave: data.isLeave !== undefined ? !!data.isLeave : existing.isLeave
      }
    });
    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete a whole year's calendar: every holiday and working-day entry in it (Admin only)
app.delete('/api/holidays/year/:year', verifyBrowserToken, async (req, res) => {
  try {
    if (!(req.browserUser.role || '').toLowerCase().includes('admin')) {
      return res.status(403).json({ error: 'Only Admins can delete a calendar.' });
    }
    const { year } = req.params;
    if (!isManagedHolidayDate(`${year}-01-01`)) {
      return res.status(400).json({ error: HOLIDAY_YEAR_ERROR });
    }
    const { count } = await prisma.holiday.deleteMany({ where: { date: { startsWith: `${year}-` } } });
    res.json({ success: true, count });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/holidays/:id', async (req, res) => {
  try {
    const existing = await prisma.holiday.findUnique({ where: { id: req.params.id } });
    if (existing && !isManagedHolidayDate(existing.date)) {
      return res.status(400).json({ error: HOLIDAY_YEAR_ERROR });
    }
    await prisma.holiday.deleteMany({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Admin Holiday Override: Mark a public holiday as an office working day or vice versa
app.post('/api/holidays/override', async (req, res) => {
  try {
    const { date, name, category, isWorkingDay } = req.body;
    if (!date) return res.status(400).json({ error: 'Date is required.' });
    if (!isManagedHolidayDate(date)) return res.status(400).json({ error: HOLIDAY_YEAR_ERROR });
    const existing = await prisma.holiday.findFirst({ where: { date: String(date) } });

    if (existing) {
      const updated = await prisma.holiday.update({
        where: { id: existing.id },
        data: {
          name: name || existing.name,
          category: category || existing.category,
          isWorkingDay: !!isWorkingDay,
          isLeave: !isWorkingDay,
          isOverride: true
        }
      });
      return res.json(updated);
    }

    const newOverride = await prisma.holiday.create({
      data: {
        id: 'hol_ovr_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
        date: String(date),
        name: name || 'Public Holiday',
        category: category || 'Public Holiday',
        icon: isWorkingDay ? '🏢' : '🎉',
        isWorkingDay: !!isWorkingDay,
        isLeave: !isWorkingDay,
        isOverride: true,
        description: isWorkingDay ? 'Marked as Company Working Day by Admin' : 'Company Holiday'
      }
    });
    return res.json(newOverride);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 4c. Leave Management & Employee Leave Balances (Supabase PostgreSQL via Prisma)
const roundLeaveDays = (val) => Math.round((Number(val) || 0) * 100) / 100;

let leaveSchemaEnsured = false;
async function ensureLeaveSchema() {
  if (leaveSchemaEnsured) return;
  try {
    await prisma.$executeRawUnsafe(
      `CREATE TABLE IF NOT EXISTS public.leave_settings (
        id TEXT PRIMARY KEY,
        casual_per_month DOUBLE PRECISION NOT NULL DEFAULT 0.5,
        sick_per_month DOUBLE PRECISION NOT NULL DEFAULT 0.5,
        accrual_start_date TEXT,
        accrual_end_date TEXT,
        updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW()
      )`
    );
    await prisma.$executeRawUnsafe(
      `ALTER TABLE public.leave_settings
       ADD COLUMN IF NOT EXISTS accrual_start_date TEXT,
       ADD COLUMN IF NOT EXISTS accrual_end_date TEXT`
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO public.leave_settings (id, casual_per_month, sick_per_month, updated_at)
       VALUES ('default', 0.5, 0.5, NOW()) ON CONFLICT (id) DO NOTHING`
    );
    await prisma.$executeRawUnsafe(
      `ALTER TABLE public.leave_balances
       ADD COLUMN IF NOT EXISTS join_date TEXT,
       ADD COLUMN IF NOT EXISTS casual_bf DOUBLE PRECISION NOT NULL DEFAULT 0,
       ADD COLUMN IF NOT EXISTS casual_earn DOUBLE PRECISION NOT NULL DEFAULT 0,
       ADD COLUMN IF NOT EXISTS casual_bf_manual BOOLEAN NOT NULL DEFAULT false,
       ADD COLUMN IF NOT EXISTS medical_bf DOUBLE PRECISION NOT NULL DEFAULT 0,
       ADD COLUMN IF NOT EXISTS medical_earn DOUBLE PRECISION NOT NULL DEFAULT 0,
       ADD COLUMN IF NOT EXISTS medical_bf_manual BOOLEAN NOT NULL DEFAULT false`
    );
    await ensureLeaveAssignmentSchema(prisma);
    leaveSchemaEnsured = true;
  } catch (err) {
    console.error('[Leave Schema Ensure Warning]:', err.message);
  }
}

function toDateKeyStr(d) {
  if (!d) return '';
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d)) {
    return d.slice(0, 10);
  }
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// `assignment` is the employee's accrual rule and dates; without a rule nothing accrues.
// Comp-off is added by withCompOff, because it expires day by day.
function formatLeaveBalanceRow(row, assignment = null, empIdMap = null) {
  const casualRate = assignment?.casualPerMonth ?? 0;
  const sickRate = assignment?.sickPerMonth ?? 0;

  const casualEntitlement = roundLeaveDays(casualRate * 12);
  const casualBf = roundLeaveDays(row.casualBf ?? 0);
  const casualEarn = roundLeaveDays(row.casualEarn ?? 0);
  const casualUsed = roundLeaveDays(row.casualUsed ?? 0);
  const casualTotal = roundLeaveDays(casualBf + casualEarn);
  const casualBalance = roundLeaveDays(Math.max(0, casualTotal - casualUsed));

  const medicalEntitlement = roundLeaveDays(sickRate * 12);
  const medicalBf = roundLeaveDays(row.medicalBf ?? 0);
  const medicalEarn = roundLeaveDays(row.medicalEarn ?? 0);
  const medicalUsed = roundLeaveDays(row.medicalUsed ?? 0);
  const medicalTotal = roundLeaveDays(medicalBf + medicalEarn);
  const medicalBalance = roundLeaveDays(Math.max(0, medicalTotal - medicalUsed));

  const paidTotal = roundLeaveDays(row.paidTotal ?? 0);
  const paidUsed = roundLeaveDays(row.paidUsed ?? 0);

  return {
    userId: row.userId,
    empId: empIdMap?.get(row.userId) || row.empId || '',
    userName: row.userName,
    userEmail: row.userEmail || '',
    role: row.role || 'Employee',
    designation: row.designation || '',
    joinDate: row.joinDate || '',
    year: row.year,
    accrual: {
      ruleId: assignment?.ruleId || '',
      ruleName: assignment?.ruleName || '',
      startDate: assignment?.accrualStartDate || '',
      endDate: assignment?.accrualEndDate || ''
    },
    casualLeave: {
      ratePerMonth: casualRate,
      entitlement: casualEntitlement,
      bf: casualBf,
      bfManual: !!row.casualBfManual,
      earn: casualEarn,
      taken: casualUsed,
      total: casualTotal,
      used: casualUsed,
      balance: casualBalance
    },
    medicalLeave: {
      ratePerMonth: sickRate,
      entitlement: medicalEntitlement,
      bf: medicalBf,
      bfManual: !!row.medicalBfManual,
      earn: medicalEarn,
      taken: medicalUsed,
      total: medicalTotal,
      used: medicalUsed,
      balance: medicalBalance
    },
    paidLeave: { total: paidTotal, used: paidUsed, balance: roundLeaveDays(Math.max(0, paidTotal - paidUsed)) },
    lossOfPay: { totalDays: roundLeaveDays(row.lopDays ?? 0) },
    updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : new Date().toISOString()
  };
}

const currentMonthKey = (now = new Date()) => `${now.getFullYear()}-${now.getMonth() + 1}`;
// Month in which this process last posted the current year's accruals (a sync that changes nothing
// leaves the rows' updatedAt alone, so updatedAt by itself cannot tell us)
let leaveAccrualsPostedMonth = '';

// Recalculate all employee leave balances directly from real DB users, the leave assignment history, BF, and Approved leaves
async function syncLeaveBalancesWithUsersAndLeaves(targetYear = new Date().getFullYear()) {
  await ensureLeaveSchema();
  const now = new Date();
  let users = [];
  try {
    users = await prisma.user.findMany({ orderBy: { createdAt: 'desc' } });
  } catch (_) {
    users = [];
  }
  const empIdMap = new Map(users.map(u => [u.id, u.empId || '']));
  const accruals = await postAutoAccruals(prisma, users, targetYear, now);

  const carryoverLimit = (await getCarryoverLimits(prisma))(targetYear);
  const [existingRows, prevYearRows, leaves, profileJoinDates] = await Promise.all([
    prisma.leaveBalance.findMany({ where: { year: targetYear } }),
    prisma.leaveBalance.findMany({ where: { year: targetYear - 1 } }),
    prisma.leaveRequest.findMany(),
    getProfileJoinDates(prisma)
  ]);

  let draftRows = [];
  if (users && users.length > 0) {
    for (const u of users) {
      const uEmail = (u.email || '').toLowerCase();
      const prev = existingRows.find(
        b => b.userId === u.id || (uEmail && (b.userEmail || '').toLowerCase() === uEmail)
      );
      const prevYearRow = prevYearRows.find(
        b => b.userId === u.id || (uEmail && (b.userEmail || '').toLowerCase() === uEmail)
      );

      const joinDate = profileJoinDates.get(u.id) || prev?.joinDate || prevYearRow?.joinDate || toDateKeyStr(u.createdAt) || `${targetYear}-01-01`;
      const earned = accruals.earnedByUser.get(u.id);
      const casualEarn = accruals.frozen ? (prev?.casualEarn ?? 0) : (earned?.casual ?? 0);
      const medicalEarn = accruals.frozen ? (prev?.medicalEarn ?? 0) : (earned?.sick ?? 0);

      const casualBfManual = !!prev?.casualBfManual;
      const medicalBfManual = !!prev?.medicalBfManual;
      const { casualBf, sickBf: medicalBf } = limitCarryOver({
        casual: {
          manual: casualBfManual,
          days: casualBfManual
            ? prev.casualBf
            : (prevYearRow?.casualBf ?? 0) + (prevYearRow?.casualEarn ?? 0) - (prevYearRow?.casualUsed ?? 0)
        },
        sick: {
          manual: medicalBfManual,
          days: medicalBfManual
            ? prev.medicalBf
            : (prevYearRow?.medicalBf ?? 0) + (prevYearRow?.medicalEarn ?? 0) - (prevYearRow?.medicalUsed ?? 0)
        },
        limit: carryoverLimit
      });

      draftRows.push({
        id: prev?.id || `lb_${u.id}_${targetYear}`,
        userId: u.id,
        empId: u.empId || '',
        userName: u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email || 'Employee',
        userEmail: u.email || '',
        role: u.role || 'Employee',
        designation: u.designation || '',
        joinDate,
        year: targetYear,
        casualTotal: roundLeaveDays(casualBf + casualEarn),
        casualBf,
        casualEarn,
        casualBfManual,
        casualUsed: 0,
        medicalTotal: roundLeaveDays(medicalBf + medicalEarn),
        medicalBf,
        medicalEarn,
        medicalBfManual,
        medicalUsed: 0,
        paidTotal: prev?.paidTotal ?? 0,
        paidUsed: 0,
        lopDays: 0,
        updatedAt: prev?.updatedAt || new Date(),
        _prev: prev
      });
    }
  } else {
    draftRows = existingRows.map(b => ({
      ...b,
      casualUsed: 0,
      medicalUsed: 0,
      paidUsed: 0,
      lopDays: 0,
      _prev: b
    }));
  }

  // Sum all Approved leaves per employee for targetYear
  for (const lv of leaves) {
    if ((lv.status || '').toLowerCase() !== 'approved') continue;
    const lvYearStr = (lv.startDate || '').slice(0, 4);
    if (lvYearStr && parseInt(lvYearStr, 10) !== targetYear) continue;

    const lvEmail = (lv.userEmail || '').toLowerCase();
    const target = draftRows.find(
      b => b.userId === lv.userId || (lvEmail && (b.userEmail || '').toLowerCase() === lvEmail)
    );
    if (!target) continue;

    const days = parseFloat(lv.totalDays) || 0;
    const typeLower = (lv.leaveType || '').toLowerCase();
    if (typeLower.includes('casual')) {
      target.casualUsed = roundLeaveDays(target.casualUsed + days);
    } else if (typeLower.includes('medical') || typeLower.includes('sick')) {
      target.medicalUsed = roundLeaveDays(target.medicalUsed + days);
    } else if (typeLower.includes('paid') || typeLower.includes('privilege')) {
      target.paidUsed = roundLeaveDays(target.paidUsed + days);
    } else if (typeLower.includes('loss of pay') || typeLower.includes('unpaid') || typeLower.includes('lop')) {
      target.lopDays = roundLeaveDays(target.lopDays + days);
    }
  }

  // Persist only missing or changed rows to keep reads fast on serverless
  const pendingWrites = [];
  for (const row of draftRows) {
    const prev = row._prev;
    const changed = !prev ||
      prev.userName !== row.userName ||
      (prev.userEmail || '') !== row.userEmail ||
      (prev.role || 'Employee') !== row.role ||
      (prev.designation || '') !== row.designation ||
      (prev.joinDate || '') !== (row.joinDate || '') ||
      (prev.casualBf ?? 0) !== row.casualBf ||
      (prev.casualEarn ?? 0) !== row.casualEarn ||
      (prev.casualTotal ?? 0) !== row.casualTotal ||
      (prev.casualUsed ?? 0) !== row.casualUsed ||
      (prev.medicalBf ?? 0) !== row.medicalBf ||
      (prev.medicalEarn ?? 0) !== row.medicalEarn ||
      (prev.medicalTotal ?? 0) !== row.medicalTotal ||
      (prev.medicalUsed ?? 0) !== row.medicalUsed ||
      (prev.paidUsed ?? 0) !== row.paidUsed ||
      (prev.lopDays ?? 0) !== row.lopDays;

    if (changed) {
      const payload = {
        userName: row.userName,
        userEmail: row.userEmail,
        role: row.role,
        designation: row.designation,
        joinDate: row.joinDate,
        casualTotal: row.casualTotal,
        casualBf: row.casualBf,
        casualEarn: row.casualEarn,
        casualBfManual: row.casualBfManual,
        casualUsed: row.casualUsed,
        medicalTotal: row.medicalTotal,
        medicalBf: row.medicalBf,
        medicalEarn: row.medicalEarn,
        medicalBfManual: row.medicalBfManual,
        medicalUsed: row.medicalUsed,
        paidTotal: row.paidTotal,
        paidUsed: row.paidUsed,
        lopDays: row.lopDays
      };
      pendingWrites.push(
        prisma.leaveBalance.upsert({
          where: { userId_year: { userId: row.userId, year: row.year } },
          create: { id: row.id, userId: row.userId, year: row.year, ...payload },
          update: payload
        })
      );
    }
  }

  const saved = await Promise.all(pendingWrites);
  const savedByUser = new Map(saved.map(s => [s.userId, s]));
  const balances = draftRows.map(r => formatLeaveBalanceRow(savedByUser.get(r.userId) || r, accruals.assignmentsByUser.get(r.userId), empIdMap));
  return withCompOff(prisma, balances, targetYear);
}

// Recalculate from fromYear up to the current year, in order, because each year's unused leave
// becomes the next year's BF. Years before the assignment history began are left untouched.
// Returns the current year's balances.
async function resyncLeaveBalancesFromYear(fromYear) {
  await ensureLeaveSchema();
  const now = new Date();
  const currentYear = now.getFullYear();
  const firstYear = Math.min(currentYear, Math.max(fromYear, await getLedgerStartYear(prisma)));
  let balances = [];
  for (let year = firstYear; year <= currentYear; year += 1) {
    balances = await syncLeaveBalancesWithUsersAndLeaves(year);
  }
  leaveAccrualsPostedMonth = currentMonthKey(now);
  return balances;
}

// Recalculate one year after a change to it, then the later years whose BF depends on it
async function refreshLeaveYear(year) {
  await syncLeaveBalancesWithUsersAndLeaves(year);
  if (year < new Date().getFullYear()) await resyncLeaveBalancesFromYear(year);
}

// Post this month's accruals unless this process already has. Starts from the previous year so a
// December nobody looked at is still credited and carried forward.
async function refreshCurrentLeaveBalances() {
  if (leaveAccrualsPostedMonth === currentMonthKey()) return;
  await resyncLeaveBalancesFromYear(new Date().getFullYear() - 1);
}

// The employee exists by now, so a problem here is logged rather than failing the request. They then
// show as "Not assigned" in Leave Assignment.
async function assignLeaveRuleToNewEmployee(user, actor, { ruleId, startDate } = {}) {
  try {
    await ensureLeaveSchema();
    if (await assignInitialRule(prisma, { user, ruleId, startDate, actor })) {
      await resyncLeaveBalancesFromYear(await getLedgerStartYear(prisma));
    }
  } catch (error) {
    console.error('[Leave Rule Assignment Error]', error.message);
  }
}

const leaveAuth = createLeaveAuth(prisma, JWT_SECRET);
registerLeaveAssignmentRoutes(app, prisma, {
  ...leaveAuth,
  ensureSchema: ensureLeaveSchema,
  refreshBalances: refreshCurrentLeaveBalances,
  resyncFromYear: resyncLeaveBalancesFromYear,
  refreshYear: refreshLeaveYear
});

// Company policies
registerPolicyRoutes(app, prisma, { JWT_SECRET });

// Employee directory, profiles, onboarding and exit
registerEmployeeRoutes(app, prisma, {
  JWT_SECRET,
  createUser: async ({ password, ...data }) => createUserRecord(prisma, { ...data, password: await hashPassword(password) }),
  issueTemporaryPassword,
  documentStatus: async (user) => {
    await ensureEmployeeDocumentSchema(prisma); // Also reloads the standard document list
    return computeEmployeeDocumentStatus(
      toVisibleDocuments(await prisma.employeeDocument.findMany({ where: { employeeId: user.id } }), user.role)
    );
  },
  sendEmail: sendBrandedEmail,
  appUrl: getAppUrl,
  assignDocuments: (userId, adminId) => addRequiredDocumentsForEmployee(prisma, userId, null, adminId), // The standard list
  visibleDocuments: toVisibleDocuments,
  ensureLeaveSchema,
  recordLeaveEntry: (entry) => recordManualEntry(prisma, entry),
  assignLeaveRule: assignLeaveRuleToNewEmployee,
  getLeaveRecord: async (userId) => {
    await ensureLeaveSchema();
    await refreshCurrentLeaveBalances();
    return getLeaveRecord(prisma, userId);
  },
  resyncLeave: async () => resyncLeaveBalancesFromYear(await getLedgerStartYear(prisma))
});

// GET /api/leaves/balances (supports ?year=2026 & ?sync=true)
app.get('/api/leaves/balances', async (req, res) => {
  try {
    await ensureLeaveSchema();
    const { userId, email, sync, year } = req.query;
    const now = new Date();
    const targetYear = parseInt(year, 10) || now.getFullYear();

    let balances;
    if (sync === 'true') {
      balances = await syncLeaveBalancesWithUsersAndLeaves(targetYear);
    } else {
      const [existingRows, dbUsers, assignmentsByUser] = await Promise.all([
        prisma.leaveBalance.findMany({ where: { year: targetYear }, orderBy: { userName: 'asc' } }),
        prisma.user.findMany({ select: { id: true, empId: true } }),
        getAssignmentsByUser(prisma)
      ]);
      const empIdMap = new Map(dbUsers.map(u => [u.id, u.empId || '']));
      const needsAccrualRefresh =
        existingRows.length === 0 ||
        existingRows.length !== dbUsers.length ||
        existingRows.some(r => {
          if (!r.joinDate) return true;
          if (targetYear === now.getFullYear() && leaveAccrualsPostedMonth !== currentMonthKey(now)) {
            const uDate = new Date(r.updatedAt);
            return uDate.getFullYear() !== now.getFullYear() || uDate.getMonth() !== now.getMonth();
          }
          return false;
        });

      if (needsAccrualRefresh) {
        balances = targetYear === now.getFullYear()
          ? await resyncLeaveBalancesFromYear(targetYear - 1)
          : await syncLeaveBalancesWithUsersAndLeaves(targetYear);
      } else {
        balances = await withCompOff(
          prisma,
          existingRows.map(r => formatLeaveBalanceRow(r, assignmentsByUser.get(r.userId), empIdMap)),
          targetYear
        );
      }
    }

    if (userId || email) {
      const emailLower = (email || '').toLowerCase();
      let match = balances.find(
        b => (userId && b.userId === userId) || (emailLower && (b.userEmail || '').toLowerCase() === emailLower)
      );
      if (!match && sync !== 'true') {
        const synced = await syncLeaveBalancesWithUsersAndLeaves(targetYear);
        match = synced.find(
          b => (userId && b.userId === userId) || (emailLower && (b.userEmail || '').toLowerCase() === emailLower)
        );
      }
      return res.json(match || null);
    }
    res.json(balances);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/leaves/balances/:userId (Admin adjustment for Join Date & Bring Forward BF)
app.put('/api/leaves/balances/:userId', leaveAuth.requireAdmin, async (req, res) => {
  try {
    await ensureLeaveSchema();
    const { userId } = req.params;
    const body = req.body;
    const targetYear = parseInt(body.year || req.query.year, 10) || new Date().getFullYear();

    await syncLeaveBalancesWithUsersAndLeaves(targetYear);

    const existing = await prisma.leaveBalance.findUnique({
      where: { userId_year: { userId, year: targetYear } }
    });
    if (!existing) {
      return res.status(404).json({ error: 'Employee balance record not found' });
    }

    const updateData = {};
    if (body.joinDate !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(String(body.joinDate))) {
      updateData.joinDate = String(body.joinDate);
    }
    if (body.casualLeave?.bf !== undefined) {
      updateData.casualBf = Math.max(0, roundLeaveDays(body.casualLeave.bf));
      updateData.casualBfManual = body.casualLeave?.bfManual !== false;
    }
    if (body.medicalLeave?.bf !== undefined) {
      updateData.medicalBf = Math.max(0, roundLeaveDays(body.medicalLeave.bf));
      updateData.medicalBfManual = body.medicalLeave?.bfManual !== false;
    }

    await prisma.leaveBalance.update({
      where: { userId_year: { userId, year: targetYear } },
      data: updateData
    });
    if (updateData.joinDate) await saveJoinDate(prisma, userId, updateData.joinDate);

    // Bring-forward edits are manual leave assignments too, so record what changed
    const bfChanges = [
      ['Casual Leave', updateData.casualBf, existing.casualBf],
      ['Sick Leave', updateData.medicalBf, existing.medicalBf]
    ];
    for (const [leaveType, next, previous] of bfChanges) {
      const days = next === undefined ? 0 : roundLeaveDays(next - (previous ?? 0));
      if (days === 0) continue;
      await recordManualEntry(prisma, {
        user: { id: userId, fullName: existing.userName },
        admin: req.leaveUser,
        entryType: 'Bring Forward',
        leaveType,
        days,
        year: targetYear,
        effectiveDate: `${targetYear}-01-01`,
        remarks: `Brought forward changed from ${roundLeaveDays(previous)} to ${next}`
      });
    }

    const synced = await syncLeaveBalancesWithUsersAndLeaves(targetYear);
    const updatedRow = synced.find(b => b.userId === userId);
    res.json(updatedRow || null);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/leaves
app.get('/api/leaves', async (req, res) => {
  try {
    const { userId, status, year } = req.query;
    let list = await prisma.leaveRequest.findMany({
      where: {
        ...(userId && { userId: String(userId) }),
        ...(year && { startDate: { startsWith: String(year) } })
      }
    });

    if (status && status !== 'ALL') {
      list = list.filter(l => (l.status || '').toLowerCase() === status.toLowerCase());
    }

    list.sort((a, b) => new Date(b.appliedOn || b.startDate) - new Date(a.appliedOn || a.startDate));
    res.json(list);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/leaves (Apply for leave — validates the available balance for Casual, Sick & Comp-Off leave)
app.post('/api/leaves', async (req, res) => {
  try {
    const data = req.body;
    if (!data.userId || !data.startDate || !data.endDate || !data.leaveType) {
      return res.status(400).json({ error: 'User, Start Date, End Date, and Leave Type are required.' });
    }

    const totalDays = roundLeaveDays(parseFloat(data.totalDays) || 0);
    if (totalDays <= 0) {
      return res.status(400).json({ error: 'Leave duration must be greater than 0 days.' });
    }

    const typeLower = String(data.leaveType).toLowerCase();
    const isCasual = typeLower.includes('casual');
    const isSick = typeLower.includes('medical') || typeLower.includes('sick');
    const isCompOff = typeLower.includes('comp');
    const leaveYear = parseInt(String(data.startDate).slice(0, 4), 10) || new Date().getFullYear();

    if (isCompOff) {
      await syncLeaveBalancesWithUsersAndLeaves(leaveYear); // The carry-over limit depends on that year's BF
      const available = await getCompOffAvailable(prisma, String(data.userId), {
        start: String(data.startDate), end: String(data.endDate), days: totalDays
      });
      if (totalDays > available) {
        return res.status(400).json({
          error: `Only ${available} Comp-Off day(s) can be used on these dates, and ${totalDays} were requested. A comp-off expires ${COMP_OFF_EXPIRY_MONTHS} months after the day worked.`
        });
      }
    } else if (isCasual || isSick) {
      const synced = await syncLeaveBalancesWithUsersAndLeaves(leaveYear);
      const userEmailLower = (data.userEmail || '').toLowerCase();
      const userBal = synced.find(
        b => b.userId === String(data.userId) || (userEmailLower && (b.userEmail || '').toLowerCase() === userEmailLower)
      );

      const pendingRequests = await prisma.leaveRequest.findMany({
        where: {
          userId: String(data.userId),
          status: 'Pending',
          startDate: { startsWith: String(leaveYear) }
        }
      });

      const pendingSameType = pendingRequests.reduce((sum, r) => {
        const rtl = (r.leaveType || '').toLowerCase();
        if (isCasual && rtl.includes('casual')) return sum + (parseFloat(r.totalDays) || 0);
        if (isSick && (rtl.includes('medical') || rtl.includes('sick'))) return sum + (parseFloat(r.totalDays) || 0);
        return sum;
      }, 0);

      const rawBal = isCasual
        ? (userBal?.casualLeave?.balance ?? 0)
        : (userBal?.medicalLeave?.balance ?? 0);
      const available = Math.max(0, roundLeaveDays(rawBal - pendingSameType));

      if (totalDays > available) {
        return res.status(400).json({
          error: `Insufficient ${data.leaveType} balance. Available: ${available} day(s), Requested: ${totalDays} day(s). Please apply within your available balance or choose Loss of Pay.`
        });
      }
    }

    const isApproved = data.status === 'Approved';

    const newLeave = await prisma.leaveRequest.create({
      data: {
        id: 'LV-' + Date.now(),
        userId: String(data.userId),
        userName: data.userName || 'Employee',
        userEmail: data.userEmail || '',
        leaveType: String(data.leaveType),
        startDate: String(data.startDate),
        endDate: String(data.endDate),
        dayType: data.dayType || 'Full Day',
        totalDays,
        reason: data.reason || '',
        status: data.status || 'Pending',
        appliedOn: new Date(),
        actionBy: isApproved ? (data.actionBy || 'Admin') : null,
        actionDate: isApproved ? new Date() : null,
        rejectionReason: null
      }
    });

    if (newLeave.status === 'Approved') {
      await refreshLeaveYear(leaveYear);
    }

    res.json(newLeave);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/leaves/:id/status (Approve or Reject leave)
app.put('/api/leaves/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const { status, rejectionReason, actionBy } = req.body;

    const existing = await prisma.leaveRequest.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Leave request not found' });
    }

    const updated = await prisma.leaveRequest.update({
      where: { id },
      data: {
        status,
        rejectionReason: rejectionReason || null,
        actionBy: actionBy || 'Admin',
        actionDate: new Date()
      }
    });

    if (existing.status !== status && (existing.status === 'Approved' || status === 'Approved')) {
      const leaveYear = parseInt(String(existing.startDate || '').slice(0, 4), 10) || new Date().getFullYear();
      await refreshLeaveYear(leaveYear);
    }

    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/leaves/:id (Cancel leave request)
app.delete('/api/leaves/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await prisma.leaveRequest.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Leave request not found' });
    }

    await prisma.leaveRequest.delete({ where: { id } });

    if (existing.status === 'Approved') {
      const leaveYear = parseInt(String(existing.startDate || '').slice(0, 4), 10) || new Date().getFullYear();
      await refreshLeaveYear(leaveYear);
    }

    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Teams CRUD
app.get('/api/teams', async (req, res) => {
  try {
    const teams = await prisma.team.findMany({
      orderBy: { createdAt: 'desc' }
    });
    res.json(teams);
  } catch (error) {
    console.error('GET /api/teams error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/teams', async (req, res) => {
  try {
    const { name, role, designation } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Member name is required' });
    }
    const team = await prisma.team.create({
      data: {
        name: name.trim(),
        role: role || 'Employee',
        designation: designation || null,
      }
    });
    res.json(team);
  } catch (error) {
    console.error('POST /api/teams error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/teams/:id', async (req, res) => {
  try {
    const { name, role, designation } = req.body;
    const team = await prisma.team.update({
      where: { id: req.params.id },
      data: {
        ...(name !== undefined && { name: name.trim() }),
        ...(role !== undefined && { role }),
        ...(designation !== undefined && { designation }),
      }
    });
    res.json(team);
  } catch (error) {
    console.error('PUT /api/teams error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/teams/:id', async (req, res) => {
  try {
    await prisma.team.delete({
      where: { id: req.params.id }
    });
    res.json({ success: true });
  } catch (error) {
    console.error('DELETE /api/teams error:', error);
    res.status(500).json({ error: error.message });
  }
});

// 5. Projects (List summary first; full project details loaded on click via /api/projects/:id)
app.get('/api/projects', async (req, res) => {
  try {
    const userId = req.headers['x-user-id'];
    if (req.query.full === 'true') {
      const [projects, allUnassignedTasks] = await Promise.all([
        prisma.project.findMany({
          include: {
            taskLists: { include: { tasks: { select: TASK_LIST_SELECT } } },
            queries: true,
            attachments: true
          },
          orderBy: { createdAt: 'desc' }
        }),
        prisma.task.findMany({
          where: {
            projectId: { not: null },
            OR: [
              { taskListId: null },
              { taskListId: '' },
              { taskListId: { startsWith: 'gen_' } }
            ]
          },
          select: TASK_LIST_SELECT
        })
      ]);
      const mapped = projects.map(p => formatProjectDetail(p, allUnassignedTasks.filter(t => t.projectId === p.id), userId));
      return res.json(mapped);
    }

    const projects = await prisma.project.findMany({
      orderBy: { createdAt: 'desc' }
    });
    res.json(projects.map(p => {
      const favArr = p.favoritedBy ? p.favoritedBy.split(',').map(id => id.trim()).filter(Boolean) : [];
      return {
        ...p,
        isFavorite: userId ? favArr.includes(userId) : false
      };
    }));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Single Project detail (flat parallel queries + optional ?view=task-groups skips queries/attachments)
app.get('/api/projects/:idOrSlug', async (req, res) => {
  try {
    const userId = req.headers['x-user-id'];
    const param = decodeURIComponent(req.params.idOrSlug || '').trim();
    const isUuid = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(param);
    const taskGroupsOnly = req.query.view === 'task-groups';

    let targetId = isUuid ? param : null;
    if (!targetId) {
      const allProjSummaries = await prisma.project.findMany({ select: { id: true, name: true } });
      const slugify = (s) => (s || '').replace(/ /g, '-').toLowerCase();
      const matched = allProjSummaries.find(p => p.id === param || slugify(p.name) === slugify(param));
      if (!matched) {
        return res.status(404).json({ error: 'Project not found' });
      }
      targetId = matched.id;
    }

    const queries = [
      prisma.project.findUnique({ where: { id: targetId } }),
      prisma.taskList.findMany({ where: { projectId: targetId }, orderBy: { createdAt: 'asc' } }),
      prisma.task.findMany({
        where: { projectId: targetId },
        select: { ...TASK_LIST_SELECT, taskListId: true }
      })
    ];
    if (!taskGroupsOnly) {
      queries.push(
        prisma.projectQuery.findMany({ where: { projectId: targetId } }),
        prisma.projectAttachment.findMany({ where: { projectId: targetId } })
      );
    }

    const [project, taskLists, allTasks, projQueries = [], projAttachments = []] = await Promise.all(queries);
    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }

    const tasksByList = new Map();
    const unassignedForP = [];
    for (const t of allTasks) {
      if (!t.taskListId || t.taskListId.startsWith('gen_')) {
        unassignedForP.push(t);
      } else {
        if (!tasksByList.has(t.taskListId)) tasksByList.set(t.taskListId, []);
        tasksByList.get(t.taskListId).push(t);
      }
    }
    project.taskLists = taskLists.map(l => ({ ...l, tasks: tasksByList.get(l.id) || [] }));
    project.queries = projQueries;
    project.attachments = projAttachments;

    res.json(formatProjectDetail(project, unassignedForP, userId));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

async function appendDefaultProjectMembers(prisma, rawMembers, actorUserId) {
  const memberSet = new Set(
    String(rawMembers || '')
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean)
  );
  if (actorUserId) {
    memberSet.add(String(actorUserId).trim());
  }
  const admins = await prisma.user.findMany({
    where: {
      role: { equals: 'Admin', mode: 'insensitive' },
      status: { equals: 'Active', mode: 'insensitive' }
    },
    select: { id: true }
  }).catch(() => []);
  admins.forEach((a) => {
    if (a?.id) memberSet.add(a.id);
  });
  return Array.from(memberSet).join(',');
}

app.post('/api/projects', async (req, res) => {
  try {
    clearApiCache('projects');
    const { estimatedHours, actualHours, billableHours, taskLists, queries, attachments, clientRef, tasks, estimations, ...rest } = req.body;
    const data = { ...rest };
    if (estimatedHours !== undefined) data.estimatedHours = parseFloat(estimatedHours) || 0;
    if (actualHours !== undefined) data.actualHours = parseFloat(actualHours) || 0;
    if (billableHours !== undefined) data.billableHours = parseFloat(billableHours) || 0;
    if (data.clientId === '') data.clientId = null;

    const userIdFromHeader = req.headers['x-user-id'] || data.creatorId || null;
    data.members = await appendDefaultProjectMembers(prisma, data.members, userIdFromHeader);

    const project = await prisma.project.create({ data });
    if (project.members) {
      let creatorName = 'Admin';
      if (userIdFromHeader) {
        const userObj = await prisma.user.findUnique({
          where: { id: userIdFromHeader }
        });
        if (userObj) {
          creatorName = userObj.fullName || `${userObj.firstName || ''} ${userObj.lastName || ''}`.trim() || userObj.email;
        }
      }

      createNotification(project.members, `New Project: ${project.name}`, `You have been added to the project team.`);
      notifyEmailsByNames(project.members, `New Project: ${project.name}`, {
        author: creatorName,
        action: 'added you to',
        itemTitle: project.name,
        boardName: 'Projects Board',
        projectName: project.name,
        buttonText: 'View Project'
      }, 'project');
    }
    notifyAdmins(`Project Created`, `Project ${project.name} was created.`);
    res.json(project);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/projects/:id', async (req, res) => {
  try {
    const userId = req.headers['x-user-id'];
    const { estimatedHours, actualHours, billableHours, taskLists, queries, attachments, clientRef, tasks, estimations, isFavorite, ...rest } = req.body;
    const data = { ...rest };
    if (estimatedHours !== undefined) data.estimatedHours = parseFloat(estimatedHours) || 0;
    if (actualHours !== undefined) data.actualHours = parseFloat(actualHours) || 0;
    if (billableHours !== undefined) data.billableHours = parseFloat(billableHours) || 0;
    if (data.clientId === '') data.clientId = null;

    if (isFavorite !== undefined && userId) {
      const currentProj = await prisma.project.findUnique({ where: { id: req.params.id }, select: { favoritedBy: true } });
      let favArr = currentProj?.favoritedBy ? currentProj.favoritedBy.split(',').map(id => id.trim()).filter(Boolean) : [];
      if (isFavorite) {
        if (!favArr.includes(userId)) favArr.push(userId);
      } else {
        favArr = favArr.filter(id => id !== userId);
      }
      data.favoritedBy = favArr.join(',');
    }

    const project = await prisma.project.update({
      where: { id: req.params.id },
      data
    });
    if (project.members && Object.keys(rest).length > 0) {
      createNotification(project.members, `Project Updated`, `Project ${project.name} has been updated.`);
    }
    const favArr = project.favoritedBy ? project.favoritedBy.split(',').map(id => id.trim()).filter(Boolean) : [];
    res.json({
      ...project,
      isFavorite: userId ? favArr.includes(userId) : false
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/projects/:id', async (req, res) => {
  try {
    const taskListCount = await prisma.taskList.count({ where: { projectId: req.params.id } });
    if (taskListCount > 0) {
      return res.status(400).json({ error: 'Cannot delete project because it has associated task groups.' });
    }
    await prisma.project.delete({
      where: { id: req.params.id }
    });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});
// 5a. Task Lists (List summary first; tasks loaded per group via /api/task-lists/:id)
const ACTIVE_GROUP_TASK_FILTER = {
  AND: [
    { OR: [{ status: null }, { status: { notIn: ['Archived', 'Archive'] } }] },
    { OR: [{ taskType: null }, { AND: [{ taskType: { not: 'Recurring Task' } }, { taskType: { not: 'calls/meetings' } }, { taskType: { not: 'Calls/Meetings' } }] }] },
    { recurringTemplateId: null }
  ]
};

app.get('/api/task-lists', async (req, res) => {
  try {
    const userId = req.headers['x-user-id'];
    const includeTasks = req.query.includeTasks === 'true';

    if (includeTasks) {
      const [taskLists, allProjects, allUnassignedTasks] = await Promise.all([
        prisma.taskList.findMany({
          include: { tasks: { select: TASK_LIST_SELECT }, project: { select: { id: true, name: true } } },
          orderBy: { createdAt: 'desc' }
        }),
        prisma.project.findMany({ select: { id: true, name: true, createdAt: true } }),
        prisma.task.findMany({
          where: {
            projectId: { not: null },
            OR: [{ taskListId: null }, { taskListId: '' }, { taskListId: { startsWith: 'gen_' } }]
          },
          select: TASK_LIST_SELECT
        })
      ]);

      const mapped = taskLists.map(list => {
        const favoritedByArr = list.favoritedBy ? list.favoritedBy.split(',').map(id => id.trim()).filter(Boolean) : [];
        return {
          ...list,
          taskCount: (list.tasks || []).length,
          isFavorite: userId ? favoritedByArr.includes(userId) : false
        };
      });

      const projectMap = new Map(allProjects.map(p => [p.id, p]));
      const unassignedByProj = {};
      allUnassignedTasks.forEach(t => {
        if (t.projectId) {
          if (!unassignedByProj[t.projectId]) unassignedByProj[t.projectId] = [];
          unassignedByProj[t.projectId].push(t);
        }
      });

      Object.keys(unassignedByProj).forEach(projId => {
        const proj = projectMap.get(projId);
        const unassignedTasks = unassignedByProj[projId];
        if (proj && unassignedTasks && unassignedTasks.length > 0) {
          const genId = `gen_${projId}`;
          const existingList = mapped.find(l => l.id === genId || (l.projectId === projId && l.name === 'General Tasks'));
          if (!existingList) {
            mapped.push({
              id: genId,
              name: 'General Tasks',
              projectId: projId,
              project: { id: projId, name: proj.name },
              tasks: unassignedTasks,
              taskCount: unassignedTasks.length,
              favoritedBy: '',
              isFavorite: false,
              createdAt: proj.createdAt || new Date(),
              updatedAt: new Date()
            });
          } else {
            const existingIds = new Set((existingList.tasks || []).map(t => t.id));
            unassignedTasks.forEach(t => {
              if (!existingIds.has(t.id)) existingList.tasks.push(t);
            });
            existingList.taskCount = (existingList.tasks || []).length;
          }
        }
      });

      return res.json(mapped);
    }

    const [taskLists, allProjects, taskGroupCounts] = await Promise.all([
      prisma.taskList.findMany({
        include: { project: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.project.findMany({ select: { id: true, name: true, createdAt: true } }),
      prisma.task.groupBy({
        by: ['projectId', 'taskListId'],
        where: ACTIVE_GROUP_TASK_FILTER,
        _count: { _all: true }
      })
    ]);

    const countByListMap = new Map();
    const unassignedByProjMap = new Map();
    taskGroupCounts.forEach(row => {
      const cnt = row._count?._all || 0;
      const tid = row.taskListId;
      if (tid && tid !== '' && !String(tid).startsWith('gen_')) {
        countByListMap.set(tid, (countByListMap.get(tid) || 0) + cnt);
      } else if (row.projectId) {
        unassignedByProjMap.set(row.projectId, (unassignedByProjMap.get(row.projectId) || 0) + cnt);
      }
    });

    const mapped = taskLists.map(list => {
      const favoritedByArr = list.favoritedBy ? list.favoritedBy.split(',').map(id => id.trim()).filter(Boolean) : [];
      return {
        ...list,
        tasks: [],
        taskCount: countByListMap.get(list.id) || 0,
        isFavorite: userId ? favoritedByArr.includes(userId) : false
      };
    });

    const projectMap = new Map(allProjects.map(p => [p.id, p]));
    unassignedByProjMap.forEach((cnt, projId) => {
      const proj = projectMap.get(projId);
      if (proj && cnt > 0) {
        const genId = `gen_${projId}`;
        const existingList = mapped.find(l => l.id === genId || (l.projectId === projId && l.name === 'General Tasks'));
        if (!existingList) {
          mapped.push({
            id: genId,
            name: 'General Tasks',
            projectId: projId,
            project: { id: projId, name: proj.name },
            tasks: [],
            taskCount: cnt,
            favoritedBy: '',
            isFavorite: false,
            createdAt: proj.createdAt || new Date(),
            updatedAt: new Date()
          });
        } else {
          existingList.taskCount = (existingList.taskCount || 0) + cnt;
        }
      }
    });

    res.json(mapped);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Single Task Group detail (loads tasks for one expanded/clicked group)
app.get('/api/task-lists/:id', async (req, res) => {
  try {
    const userId = req.headers['x-user-id'];
    const id = req.params.id;

    if (id && id.startsWith('gen_')) {
      const projId = id.substring(4);
      const [proj, tasks] = await Promise.all([
        prisma.project.findUnique({ where: { id: projId }, select: { id: true, name: true, createdAt: true } }),
        prisma.task.findMany({
          where: {
            projectId: projId,
            OR: [{ taskListId: null }, { taskListId: '' }, { taskListId: id }]
          },
          select: TASK_LIST_SELECT,
          orderBy: { createdAt: 'desc' }
        })
      ]);
      if (!proj) return res.status(404).json({ error: 'Task group not found' });
      return res.json({
        id,
        name: 'General Tasks',
        projectId: projId,
        project: { id: proj.id, name: proj.name },
        tasks,
        taskCount: tasks.length,
        favoritedBy: '',
        isFavorite: false,
        createdAt: proj.createdAt || new Date(),
        updatedAt: new Date()
      });
    }

    const list = await prisma.taskList.findUnique({
      where: { id },
      include: {
        tasks: { select: TASK_LIST_SELECT, orderBy: { createdAt: 'desc' } },
        project: { select: { id: true, name: true } }
      }
    });
    if (!list) return res.status(404).json({ error: 'Task group not found' });

    const favoritedByArr = list.favoritedBy ? list.favoritedBy.split(',').map(uid => uid.trim()).filter(Boolean) : [];
    res.json({
      ...list,
      taskCount: (list.tasks || []).length,
      isFavorite: userId ? favoritedByArr.includes(userId) : false
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/task-lists', async (req, res) => {
  try {
    clearApiCache('taskLists');
    clearApiCache('projects');
    const { tasks, project, ...rest } = req.body;
    const taskList = await prisma.taskList.create({
      data: rest
    });
    res.json(taskList);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/task-lists/:id', async (req, res) => {
  try {
    clearApiCache('taskLists');
    clearApiCache('projects');
    clearApiCache('tasks');

    if (req.params.id && req.params.id.startsWith('gen_')) {
      const projId = req.params.id.substring(4);
      await prisma.task.deleteMany({
        where: { projectId: projId, OR: [{ taskListId: null }, { taskListId: '' }, { taskListId: req.params.id }] }
      });
      return res.json({ success: true });
    }

    // Delete all tasks associated with this task list
    await prisma.task.deleteMany({
      where: { taskListId: req.params.id }
    });
    // Now delete the task list itself
    await prisma.taskList.delete({
      where: { id: req.params.id }
    });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/task-lists/:id', async (req, res) => {
  try {
    clearApiCache('taskLists');
    clearApiCache('projects');

    if (req.params.id && req.params.id.startsWith('gen_')) {
      return res.json({ id: req.params.id, name: req.body.name || 'General Tasks' });
    }

    const userId = req.headers['x-user-id'];
    const { tasks, project, isFavorite, ...rest } = req.body;
    let updatedData = { ...rest };
    
    if (isFavorite !== undefined && userId) {
      // Fetch current task list to get favoritedBy
      const currentList = await prisma.taskList.findUnique({
        where: { id: req.params.id }
      });
      if (currentList) {
        let favoritedByArr = currentList.favoritedBy ? currentList.favoritedBy.split(',').map(id => id.trim()).filter(Boolean) : [];
        if (isFavorite) {
          if (!favoritedByArr.includes(userId)) {
            favoritedByArr.push(userId);
          }
        } else {
          favoritedByArr = favoritedByArr.filter(id => id !== userId);
        }
        updatedData.favoritedBy = favoritedByArr.join(',');
      }
    } else if (isFavorite !== undefined) {
      updatedData.isFavorite = isFavorite;
    }
    
    const taskList = await prisma.taskList.update({
      where: { id: req.params.id },
      data: updatedData
    });
    
    // Return with the user's specific favorite status
    const favoritedByArr = taskList.favoritedBy ? taskList.favoritedBy.split(',').map(id => id.trim()).filter(Boolean) : [];
    res.json({
      ...taskList,
      isFavorite: userId ? favoritedByArr.includes(userId) : (taskList.isFavorite || false)
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 6. Teams
app.get('/api/teams', async (req, res) => {
  try {
    const teams = await prisma.team.findMany({
      orderBy: { createdAt: 'desc' }
    });
    res.json(teams);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/teams', async (req, res) => {
  try {
    const team = await prisma.team.create({
      data: req.body
    });
    res.json(team);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

let lastRecurringCheck = 0;

app.post('/api/tasks/check-recurring', async (req, res) => {
  try {
    await checkAndGenerateRecurringTasks();
    res.json({ success: true, message: 'Recurring tasks checked and generated successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/tasks/check-recurring', async (req, res) => {
  try {
    await checkAndGenerateRecurringTasks();
    res.json({ success: true, message: 'Recurring tasks checked and generated successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 7. Tasks (List projection without heavy attachment blobs; supports scope=dashboard, status=Archived, excludeArchived=true, compact=true)
app.get('/api/tasks', async (req, res) => {
  try {
    const now = Date.now();
    // Trigger recurring task check in background every 60s without blocking list response
    if (now - lastRecurringCheck > 60000) {
      lastRecurringCheck = now;
      checkAndGenerateRecurringTasks().catch(err => console.error('[Recurring Task Check Error]:', err));
    }

    const { projectId, taskListId, status, excludeArchived, scope, compact, userScope, userName } = req.query;
    const where = {};
    if (projectId) where.projectId = String(projectId);
    if (taskListId) where.taskListId = String(taskListId);

    if (userScope) {
      const scopeId = String(userScope).trim();
      const scopeName = userName ? String(userName).trim() : '';
      where.AND = where.AND || [];
      where.AND.push({
        OR: [
          { assignees: { contains: scopeId, mode: 'insensitive' } },
          { creatorId: scopeId },
          ...(scopeName ? [{ createdBy: { equals: scopeName, mode: 'insensitive' } }] : [])
        ]
      });
    }

    if (scope === 'dashboard') {
      where.OR = [
        { status: null },
        { status: { notIn: ['Archived', 'Archive', 'Delivered', 'Prod Verified', 'Not an issue'] } }
      ];
      const tasks = await prisma.task.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        select: TASK_DASHBOARD_SELECT
      });
      return res.json(tasks);
    }

    if (scope === 'calendar') {
      where.dueDate = { not: null };
      where.OR = [
        { status: null },
        { status: { notIn: ['Archived', 'Archive'] } }
      ];
      const tasks = await prisma.task.findMany({
        where,
        orderBy: { dueDate: 'asc' },
        select: {
          id: true,
          taskNo: true,
          title: true,
          status: true,
          priority: true,
          dueDate: true,
          projectRef: { select: { name: true } }
        }
      });
      return res.json(tasks.map(({ projectRef, ...t }) => ({
        ...t,
        projectName: projectRef?.name || ''
      })));
    }

    if (status === 'Archived') {
      where.status = { in: ['Archived', 'Archive'] };
    } else if (excludeArchived === 'true') {
      where.OR = [
        { status: null },
        { status: { notIn: ['Archived', 'Archive'] } }
      ];
    }

    const baseSelect = compact === 'true' ? TASK_COMPACT_SELECT : TASK_LIST_SELECT;
    const tasks = await prisma.task.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      select: { ...baseSelect, projectRef: { select: { name: true } } }
    });
    const result = tasks.map(({ projectRef, ...t }) => ({
      ...t,
      projectName: projectRef?.name || ''
    }));
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/tasks/:idOrDisplayId', async (req, res) => {
  try {
    const param = req.params.idOrDisplayId;
    let task = null;

    // Check if it is a UUID
    const isUuid = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(param);

    if (isUuid) {
      task = await prisma.task.findUnique({
        where: { id: param },
        include: { projectRef: { select: { name: true } } }
      });
    } else {
      // It's a display ID, e.g. T359369 or S12345
      const digits = param.replace(/\D/g, '');
      task = await prisma.task.findFirst({
        where: {
          OR: [
            { id: param },
            { taskNo: { equals: param, mode: 'insensitive' } },
            ...(digits ? [
              { taskNo: { equals: digits, mode: 'insensitive' } },
              { taskNo: { equals: `T${digits}`, mode: 'insensitive' } },
              { taskNo: { equals: `S${digits}`, mode: 'insensitive' } },
              { taskNo: { equals: `B${digits}`, mode: 'insensitive' } },
              { taskNo: { equals: `C${digits}`, mode: 'insensitive' } }
            ] : [])
          ]
        },
        include: { projectRef: { select: { name: true } } }
      });

      if (!task && digits) {
        const tasks = await prisma.task.findMany({
          where: {
            taskNo: {
              contains: digits
            }
          },
          include: { projectRef: { select: { name: true } } }
        });

        task = tasks.find(t => getTaskDisplayId(t).toLowerCase() === param.toLowerCase());
      }
    }

    if (!task) {
      return res.status(404).json({ error: 'Task not found' });
    }

    let recurrenceFrequency = task.recurrenceFrequency;
    let recurrenceDetail = task.recurrenceDetail;
    let taskTypeOverride = task.taskType;
    if (task.recurringTemplateId) {
      const template = await prisma.task.findUnique({
        where: { id: task.recurringTemplateId },
        select: { recurrenceFrequency: true, recurrenceDetail: true, taskType: true }
      });
      if (template) {
        recurrenceFrequency = template.recurrenceFrequency;
        recurrenceDetail = template.recurrenceDetail;
        taskTypeOverride = 'Recurring Task';
      }
    }

    const result = {
      ...task,
      projectName: task.projectRef?.name || '',
      recurrenceFrequency,
      recurrenceDetail,
      taskType: taskTypeOverride
    };
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

function getTaskTitleError(rawTitle) {
  const trimmed = typeof rawTitle === 'string' ? rawTitle.trim() : '';
  if (!trimmed) return 'Title is required';
  if (trimmed.length < 3 || trimmed.length > 100) return 'Title must be 3-100 characters';
  return null;
}

app.post('/api/tasks', async (req, res) => {
  try {
    console.log('POST /api/tasks body:', req.body);
    let { id, comments, createdAt, createdBy: createdByName, ...taskData } = req.body;

    const titleErr = getTaskTitleError(taskData.title);
    if (titleErr) {
      return res.status(400).json({ error: titleErr });
    }
    taskData.title = taskData.title.trim();
    
    // Resolve creator ID, creator name, and check duplicate taskNo in parallel
    const userIdFromHeader = req.headers['x-user-id'];
    let finalCreatorId = userIdFromHeader || null;
    let finalCreatedBy = createdByName || null;

    const [userObj, existing] = await Promise.all([
      userIdFromHeader ? prisma.user.findUnique({ where: { id: userIdFromHeader } }) : Promise.resolve(null),
      taskData.taskNo ? prisma.task.findFirst({ where: { taskNo: { equals: taskData.taskNo, mode: 'insensitive' } } }) : Promise.resolve(null)
    ]);

    if (userObj) {
      finalCreatedBy = userObj.fullName || `${userObj.firstName || ''} ${userObj.lastName || ''}`.trim() || userObj.email;
    }

    taskData.creatorId = finalCreatorId;
    taskData.createdBy = finalCreatedBy;
    if ((!taskData.assignees || !String(taskData.assignees).trim()) && finalCreatorId) {
      taskData.assignees = finalCreatorId;
    }

    // Sanitize and convert dates
    ['startDate', 'endDate', 'dueDate', 'assignedDate', 'deliveredDate', 'nextOccurrence', 'lastOccurrence'].forEach(key => {
      if (taskData[key]) {
        const d = new Date(taskData[key]);
        if (!isNaN(d.getTime())) {
          taskData[key] = d;
        } else {
          delete taskData[key];
        }
      } else {
        delete taskData[key];
      }
    });

    if (taskData.status === 'Delivered' && !taskData.deliveredDate) {
      taskData.deliveredDate = new Date();
    }

    if (taskData.taskType === 'Recurring Task' && taskData.recurrenceFrequency) {
      taskData.nextOccurrence = getInitialRecurrenceDate(taskData.recurrenceFrequency, taskData.recurrenceDetail, taskData.dueDate || new Date());
    }

    // Sanitize numbers
    ['estimatedHours', 'approvedHours', 'actualHours', 'employeeHours', 'billableAmount'].forEach(key => {
      if (taskData[key] !== undefined) {
        if (taskData[key] === '' || taskData[key] === null || taskData[key] === undefined) {
          taskData[key] = null;
        } else {
          const val = parseFloat(taskData[key]);
          taskData[key] = isNaN(val) ? null : val;
        }
      }
    });
    
    // Universal model field sanitizer to protect Prisma against drift
    taskData = sanitizeTaskData(taskData);

    const isDuplicateTaskNo = !!existing;

    // Auto-generate sequential task number if not provided, placeholder, or duplicate (fast indexed query)
    if (!taskData.taskNo || taskData.taskNo.startsWith('TSK-') || isDuplicateTaskNo) {
      const latestTasks = await prisma.task.findMany({
        where: { taskNo: { not: null } },
        select: { taskNo: true },
        orderBy: { createdAt: 'desc' },
        take: 50
      });
      let maxNo = 0;
      let prefix = taskData.parentId ? 'S' : 'T';
      const type = (taskData.taskType || '').toLowerCase();
      if (type === 'bug') {
        prefix = 'B';
      } else if (type === 'calls/meetings') {
        prefix = 'C';
      }
      for (const t of latestTasks) {
        if (t.taskNo) {
          const digits = parseInt(t.taskNo.replace(/\D/g, ''), 10);
          if (!isNaN(digits) && digits > maxNo && digits < 50000) {
            maxNo = digits;
          }
        }
      }
      if (maxNo === 0) {
        const maxRecord = await prisma.$queryRaw`SELECT MAX(NULLIF(regexp_replace(task_no, '\D', '', 'g'), '')::int) as max_val FROM tasks WHERE task_no IS NOT NULL AND length(regexp_replace(task_no, '\D', '', 'g')) <= 6;`.catch(() => null);
        maxNo = maxRecord?.[0]?.max_val || 0;
      }
      taskData.taskNo = `${prefix}${maxNo + 1}`;
    }

    taskData = await validateTaskForeignKeys(taskData);

    const task = await prisma.task.create({
      data: taskData,
      include: { projectRef: { select: { name: true } } }
    });

    clearApiCache('tasks');
    clearApiCache('projects');
    clearApiCache('taskLists');

    const isBugTask = (task.taskType && (task.taskType.trim().toLowerCase() === 'bug' || task.taskType.trim().toLowerCase() === 'bug report')) || (task.taskNo && task.taskNo.startsWith('B'));

    // Helper: get a flat list of assigned user IDs from a comma-separated string
    const getAssigneeIds = (assigneesStr) => (assigneesStr || '').split(',').map(s => s.trim()).filter(Boolean);
    // Helper: check if creator self-assigned (creator ID is in the assignees list)
    const creatorId = task.creatorId || finalCreatorId || null;
    const assigneeIds = getAssigneeIds(task.assignees);
    const isSelfAssigned = creatorId && assigneeIds.includes(creatorId);

    if (isBugTask) {
      // For Bug tasks, notify assignees (excluding creator if self-assigned or creator)
      // Other users, including admins, will not receive notifications unless assigned.
      try {
        const creatorIdentifiers = [creatorId, finalCreatorId, task.createdBy].filter(Boolean).map(s => s.toLowerCase());
        const bugRecipients = assigneeIds.filter(id => !creatorIdentifiers.includes(id.toLowerCase()));

        if (bugRecipients.length > 0) {
          createNotification(bugRecipients, `New Bug Report: ${task.title}`, `A new bug report has been created: ${task.title}`);
          // Send email asynchronously in background so response isn't blocked
          getTaskDetailsForEmail(task).then(({ taskListName, projectName }) => {
            return notifyEmailsByNames(bugRecipients, `New Bug Report: ${task.title}`, {
              author: finalCreatedBy || createdByName || task.createdBy || 'User',
              action: 'created bug report',
              itemTitle: task.title,
              boardName: taskListName,
              projectName: projectName,
              buttonText: 'View Item',
              taskId: getTaskDisplayId(task)
            }, 'task');
          }).catch(notifErr => console.error('Error sending bug report notifications:', notifErr));
        }
      } catch (notifErr) {
        console.error('Error creating bug report notifications:', notifErr);
      }
    } else if (task.assignees) {
      // For all other task types (regular, Calls/Meetings, Recurring Task):
      // In production, exclude creator from notification if they self-assigned.
      // In development, allow notification even if self-assigned so that developers testing locally receive the email.
      const isDev = process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'DEV';
      const notifyAssigneeIds = (isSelfAssigned && !isDev)
        ? assigneeIds.filter(id => id !== creatorId)
        : assigneeIds;
      const notifyAssignees = notifyAssigneeIds.join(',');

      console.log(`[Task Assignment] Task "${task.title}" (ID: ${task.taskNo}) assignees: "${task.assignees}". isSelfAssigned: ${isSelfAssigned}, notifyAssignees: "${notifyAssignees}"`);

      if (notifyAssignees) {
        createNotification(notifyAssignees, `New Task Assigned: ${task.title}`, `You have been assigned to a new task.`);
        // Send email asynchronously in background so response isn't blocked
        getTaskDetailsForEmail(task).then(({ taskListName, projectName }) => {
          console.log(`[Task Notification] Triggering email dispatch for assignees: "${notifyAssignees}"`);
          return notifyEmailsByNames(notifyAssignees, `New Task Assigned: ${task.title}`, {
            author: finalCreatedBy || createdByName || 'Admin',
            action: 'assigned you to',
            itemTitle: task.title,
            boardName: taskListName,
            projectName: projectName,
            buttonText: 'View Item',
            taskId: getTaskDisplayId(task)
          }, 'task');
        }).catch(notifErr => console.error('Error sending task assigned notifications:', notifErr));
      } else {
        console.log(`[Task Notification] Skipped email notification (no assignees to notify, self-assigned in production)`);
      }
    }

    const { projectRef, ...restTask } = task;
    const result = {
      ...restTask,
      projectName: projectRef?.name || taskData.projectName || ''
    };
    res.json(result);
  } catch (error) {
    console.error('POST /api/tasks error:', error);
    res.status(500).json({ error: error.message });
  }
});

const isUpdaterAssignee = async (task, updaterId) => {
  if (!updaterId) return false;
  if (!task.assignees) return false;

  const assigneesList = task.assignees.split(',').map(a => a.trim().toLowerCase()).filter(Boolean);
  if (assigneesList.includes(updaterId.toLowerCase())) {
    return true;
  }

  // Look up updater user details
  const updater = await prisma.user.findUnique({ where: { id: updaterId } });
  if (!updater) return false;

  const updaterEmail = (updater.email || '').toLowerCase();
  const updaterFullName = (updater.fullName || '').toLowerCase();
  const updaterFirstName = (updater.firstName || '').toLowerCase();
  const updaterLastName = (updater.lastName || '').toLowerCase();

  for (const assignee of assigneesList) {
    if (assignee === updaterEmail) return true;
    if (assignee === updaterFullName) return true;
    if (assignee === updaterFirstName) return true;
    if (assignee === updaterLastName) return true;
  }

  return false;
};

app.put('/api/tasks/:id', async (req, res) => {
  try {
    console.log('PUT /api/tasks body:', req.body);
    let { id, createdAt, comments, updatedBy: updatedByName, ...taskData } = req.body;

    if (taskData.title !== undefined) {
      const titleErr = getTaskTitleError(taskData.title);
      if (titleErr) {
        return res.status(400).json({ error: titleErr });
      }
      taskData.title = taskData.title.trim();
    }
    
    const userIdFromHeader = req.headers['x-user-id'];
    let finalUpdaterName = updatedByName || null;
    
    // Fetch user and existing task in parallel to eliminate sequential round-trip delay
    const [userObj, existingTask] = await Promise.all([
      userIdFromHeader ? prisma.user.findUnique({ where: { id: userIdFromHeader } }) : Promise.resolve(null),
      prisma.task.findUnique({ where: { id: req.params.id } })
    ]);

    if (userObj) {
      finalUpdaterName = userObj.fullName || `${userObj.firstName || ''} ${userObj.lastName || ''}`.trim() || userObj.email;
    }
    if (!existingTask) {
      return res.status(404).json({ error: 'Task not found' });
    }

    // Sanitize and convert dates
    ['startDate', 'endDate', 'dueDate', 'assignedDate', 'deliveredDate', 'nextOccurrence', 'lastOccurrence'].forEach(key => {
      if (taskData[key] !== undefined) {
        if (taskData[key]) {
          const d = new Date(taskData[key]);
          if (!isNaN(d.getTime())) {
            taskData[key] = d;
          } else {
            taskData[key] = null;
          }
        } else {
          taskData[key] = null;
        }
      }
    });

    const finalStatus = taskData.status !== undefined ? taskData.status : existingTask.status;
    let finalDeliveredDate = taskData.deliveredDate !== undefined ? taskData.deliveredDate : existingTask.deliveredDate;
    if (finalStatus === 'Delivered' && !finalDeliveredDate) {
      finalDeliveredDate = new Date();
      taskData.deliveredDate = finalDeliveredDate;
    }

    // Recurrence frequency and detail delegation logic
    if (taskData.recurrenceFrequency !== undefined || taskData.recurrenceDetail !== undefined) {
      const frequencyVal = taskData.recurrenceFrequency !== undefined ? taskData.recurrenceFrequency : existingTask.recurrenceFrequency;
      const detailVal = taskData.recurrenceDetail !== undefined ? taskData.recurrenceDetail : existingTask.recurrenceDetail;

      if (existingTask.recurringTemplateId) {
        // Save on the template instead of the instance
        const updateData = {};
        if (taskData.recurrenceFrequency !== undefined) {
          updateData.recurrenceFrequency = taskData.recurrenceFrequency;
        }
        if (taskData.recurrenceDetail !== undefined) {
          updateData.recurrenceDetail = taskData.recurrenceDetail;
        }

        // Get existing template to see if we need to update nextOccurrence
        const templateTask = await prisma.task.findUnique({ where: { id: existingTask.recurringTemplateId } });
        if (templateTask) {
          const finalFreq = updateData.recurrenceFrequency !== undefined ? updateData.recurrenceFrequency : templateTask.recurrenceFrequency;
          const finalDetail = updateData.recurrenceDetail !== undefined ? updateData.recurrenceDetail : templateTask.recurrenceDetail;
          
          updateData.nextOccurrence = getInitialRecurrenceDate(finalFreq, finalDetail, templateTask.dueDate || new Date());
        }

        await prisma.task.update({
          where: { id: existingTask.recurringTemplateId },
          data: updateData
        });

        // Remove from current payload so it's not saved at the instance level
        delete taskData.recurrenceFrequency;
        delete taskData.recurrenceDetail;
      } else {
        // This is the template task. Save it directly.
        taskData.nextOccurrence = getInitialRecurrenceDate(frequencyVal, detailVal, taskData.dueDate || existingTask.dueDate || new Date());
      }
    }

    if (taskData.taskType === 'Recurring Task' && !existingTask.nextOccurrence) {
      taskData.nextOccurrence = getInitialRecurrenceDate(
        taskData.recurrenceFrequency || existingTask.recurrenceFrequency,
        taskData.recurrenceDetail || existingTask.recurrenceDetail,
        taskData.dueDate || existingTask.dueDate || new Date()
      );
    }

    // Sanitize numbers
    ['estimatedHours', 'approvedHours', 'actualHours', 'employeeHours', 'billableAmount'].forEach(key => {
      if (taskData[key] !== undefined) {
        if (taskData[key] === '' || taskData[key] === null || taskData[key] === undefined) {
          taskData[key] = null;
        } else {
          const val = parseFloat(taskData[key]);
          taskData[key] = isNaN(val) ? null : val;
        }
      }
    });
    
    // Prevent UI from overwriting auto-calculated log totals
    delete taskData.actualHours;
    delete taskData.employeeHours;

    // Universal model field sanitizer to protect Prisma against drift
    taskData = sanitizeTaskData(taskData);
    taskData = await validateTaskForeignKeys(taskData);

    const task = await prisma.task.update({
      where: { id: req.params.id },
      data: taskData,
      include: { projectRef: { select: { name: true } } }
    });

    // Sync status and assignee updates back to any linked wishlist item
    await syncWishlistFromTask(task, existingTask, {
      syncStatus: taskData.status !== undefined,
      syncAssignees: taskData.assignees !== undefined
    });

    // Check if status changed to "Delivered" and the updater is one of the assignees
    const newStatus = taskData.status;
    const oldStatus = existingTask.status;
    if (newStatus !== undefined && newStatus === 'Delivered' && oldStatus !== 'Delivered') {
      try {
        const updaterId = req.headers['x-user-id'];
        if (await isUpdaterAssignee(existingTask, updaterId)) {
          let creatorEmail = null;
          let creatorName = 'Creator';

          // First try using creatorId
          if (existingTask.creatorId) {
            const creatorUser = await prisma.user.findUnique({ where: { id: existingTask.creatorId } });
            if (creatorUser && creatorUser.email) {
              creatorEmail = creatorUser.email;
              creatorName = creatorUser.fullName || `${creatorUser.firstName || ''} ${creatorUser.lastName || ''}`.trim() || creatorUser.email;
            }
          }

          // Next try using createdBy
          if (!creatorEmail && existingTask.createdBy) {
            const nameOrEmail = existingTask.createdBy.trim();
            if (nameOrEmail.includes('@')) {
              creatorEmail = nameOrEmail;
            } else {
              const creatorUser = await prisma.user.findFirst({
                where: {
                  OR: [
                    { email: { equals: nameOrEmail, mode: 'insensitive' } },
                    { fullName: { equals: nameOrEmail, mode: 'insensitive' } },
                    { firstName: { equals: nameOrEmail, mode: 'insensitive' } },
                    { lastName: { equals: nameOrEmail, mode: 'insensitive' } }
                  ]
                }
              });
              if (creatorUser && creatorUser.email) {
                creatorEmail = creatorUser.email;
                creatorName = creatorUser.fullName || `${creatorUser.firstName || ''} ${creatorUser.lastName || ''}`.trim() || creatorUser.email;
              }
            }
          }

          if (creatorEmail) {
            const frontendUrl = getAppUrl(); // This environment's address (see appUrl.js)
            const route = task.id ? `/tasks/${task.id}` : '/tasks';
            
            // Resolve updater's name
            let updaterName = updatedByName;
            if (!updaterName && updaterId) {
              const updaterUser = await prisma.user.findUnique({ where: { id: updaterId } });
              if (updaterUser) {
                updaterName = updaterUser.fullName || `${updaterUser.firstName || ''} ${updaterUser.lastName || ''}`.trim() || updaterUser.email;
              }
            }
            if (!updaterName) {
              updaterName = 'An assignee';
            }

            const { taskListName, projectName } = await getTaskDetailsForEmail(task);

            const userContext = {
              author: updaterName,
              action: 'changed status to Delivered for',
              itemTitle: task.title,
              boardName: taskListName,
              projectName: projectName,
              buttonText: 'View Item',
              taskId: getTaskDisplayId(task),
              buttonLink: `${frontendUrl}${route}`
            };

            sendNotificationEmail(creatorEmail, `Task Delivered: ${task.title}`, userContext, 'task').catch(err => console.error('[Delivered Notification Error]', err.message));
          }
        }
      } catch (err) {
        console.error('[Delivered Notification Error]', err.message);
      }
    }

    
    // Determine newly added assignees to avoid spamming existing assignees
    const getAssigneesList = (assigneesStr) => {
      if (!assigneesStr) return [];
      return assigneesStr.split(',').map(a => a.trim().toLowerCase()).filter(Boolean);
    };

    let addedAssigneesStr = '';
    if (taskData.assignees !== undefined) {
      const oldAssigneesNormalized = getAssigneesList(existingTask.assignees);
      const newAssigneesRaw = (taskData.assignees || '').split(',').map(a => a.trim()).filter(Boolean);
      const addedAssigneesRaw = newAssigneesRaw.filter(a => !oldAssigneesNormalized.includes(a.toLowerCase()));
      addedAssigneesStr = addedAssigneesRaw.join(', ');
    }

    // Notify newly assigned users about task assignment
    if (addedAssigneesStr) {
      const isReassignment = existingTask.assignees && existingTask.assignees.trim().length > 0;
      const notificationTitle = isReassignment ? `Task Reassigned: ${task.title}` : `Task Assigned: ${task.title}`;
      const notificationMsg = isReassignment ? `You have been reassigned to this task.` : `You have been assigned to this task.`;

      console.log(`[Task Reassignment] Task "${task.title}" (ID: ${task.taskNo || task.id}) new assignees: "${addedAssigneesStr}"`);

      createNotification(addedAssigneesStr, notificationTitle, notificationMsg);
      // Send email asynchronously in background
      getTaskDetailsForEmail(task).then(({ taskListName, projectName }) => {
        return notifyEmailsByNames(addedAssigneesStr, notificationTitle, {
          author: finalUpdaterName || updatedByName || 'Admin',
          action: isReassignment ? 'reassigned you to' : 'assigned you to',
          itemTitle: task.title,
          boardName: taskListName,
          projectName: projectName,
          buttonText: 'View Item',
          taskId: getTaskDisplayId(task)
        }, 'task');
      }).catch(notifErr => console.error('Error sending task reassignment notifications:', notifErr));
    }

    const { projectRef, ...restTask } = task;
    const result = {
      ...restTask,
      projectName: projectRef?.name || taskData.projectName || existingTask.projectName || ''
    };
    res.json(result);
  } catch (error) {
    console.error('PUT /api/tasks error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/tasks/:id', async (req, res) => {
  try {
    clearApiCache('tasks');
    clearApiCache('projects');
    clearApiCache('taskLists');
    const existing = await prisma.task.findUnique({
      where: { id: req.params.id }
    });
    if (!existing) {
      return res.json({ success: true });
    }
    await prisma.task.delete({
      where: { id: req.params.id }
    });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 8. Comments
app.get('/api/tasks/:id/comments', async (req, res) => {
  try {
    const comments = await prisma.comment.findMany({
      where: { taskId: req.params.id },
      include: { user: true },
      orderBy: { createdAt: 'desc' }
    });
    const mapped = comments.map(c => ({
      ...c,
      author: c.user?.fullName || c.user?.firstName || 'Anonymous'
    }));
    res.json(mapped);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ── TASK WORK LOGS ──────────────────────────────────────────────────────────
app.get('/api/tasks/:id/worklogs', async (req, res) => {
  try {
    const logs = await prisma.workLog.findMany({
      where: { taskId: req.params.id },
      include: { user: true },
      orderBy: { logDate: 'desc' }
    });
    res.json(logs);
  } catch (error) {
    console.error('GET worklogs error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/tasks/:id/worklogs', async (req, res) => {
  try {
    const log = await prisma.workLog.create({
      data: {
        taskId: req.params.id,
        userId: req.body.userId,
        logDate: new Date(req.body.logDate),
        hoursWorked: parseFloat(req.body.hoursWorked),
        description: req.body.description,
        isBilled: req.body.isBilled || false
      }
    });

    const allLogs = await prisma.workLog.findMany({ where: { taskId: req.params.id } });
    const billedHours = allLogs.filter(l => l.isBilled).reduce((sum, l) => sum + l.hoursWorked, 0);
    const employeeHours = allLogs.filter(l => !l.isBilled).reduce((sum, l) => sum + l.hoursWorked, 0);
    await prisma.task.update({
      where: { id: req.params.id },
      data: { 
        actualHours: billedHours,
        employeeHours: employeeHours
      }
    });

    res.json(log);
  } catch (error) {
    console.error('POST worklogs error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/worklogs/:logId', async (req, res) => {
  try {
    const { logDate, hoursWorked, description, isBilled } = req.body;
    const log = await prisma.workLog.update({
      where: { id: req.params.logId },
      data: {
        logDate: new Date(logDate),
        hoursWorked: parseFloat(hoursWorked),
        description,
        isBilled: isBilled || false
      }
    });

    const allLogs = await prisma.workLog.findMany({ where: { taskId: log.taskId } });
    const billedHours = allLogs.filter(l => l.isBilled).reduce((sum, l) => sum + l.hoursWorked, 0);
    const employeeHours = allLogs.filter(l => !l.isBilled).reduce((sum, l) => sum + l.hoursWorked, 0);
    await prisma.task.update({
      where: { id: log.taskId },
      data: { 
        actualHours: billedHours,
        employeeHours: employeeHours
      }
    });

    res.json(log);
  } catch (error) {
    console.error('PUT worklogs error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/worklogs', async (req, res) => {
  try {
    const { startDate, endDate, userId, includeCalls, compact } = req.query;
    const isCompact = compact === 'true';
    const where = {};
    if (startDate || endDate) {
      where.logDate = {};
      if (startDate) where.logDate.gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        where.logDate.lte = end;
      }
    }
    if (userId && userId !== 'all') where.userId = userId;
    where.isBilled = false;
    // Exclude calls/meetings tasks unless explicitly requested
    if (includeCalls !== 'true') {
      where.task = { taskType: { not: 'calls/meetings' } };
    }
    const logs = isCompact
      ? await prisma.workLog.findMany({
          where,
          select: { id: true, taskId: true, userId: true, hoursWorked: true },
          orderBy: { logDate: 'desc' }
        })
      : await prisma.workLog.findMany({
          where,
          include: {
            user: { select: { id: true, firstName: true, lastName: true, fullName: true, email: true, role: true } },
            task: { select: { id: true, title: true, status: true, taskType: true, estimatedHours: true, approvedHours: true, actualHours: true } }
          },
          orderBy: { logDate: 'desc' }
        });
    res.json(logs);
  } catch (error) {
    console.error('GET /api/worklogs error:', error);
    res.status(500).json({ error: error.message });
  }
});


app.delete('/api/worklogs/:logId', async (req, res) => {
  try {
    const log = await prisma.workLog.findUnique({ where: { id: req.params.logId } });
    if (!log) return res.status(404).json({ error: 'Not found' });
    
    await prisma.workLog.delete({ where: { id: req.params.logId } });
    
    const allLogs = await prisma.workLog.findMany({ where: { taskId: log.taskId } });
    const billedHours = allLogs.filter(l => l.isBilled).reduce((sum, l) => sum + l.hoursWorked, 0);
    const employeeHours = allLogs.filter(l => !l.isBilled).reduce((sum, l) => sum + l.hoursWorked, 0);
    await prisma.task.update({
      where: { id: log.taskId },
      data: { 
        actualHours: billedHours,
        employeeHours: employeeHours
      }
    });

    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/tasks/:id/comments', async (req, res) => {
  try {
    const authorName = req.body.author || 'Anonymous';
    let authorId = req.body.authorId;

    if (authorId) {
      // Verify authorId exists in the database
      const userExists = await prisma.user.findUnique({
        where: { id: authorId }
      });
      if (!userExists) {
        authorId = null;
      }
    }

    if (!authorId) {
      // Find the author's user ID since Prisma requires it
      const userRecord = await prisma.user.findFirst({
        where: {
          OR: [
            { fullName: authorName },
            { firstName: authorName },
            { lastName: authorName },
            { email: authorName }
          ]
        }
      });
      authorId = userRecord?.id;
    }

    if (!authorId) {
       const fallbackUser = await prisma.user.findFirst();
       authorId = fallbackUser?.id;
    }

    const comment = await prisma.comment.create({
      data: {
        taskId: req.params.id,
        text: req.body.text,
        authorId: authorId,
        parentId: req.body.parentId || null
      },
      include: { user: true }
    });

    const commentAuthorName = comment.user?.fullName || comment.user?.firstName || authorName;

    // Notify assignees about the new comment
    try {
      const task = await prisma.task.findUnique({ where: { id: req.params.id } });
      if (task && task.assignees) {
        // Exclude the commenter from receiving their own notification (compare by UUID, name, or email)
        const assignees = task.assignees
          .split(',')
          .map(a => a.trim())
          .filter(a => {
            if (!a) return false;
            // Compare as UUID/ID
            if (comment.authorId && a.toLowerCase() === comment.authorId.toLowerCase()) return false;
            if (comment.user && comment.user.id && a.toLowerCase() === comment.user.id.toLowerCase()) return false;
            // Compare as name/email
            const aLower = a.toLowerCase();
            if (commentAuthorName && aLower === commentAuthorName.toLowerCase()) return false;
            if (comment.user) {
              const firstLower = (comment.user.firstName || '').toLowerCase();
              const lastLower = (comment.user.lastName || '').toLowerCase();
              const fullLower = (comment.user.fullName || '').toLowerCase();
              const emailLower = (comment.user.email || '').toLowerCase();
              if (firstLower && aLower === firstLower) return false;
              if (lastLower && aLower === lastLower) return false;
              if (fullLower && aLower === fullLower) return false;
              if (emailLower && aLower === emailLower) return false;
            }
            return true;
          });

        if (assignees.length > 0) {
          const previewText = comment.text ? comment.text.substring(0, 60) : '(attachment)';
          createNotification(assignees, `New Comment on ${task.title}`, `${commentAuthorName} commented: "${previewText}..."`);

          const { taskListName, projectName } = await getTaskDetailsForEmail(task);

          // Email assignees about the comment
          notifyEmailsByNames(assignees, `New Comment on: ${task.title}`, {
            author: commentAuthorName,
            action: 'commented on',
            itemTitle: task.title,
            boardName: taskListName,
            projectName: projectName,
            commentText: comment.text || '(attachment)',
            buttonText: 'View Task',
            taskId: getTaskDisplayId(task)
          }, 'comment');
        }
      }
      
      // Notify mentioned users
      const mentions = (comment.text || '').match(/@([a-zA-Z0-9_]+)/g);
      if (mentions) {
        const mentionedNames = mentions.map(m => m.substring(1));
        createNotification(mentionedNames, `You were mentioned in ${task ? task.title : 'a task'}`, `${commentAuthorName} mentioned you: "${comment.text.substring(0, 30)}..."`);
        
        let taskListName = 'Tasks Board';
        let projectName = 'General';
        if (task) {
          const details = await getTaskDetailsForEmail(task);
          taskListName = details.taskListName;
          projectName = details.projectName;
        }

        notifyEmailsByNames(mentionedNames, `You were mentioned in ${task ? task.title : 'a task'}`, {
          author: commentAuthorName,
          action: 'mentioned you in an update on',
          itemTitle: task ? task.title : 'a task',
          boardName: taskListName,
          projectName: projectName,
          commentText: comment.text,
          buttonText: 'Reply on Spagylo CRM',
          taskId: getTaskDisplayId(task)
        }, 'comment');
      }
    } catch (e) {
      console.error('Failed to send comment notification', e);
    }

    res.json({
      ...comment,
      author: commentAuthorName
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/tasks/:id/comments/:commentId/react', async (req, res) => {
  try {
    const { emoji, user } = req.body;
    const comment = await prisma.comment.findUnique({ where: { id: req.params.commentId } });
    let reactions = comment.reactions || {};
    if (typeof reactions === 'string') reactions = JSON.parse(reactions);
    
    if (!reactions[emoji]) reactions[emoji] = [];
    const idx = reactions[emoji].indexOf(user);
    if (idx > -1) {
      reactions[emoji].splice(idx, 1);
      if (reactions[emoji].length === 0) delete reactions[emoji];
    } else {
      reactions[emoji].push(user);
    }

    const updated = await prisma.comment.update({
      where: { id: req.params.commentId },
      data: { reactions }
    });
    res.json(updated);
  } catch (error) {
    console.error('React error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/comments/:id', async (req, res) => {
  try {
    const comment = await prisma.comment.update({
      where: { id: req.params.id },
      data: {
        text: req.body.text
      },
      include: { user: true }
    });
    res.json({
      ...comment,
      author: comment.user?.fullName || comment.user?.firstName || 'Anonymous'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/comments/:id', async (req, res) => {
  try {
    await prisma.comment.deleteMany({
      where: { parentId: req.params.id }
    });
    await prisma.comment.delete({
      where: { id: req.params.id }
    });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


// 9. Project Queries
app.post('/api/project-queries', async (req, res) => {
  try {
    const { title, description, sentTo, status, solved, priority, projectId } = req.body;

    // Auto-generate queryId like QRY-0001
    const count = await prisma.projectQuery.count({ where: { projectId } });
    const queryId = `QRY-${String(count + 1).padStart(4, '0')}`;

    const query = await prisma.projectQuery.create({
      data: {
        queryId,
        title,
        description,
        sentToId: sentTo || null,
        status: status || 'Open',
        solved: solved === undefined ? false : Boolean(solved),
        priority: priority || 'Medium',
        projectId
      }
    });
    if (query.sentToId) {
      createNotification([query.sentToId], `New Query Assigned`, `You have a new query: ${query.title}`);
    }
    res.json({ ...query, sentTo: query.sentToId });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/project-queries/:id', async (req, res) => {
  try {
    const { title, description, sentTo, status, solved, priority } = req.body;
    const updateData = {};
    if (title !== undefined) updateData.title = title;
    if (description !== undefined) updateData.description = description;
    if (sentTo !== undefined) updateData.sentToId = sentTo || null;
    if (status !== undefined) updateData.status = status;
    if (solved !== undefined) updateData.solved = Boolean(solved);
    if (priority !== undefined) updateData.priority = priority;

    const query = await prisma.projectQuery.update({
      where: { id: req.params.id },
      data: updateData
    });
    if (query.sentToId) {
      createNotification([query.sentToId], `Query Updated`, `Query ${query.title} was updated.`);
    }
    res.json({ ...query, sentTo: query.sentToId });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/project-queries/:id', async (req, res) => {
  try {
    await prisma.projectQuery.delete({
      where: { id: req.params.id }
    });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 9a. Clients
app.get('/api/clients', async (req, res) => {
  try {
    const clients = await prisma.client.findMany({
      orderBy: { createdAt: 'desc' }
    });
    res.json(clients);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/clients', async (req, res) => {
  try {
    const { projects, tasks, estimations, parentAgency, agencyClients, ...rest } = req.body;
    if (rest.parentAgencyId === '') rest.parentAgencyId = null;
    const client = await prisma.client.create({
      data: rest
    });
    res.json(client);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/clients/:id', async (req, res) => {
  try {
    const { projects, tasks, estimations, parentAgency, agencyClients, ...rest } = req.body;
    if (rest.parentAgencyId === '') rest.parentAgencyId = null;
    const client = await prisma.client.update({
      where: { id: req.params.id },
      data: rest
    });
    res.json(client);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/clients/:id', async (req, res) => {
  try {
    const projectsCount = await prisma.project.count({ where: { clientId: req.params.id } });
    if (projectsCount > 0) {
      return res.status(400).json({ error: 'Cannot delete client because they have associated projects.' });
    }
    await prisma.client.delete({
      where: { id: req.params.id }
    });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 9b. Estimations (List summary first; full estimation details fetched on click via /api/estimations/:id)
app.get('/api/estimations', async (req, res) => {
  try {
    const estimations = await prisma.estimation.findMany({
      select: {
        id: true,
        estimationNo: true,
        taskName: true,
        estimatedHours: true,
        client: true,
        clientId: true,
        projectId: true,
        status: true,
        taskId: true,
        createdAt: true,
        clientRef: { select: { id: true, name: true, company: true } },
        projectRef: { select: { id: true, name: true } }
      },
      orderBy: { createdAt: 'desc' }
    });
    res.json(estimations);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/estimations/:id', async (req, res) => {
  try {
    const estimation = await prisma.estimation.findUnique({
      where: { id: req.params.id },
      include: { clientRef: true, projectRef: true, taskRef: true }
    });
    if (!estimation) return res.status(404).json({ error: 'Estimation not found' });
    res.json(estimation);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/estimations', async (req, res) => {
  try {
    const count = await prisma.estimation.count();
    const estimationNo = `EST-${String(count + 1).padStart(4, '0')}`;
    
    // Clean up input fields to match prisma
    const { id, createdAt, updatedAt, projectRef, clientRef, taskRef, taskId, clientId, projectId, estimatedHours, ...rest } = req.body;
    
    const estimation = await prisma.estimation.create({
      data: {
        ...rest,
        estimationNo,
        estimatedHours: parseFloat(estimatedHours) || 0,
        clientId: clientId || null,
        projectId: projectId || null
      }
    });
    res.json(estimation);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/estimations/:id', async (req, res) => {
  try {
    const { id, createdAt, updatedAt, projectRef, clientRef, taskRef, taskId, clientId, projectId, estimatedHours, ...rest } = req.body;
    
    const estimation = await prisma.estimation.update({
      where: { id: req.params.id },
      data: {
        ...rest,
        estimatedHours: estimatedHours !== undefined ? parseFloat(estimatedHours) || 0 : undefined,
        clientId: clientId !== undefined ? (clientId || null) : undefined,
        projectId: projectId !== undefined ? (projectId || null) : undefined
      }
    });
    res.json(estimation);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/estimations/:id', async (req, res) => {
  try {
    await prisma.estimation.delete({
      where: { id: req.params.id }
    });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/estimations/:id/convert', async (req, res) => {
  try {
    const estimation = await prisma.estimation.findUnique({
      where: { id: req.params.id },
      include: { projectRef: true }
    });
    
    if (!estimation) return res.status(404).json({ error: 'Estimation not found' });
    if (estimation.status === 'Converted') return res.status(400).json({ error: 'Already converted' });

    const { projectId, assignees, assignedDate, dueDate, priority, taskListId, taskType } = req.body;

    let finalProjectId = projectId || estimation.projectId;
    let finalProjectName = estimation.projectRef ? estimation.projectRef.name : null;

    if (projectId && projectId !== estimation.projectId) {
      const proj = await prisma.project.findUnique({ where: { id: projectId } });
      if (proj) {
        finalProjectName = proj.name;
      }
    }

    // Create the task based on estimation
    const task = await prisma.task.create({
      data: {
        title: estimation.taskName,
        description: estimation.description,
        projectId: finalProjectId,
        clientId: estimation.clientId,
        estimatedHours: estimation.estimatedHours,
        status: 'To Do',
        priority: priority || 'Medium',
        taskType: taskType || 'Feature',
        assignees: assignees || null,
        assignedDate: assignedDate ? new Date(assignedDate) : null,
        dueDate: dueDate ? new Date(dueDate) : null,
        taskListId: taskListId || null,
      }
    });

    // Update estimation
    const updatedEst = await prisma.estimation.update({
      where: { id: estimation.id },
      data: { status: 'Converted', taskId: task.id }
    });

    res.json({ task, estimation: updatedEst });
  } catch (error) {
    console.error('Convert estimation error:', error);
    res.status(500).json({ error: error.message });
  }
});

// 9c. Wishlists
const normalizeWishlistId = (listId) => {
  if (!listId) return listId;
  const match = String(listId).trim().match(/^WL-0*(\d+)$/i);
  return match ? `WL-${parseInt(match[1], 10)}` : listId;
};

const formatTaskDisplayId = (t) => {
  if (!t) return null;
  const no = t.taskNo || '';
  const digits = no.replace(/\D/g, '');

  if (t.parentId) {
    if (digits) return `S${digits}`;
    const idSlug = (t.id || '').replace(/-/g, '').substring(0, 8);
    return `S${idSlug}`;
  }

  let prefix = 'T';
  const type = (t.taskType || '').toLowerCase();
  if (type === 'recurring task' || t.recurringTemplateId) {
    prefix = 'R';
  } else if (type === 'bug') {
    prefix = 'B';
  } else if (type === 'calls/meetings') {
    prefix = 'C';
  } else if (no && /^[A-Za-z]/.test(no) && !no.startsWith('TSK-')) {
    prefix = no.charAt(0).toUpperCase();
  }

  if (digits) return `${prefix}${digits}`;
  const idSlug = (t.id || '').replace(/-/g, '').substring(0, 8);
  return `${prefix}${idSlug}`;
};

const formatWishlistRecord = (item, taskMap = null) => {
  const linkedTask = item.taskId && taskMap ? taskMap.get(item.taskId) : null;
  const resolvedStatus = linkedTask?.status || (item.status === 'Taken' ? 'To Do' : item.status);
  return {
    ...item,
    status: resolvedStatus,
    listId: normalizeWishlistId(item.listId),
    project: item.projectRef?.name || item.project || null,
    taskNo: linkedTask?.taskNo || item.taskNo || null,
    taskDisplayId: linkedTask ? formatTaskDisplayId(linkedTask) : (item.taskDisplayId || null),
  };
};

const attachWishlistTaskMeta = async (items) => {
  const list = Array.isArray(items) ? items : [items].filter(Boolean);
  const taskIds = [...new Set(list.map(i => i.taskId).filter(Boolean))];
  if (taskIds.length === 0) {
    return list.map(i => formatWishlistRecord(i));
  }
  const tasks = await prisma.task.findMany({
    where: { id: { in: taskIds } },
    select: { id: true, taskNo: true, taskType: true, status: true, parentId: true, recurringTemplateId: true }
  });
  const taskMap = new Map(tasks.map(t => [t.id, t]));
  return list.map(i => formatWishlistRecord(i, taskMap));
};

const getNextWishlistId = async () => {
  const existing = await prisma.wishlist.findMany({
    where: { listId: { startsWith: 'WL-' } },
    select: { listId: true }
  });
  let maxNum = 0;
  for (const row of existing) {
    const match = (row.listId || '').match(/^WL-(\d+)$/i);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `WL-${maxNum + 1}`;
};

async function syncWishlistFromTask(task, existingTask, { syncStatus = false, syncAssignees = false } = {}) {
  if (!task?.id) return;
  try {
    const wishlistUpdate = {};

    if (syncStatus && task.status && task.status !== existingTask?.status) {
      wishlistUpdate.status = task.status;
    }

    if (syncAssignees && task.assignees !== existingTask?.assignees) {
      const tokens = String(task.assignees || '')
        .split(',')
        .map(t => t.trim())
        .filter(Boolean);

      if (tokens.length === 0) {
        wishlistUpdate.takenBy = null;
        wishlistUpdate.takenById = null;
      } else {
        const resolved = await Promise.all(tokens.map(t => resolveWishlistUser(t)));
        const names = resolved.map(r => r.name).filter(Boolean);
        const ids = resolved.map(r => r.id).filter(Boolean);
        wishlistUpdate.takenBy = names.length > 0 ? names.join(', ') : null;
        wishlistUpdate.takenById = ids.length > 0 ? ids.join(', ') : null;
      }
    }

    if (Object.keys(wishlistUpdate).length > 0) {
      await prisma.wishlist.updateMany({
        where: { taskId: task.id },
        data: wishlistUpdate
      });
    }
  } catch (err) {
    console.error('[Wishlist Task Sync Error]', err.message);
  }
}

const resolveWishlistUser = async (userIdOrName) => {
  if (!userIdOrName) return { id: null, name: null };
  const trimmed = String(userIdOrName).trim();
  if (!trimmed) return { id: null, name: null };
  const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(trimmed);
  if (isUUID) {
    const u = await prisma.user.findUnique({ where: { id: trimmed } });
    if (u) {
      const displayName = u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email;
      return { id: u.id, name: displayName };
    }
    return { id: trimmed, name: null };
  }
  return { id: null, name: trimmed };
};

const isUserMemberOfProject = (proj, u) => {
  if (!proj || !u) return false;
  if ((u.role || '').trim().toLowerCase() === 'admin') return true;
  const memberTokens = (proj.members || '').split(',').map(m => m.trim().toLowerCase()).filter(Boolean);
  if (memberTokens.length === 0) return false;
  const uId = (u.id || '').toLowerCase();
  const uFull = (u.fullName || '').toLowerCase();
  const uFirstLast = `${(u.firstName || '').toLowerCase()} ${(u.lastName || '').toLowerCase()}`.trim();
  const uEmail = (u.email || '').toLowerCase();
  return (
    (uId && memberTokens.includes(uId)) ||
    (uFull && memberTokens.includes(uFull)) ||
    (uFirstLast && memberTokens.includes(uFirstLast)) ||
    (uEmail && memberTokens.includes(uEmail))
  );
};

app.get('/api/wishlists', async (req, res) => {
  try {
    const { projectId, status, listId } = req.query;
    const where = {};
    if (projectId) where.projectId = projectId;
    if (status) where.status = status;
    if (listId) where.listId = listId;

    const items = await prisma.wishlist.findMany({
      where,
      include: {
        projectRef: { select: { id: true, name: true, members: true } }
      },
      orderBy: [
        { sortOrder: 'asc' },
        { createdAt: 'desc' },
        { listId: 'desc' }
      ]
    });
    const formatted = await attachWishlistTaskMeta(items);
    res.json(formatted);
  } catch (error) {
    console.error('GET /api/wishlists error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/wishlists/:id', async (req, res) => {
  try {
    const item = await prisma.wishlist.findUnique({
      where: { id: req.params.id },
      include: { projectRef: { select: { id: true, name: true, members: true } } }
    });
    if (!item) return res.status(404).json({ error: 'Wishlist item not found' });
    const [formatted] = await attachWishlistTaskMeta([item]);
    res.json(formatted);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/wishlists', async (req, res) => {
  try {
    const {
      description,
      projectId,
      project,
      createdBy,
      created_by,
      items
    } = req.body;

    const userIdFromHeader = req.headers['x-user-id'];
    let finalCreatorId = userIdFromHeader || null;
    let finalCreatedBy = (createdBy || created_by || '').trim() || null;

    if (userIdFromHeader) {
      const creatorUser = await prisma.user.findUnique({ where: { id: userIdFromHeader } });
      if (creatorUser) {
        finalCreatedBy = creatorUser.fullName || `${creatorUser.firstName || ''} ${creatorUser.lastName || ''}`.trim() || creatorUser.email;
      }
    }

    let resolvedProjectId = projectId || null;
    let resolvedProjectName = (project || '').trim() || null;
    if (resolvedProjectId) {
      const proj = await prisma.project.findUnique({ where: { id: resolvedProjectId }, select: { id: true, name: true, members: true } });
      if (proj) {
        resolvedProjectName = proj.name;
        const currentMembers = String(proj.members || '').split(',').map(m => m.trim()).filter(Boolean);
        if (currentMembers.length === 0 && finalCreatorId) {
          const updatedMembers = await appendDefaultProjectMembers(prisma, proj.members, finalCreatorId);
          await prisma.project.update({
            where: { id: proj.id },
            data: { members: updatedMembers }
          }).catch(() => {});
        }
      }
    }

    // list_id is always auto-generated on creation; taken_by is not part of create
    const rawEntries = Array.isArray(items) && items.length > 0
      ? items.map(entry => (typeof entry === 'string' ? { description: entry } : entry))
      : [{ description }];

    const cleanedEntries = rawEntries
      .map(e => ({ description: (e.description || '').trim() }))
      .filter(e => e.description.length > 0);

    if (cleanedEntries.length === 0) {
      return res.status(400).json({ error: 'Task content description is required' });
    }

    const [finalListId, minAgg] = await Promise.all([
      getNextWishlistId(),
      prisma.wishlist.aggregate({ _min: { sortOrder: true } })
    ]);
    const baseSortOrder = minAgg?._min?.sortOrder !== null && minAgg?._min?.sortOrder !== undefined
      ? minAgg._min.sortOrder - cleanedEntries.length
      : 0;

    const preparedRows = cleanedEntries.map((entry, idx) => ({
      listId: finalListId,
      description: entry.description,
      projectId: resolvedProjectId,
      project: resolvedProjectName,
      createdBy: finalCreatedBy,
      creatorId: finalCreatorId,
      status: 'Open',
      takenBy: null,
      takenById: null,
      sortOrder: baseSortOrder + idx
    }));

    const created = await prisma.$transaction(
      preparedRows.map(data =>
        prisma.wishlist.create({
          data,
          include: { projectRef: { select: { id: true, name: true, members: true } } }
        })
      )
    );

    const formatted = created.map(formatWishlistRecord);
    if (Array.isArray(items)) {
      return res.json({ listId: finalListId, items: formatted });
    }
    res.json(formatted[0]);
  } catch (error) {
    console.error('POST /api/wishlists error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/wishlists/reorder', async (req, res) => {
  try {
    const { orderedIds } = req.body;
    if (!Array.isArray(orderedIds)) {
      return res.status(400).json({ error: 'orderedIds array is required' });
    }
    const cleanIds = orderedIds.map(id => String(id || '').trim()).filter(Boolean);
    if (cleanIds.length === 0) {
      return res.json({ success: true });
    }

    await prisma.$transaction(
      cleanIds.map((id, idx) =>
        prisma.wishlist.updateMany({
          where: { id },
          data: { sortOrder: idx }
        })
      )
    );
    res.json({ success: true });
  } catch (error) {
    console.error('PUT /api/wishlists/reorder error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/wishlists/:id', async (req, res) => {
  try {
    const existing = await prisma.wishlist.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Wishlist item not found' });

    const isTaken = Boolean(existing.taskId || existing.takenById || existing.takenBy);

    const {
      description,
      projectId,
      project
    } = req.body;

    const updateData = {};

    if (description !== undefined) {
      const trimmedDesc = String(description || '').trim();
      if (!trimmedDesc) {
        return res.status(400).json({ error: 'Description cannot be empty' });
      }
      updateData.description = trimmedDesc;
    }

    if (!isTaken) {
      if (projectId !== undefined) {
        if (projectId) {
          const proj = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true, name: true } });
          updateData.projectId = projectId;
          updateData.project = proj ? proj.name : (project || null);
        } else {
          updateData.projectId = null;
          updateData.project = project ? String(project).trim() : null;
        }
      } else if (project !== undefined) {
        updateData.project = project ? String(project).trim() : null;
      }
    }

    const updated = await prisma.wishlist.update({
      where: { id: req.params.id },
      data: updateData,
      include: { projectRef: { select: { id: true, name: true, members: true } } }
    });

    const [formatted] = await attachWishlistTaskMeta([updated]);
    res.json(formatted);
  } catch (error) {
    console.error('PUT /api/wishlists/:id error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/wishlists/:id/take', async (req, res) => {
  try {
    const existing = await prisma.wishlist.findUnique({
      where: { id: req.params.id },
      include: { projectRef: { select: { id: true, name: true, clientId: true } } }
    });
    if (!existing) return res.status(404).json({ error: 'Wishlist item not found' });
    if (existing.takenById || existing.taskId) {
      return res.status(400).json({ error: 'This wishlist item has already been taken' });
    }

    const requestedAssigneeId = req.body?.assigneeId || req.body?.userId;
    const headerUserId = req.headers['x-user-id'];
    const takerUserId = requestedAssigneeId || existing.creatorId || headerUserId;
    if (!takerUserId) {
      return res.status(400).json({ error: 'Assignee user is required to take a wishlist item' });
    }
    const takerUser = await prisma.user.findUnique({
      where: { id: String(takerUserId).trim() },
      select: { id: true, fullName: true, firstName: true, lastName: true, email: true, role: true }
    });
    if (!takerUser) {
      return res.status(400).json({ error: 'Invalid assignee user' });
    }
    const taker = {
      id: takerUser.id,
      name: takerUser.fullName || `${takerUser.firstName || ''} ${takerUser.lastName || ''}`.trim() || takerUser.email
    };

    let actor = taker;
    if (headerUserId && String(headerUserId).trim() !== taker.id) {
      const actorUser = await prisma.user.findUnique({
        where: { id: String(headerUserId).trim() },
        select: { id: true, fullName: true, firstName: true, lastName: true, email: true }
      });
      if (actorUser) {
        actor = {
          id: actorUser.id,
          name: actorUser.fullName || `${actorUser.firstName || ''} ${actorUser.lastName || ''}`.trim() || actorUser.email
        };
      }
    }

    const rawTaskListId = req.body?.taskListId ? String(req.body.taskListId).trim() : '';
    if (!rawTaskListId) {
      return res.status(400).json({ error: 'Task Group is required to take a wishlist item' });
    }

    let finalTaskListId = null;
    let derivedProjectId = null;
    const isSyntheticGeneral = rawTaskListId.startsWith('gen_');

    if (isSyntheticGeneral) {
      derivedProjectId = rawTaskListId.slice(4) || null;
      if (existing.projectId && derivedProjectId && derivedProjectId !== existing.projectId) {
        return res.status(400).json({ error: 'Selected task group does not belong to the project' });
      }
    } else {
      const taskGroup = await prisma.taskList.findUnique({
        where: { id: rawTaskListId },
        select: { id: true, projectId: true }
      });
      if (!taskGroup) {
        return res.status(404).json({ error: 'Selected task group not found' });
      }
      derivedProjectId = taskGroup.projectId || null;
      finalTaskListId = taskGroup.id;
    }

    const finalProjectId = existing.projectId || req.body?.projectId || derivedProjectId || null;
    if (finalProjectId && derivedProjectId && derivedProjectId !== finalProjectId) {
      return res.status(400).json({ error: 'Selected task group does not belong to the project' });
    }

    let proj = null;
    if (finalProjectId) {
      proj = await prisma.project.findUnique({
        where: { id: finalProjectId },
        select: { id: true, name: true, clientId: true, members: true }
      });
      if (!proj) {
        return res.status(404).json({ error: 'Selected project not found' });
      }
    }

    // Generate next sequential taskNo (matching POST /api/tasks)
    const latestTasks = await prisma.task.findMany({
      where: { taskNo: { not: null } },
      select: { taskNo: true },
      orderBy: { createdAt: 'desc' },
      take: 50
    });
    let maxNo = 0;
    for (const t of latestTasks) {
      if (t.taskNo) {
        const digits = parseInt(t.taskNo.replace(/\D/g, ''), 10);
        if (!isNaN(digits) && digits > maxNo && digits < 50000) {
          maxNo = digits;
        }
      }
    }
    if (maxNo === 0) {
      const maxRecord = await prisma.$queryRaw`SELECT MAX(NULLIF(regexp_replace(task_no, '\D', '', 'g'), '')::int) as max_val FROM tasks WHERE task_no IS NOT NULL AND length(regexp_replace(task_no, '\D', '', 'g')) <= 6;`.catch(() => null);
      maxNo = maxRecord?.[0]?.max_val || 0;
    }
    const nextTaskNo = `T${maxNo + 1}`;

    const collapsedDesc = String(existing.description || '').replace(/\s+/g, ' ').trim();
    let taskTitle = collapsedDesc;
    if (taskTitle.length > 100) {
      taskTitle = `${taskTitle.slice(0, 97)}...`;
    } else if (taskTitle.length < 3) {
      taskTitle = `Wishlist: ${taskTitle || existing.listId}`;
    }

    const result = await prisma.$transaction(async (tx) => {
      let resolvedTaskListId = finalTaskListId;
      if (isSyntheticGeneral && finalProjectId) {
        let genGroup = await tx.taskList.findFirst({
          where: {
            projectId: finalProjectId,
            name: { equals: 'General Tasks', mode: 'insensitive' }
          },
          select: { id: true }
        });
        if (!genGroup) {
          genGroup = await tx.taskList.create({
            data: { name: 'General Tasks', projectId: finalProjectId },
            select: { id: true }
          });
        }
        resolvedTaskListId = genGroup.id;
      }

      const openQueue = await tx.wishlist.findMany({
        where: { takenBy: null, takenById: null, taskId: null },
        select: { id: true },
        orderBy: [
          { sortOrder: 'asc' },
          { createdAt: 'desc' },
          { listId: 'desc' }
        ]
      });
      const openIdx = openQueue.findIndex(w => w.id === existing.id);
      const derivedPriority = openIdx === 0 ? 'Critical' : openIdx === 1 ? 'High' : 'Medium';

      const createdTask = await tx.task.create({
        data: {
          taskNo: nextTaskNo,
          title: taskTitle,
          description: existing.description,
          status: 'To Do',
          priority: derivedPriority,
          taskType: 'Task',
          projectId: finalProjectId,
          clientId: proj?.clientId || null,
          taskListId: resolvedTaskListId,
          assignees: taker.id,
          assignedDate: new Date(),
          creatorId: actor.id,
          createdBy: actor.name
        }
      });
      const updatedWishlist = await tx.wishlist.update({
        where: { id: existing.id },
        data: {
          projectId: finalProjectId,
          project: proj ? proj.name : existing.project,
          takenBy: taker.name,
          takenById: taker.id,
          status: 'To Do',
          taskId: createdTask.id
        },
        include: { projectRef: { select: { id: true, name: true, members: true } } }
      });
      return { createdTask, updatedWishlist };
    });

    const taskMap = new Map([[result.createdTask.id, result.createdTask]]);
    res.json({
      wishlist: formatWishlistRecord(result.updatedWishlist, taskMap),
      task: result.createdTask
    });
  } catch (error) {
    console.error('POST /api/wishlists/:id/take error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/wishlists/:id', async (req, res) => {
  try {
    await prisma.wishlist.delete({
      where: { id: req.params.id }
    });
    res.json({ success: true });
  } catch (error) {
    console.error('DELETE /api/wishlists/:id error:', error);
    res.status(500).json({ error: error.message });
  }
});

// 9d. Project Access Requests
app.get('/api/project-access-requests', async (req, res) => {
  try {
    const { status, userId } = req.query;
    const where = {};
    if (status) where.status = String(status);
    if (userId) where.userId = String(userId);

    const requests = await prisma.projectAccessRequest.findMany({
      where,
      include: {
        projectRef: { select: { id: true, name: true, status: true, members: true } },
        userRef: { select: { id: true, fullName: true, firstName: true, lastName: true, email: true, role: true, empId: true } }
      },
      orderBy: { createdAt: 'desc' }
    });
    res.json(requests);
  } catch (error) {
    console.error('GET /api/project-access-requests error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/project-access-requests', async (req, res) => {
  try {
    const userId = String(req.headers['x-user-id'] || req.body?.userId || '').trim();
    const projectId = String(req.body?.projectId || '').trim();
    if (!userId || !projectId) {
      return res.status(400).json({ error: 'userId and projectId are required' });
    }

    const [proj, requester] = await Promise.all([
      prisma.project.findUnique({ where: { id: projectId }, select: { id: true, name: true, members: true } }),
      prisma.user.findUnique({ where: { id: userId }, select: { id: true, fullName: true, firstName: true, lastName: true, email: true, role: true } })
    ]);
    if (!proj) return res.status(404).json({ error: 'Project not found' });
    if (!requester) return res.status(404).json({ error: 'User not found' });

    if (isUserMemberOfProject(proj, requester)) {
      return res.status(400).json({ error: 'You already have access to this project' });
    }

    const existingPending = await prisma.projectAccessRequest.findFirst({
      where: { projectId, userId, status: 'Pending' },
      include: {
        projectRef: { select: { id: true, name: true, status: true, members: true } },
        userRef: { select: { id: true, fullName: true, firstName: true, lastName: true, email: true, role: true, empId: true } }
      }
    });
    if (existingPending) {
      return res.json(existingPending);
    }

    const created = await prisma.projectAccessRequest.create({
      data: { projectId, userId, status: 'Pending' },
      include: {
        projectRef: { select: { id: true, name: true, status: true, members: true } },
        userRef: { select: { id: true, fullName: true, firstName: true, lastName: true, email: true, role: true, empId: true } }
      }
    });

    const requesterName = requester.fullName || `${requester.firstName || ''} ${requester.lastName || ''}`.trim() || requester.email;
    const admins = await prisma.user.findMany({
      where: { role: { equals: 'Admin', mode: 'insensitive' }, status: 'Active' },
      select: { id: true }
    });
    if (admins.length > 0) {
      createNotification(
        admins.map(a => a.id).join(','),
        `Project Access Request: ${proj.name}`,
        `${requesterName} requested access to ${proj.name}.`
      );
    }

    res.json(created);
  } catch (error) {
    console.error('POST /api/project-access-requests error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/project-access-requests/:id/approve', async (req, res) => {
  try {
    const existing = await prisma.projectAccessRequest.findUnique({
      where: { id: req.params.id },
      include: {
        projectRef: { select: { id: true, name: true, members: true } },
        userRef: { select: { id: true, fullName: true, firstName: true, lastName: true, email: true } }
      }
    });
    if (!existing) return res.status(404).json({ error: 'Access request not found' });

    const currentMembers = (existing.projectRef?.members || '')
      .split(',')
      .map(m => m.trim())
      .filter(Boolean);
    if (!currentMembers.includes(existing.userId)) {
      currentMembers.push(existing.userId);
    }

    const [, updatedRequest] = await prisma.$transaction([
      prisma.project.update({
        where: { id: existing.projectId },
        data: { members: currentMembers.join(',') }
      }),
      prisma.projectAccessRequest.update({
        where: { id: existing.id },
        data: { status: 'Approved' },
        include: {
          projectRef: { select: { id: true, name: true, status: true, members: true } },
          userRef: { select: { id: true, fullName: true, firstName: true, lastName: true, email: true, role: true, empId: true } }
        }
      })
    ]);

    clearApiCache('projects');
    createNotification(
      existing.userId,
      `Project Access Approved: ${existing.projectRef?.name || 'Project'}`,
      `Your access request for ${existing.projectRef?.name || 'the project'} has been approved.`
    );

    res.json(updatedRequest);
  } catch (error) {
    console.error('PUT /api/project-access-requests/:id/approve error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/project-access-requests/:id/reject', async (req, res) => {
  try {
    const existing = await prisma.projectAccessRequest.findUnique({
      where: { id: req.params.id },
      include: { projectRef: { select: { id: true, name: true } } }
    });
    if (!existing) return res.status(404).json({ error: 'Access request not found' });

    const updatedRequest = await prisma.projectAccessRequest.update({
      where: { id: existing.id },
      data: { status: 'Rejected' },
      include: {
        projectRef: { select: { id: true, name: true, status: true, members: true } },
        userRef: { select: { id: true, fullName: true, firstName: true, lastName: true, email: true, role: true, empId: true } }
      }
    });

    createNotification(
      existing.userId,
      `Project Access Rejected: ${existing.projectRef?.name || 'Project'}`,
      `Your access request for ${existing.projectRef?.name || 'the project'} was rejected.`
    );

    res.json(updatedRequest);
  } catch (error) {
    console.error('PUT /api/project-access-requests/:id/reject error:', error);
    res.status(500).json({ error: error.message });
  }
});

// 10. Reports
const syncReportsTable = async () => {
  try {
    const tasks = await prisma.task.findMany({
      where: { status: 'Delivered' },
      include: {
        clientRef: true,
        projectRef: {
          include: { clientRef: true }
        },
      }
    });

    const reportsToInsert = tasks.map(task => {
      // Resolve clientId: prefer task's own clientId, fall back to project's clientId
      const resolvedClientId = task.clientId || (task.projectRef ? task.projectRef.clientId : null);

      // Resolve company name: prefer task's own clientRef, fall back to project's clientRef
      const resolvedClient = task.clientRef || (task.projectRef ? task.projectRef.clientRef : null);
      const resolvedCompanyName = resolvedClient ? (resolvedClient.company || resolvedClient.name) : null;

      // Resolve project name
      const resolvedProjectName = task.projectName || (task.projectRef ? task.projectRef.name : null);

      return {
        id: task.id,
        taskNo: task.taskNo,
        title: task.title,
        companyName: resolvedCompanyName,
        projectName: resolvedProjectName,
        projectId: task.projectId,
        clientId: resolvedClientId,
        assignees: task.assignees,
        billableHours: task.approvedHours || 0.0,
        alreadyBilled: task.actualHours || 0.0,
        deliveredDate: task.deliveredDate || task.updatedAt,
      };
    });

    await prisma.$transaction([
      prisma.report.deleteMany(),
      prisma.report.createMany({ data: reportsToInsert })
    ]);
  } catch (err) {
    console.error('Failed to sync reports table:', err);
  }
};

async function fetchDeliveredReportRows({ startDate, endDate, project, assignee, client }) {
  const whereClause = {
    status: 'Delivered',
    deliveredDate: { gte: startDate, lte: endDate }
  };

  if (assignee && assignee !== 'All Assignees') {
    whereClause.assignees = { contains: assignee, mode: 'insensitive' };
  }
  if (project && project !== 'All Projects') {
    whereClause.projectRef = { name: project };
  }
  if (client && client !== 'All Clients') {
    whereClause.OR = [{ clientId: client }, { projectRef: { clientId: client } }];
  }

  const tasks = await prisma.task.findMany({
    where: whereClause,
    orderBy: { deliveredDate: 'desc' },
    select: {
      id: true,
      taskNo: true,
      parentId: true,
      title: true,
      taskListId: true,
      taskList: { select: { name: true } },
      projectId: true,
      assignees: true,
      deliveredDate: true,
      approvedHours: true,
      actualHours: true,
      projectRef: { select: { name: true, clientRef: { select: { company: true, name: true } } } },
      clientRef: { select: { company: true, name: true } }
    }
  });

  if (tasks.length === 0) return [];

  const taskIds = tasks.map(t => t.id);
  const workLogs = await prisma.workLog.findMany({
    where: { taskId: { in: taskIds }, isBilled: false },
    select: { taskId: true, hoursWorked: true }
  });
  const timeSpentMap = {};
  workLogs.forEach(l => { timeSpentMap[l.taskId] = (timeSpentMap[l.taskId] || 0) + (l.hoursWorked || 0); });

  return tasks.map(t => {
    const resolvedClient = t.clientRef || t.projectRef?.clientRef;
    const companyName = resolvedClient ? (resolvedClient.company || resolvedClient.name) : null;
    return {
      id: t.id,
      taskNo: t.taskNo,
      parentId: t.parentId || null,
      title: t.title,
      taskGroupName: t.taskList?.name || null,
      taskListId: t.taskListId || null,
      projectName: t.projectRef?.name || null,
      projectId: t.projectId,
      assignees: t.assignees,
      deliveredDate: t.deliveredDate,
      clientRef: companyName ? { company: companyName } : null,
      taskApprovedHours: t.approvedHours || 0.0,
      taskActualHours: t.actualHours || 0.0,
      timeSpent: timeSpentMap[t.id] || 0
    };
  });
}

// 10. Reports
app.get('/api/reports/monthly', async (req, res) => {
  try {
    const { month, year, project, assignee, client } = req.query;
    const currentDate = new Date();
    const targetMonth = month ? parseInt(month) - 1 : currentDate.getMonth();
    const targetYear = year ? parseInt(year) : currentDate.getFullYear();

    const startDate = new Date(targetYear, targetMonth, 1);
    const endDate = new Date(targetYear, targetMonth + 1, 0, 23, 59, 59, 999);

    const rows = await fetchDeliveredReportRows({ startDate, endDate, project, assignee, client });
    const periodStr = `${month || (targetMonth + 1)}/${year || targetYear}`;
    res.json(rows.map(r => ({ ...r, workLogPeriodString: periodStr })));
  } catch (error) {
    console.error('GET /api/reports/monthly error:', error);
    res.status(500).json({ error: error.message });
  }
});

// 11. Custom Reports (Range)
app.get('/api/reports/range', async (req, res) => {
  try {
    const { startDate, endDate, project, assignee, client } = req.query;

    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'startDate and endDate are required' });
    }

    const start = new Date(startDate);
    const end = new Date(endDate);

    const rows = await fetchDeliveredReportRows({ startDate: start, endDate: end, project, assignee, client });
    res.json(rows);
  } catch (error) {
    console.error('GET /api/reports/range error:', error);
    res.status(500).json({ error: error.message });
  }
});


// 12. Reports - Tasks Work Log (status-based, filtered by logDate)
app.get('/api/reports/status-based', async (req, res) => {
  try {
    const { period = 'monthly', date, startDate: qStart, endDate: qEnd, project, assignee, client, status } = req.query;

    // ── Build date range from period ──────────────────────────────────────────
    let startDate, endDate;
    if (period === 'custom') {
      if (!qStart || !qEnd) return res.status(400).json({ error: 'startDate and endDate required for custom period' });
      startDate = new Date(qStart);
      startDate.setUTCHours(0, 0, 0, 0);
      endDate   = new Date(qEnd);
      endDate.setUTCHours(23, 59, 59, 999);
    } else {
      let targetDate;
      if (date) {
        targetDate = new Date(date);
      } else {
        const now = new Date();
        targetDate = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
      }

      if (period === 'daily') {
        startDate = new Date(targetDate);
        startDate.setUTCHours(0, 0, 0, 0);
        endDate = new Date(targetDate);
        endDate.setUTCHours(23, 59, 59, 999);
      } else if (period === 'weekly') {
        const day = targetDate.getUTCDay();
        const diffToMonday = day === 0 ? -6 : 1 - day;
        startDate = new Date(targetDate);
        startDate.setUTCDate(targetDate.getUTCDate() + diffToMonday);
        startDate.setUTCHours(0, 0, 0, 0);
        endDate = new Date(startDate);
        endDate.setUTCDate(startDate.getUTCDate() + 6);
        endDate.setUTCHours(23, 59, 59, 999);
      } else {
        // monthly
        startDate = new Date(Date.UTC(targetDate.getUTCFullYear(), targetDate.getUTCMonth(), 1, 0, 0, 0, 0));
        endDate   = new Date(Date.UTC(targetDate.getUTCFullYear(), targetDate.getUTCMonth() + 1, 0, 23, 59, 59, 999));
      }
    }

    // ── Step 1: fetch work logs in the date range ─────────────────────────────
    const workLogWhere = { logDate: { gte: startDate, lte: endDate } };
    if (assignee && assignee !== 'All Assignees') workLogWhere.userId = assignee;

    const workLogs = await prisma.workLog.findMany({
      where: workLogWhere,
      select: { taskId: true, userId: true, hoursWorked: true }
    });

    if (workLogs.length === 0) return res.json([]);

    // ── Step 2: aggregate timeSpent per (task, user) ──────────────────────────
    const aggMap = {};
    workLogs.forEach(l => {
      const key = `${l.taskId}_${l.userId}`;
      if (!aggMap[key]) {
        aggMap[key] = {
          taskId: l.taskId,
          userId: l.userId,
          hours: 0
        };
      }
      aggMap[key].hours += Number(l.hoursWorked) || 0;
    });
    const aggEntries = Object.values(aggMap);
    const taskIds = Array.from(new Set(aggEntries.map(e => e.taskId)));

    // ── Step 3: fetch task details with optional filters ──────────────────────
    const taskWhere = { id: { in: taskIds } };
    if (status  && status  !== 'All')          taskWhere.status     = { equals: status, mode: 'insensitive' };
    if (project && project !== 'All Projects') taskWhere.projectRef = { name: { equals: project, mode: 'insensitive' } };
    if (client  && client  !== 'All Clients')  taskWhere.OR         = [{ clientId: client }, { projectRef: { clientId: client } }];

    const tasks = await prisma.task.findMany({
      where: taskWhere,
      select: {
        id: true,
        taskNo: true,
        parentId: true,
        title: true,
        status: true,
        approvedHours: true,
        estimatedHours: true,
        dueDate: true,
        priority: true,
        taskType: true,
        projectRef: { select: { name: true } }
      },
    });

    // ── Step 4: build result sorted by timeSpent desc ─────────────────────────
    const result = aggEntries
      .map(entry => {
        const t = tasks.find(task => task.id === entry.taskId);
        if (!t) return null; // Filtered out by task filters (project, status, client)
        return {
          id:             t.id,
          taskNo:         t.taskNo,
          parentId:       t.parentId,
          title:          t.title,
          projectName:    t.projectRef?.name || '',
          assignees:      entry.userId,
          status:         t.status,
          timeSpent:      entry.hours,
          billableHours:  t.approvedHours   || 0,
          estimatedHours: t.estimatedHours  || 0,
          dueDate:        t.dueDate,
          priority:       t.priority,
          taskType:       t.taskType,
        };
      })
      .filter(Boolean)
      .sort((a, b) => b.timeSpent - a.timeSpent);

    res.json(result);
  } catch (error) {
    console.error('GET /api/reports/status-based error:', error);
    res.status(500).json({ error: error.message });
  }
});

// 13. Project Attachments
app.get('/api/projects/:projectId/attachments', async (req, res) => {
  try {
    const attachments = await prisma.projectAttachment.findMany({
      where: { projectId: req.params.projectId },
      orderBy: { createdAt: 'desc' }
    });
    res.json(attachments);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/projects/:projectId/attachments', async (req, res) => {
  try {
    const attachment = await prisma.projectAttachment.create({
      data: {
        ...req.body,
        projectId: req.params.projectId
      }
    });
    res.json(attachment);
  } catch (error) {
    console.error('POST attachment error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/projects/:projectId/attachments/:id', async (req, res) => {
  try {
    await prisma.projectAttachment.delete({
      where: { id: req.params.id }
    });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Notifications
app.get('/api/notifications/:userId', async (req, res) => {
  try {
    const notifications = await prisma.notification.findMany({
      where: { userId: { equals: req.params.userId, mode: 'insensitive' } },
      orderBy: { createdAt: 'desc' },
      take: 50 // Limit to recent 50
    });
    res.json(notifications);
  } catch (error) {
    console.error('GET /api/notifications error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/notifications/:id/read', async (req, res) => {
  try {
    const notification = await prisma.notification.update({
      where: { id: req.params.id },
      data: { isRead: true }
    });
    res.json(notification);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/notifications/user/:userId/read-all', async (req, res) => {
  try {
    const result = await prisma.notification.updateMany({
      where: { userId: { equals: req.params.userId, mode: 'insensitive' }, isRead: false },
      data: { isRead: true }
    });
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


// ══════════════════════════════════════════════════════════════════
//  BROWSER EXTENSION API
// ══════════════════════════════════════════════════════════════════

// POST /api/browser/login — authenticate and return JWT
app.post('/api/browser/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });

    const user = await prisma.user.findFirst({ where: { email: { equals: email.trim(), mode: 'insensitive' } } });
    const isMatch = user ? await verifyPassword(password, user.password) : false;
    if (!user || !isMatch) return res.status(401).json({ error: 'Invalid email or password' });
    if (user.status !== 'Active') return res.status(403).json({ error: 'Account is inactive or pending approval' });
    if (await isPasswordChangeRequired(prisma, user.id)) {
      return res.status(403).json({ error: 'Sign in to the CRM website first to choose your password.' });
    }
    if (isProspective(user)) return res.status(403).json({ error: 'The extension is available once you join.' });

    const token = signBrowserToken(user);
    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName || `${user.firstName || ''} ${user.lastName || ''}`.trim(),
        role: user.role,
        empId: user.empId,
      }
    });
  } catch (err) {
    console.error('POST /api/browser/login error:', err);
    res.status(500).json({ error: 'Login failed', details: err.message });
  }
});

// GET /api/browser/me — return current user info
app.get('/api/browser/me', verifyBrowserToken, (req, res) => {
  const u = req.browserUser;
  res.json({
    id: u.id,
    email: u.email,
    fullName: u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim(),
    role: u.role,
    empId: u.empId,
  });
});

// GET /api/browser/projects — return active projects for assignee selection
app.get('/api/browser/projects', verifyBrowserToken, async (req, res) => {
  try {
    const userId = req.browserUser?.id || null;
    const projects = await prisma.project.findMany({
      where: { status: 'Active' },
      select: {
        id: true,
        name: true,
        projectNo: true,
        members: true,
        taskLists: {
          select: {
            id: true,
            name: true,
            isFavorite: true,
            favoritedBy: true,
            tasks: {
              select: { assignees: true }
            }
          }
        }
      },
      orderBy: { name: 'asc' },
    });
    // Compute per-user isFavorite using favoritedBy (same logic as main /api/projects)
    const mapped = projects.map(p => ({
      ...p,
      taskLists: (p.taskLists || []).map(list => {
        const favoritedByArr = list.favoritedBy
          ? list.favoritedBy.split(',').map(id => id.trim()).filter(Boolean)
          : [];
        return {
          id: list.id,
          name: list.name,
          isFavorite: userId ? favoritedByArr.includes(userId) : false
        };
      })
    }));
    res.json(mapped);
  } catch (err) {
    console.error('GET /api/browser/projects error:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/browser/users — return users for assignee selection
app.get('/api/browser/users', verifyBrowserToken, async (req, res) => {
  try {
    const users = await prisma.user.findMany({
      where: { status: 'Active' },
      select: { id: true, fullName: true, firstName: true, lastName: true, email: true, role: true },
      orderBy: { fullName: 'asc' },
    });
    const mapped = users.map(u => ({
      id: u.id,
      name: u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim(),
      email: u.email,
      role: u.role,
    }));
    res.json(mapped);
  } catch (err) {
    console.error('GET /api/browser/users error:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/browser/task — create a bug report task from the extension
app.post('/api/browser/task', verifyBrowserToken, async (req, res) => {
  try {
    const {
      comment,
      title,
      url,
      pageTitle,
      screenshot,          // base64 annotated JPEG
      elementSelector,
      elementXPath,
      elementHTML,
      elementText,
      elementTag,
      elementId,
      elementClasses,
      bounds,
      viewportWidth,
      viewportHeight,
      scrollX,
      scrollY,
      browser,
      userAgent,
      projectId,
      assignees,           // comma-separated user IDs or names
      priority,
      taskType,
      dueDate,
      deliveredDate,
      taskListId,
      severity,
      status,
      tags,
    } = req.body;

    if (!title) return res.status(400).json({ error: 'Title is required' });

    const reporter = req.browserUser;
    const reporterName = reporter.fullName || `${reporter.firstName || ''} ${reporter.lastName || ''}`.trim();
    const now = new Date();

    // User-entered comment/description only (no auto-generated metadata)
    const description = (comment || '').trim();

    // Store screenshot in the pipe-separated string format expected by the frontend
    const attachmentData = screenshot
      ? `${screenshot}|${reporterName}|${now.toISOString()}|browser-report-screenshot.jpg|${reporter.id || ''}`
      : null;

    // Auto-generate task number with B prefix for Bugs
    const allTasks = await prisma.task.findMany({
      select: { taskNo: true }
    });
    let maxNo = 0;
    let prefix = 'T';
    const finalTaskType = taskType || 'Bug';
    const type = finalTaskType.toLowerCase();
    if (type === 'bug' || type === 'bug report') {
      prefix = 'B';
    } else if (type === 'calls/meetings') {
      prefix = 'C';
    }
    for (const t of allTasks) {
      if (t.taskNo) {
        const digits = parseInt(t.taskNo.replace(/\D/g, ''), 10);
        if (!isNaN(digits) && digits > maxNo && digits < 50000) {
          maxNo = digits;
        }
      }
    }
    const taskNo = `${prefix}${maxNo + 1}`;

    // Resolve project
    let resolvedProjectId = null;
    let projectName = null;
    if (projectId) {
      const project = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true, name: true } });
      if (project) { resolvedProjectId = project.id; projectName = project.name; }
    }

    const task = await prisma.task.create({
      data: {
        taskNo,
        title: title,
        description,
        taskType: finalTaskType,
        status: status || 'To Do',
        priority: priority || severity || 'Medium',
        projectId: resolvedProjectId,
        taskListId: taskListId || null,
        assignees: assignees || reporter.id,
        attachments: attachmentData,
        tag: tags ? `${tags}, browser-report` : 'browser-report',
        assignedDate: now,
        dueDate: (dueDate && dueDate.trim()) ? new Date(dueDate) : null,
        deliveredDate: (deliveredDate && deliveredDate.trim()) ? new Date(deliveredDate) : null,
        creatorId: reporter.id,
        createdBy: reporterName,
      }
    });

    // Send notification ONLY to assignees (excluding reporter if self-assigned)
    // Other users, including admins, will not receive notifications unless assigned.
    try {
      const reporterIdentifiers = [reporter.id, reporterName, reporter.email].filter(Boolean).map(s => s.toLowerCase());
      const assigneeIdList = (task.assignees || '').split(',').map(s => s.trim()).filter(Boolean);
      const bugRecipients = assigneeIdList.filter(id => !reporterIdentifiers.includes(id.toLowerCase()));

      if (bugRecipients.length > 0) {
        await createNotification(bugRecipients, `New Bug Report: ${task.title}`, `${reporterName} reported a bug task: ${task.title}`);
        const { taskListName, projectName: pName } = await getTaskDetailsForEmail(task);
        await notifyEmailsByNames(bugRecipients, `New Bug Report: ${task.title}`, {
          author: reporterName || 'User',
          action: 'created bug report',
          itemTitle: task.title,
          boardName: taskListName,
          projectName: pName,
          buttonText: 'View Item',
          taskId: getTaskDisplayId(task)
        }, 'task');
      }
    } catch (notifErr) {
      console.error('Error sending bug report notifications:', notifErr);
    }

    console.log(`[Browser Extension] Task ${taskNo} created by ${reporterName} from ${url}`);
    res.status(201).json({
      success: true,
      taskId: task.id,
      taskNo: task.taskNo,
      title: task.title,
    });
  } catch (err) {
    console.error('POST /api/browser/task error:', err);
    res.status(500).json({ error: 'Failed to create task', details: err.message });
  }
});

const runMigrationIfNecessary = async () => {
  try {
    const tasks = await prisma.task.findMany({
      orderBy: { createdAt: 'asc' }
    });
    
    let updatedCount = 0;
    for (let i = 0; i < tasks.length; i++) {
      const task = tasks[i];
      const targetNo = `T${i + 1}`;
      
      const currentNo = task.taskNo || '';
      const digits = currentNo.replace(/\D/g, '');
      const isSequentialFormat = currentNo.startsWith('T') && digits && !currentNo.startsWith('TSK-');

      const isHugeId = digits && parseInt(digits, 10) >= 50000;

      if (isHugeId || !isSequentialFormat || currentNo !== targetNo) {
        await prisma.task.update({
          where: { id: task.id },
          data: { taskNo: targetNo }
        });
        updatedCount++;
      }
    }
    if (updatedCount > 0) {
      console.log(`[Startup Migration] Successfully migrated task numbers. Updated ${updatedCount} out of ${tasks.length} tasks.`);
    }
  } catch (err) {
    console.error('[Startup Migration Error]', err);
  }
};

const calculateNextRecurrence = (frequency, detail, baseDate) => {
  if (!frequency) return null;
  const nextDate = new Date(baseDate);
  const freq = frequency.toLowerCase();
  const det = (detail || '').trim();

  switch (freq) {
    case 'weekday': {
      const targetDay = {
        monday: 1,
        tuesday: 2,
        wednesday: 3,
        thursday: 4,
        friday: 5
      }[det.toLowerCase()] || 1;

      nextDate.setDate(nextDate.getDate() + 1);
      for (let i = 0; i < 7; i++) {
        if (nextDate.getDay() === targetDay) {
          break;
        }
        nextDate.setDate(nextDate.getDate() + 1);
      }
      return nextDate;
    }
    case 'weekly': {
      const dayMap = {
        sunday: 0,
        monday: 1,
        tuesday: 2,
        wednesday: 3,
        thursday: 4,
        friday: 5,
        saturday: 6
      };
      const targetDays = det
        .split(',')
        .map(d => dayMap[d.trim().toLowerCase()])
        .filter(d => d !== undefined);

      if (targetDays.length === 0) {
        nextDate.setDate(nextDate.getDate() + 7);
        return nextDate;
      }

      nextDate.setDate(nextDate.getDate() + 1);
      for (let i = 0; i < 8; i++) {
        if (targetDays.includes(nextDate.getDay())) {
          break;
        }
        nextDate.setDate(nextDate.getDate() + 1);
      }
      return nextDate;
    }
    case 'monthly': {
      if (det.toLowerCase().includes('last')) {
        const year = nextDate.getFullYear();
        const month = nextDate.getMonth();
        return new Date(year, month + 2, 0);
      } else {
        const targetDay = parseInt(det, 10) || 1;
        let targetMonth = (nextDate.getMonth() + 1) % 12;
        let targetYear = nextDate.getFullYear();
        if (nextDate.getMonth() === 11) {
          targetYear += 1;
        }
        let next = new Date(targetYear, targetMonth, targetDay);
        if (next.getMonth() !== targetMonth) {
          next = new Date(targetYear, targetMonth + 1, 0);
        }
        return next;
      }
    }
    case 'yearly': {
      let targetMonth = nextDate.getMonth();
      let targetDay = nextDate.getDate();

      if (det.includes('-')) {
        const parts = det.split('-');
        if (parts.length === 3) {
          targetMonth = parseInt(parts[1], 10) - 1;
          targetDay = parseInt(parts[2], 10);
        } else if (parts.length === 2) {
          const mStr = parts[0].toLowerCase();
          const monthsShort = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
          const mIdx = monthsShort.indexOf(mStr);
          if (mIdx !== -1) {
            targetMonth = mIdx;
          } else {
            targetMonth = parseInt(parts[0], 10) - 1;
          }
          targetDay = parseInt(parts[1], 10);
        }
      }

      const nextYear = nextDate.getFullYear() + 1;
      let next = new Date(nextYear, targetMonth, targetDay);
      if (next.getMonth() !== targetMonth) {
        next = new Date(nextYear, targetMonth + 1, 0);
      }
      return next;
    }
    default:
      nextDate.setDate(nextDate.getDate() + 1);
      return nextDate;
  }
};

const getInitialRecurrenceDate = (frequency, detail, baseDate) => {
  if (!frequency) return null;
  const start = new Date(baseDate);
  const freq = frequency.toLowerCase();
  const det = (detail || '').trim();

  switch (freq) {
    case 'weekday': {
      const targetDay = {
        monday: 1,
        tuesday: 2,
        wednesday: 3,
        thursday: 4,
        friday: 5
      }[det.toLowerCase()] || 1;
      
      for (let i = 0; i < 7; i++) {
        if (start.getDay() === targetDay) {
          return start;
        }
        start.setDate(start.getDate() + 1);
      }
      return start;
    }
    case 'weekly': {
      const dayMap = {
        sunday: 0,
        monday: 1,
        tuesday: 2,
        wednesday: 3,
        thursday: 4,
        friday: 5,
        saturday: 6
      };
      const targetDays = det
        .split(',')
        .map(d => dayMap[d.trim().toLowerCase()])
        .filter(d => d !== undefined);

      if (targetDays.length === 0) {
        return start;
      }

      for (let i = 0; i < 8; i++) {
        if (targetDays.includes(start.getDay())) {
          return start;
        }
        start.setDate(start.getDate() + 1);
      }
      return start;
    }
    case 'monthly': {
      if (det.toLowerCase().includes('last')) {
        const year = start.getFullYear();
        const month = start.getMonth();
        const lastDay = new Date(year, month + 1, 0);
        if (lastDay >= baseDate) {
          return lastDay;
        }
        return new Date(year, month + 2, 0);
      } else {
        const targetDay = parseInt(det, 10) || 1;
        const year = start.getFullYear();
        const month = start.getMonth();
        let target = new Date(year, month, targetDay);
        if (target.getMonth() !== month) {
          target = new Date(year, month + 1, 0);
        }
        if (target >= baseDate) {
          return target;
        }
        let nextMonth = (month + 1) % 12;
        let nextYear = nextMonth === 0 ? year + 1 : year;
        let next = new Date(nextYear, nextMonth, targetDay);
        if (next.getMonth() !== nextMonth) {
          next = new Date(nextYear, nextMonth + 1, 0);
        }
        return next;
      }
    }
    case 'yearly': {
      let targetMonth = start.getMonth();
      let targetDay = start.getDate();

      if (det.includes('-')) {
        const parts = det.split('-');
        if (parts.length === 3) {
          targetMonth = parseInt(parts[1], 10) - 1;
          targetDay = parseInt(parts[2], 10);
        } else if (parts.length === 2) {
          const mStr = parts[0].toLowerCase();
          const monthsShort = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
          const mIdx = monthsShort.indexOf(mStr);
          if (mIdx !== -1) {
            targetMonth = mIdx;
          } else {
            targetMonth = parseInt(parts[0], 10) - 1;
          }
          targetDay = parseInt(parts[1], 10);
        }
      }

      const year = start.getFullYear();
      let target = new Date(year, targetMonth, targetDay);
      if (target.getMonth() !== targetMonth) {
        target = new Date(year, targetMonth + 1, 0);
      }
      if (target >= baseDate) {
        return target;
      }
      let next = new Date(year + 1, targetMonth, targetDay);
      if (next.getMonth() !== targetMonth) {
        next = new Date(year + 1, targetMonth + 1, 0);
      }
      return next;
    }
    default:
      return start;
  }
};

const getLocalDateStr = (d, offsetHours = 5.5) => {
  if (!d) return null;
  const date = new Date(d);
  if (isNaN(date.getTime())) return null;
  const localMs = date.getTime() + offsetHours * 60 * 60 * 1000;
  return new Date(localMs).toISOString().split('T')[0];
};

async function checkAndGenerateRecurringTasks() {
  try {
    const now = new Date();
    const todayDateStr = getLocalDateStr(now);
    // Find candidate templates: nextOccurrence date on or before end of today
    const endOfToday = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    const templates = await prisma.task.findMany({
      where: {
        taskType: 'Recurring Task',
        recurrenceFrequency: { not: null },
        nextOccurrence: { lte: endOfToday }
      }
    });

    let generatedAny = false;

    // Fetch initial max task number once
    const allTasks = await prisma.task.findMany({ select: { taskNo: true } });
    let maxNo = 0;
    for (const t of allTasks) {
      if (t.taskNo) {
        const digits = parseInt(t.taskNo.replace(/\D/g, ''), 10);
        if (!isNaN(digits) && digits > maxNo && digits < 50000) {
          maxNo = digits;
        }
      }
    }

    for (const template of templates) {
      let currentNext = template.nextOccurrence ? new Date(template.nextOccurrence) : null;
      if (!currentNext) continue;

      let loopCount = 0;
      // Loop while this occurrence is on or before today's calendar date
      while (currentNext && getLocalDateStr(currentNext) <= todayDateStr && loopCount < 10) {
        loopCount++;
        const nextDate = calculateNextRecurrence(template.recurrenceFrequency, template.recurrenceDetail, currentNext);

        await prisma.task.update({
          where: { id: template.id },
          data: {
            lastOccurrence: currentNext,
            nextOccurrence: nextDate
          }
        });

        // 1. Process parameter placeholders in the title
        let instanceTitle = template.title;
        const dayStr = String(currentNext.getDate());
        const yearStr = String(currentNext.getFullYear());
        const monthAbbrev = currentNext.toLocaleString('default', { month: 'short' });
        const monthFull = currentNext.toLocaleString('default', { month: 'long' });
        const monthNum = String(currentNext.getMonth() + 1).padStart(2, '0');

        instanceTitle = instanceTitle
          .replace(/{day}/gi, dayStr)
          .replace(/{date}/gi, dayStr)
          .replace(/{dd}/gi, dayStr.padStart(2, '0'))
          .replace(/{month}/g, monthAbbrev)
          .replace(/{Month}/g, monthFull)
          .replace(/{mmm}/gi, monthAbbrev)
          .replace(/{MMMM}/g, monthFull)
          .replace(/{month_num}/gi, monthNum)
          .replace(/{mm}/gi, monthNum)
          .replace(/{year}/gi, yearStr)
          .replace(/{yyyy}/gi, yearStr)
          .replace(/{YYYY}/gi, yearStr);

        // Support user's example style like: Maintenance for {Aug} {2026}
        const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const longMonths = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        for (let i = 0; i < 12; i++) {
          instanceTitle = instanceTitle
            .replace(new RegExp(`{${shortMonths[i]}}`, 'gi'), monthAbbrev)
            .replace(new RegExp(`{${longMonths[i]}}`, 'gi'), monthFull);
        }
        instanceTitle = instanceTitle.replace(/{\d{4}}/g, yearStr);

        // 2. Sequential task number calculation
        maxNo += 1;
        const taskNo = `T${maxNo}`;

        // 3. Create the instance task
        const newInstance = await prisma.task.create({
          data: {
            taskNo,
            title: instanceTitle,
            description: template.description,
            taskType: 'Task', // Standard task type for the instance
            projectId: template.projectId,
            clientId: template.clientId,
            assignees: template.assignees,
            dueDate: currentNext,
            status: 'To Do',
            priority: template.priority,
            tag: template.tag,
            taskListId: template.taskListId,
            createdBy: template.createdBy,
            creatorId: template.creatorId,
            recurringTemplateId: template.id
          }
        });

        console.log(`[Recurring Task Scheduler] Generated instance task ${taskNo} (${newInstance.id}): "${instanceTitle}" from template ${template.id}`);
        generatedAny = true;

        // Advance currentNext to nextDate for next iteration if multiple occurrences were due
        currentNext = nextDate ? new Date(nextDate) : null;
      }
    }

    if (generatedAny && typeof clearApiCache === 'function') {
      clearApiCache('tasks');
      clearApiCache('projects');
      clearApiCache('taskLists');
    }
  } catch (err) {
    console.error('[Recurring Task Scheduler] Error checking/generating recurring tasks:', err);
  }
}

async function fixDuplicateTaskNumbers() {
  try {
    const allTasks = await prisma.task.findMany({
      orderBy: { createdAt: 'asc' },
      select: { id: true, taskNo: true, taskType: true, parentId: true }
    });

    const seenTaskNos = new Map();
    let maxDigits = 0;

    for (const t of allTasks) {
      if (t.taskNo) {
        const digits = parseInt(t.taskNo.replace(/\D/g, ''), 10);
        if (!isNaN(digits) && digits > maxDigits && digits < 50000) {
          maxDigits = digits;
        }
      }
    }

    let fixCount = 0;
    for (const t of allTasks) {
      if (!t.taskNo) continue;
      const normalizedNo = t.taskNo.trim().toUpperCase();
      if (seenTaskNos.has(normalizedNo)) {
        maxDigits += 1;
        let prefix = t.parentId ? 'S' : 'T';
        const type = (t.taskType || '').toLowerCase();
        if (type === 'bug') prefix = 'B';
        else if (type === 'calls/meetings') prefix = 'C';

        const newNo = `${prefix}${maxDigits}`;
        await prisma.task.update({
          where: { id: t.id },
          data: { taskNo: newNo }
        });
        console.log(`[Deduplicate] Reassigned duplicate task ${t.id} from ${t.taskNo} to ${newNo}`);
        seenTaskNos.set(newNo.toUpperCase(), t.id);
        fixCount++;
      } else {
        seenTaskNos.set(normalizedNo, t.id);
      }
    }
    if (fixCount > 0) {
      if (typeof clearApiCache === 'function') {
        clearApiCache('tasks');
        clearApiCache('projects');
        clearApiCache('taskLists');
      }
      console.log(`[Deduplicate] Successfully fixed ${fixCount} duplicate task number(s).`);
    }
    return fixCount;
  } catch (err) {
    console.error('[Deduplicate] Error fixing duplicate task numbers:', err);
    return 0;
  }
}

registerEmployeeDocumentRoutes(app, prisma, { JWT_SECRET });

app.post('/api/admin/fix-duplicate-task-nos', async (req, res) => {
  const fixed = await fixDuplicateTaskNumbers();
  res.json({ success: true, fixedCount: fixed });
});

app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
  selfHealingPromise.finally(async () => {
    await ensureLeaveSchema();
    await ensureEmployeeDocumentSchema(prisma);
    await refreshCurrentLeaveBalances().catch(err => console.error('[Leave Accrual] Startup refresh failed:', err.message));
    await cleanupExpiredAttendancePhotos(true);
    await fixDuplicateTaskNumbers();
    await checkAndGenerateRecurringTasks();
  });
  setInterval(checkAndGenerateRecurringTasks, 300000); // Check every 5 minutes without hammering DB
  setInterval(() => cleanupExpiredAttendancePhotos(true), 3600000); // Clean up attendance selfies older than 7 days hourly
});

module.exports = app;

