const crypto = require('crypto');
const path = require('path');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const { validateUploadedFile } = require('./employeeDocuments');
const { parseRichText, richTextToPlain, RichTextError } = require('./richText');
const { TERMS_POLICY_KEY, TERMS_POLICY_TITLE, TERMS_PLACEHOLDER } = require('./policyTemplates');

// Company policies. Everyone who is signed in can read them; only Admins add, change or delete them.

const MAX_TITLE = 150;
const MAX_CONTENT = 50000;
const MAX_FILE_MB = 4; // Vercel refuses requests and responses over 4.5 MB
const VIEWABLE = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']); // Types that browsers can show
const LINK_PURPOSE = 'policy-document'; // Keeps these links from being used as a login, and the other way round

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const text = (value) => String(value ?? '').trim();

let schemaPromise = null;
function ensurePolicySchema(prisma) {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS public.company_policies (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          content TEXT NOT NULL,
          updated_by TEXT,
          created_at TIMESTAMP(3) NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP(3) NOT NULL DEFAULT NOW()
        )`);
      // The files are kept in the database because the server's disk is cleared on Vercel
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS public.policy_documents (
          id TEXT PRIMARY KEY,
          policy_id TEXT NOT NULL REFERENCES public.company_policies(id) ON DELETE CASCADE,
          file_name TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          file_size INTEGER NOT NULL,
          data BYTEA NOT NULL,
          created_at TIMESTAMP(3) NOT NULL DEFAULT NOW()
        )`);
      await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS idx_policy_documents_policy_id ON public.policy_documents (policy_id)');
      // Only this server may use them, not Supabase's public API
      await prisma.$executeRawUnsafe('ALTER TABLE public.company_policies ENABLE ROW LEVEL SECURITY');
      await prisma.$executeRawUnsafe('ALTER TABLE public.policy_documents ENABLE ROW LEVEL SECURITY');
      // First run of this version: the sample "Policies, Terms and Conditions" is added once, then it is an ordinary policy
      const [{ found: isSetUp }] = await prisma.$queryRawUnsafe(`
        SELECT EXISTS (SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'company_policies' AND column_name = 'system_key') AS found`);
      // Rich text (see richText.js); content keeps a plain-text copy. system_key marks the sample policy the CRM added.
      await prisma.$executeRawUnsafe('ALTER TABLE public.company_policies ADD COLUMN IF NOT EXISTS body JSONB');
      await prisma.$executeRawUnsafe('ALTER TABLE public.company_policies ADD COLUMN IF NOT EXISTS system_key TEXT');
      await prisma.$executeRawUnsafe('ALTER TABLE public.company_policies ADD COLUMN IF NOT EXISTS is_placeholder BOOLEAN NOT NULL DEFAULT false');
      await prisma.$executeRawUnsafe('CREATE UNIQUE INDEX IF NOT EXISTS company_policies_system_key_key ON public.company_policies (system_key)');
      // Employees' signatures, each with a copy of the text signed. No foreign key: the record outlives the policy.
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS public.policy_signatures (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          policy_id TEXT NOT NULL,
          policy_updated_at TIMESTAMP(3) NOT NULL,
          signed_name TEXT NOT NULL,
          signed_at TIMESTAMP(3) NOT NULL DEFAULT NOW(),
          title TEXT NOT NULL,
          body JSONB,
          content TEXT NOT NULL,
          documents JSONB
        )`);
      await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS policy_signatures_user_id_idx ON public.policy_signatures (user_id, policy_id)');
      await prisma.$executeRawUnsafe('ALTER TABLE public.policy_signatures ENABLE ROW LEVEL SECURITY');
      if (!isSetUp) await addSamplePolicy(prisma);
      await refreshUneditedSample(prisma);
    })().catch(error => {
      schemaPromise = null; // Try again on the next request
      throw error;
    });
  }
  return schemaPromise;
}

// Sample terms for a new CRM, unless an Admin already added a policy with that title
async function addSamplePolicy(prisma) {
  const existing = await prisma.companyPolicy.findFirst({ where: { title: { equals: TERMS_POLICY_TITLE, mode: 'insensitive' } }, select: { id: true } });
  if (existing) return;
  try {
    await prisma.companyPolicy.create({
      data: { id: crypto.randomUUID(), title: TERMS_POLICY_TITLE, systemKey: TERMS_POLICY_KEY, body: TERMS_PLACEHOLDER, content: richTextToPlain(TERMS_PLACEHOLDER), updatedBy: null }
    });
  } catch (error) {
    if (error.code !== 'P2002') throw error; // Another server added it at the same moment
  }
}

// The sample added by an earlier version could not be signed until an Admin saved it, and said so in its first line.
// If nobody has edited it yet, it gets the current wording and becomes an ordinary policy.
async function refreshUneditedSample(prisma) {
  await prisma.companyPolicy.updateMany({
    where: { isPlaceholder: true },
    data: { isPlaceholder: false, body: TERMS_PLACEHOLDER, content: richTextToPlain(TERMS_PLACEHOLDER) }
  });
}

function parsePolicy(body) {
  const title = text(body?.title).replace(/\s+/g, ' ');
  if (!title || title.length > MAX_TITLE) throw new RequestError(400, `Enter a title of up to ${MAX_TITLE} characters.`);
  let rich;
  try {
    rich = parseRichText(body?.body ?? { blocks: [] });
  } catch (error) {
    if (error instanceof RichTextError) throw new RequestError(400, error.message);
    throw error;
  }
  const content = richTextToPlain(rich);
  if (content.length > MAX_CONTENT) throw new RequestError(400, `The policy details can be up to ${MAX_CONTENT} characters.`);
  return { title, body: rich, content };
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024, files: 1 },
  defParamCharset: 'utf8' // For accented file names
}).single('file');

async function readUpload(req) {
  await new Promise((resolve, reject) => upload(req, req.res, error => (error ? reject(error) : resolve()))).catch(error => {
    throw new RequestError(400, error.code === 'LIMIT_FILE_SIZE' ? `Each file can be up to ${MAX_FILE_MB} MB.` : 'The file could not be uploaded.');
  });
  const { file } = req;
  if (file && !VIEWABLE.has(path.extname(file.originalname).toLowerCase())) {
    throw new RequestError(400, 'Upload a PDF, JPG, PNG or WebP file. Save Word files as PDF first.');
  }
  const check = validateUploadedFile(file);
  if (!check.valid) throw new RequestError(400, check.error);
  return {
    fileName: file.originalname.slice(-200),
    mimeType: check.mimeType,
    fileSize: file.size,
    data: file.buffer
  };
}

// Registered after the login check in auth.js, which sets x-user-id
function registerPolicyRoutes(app, prisma, { JWT_SECRET }) {
  const route = (method, path, { adminOnly }, handler) => app[method](`/api/policies${path}`, async (req, res) => {
    try {
      if (adminOnly) {
        req.actor = await prisma.user.findUnique({ where: { id: text(req.headers['x-user-id']) } });
        if (text(req.actor?.role).toLowerCase() !== 'admin') throw new RequestError(403, 'Only an Admin can do this.');
      }
      await ensurePolicySchema(prisma);
      res.json(await handler(req));
    } catch (error) {
      if (error instanceof RequestError) return res.status(error.status).json({ error: error.message });
      if (error.code === 'P2025') return res.status(404).json({ error: 'This policy no longer exists.' });
      console.error(`${method.toUpperCase()} /api/policies${path} error:`, error);
      res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
  });

  const ADMIN = { adminOnly: true };
  const nameOf = (user) => user.fullName || `${user.firstName || ''} ${user.lastName || ''}`.trim() || 'Admin';

  const DOCUMENT_INFO = { id: true, fileName: true, fileSize: true }; // Everything but the file itself
  const touch = (id, actor) => prisma.companyPolicy.update({ where: { id }, data: { updatedBy: nameOf(actor), updatedAt: new Date() } });

  route('get', '', {}, () => prisma.companyPolicy.findMany({
    orderBy: { title: 'asc' },
    include: { documents: { select: DOCUMENT_INFO, orderBy: { createdAt: 'asc' } } }
  }));

  route('post', '', ADMIN, ({ actor, body }) =>
    prisma.companyPolicy.create({ data: { id: crypto.randomUUID(), ...parsePolicy(body), updatedBy: nameOf(actor) } }));

  route('put', '/:id', ADMIN, async ({ actor, body, params }) => {
    return prisma.companyPolicy.update({ where: { id: params.id }, data: { ...parsePolicy(body), updatedBy: nameOf(actor), updatedAt: new Date() } });
  });

  route('delete', '/:id', ADMIN, async ({ params }) => {
    await prisma.companyPolicy.delete({ where: { id: params.id } });
    return { success: true };
  });

  route('post', '/:id/documents', ADMIN, async (req) => {
    const file = await readUpload(req);
    const [, document] = await prisma.$transaction([
      touch(req.params.id, req.actor),
      prisma.policyDocument.create({ data: { id: crypto.randomUUID(), policyId: req.params.id, ...file }, select: DOCUMENT_INFO })
    ]);
    return document;
  });

  route('delete', '/:id/documents/:documentId', ADMIN, async ({ actor, params }) => {
    await prisma.$transaction([
      touch(params.id, actor),
      prisma.policyDocument.deleteMany({ where: { id: params.documentId, policyId: params.id } })
    ]);
    return { success: true };
  });

  // A browser tab cannot send the login, so it opens a link that works for 5 minutes
  route('get', '/documents/:documentId/link', {}, async (req) => {
    const document = await prisma.policyDocument.findUnique({ where: { id: req.params.documentId }, select: { id: true } });
    if (!document) throw new RequestError(404, 'This document no longer exists.');
    const token = jwt.sign({ purpose: LINK_PURPOSE, documentId: document.id }, JWT_SECRET, { expiresIn: 300 });
    const protocol = text(req.headers['x-forwarded-proto']).split(',')[0] || req.protocol;
    return { url: `${protocol}://${req.get('host')}/api/policies/document?token=${encodeURIComponent(token)}` };
  });

  // Public in auth.js: the token in the link is the permission
  app.get('/api/policies/document', async (req, res) => {
    try {
      let link = null;
      try {
        link = jwt.verify(text(req.query.token), JWT_SECRET);
      } catch (_) { /* handled below */ }
      if (link?.purpose !== LINK_PURPOSE) return res.status(401).send('This link has expired. Open the document from the Policies page again.');

      const document = await prisma.policyDocument.findUnique({ where: { id: link.documentId } });
      if (!document) return res.status(404).send('This document no longer exists.');
      const name = encodeURIComponent(document.fileName).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16)}`);
      res.set({
        'Content-Type': document.mimeType,
        'Content-Disposition': `inline; filename*=UTF-8''${name}`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff'
      });
      res.send(Buffer.from(document.data));
    } catch (error) {
      console.error('GET /api/policies/document error:', error);
      res.status(500).send('The document could not be opened. Please try again.');
    }
  });
}

module.exports = { registerPolicyRoutes, ensurePolicySchema };
