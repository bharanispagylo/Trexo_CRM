const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const { loadMayEditOwnDetails, SELF_EDIT_OFF_MESSAGE } = require('./selfEdit');

// The standard documents a new installation starts with. After that the list is in employee_document_types,
// where Admins change it (Employees → Setup → Documents).
const DEFAULT_REQUIRED_DOCUMENTS = [
  'Aadhaar Card',
  'PAN Card',
  'Educational Certificates',
  'Experience / Relieving Letter',
  'Passport Size Photo',
  'Bank Account / Passbook',
  'Resume / CV'
];

const PREDEFINED_DOCUMENTS = [...DEFAULT_REQUIRED_DOCUMENTS];

// Roles (lower case) that may skip a starting document; it is required for every other role
const DEFAULT_OPTIONAL_ROLES = { 'experience / relieving letter': ['intern'] };
const DEFAULT_TYPES = DEFAULT_REQUIRED_DOCUMENTS.map((name, position) => ({
  id: null, name, position, optionalRoles: DEFAULT_OPTIONAL_ROLES[name.toLowerCase()] || []
}));
const TYPE_NAME_MAX = 100;
const ROLE_NAME_MAX = 50;

// ── Standard document list ──
// Kept in memory because toVisibleDocuments is synchronous and called for every list. Each document request
// reloads it when it is older than TYPES_TTL_MS, so a change made on another server instance shows up soon.
const TYPES_TTL_MS = 30 * 1000;
let documentTypes = DEFAULT_TYPES; // Until the table has been read
let typesLoadedAt = 0;

const typeKey = name => String(name || '').trim().toLowerCase();
const toType = row => ({
  id: row.id,
  name: row.name,
  position: row.position || 0,
  optionalRoles: Array.isArray(row.optionalRoles) ? row.optionalRoles.map(typeKey).filter(Boolean) : []
});

async function refreshDocumentTypes(prisma, { force = false } = {}) {
  if (!force && Date.now() - typesLoadedAt < TYPES_TTL_MS) return documentTypes;
  const rows = await prisma.employeeDocumentType.findMany({ orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] });
  documentTypes = rows.map(toType);
  typesLoadedAt = Date.now();
  return documentTypes;
}

const getDocumentTypes = () => documentTypes;
const findType = name => documentTypes.find(t => typeKey(t.name) === typeKey(name));

// No longer asked for. Slots assigned earlier are hidden, unless a file was uploaded.
const RETIRED_DOCUMENTS = new Set(['passport']);

// Status of a slot the admin took off one employee's list. The row is kept, because a missing
// standard document would be assigned again the next time the server starts.
const REMOVED_STATUS = 'Removed';

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_FILE_TYPES = {
  '.pdf': ['application/pdf'],
  '.jpg': ['image/jpeg', 'image/pjpeg'],
  '.jpeg': ['image/jpeg', 'image/pjpeg'],
  '.png': ['image/png'],
  '.webp': ['image/webp'],
  '.doc': ['application/msword'],
  '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document']
};

const PRIVATE_UPLOAD_ROOT = process.env.VERCEL
  ? path.join('/tmp', 'employee-documents')
  : path.join(__dirname, 'private_uploads', 'employee-documents');

function validateFileSignature(ext, buffer) {
  if (!buffer || buffer.length < 4) return false;
  if (ext === '.pdf') {
    return buffer.slice(0, 5).toString('ascii') === '%PDF-';
  }
  if (ext === '.png') {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (ext === '.webp') {
    return buffer.length >= 12 &&
      buffer.slice(0, 4).toString('ascii') === 'RIFF' &&
      buffer.slice(8, 12).toString('ascii') === 'WEBP';
  }
  if (ext === '.doc') {
    return buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0;
  }
  if (ext === '.docx') {
    return buffer[0] === 0x50 && buffer[1] === 0x4b; // ZIP container
  }
  return false;
}

function validateUploadedFile(file) {
  if (!file || !file.buffer) {
    return { valid: false, error: 'Document file is required.' };
  }
  if (file.size <= 0) {
    return { valid: false, error: 'Uploaded file is empty.' };
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return { valid: false, error: 'File exceeds the maximum allowed size of 10 MB.' };
  }
  const ext = path.extname(file.originalname || '').toLowerCase();
  const allowedMimes = ALLOWED_FILE_TYPES[ext];
  if (!allowedMimes) {
    return {
      valid: false,
      error: 'Unsupported file type. Allowed formats: PDF, JPG, JPEG, PNG, WEBP, DOC, DOCX.'
    };
  }
  const mime = (file.mimetype || '').toLowerCase();
  if (mime && !allowedMimes.includes(mime) && mime !== 'application/octet-stream') {
    return {
      valid: false,
      error: `Invalid MIME type "${mime}" for ${ext} file.`
    };
  }
  if (!validateFileSignature(ext, file.buffer)) {
    return {
      valid: false,
      error: `File contents do not match the ${ext} extension.`
    };
  }
  const resolvedMime = allowedMimes[0];
  return { valid: true, ext, mimeType: resolvedMime };
}

// Applies the optional / retired rules to stored rows. Rows keep is_required in the database,
// because that also marks an assigned slot that must survive when its file is deleted.
// A standard document the Admin later took off the standard list stays only if it has a file, as an additional one.
function toVisibleDocuments(docs = [], role = '') {
  const roleKey = typeKey(role);
  const isRetired = name => RETIRED_DOCUMENTS.has(name) && !findType(name);
  return docs
    .filter(d => d.status !== REMOVED_STATUS)
    .filter(d => d.isCustom || d.status !== 'Not Uploaded' || (!isRetired(typeKey(d.documentName)) && findType(d.documentName)))
    .map(d => {
      const usual = usualRequirement(d, roleKey, isRetired);
      // requiredOverride: an Admin made this one mandatory (true) or not mandatory (false) for this employee
      const required = typeof d.requiredOverride === 'boolean' ? d.requiredOverride : usual.isRequired;
      return { ...d, ...usual, isRequired: required, isOptional: !required && (usual.isOptional || d.requiredOverride === false), requiredByDefault: usual.isRequired };
    });
}

// Whether a document is required without any per-employee choice
function usualRequirement(d, roleKey, isRetired) {
  if (d.isCustom) return { isRequired: Boolean(d.isRequired), isOptional: false };
  const name = typeKey(d.documentName);
  const type = findType(name);
  if (isRetired(name) || type?.optionalRoles.includes(roleKey)) return { isRequired: false, isOptional: true };
  if (!type) return { isRequired: false, isOptional: false };
  return { isRequired: Boolean(d.isRequired), isOptional: false };
}

// Overall status of one employee's documents, most urgent first
function computeEmployeeDocumentStatus(allDocs = []) {
  // Optional documents only count once something has been uploaded
  const docs = (Array.isArray(allDocs) ? allDocs : []).filter(d => !(d.isOptional && d.status === 'Not Uploaded'));
  if (docs.every(d => d.status === 'Not Uploaded')) return 'Not Started';
  if (docs.some(d => d.status === 'Rejected')) return 'Re-upload Needed';
  if (docs.some(d => d.isRequired && d.status === 'Not Uploaded')) return 'Incomplete';
  if (docs.some(d => d.status !== 'Verified')) return 'To Verify';
  return 'Completed';
}

function sanitizeDocumentForClient(doc) {
  if (!doc) return null;
  const { storagePath, storageProvider, ...safeDoc } = doc;
  return {
    ...safeDoc,
    hasFile: Boolean(storagePath && doc.status !== 'Not Uploaded'),
    versions: Array.isArray(doc.versions)
      ? doc.versions.map(({ storagePath: _sp, storageProvider: _spr, ...safeVer }) => ({
          ...safeVer,
          hasFile: Boolean(_sp && safeVer.status !== 'Deleted')
        }))
      : undefined
  };
}

function sanitizeVersionForClient(ver) {
  if (!ver) return null;
  const { storagePath, storageProvider, ...safeVer } = ver;
  return {
    ...safeVer,
    hasFile: Boolean(storagePath && ver.status !== 'Deleted')
  };
}

// Files are kept in the database. Older uploads may still be on Cloudinary (images) or the server's disk, and are
// read from there. The disk is not used for new files, because Vercel clears it between requests.
async function storeDocumentFile(prisma, file, validation) {
  const id = crypto.randomUUID();
  await prisma.employeeDocumentFile.create({ data: { id, mimeType: validation.mimeType, data: file.buffer } });
  return { storageProvider: 'database', storagePath: id };
}

function getSafeLocalPath(relativeStoragePath) {
  if (!relativeStoragePath) return null;
  const resolvedRoot = path.resolve(PRIVATE_UPLOAD_ROOT);
  const resolvedTarget = path.resolve(PRIVATE_UPLOAD_ROOT, relativeStoragePath);
  if (!resolvedTarget.startsWith(resolvedRoot + path.sep) && resolvedTarget !== resolvedRoot) {
    return null;
  }
  return resolvedTarget;
}

let employeeDocSchemaEnsured = false;
async function ensureEmployeeDocumentSchema(prisma) {
  if (employeeDocSchemaEnsured) {
    await refreshDocumentTypes(prisma).catch(err => console.error('[EmployeeDocs] Could not reload the document list:', err.message));
    return;
  }
  try {
    await ensureDocumentTypeSchema(prisma);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS public.employee_documents (
        id TEXT PRIMARY KEY,
        employee_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
        document_name TEXT NOT NULL,
        is_required BOOLEAN NOT NULL DEFAULT true,
        is_custom BOOLEAN NOT NULL DEFAULT false,
        status TEXT NOT NULL DEFAULT 'Not Uploaded',
        current_version INTEGER NOT NULL DEFAULT 0,
        file_name TEXT,
        mime_type TEXT,
        file_size INTEGER,
        storage_provider TEXT,
        storage_path TEXT,
        uploaded_by_id TEXT,
        uploaded_at TIMESTAMP WITHOUT TIME ZONE,
        reviewed_by_id TEXT,
        reviewed_by_name TEXT,
        reviewed_at TIMESTAMP WITHOUT TIME ZONE,
        rejection_reason TEXT,
        created_by_id TEXT,
        created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW()
      )
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS public.employee_document_versions (
        id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL REFERENCES public.employee_documents(id) ON DELETE CASCADE,
        employee_id TEXT NOT NULL,
        version_number INTEGER NOT NULL,
        file_name TEXT NOT NULL,
        mime_type TEXT,
        file_size INTEGER,
        storage_provider TEXT NOT NULL,
        storage_path TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'Pending Verification',
        rejection_reason TEXT,
        uploaded_by_id TEXT,
        uploaded_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW(),
        reviewed_by_id TEXT,
        reviewed_by_name TEXT,
        reviewed_at TIMESTAMP WITHOUT TIME ZONE
      )
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS public.employee_document_files (
        id TEXT PRIMARY KEY,
        mime_type TEXT NOT NULL,
        data BYTEA NOT NULL,
        created_at TIMESTAMP(3) NOT NULL DEFAULT NOW()
      )
    `);
    // Only this server may read the files, not Supabase's public API
    await prisma.$executeRawUnsafe('ALTER TABLE public.employee_document_files ENABLE ROW LEVEL SECURITY');
    await prisma.$executeRawUnsafe('ALTER TABLE public.employee_documents ADD COLUMN IF NOT EXISTS required_override BOOLEAN');
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS idx_employee_documents_employee_id ON public.employee_documents (employee_id)`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS idx_employee_doc_versions_document_id ON public.employee_document_versions (document_id)`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS idx_employee_doc_versions_employee_id ON public.employee_document_versions (employee_id)`);
    await ensureDefaultRequiredDocumentsForAllEmployees(prisma);
    employeeDocSchemaEnsured = true;
    console.log('[EmployeeDocs] Schema verified/ready.');
  } catch (err) {
    console.error('[EmployeeDocs] Schema ensure warning:', err.message);
  }
}

// The standard list's table. Filled with the starting documents only when it is first made, so an Admin who
// empties it keeps it empty.
async function ensureDocumentTypeSchema(prisma) {
  const [{ found } = {}] = await prisma.$queryRawUnsafe(
    `SELECT to_regclass('public.employee_document_types') IS NOT NULL AS found`
  );
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS public.employee_document_types (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      optional_roles JSONB NOT NULL DEFAULT '[]',
      position INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMP(3) NOT NULL DEFAULT NOW()
    )`);
  await prisma.$executeRawUnsafe(
    'CREATE UNIQUE INDEX IF NOT EXISTS employee_document_types_name_ci ON public.employee_document_types (LOWER(name))'
  );
  await prisma.$executeRawUnsafe('ALTER TABLE public.employee_document_types ENABLE ROW LEVEL SECURITY');
  if (!found) {
    for (const type of DEFAULT_TYPES) {
      // ON CONFLICT: another server instance may be doing the same at the same moment
      await prisma.$executeRawUnsafe(
        `INSERT INTO public.employee_document_types (id, name, optional_roles, position) VALUES ($1, $2, $3::jsonb, $4) ON CONFLICT DO NOTHING`,
        crypto.randomUUID(), type.name, JSON.stringify(type.optionalRoles), type.position
      );
    }
  }
  await refreshDocumentTypes(prisma, { force: true });
}

// Gives the standard documents to anyone who has no documents at all (accounts made before documents existed).
// Others are left alone: an Admin may have taken a document off someone's list on purpose.
async function ensureDefaultRequiredDocumentsForAllEmployees(prisma) {
  const docsList = getDocumentTypes().map(t => t.name);
  if (!docsList.length) return 0;

  const users = await prisma.user.findMany({ select: { id: true } });
  if (!users.length) return 0;

  const existingDocs = await prisma.employeeDocument.findMany({
    select: { employeeId: true }
  });
  const hasDocuments = new Set(existingDocs.map(row => row.employeeId));

  const rowsToCreate = [];
  for (const u of users) {
    if (hasDocuments.has(u.id)) continue;
    const empSet = new Set();
    for (const docName of docsList) {
      if (!empSet.has(docName.toLowerCase())) {
        rowsToCreate.push({
          employeeId: u.id,
          documentName: docName,
          isRequired: true,
          isCustom: false,
          status: 'Not Uploaded',
          currentVersion: 0,
          createdById: null
        });
      }
    }
  }

  if (rowsToCreate.length > 0) {
    await prisma.employeeDocument.createMany({ data: rowsToCreate });
    console.log(`[EmployeeDocs] Assigned ${rowsToCreate.length} default required document(s) across ${users.length} employee(s).`);
  }
  return rowsToCreate.length;
}

function normalizeRequiredDocsPayload(rawList) {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set();
  const normalized = [];
  const predefinedLower = new Set(getDocumentTypes().map(t => typeKey(t.name)));

  for (const item of rawList) {
    const rawName = typeof item === 'string' ? item : item?.documentName || item?.name;
    const cleanName = String(rawName || '').trim();
    if (!cleanName) continue;
    const key = cleanName.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push({
      documentName: cleanName,
      isCustom: typeof item === 'object' && item?.isCustom !== undefined
        ? Boolean(item.isCustom)
        : !predefinedLower.has(key)
    });
  }
  return normalized;
}

// rawList: names or { documentName, isCustom }; null or undefined means the standard list
async function addRequiredDocumentsForEmployee(prisma, employeeId, rawList, createdById = null) {
  await ensureEmployeeDocumentSchema(prisma);
  const items = normalizeRequiredDocsPayload(rawList == null ? getDocumentTypes().map(t => t.name) : rawList);
  if (items.length === 0) return [];

  const existing = await prisma.employeeDocument.findMany({
    where: { employeeId },
    select: { id: true, documentName: true, isCustom: true, status: true }
  });
  const removedIds = new Map(existing
    .filter(d => d.status === REMOVED_STATUS)
    .map(d => [d.documentName.trim().toLowerCase(), d.id]));
  const existingNames = new Set(toVisibleDocuments(existing).map(d => d.documentName.trim().toLowerCase()));

  const created = [];
  for (const item of items) {
    if (existingNames.has(item.documentName.toLowerCase())) continue;
    existingNames.add(item.documentName.toLowerCase());
    // Anything not on the standard list is this person's own, so it shows even after the list changes
    const isCustom = Boolean(item.isCustom) || !findType(item.documentName);
    const removedId = removedIds.get(item.documentName.toLowerCase());
    if (removedId) {
      created.push(await prisma.employeeDocument.update({ where: { id: removedId }, data: { status: 'Not Uploaded', isCustom } }));
      continue;
    }
    const doc = await prisma.employeeDocument.create({
      data: {
        employeeId,
        documentName: item.documentName,
        isRequired: true,
        isCustom,
        status: 'Not Uploaded',
        currentVersion: 0,
        createdById
      }
    });
    created.push(doc);
  }
  return created;
}

function registerEmployeeDocumentRoutes(app, prisma, { JWT_SECRET }) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_FILE_SIZE_BYTES }
  });

  const handleMulterUpload = (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ error: 'File exceeds the maximum allowed size of 10 MB.' });
        }
        return res.status(400).json({ error: err.message || 'File upload failed.' });
      }
      next();
    });
  };

  // Strict JWT Auth Middleware — never trusts arbitrary x-user-id header
  async function requireAuth(req, res, next) {
    const authHeader = req.headers['authorization'];
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }
    try {
      const token = authHeader.slice(7).trim();
      const payload = jwt.verify(token, JWT_SECRET);
      if (!payload || !payload.userId) {
        return res.status(401).json({ error: 'Invalid authentication token.' });
      }
      const user = await prisma.user.findUnique({ where: { id: payload.userId } });
      if (!user || user.status !== 'Active') {
        return res.status(401).json({ error: 'User account not found or inactive.' });
      }
      req.authUser = user;
      next();
    } catch (err) {
      return res.status(401).json({ error: 'Session expired or invalid token. Please sign in again.' });
    }
  }

  function requireAdmin(req, res, next) {
    if (!req.authUser || (req.authUser.role || '').toLowerCase() !== 'admin') {
      return res.status(403).json({ error: 'Admin permission required for this action.' });
    }
    next();
  }

  function isAdminUser(u) {
    return (u?.role || '').toLowerCase() === 'admin';
  }

  function buildCountsSummary(storedDocs, role) {
    const docs = toVisibleDocuments(storedDocs, role);
    const required = docs.filter(d => d.isRequired);
    const additional = docs.filter(d => !d.isRequired && !(d.isOptional && d.status === 'Not Uploaded'));
    return {
      completionStatus: computeEmployeeDocumentStatus(docs),
      totalCount: docs.length,
      requiredCount: required.length,
      requiredUploadedCount: required.filter(d => d.status !== 'Not Uploaded').length,
      requiredVerifiedCount: required.filter(d => d.status === 'Verified').length,
      additionalCount: additional.length,
      additionalVerifiedCount: additional.filter(d => d.status === 'Verified').length,
      pendingVerificationCount: docs.filter(d => d.status === 'Pending Verification').length,
      rejectedCount: docs.filter(d => d.status === 'Rejected').length
    };
  }

  // 1. Predefined catalog + limits
  app.get('/api/employee-documents/catalog', requireAuth, async (req, res) => {
    await ensureEmployeeDocumentSchema(prisma);
    res.json({
      predefinedDocuments: getDocumentTypes().map(t => t.name),
      documentTypes: getDocumentTypes(),
      allowedExtensions: Object.keys(ALLOWED_FILE_TYPES),
      maxFileSizeBytes: MAX_FILE_SIZE_BYTES
    });
  });

  // ── Admin: the standard document list ──
  const typeError = (res, status, error) => res.status(status).json({ error });
  const parseTypeName = (value) => {
    const name = String(value ?? '').trim().replace(/\s+/g, ' ');
    if (!name) return { error: 'Enter the document name.' };
    if (name.length > TYPE_NAME_MAX) return { error: `The name can be ${TYPE_NAME_MAX} characters at most.` };
    return { name };
  };
  const parseRoles = (value) => {
    if (value === undefined) return { roles: undefined };
    if (!Array.isArray(value)) return { error: 'Optional roles must be a list.' };
    const roles = [...new Set(value.map(typeKey).filter(Boolean))];
    if (roles.some(r => r.length > ROLE_NAME_MAX)) return { error: 'One of the role names is too long.' };
    if (roles.includes('admin')) return { error: 'Admins do not submit documents.' };
    return { roles };
  };
  const nameTaken = (name, exceptId) => getDocumentTypes().some(t => t.id !== exceptId && typeKey(t.name) === typeKey(name));
  const isDuplicate = err => err?.code === 'P2002' || /unique|duplicate/i.test(err?.message || '');
  const sendTypes = async (res, status = 200, extra = {}) => res.status(status).json({ documentTypes: await refreshDocumentTypes(prisma, { force: true }), ...extra });

  // People who should be asked for a document added to the standard list now: not Admins, not people who left
  const currentEmployeeIds = async () => {
    const [users, gone] = await Promise.all([
      prisma.user.findMany({ select: { id: true, role: true } }),
      prisma.employeeProfile.findMany({ where: { lifecycle: 'Exited' }, select: { userId: true } }).catch(() => [])
    ]);
    const goneIds = new Set(gone.map(p => p.userId));
    return users.filter(u => !isAdminUser(u) && !goneIds.has(u.id)).map(u => u.id);
  };

  app.get('/api/employee-documents/types', requireAuth, async (req, res) => {
    await ensureEmployeeDocumentSchema(prisma);
    res.json({ documentTypes: getDocumentTypes() });
  });

  // applyToCurrent: also ask everyone working here now, not only people added from now on
  app.post('/api/employee-documents/types', requireAuth, requireAdmin, async (req, res) => {
    try {
      await ensureEmployeeDocumentSchema(prisma);
      await refreshDocumentTypes(prisma, { force: true });
      const { name, error } = parseTypeName(req.body?.name);
      if (error) return typeError(res, 400, error);
      const parsedRoles = parseRoles(req.body?.optionalRoles ?? []);
      if (parsedRoles.error) return typeError(res, 400, parsedRoles.error);
      if (nameTaken(name)) return typeError(res, 409, `"${name}" is already on the list.`);
      const position = getDocumentTypes().reduce((max, t) => Math.max(max, t.position + 1), 0);
      try {
        await prisma.employeeDocumentType.create({ data: { id: crypto.randomUUID(), name, optionalRoles: parsedRoles.roles, position } });
      } catch (err) {
        if (isDuplicate(err)) return typeError(res, 409, `"${name}" is already on the list.`);
        throw err;
      }
      await refreshDocumentTypes(prisma, { force: true });
      let assignedCount = 0;
      if (req.body?.applyToCurrent) {
        for (const employeeId of await currentEmployeeIds()) {
          assignedCount += (await addRequiredDocumentsForEmployee(prisma, employeeId, [{ documentName: name, isCustom: false }], req.authUser.id)).length;
        }
      }
      return sendTypes(res, 201, { assignedCount });
    } catch (error) {
      console.error('POST /api/employee-documents/types error:', error);
      res.status(500).json({ error: 'Failed to add the document.', details: error.message });
    }
  });

  // Renaming also renames the document for everyone who has it. Changing optionalRoles applies at once.
  app.put('/api/employee-documents/types/:typeId', requireAuth, requireAdmin, async (req, res) => {
    try {
      await ensureEmployeeDocumentSchema(prisma);
      await refreshDocumentTypes(prisma, { force: true });
      const type = getDocumentTypes().find(t => t.id === req.params.typeId);
      if (!type) return typeError(res, 404, 'That document is no longer on the list.');
      const data = {};
      if (req.body?.name !== undefined) {
        const { name, error } = parseTypeName(req.body.name);
        if (error) return typeError(res, 400, error);
        if (nameTaken(name, type.id)) return typeError(res, 409, `"${name}" is already on the list.`);
        data.name = name;
      }
      const parsedRoles = parseRoles(req.body?.optionalRoles);
      if (parsedRoles.error) return typeError(res, 400, parsedRoles.error);
      if (parsedRoles.roles) data.optionalRoles = parsedRoles.roles;
      if (!Object.keys(data).length) return typeError(res, 400, 'Nothing to change.');

      try {
        await prisma.employeeDocumentType.update({ where: { id: type.id }, data });
      } catch (err) {
        if (isDuplicate(err)) return typeError(res, 409, `"${data.name}" is already on the list.`);
        throw err;
      }
      if (data.name && data.name !== type.name) {
        // Not for anyone who already has a document of the new name (one they added themselves, say)
        const clashes = await prisma.employeeDocument.findMany({
          where: { documentName: { equals: data.name, mode: 'insensitive' }, status: { not: REMOVED_STATUS } },
          select: { employeeId: true }
        });
        await prisma.employeeDocument.updateMany({
          where: {
            isCustom: false,
            documentName: { equals: type.name, mode: 'insensitive' },
            ...(clashes.length && { employeeId: { notIn: [...new Set(clashes.map(c => c.employeeId))] } })
          },
          data: { documentName: data.name }
        });
      }
      return sendTypes(res);
    } catch (error) {
      console.error('PUT /api/employee-documents/types error:', error);
      res.status(500).json({ error: 'Failed to change the document.', details: error.message });
    }
  });

  // Stops asking for it: slots still waiting for a file are taken off everyone's list. Uploaded files are kept.
  app.delete('/api/employee-documents/types/:typeId', requireAuth, requireAdmin, async (req, res) => {
    try {
      await ensureEmployeeDocumentSchema(prisma);
      await refreshDocumentTypes(prisma, { force: true });
      const type = getDocumentTypes().find(t => t.id === req.params.typeId);
      if (!type) return typeError(res, 404, 'That document is no longer on the list.');
      await prisma.employeeDocumentType.delete({ where: { id: type.id } });
      const { count } = await prisma.employeeDocument.updateMany({
        where: { isCustom: false, status: 'Not Uploaded', documentName: { equals: type.name, mode: 'insensitive' } },
        data: { status: REMOVED_STATUS }
      });
      return sendTypes(res, 200, { removedCount: count });
    } catch (error) {
      console.error('DELETE /api/employee-documents/types error:', error);
      res.status(500).json({ error: 'Failed to delete the document.', details: error.message });
    }
  });

  // 2. Employee: Get My Documents
  app.get('/api/employee-documents/my', requireAuth, async (req, res) => {
    try {
      await ensureEmployeeDocumentSchema(prisma);
      const docs = await prisma.employeeDocument.findMany({
        where: { employeeId: req.authUser.id },
        orderBy: [{ isRequired: 'desc' }, { createdAt: 'asc' }],
        include: {
          versions: {
            where: { status: { not: 'Deleted' } },
            orderBy: { versionNumber: 'desc' },
            select: {
              id: true,
              versionNumber: true,
              fileName: true,
              status: true,
              uploadedAt: true,
              rejectionReason: true,
              storagePath: true,
              storageProvider: true
            }
          }
        }
      });

      const summary = buildCountsSummary(docs, req.authUser.role);
      const canEdit = await loadMayEditOwnDetails(prisma, req.authUser.id);
      res.json({
        canEdit,
        employee: {
          id: req.authUser.id,
          fullName: req.authUser.fullName || `${req.authUser.firstName || ''} ${req.authUser.lastName || ''}`.trim() || req.authUser.email,
          empId: req.authUser.empId,
          email: req.authUser.email,
          designation: req.authUser.designation,
          role: req.authUser.role
        },
        ...summary,
        documents: toVisibleDocuments(docs, req.authUser.role).map(sanitizeDocumentForClient)
      });
    } catch (error) {
      console.error('GET /api/employee-documents/my error:', error);
      res.status(500).json({ error: 'Failed to retrieve your documents.', details: error.message });
    }
  });

  // 3. Admin: List all employees with computed document completion status
  app.get('/api/employee-documents/employees', requireAuth, requireAdmin, async (req, res) => {
    try {
      await ensureEmployeeDocumentSchema(prisma);
      const search = String(req.query.search || '').trim().toLowerCase();
      const statusFilter = String(req.query.status || '').trim();

      const [users, allDocs] = await Promise.all([
        prisma.user.findMany({
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            fullName: true,
            email: true,
            empId: true,
            designation: true,
            role: true,
            status: true,
            profileImage: true,
            createdAt: true
          }
        }),
        prisma.employeeDocument.findMany({
          select: {
            id: true,
            employeeId: true,
            documentName: true,
            isRequired: true,
            isCustom: true,
            status: true
          }
        })
      ]);

      const docsByEmp = new Map();
      for (const doc of allDocs) {
        if (!docsByEmp.has(doc.employeeId)) docsByEmp.set(doc.employeeId, []);
        docsByEmp.get(doc.employeeId).push(doc);
      }

      // Admins do not submit documents, so they are not listed
      let rows = users.filter(u => !isAdminUser(u)).map(u => {
        const empDocs = docsByEmp.get(u.id) || [];
        const summary = buildCountsSummary(empDocs, u.role);
        return {
          ...u,
          fullName: u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email,
          ...summary
        };
      });

      if (search) {
        rows = rows.filter(r =>
          (r.fullName || '').toLowerCase().includes(search) ||
          (r.email || '').toLowerCase().includes(search) ||
          (r.empId || '').toLowerCase().includes(search) ||
          (r.designation || '').toLowerCase().includes(search)
        );
      }

      if (statusFilter && statusFilter !== 'All') {
        rows = rows.filter(r => r.completionStatus === statusFilter);
      }

      res.json(rows);
    } catch (error) {
      console.error('GET /api/employee-documents/employees error:', error);
      res.status(500).json({ error: 'Failed to retrieve employees document status.', details: error.message });
    }
  });

  // 4. Admin: Get a specific employee's documents + completion status
  app.get('/api/employee-documents/employees/:employeeId', requireAuth, requireAdmin, async (req, res) => {
    try {
      await ensureEmployeeDocumentSchema(prisma);
      const { employeeId } = req.params;
      const employee = await prisma.user.findUnique({
        where: { id: employeeId },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          fullName: true,
          email: true,
          empId: true,
          designation: true,
          role: true,
          status: true,
          profileImage: true
        }
      });

      if (!employee) {
        return res.status(404).json({ error: 'Employee not found.' });
      }

      const docs = await prisma.employeeDocument.findMany({
        where: { employeeId },
        orderBy: [{ isRequired: 'desc' }, { createdAt: 'asc' }],
        include: {
          versions: {
            where: { status: { not: 'Deleted' } },
            orderBy: { versionNumber: 'desc' },
            select: {
              id: true,
              versionNumber: true,
              fileName: true,
              status: true,
              uploadedAt: true,
              rejectionReason: true,
              storagePath: true,
              storageProvider: true
            }
          }
        }
      });

      const summary = buildCountsSummary(docs, employee.role);
      res.json({
        employee: {
          ...employee,
          fullName: employee.fullName || `${employee.firstName || ''} ${employee.lastName || ''}`.trim() || employee.email
        },
        ...summary,
        documents: toVisibleDocuments(docs, employee.role).map(sanitizeDocumentForClient)
      });
    } catch (error) {
      console.error('GET /api/employee-documents/employees/:employeeId error:', error);
      res.status(500).json({ error: 'Failed to retrieve employee documents.', details: error.message });
    }
  });

  // 5. Admin: Add required document(s) to, or remove them from (removeDocumentIds), an existing employee
  app.post('/api/employee-documents/employees/:employeeId/requirements', requireAuth, requireAdmin, async (req, res) => {
    try {
      await ensureEmployeeDocumentSchema(prisma);
      const { employeeId } = req.params;
      const employee = await prisma.user.findUnique({ where: { id: employeeId }, select: { id: true, role: true } });
      if (!employee) {
        return res.status(404).json({ error: 'Employee not found.' });
      }

      const listInput = Array.isArray(req.body.documents)
        ? req.body.documents
        : (req.body.documentName ? [{ documentName: req.body.documentName, isCustom: req.body.isCustom }] : []);

      const normalized = normalizeRequiredDocsPayload(listInput);
      const removeIds = Array.isArray(req.body.removeDocumentIds) ? [...new Set(req.body.removeDocumentIds.map(String))] : [];
      if (normalized.length === 0 && removeIds.length === 0) {
        return res.status(400).json({ error: 'At least one document name is required.' });
      }

      const existing = await prisma.employeeDocument.findMany({
        where: { employeeId },
        select: { documentName: true, isCustom: true, status: true }
      });
      const existingLower = new Set(toVisibleDocuments(existing).map(e => e.documentName.trim().toLowerCase()));
      const duplicates = normalized.filter(i => existingLower.has(i.documentName.toLowerCase()));

      if (normalized.length > 0 && duplicates.length === normalized.length) {
        return res.status(409).json({
          error: `"${duplicates[0].documentName}" is already assigned to this employee.`
        });
      }

      if (removeIds.length > 0) {
        // All or nothing, and never a document that has a file
        const allRemoved = await prisma.$transaction(async (tx) => {
          const { count } = await tx.employeeDocument.updateMany({
            where: { id: { in: removeIds }, employeeId, isRequired: true, status: 'Not Uploaded' },
            data: { status: REMOVED_STATUS }
          });
          if (count !== removeIds.length) throw new Error('REMOVE_BLOCKED');
          return true;
        }).catch(err => {
          if (err.message === 'REMOVE_BLOCKED') return false;
          throw err;
        });
        if (!allRemoved) {
          return res.status(409).json({ error: 'A document that already has an uploaded file cannot be removed. Nothing was changed.' });
        }
      }

      const created = await addRequiredDocumentsForEmployee(prisma, employeeId, normalized, req.authUser.id);
      const allDocs = await prisma.employeeDocument.findMany({ where: { employeeId } });

      res.status(201).json({
        created: created.map(sanitizeDocumentForClient),
        ...buildCountsSummary(allDocs, employee.role)
      });
    } catch (error) {
      console.error('POST /api/employee-documents/employees/:employeeId/requirements error:', error);
      res.status(500).json({ error: 'Failed to update the required documents.', details: error.message });
    }
  });

  // 6. Employee: Add an Additional Document + Upload File
  app.post('/api/employee-documents/additional', requireAuth, handleMulterUpload, async (req, res) => {
    try {
      await ensureEmployeeDocumentSchema(prisma);
      if (!(await loadMayEditOwnDetails(prisma, req.authUser.id))) {
        return res.status(403).json({ error: SELF_EDIT_OFF_MESSAGE });
      }
      const cleanName = String(req.body.documentName || '').trim();
      if (!cleanName) {
        return res.status(400).json({ error: 'Document name is required.' });
      }
      if (cleanName.length > 100) {
        return res.status(400).json({ error: 'Document name must be 100 characters or fewer.' });
      }

      const validation = validateUploadedFile(req.file);
      if (!validation.valid) {
        return res.status(400).json({ error: validation.error });
      }

      const existing = await prisma.employeeDocument.findMany({
        where: { employeeId: req.authUser.id },
        select: { documentName: true, isCustom: true, status: true }
      });
      if (toVisibleDocuments(existing).some(d => d.documentName.trim().toLowerCase() === cleanName.toLowerCase())) {
        return res.status(409).json({ error: `A document named "${cleanName}" already exists in your list.` });
      }

      const stored = await storeDocumentFile(prisma, req.file, validation);
      const now = new Date();
      const safeFileName = path.basename(req.file.originalname || `document${validation.ext}`);

      const createdDoc = await prisma.$transaction(async (tx) => {
        const doc = await tx.employeeDocument.create({
          data: {
            employeeId: req.authUser.id,
            documentName: cleanName,
            isRequired: false,
            isCustom: true,
            status: 'Pending Verification',
            currentVersion: 1,
            fileName: safeFileName,
            mimeType: validation.mimeType,
            fileSize: req.file.size,
            storageProvider: stored.storageProvider,
            storagePath: stored.storagePath,
            uploadedById: req.authUser.id,
            uploadedAt: now,
            createdById: req.authUser.id
          }
        });

        await tx.employeeDocumentVersion.create({
          data: {
            documentId: doc.id,
            employeeId: req.authUser.id,
            versionNumber: 1,
            fileName: safeFileName,
            mimeType: validation.mimeType,
            fileSize: req.file.size,
            storageProvider: stored.storageProvider,
            storagePath: stored.storagePath,
            status: 'Pending Verification',
            uploadedById: req.authUser.id,
            uploadedAt: now
          }
        });

        return doc;
      });

      const allDocs = await prisma.employeeDocument.findMany({ where: { employeeId: req.authUser.id } });
      res.status(201).json({
        document: sanitizeDocumentForClient(createdDoc),
        ...buildCountsSummary(allDocs, req.authUser.role)
      });
    } catch (error) {
      console.error('POST /api/employee-documents/additional error:', error);
      res.status(500).json({ error: 'Failed to add additional document.', details: error.message });
    }
  });

  // 7. Employee: Upload / Re-upload / Replace a document (preserves previous versions in history)
  app.post('/api/employee-documents/:docId/upload', requireAuth, handleMulterUpload, async (req, res) => {
    try {
      await ensureEmployeeDocumentSchema(prisma);
      const { docId } = req.params;
      const doc = await prisma.employeeDocument.findUnique({ where: { id: docId } });
      if (!doc || doc.status === REMOVED_STATUS) {
        return res.status(404).json({ error: 'Document requirement not found.' });
      }

      if (doc.employeeId !== req.authUser.id) {
        return res.status(403).json({ error: 'You can only upload documents for your own profile.' });
      }
      if (!(await loadMayEditOwnDetails(prisma, req.authUser.id))) {
        return res.status(403).json({ error: SELF_EDIT_OFF_MESSAGE });
      }

      if (doc.status === 'Verified') {
        return res.status(403).json({ error: 'Verified documents cannot be modified or replaced.' });
      }

      const validation = validateUploadedFile(req.file);
      if (!validation.valid) {
        return res.status(400).json({ error: validation.error });
      }

      const stored = await storeDocumentFile(prisma, req.file, validation);
      const now = new Date();
      const safeFileName = path.basename(req.file.originalname || `document${validation.ext}`);

      const updatedDoc = await prisma.$transaction(async (tx) => {
        const latestVer = await tx.employeeDocumentVersion.findFirst({
          where: { documentId: doc.id },
          orderBy: { versionNumber: 'desc' }
        });
        const nextVersionNumber = (latestVer?.versionNumber || doc.currentVersion || 0) + 1;

        // If previous current version was still Pending Verification (not Rejected/Deleted), mark it Superseded in history
        if (latestVer && latestVer.status === 'Pending Verification') {
          await tx.employeeDocumentVersion.update({
            where: { id: latestVer.id },
            data: { status: 'Superseded' }
          });
        }

        await tx.employeeDocumentVersion.create({
          data: {
            documentId: doc.id,
            employeeId: doc.employeeId,
            versionNumber: nextVersionNumber,
            fileName: safeFileName,
            mimeType: validation.mimeType,
            fileSize: req.file.size,
            storageProvider: stored.storageProvider,
            storagePath: stored.storagePath,
            status: 'Pending Verification',
            uploadedById: req.authUser.id,
            uploadedAt: now
          }
        });

        return tx.employeeDocument.update({
          where: { id: doc.id },
          data: {
            status: 'Pending Verification',
            currentVersion: nextVersionNumber,
            fileName: safeFileName,
            mimeType: validation.mimeType,
            fileSize: req.file.size,
            storageProvider: stored.storageProvider,
            storagePath: stored.storagePath,
            uploadedById: req.authUser.id,
            uploadedAt: now,
            reviewedById: null,
            reviewedByName: null,
            reviewedAt: null,
            rejectionReason: null
          }
        });
      });

      const allDocs = await prisma.employeeDocument.findMany({ where: { employeeId: doc.employeeId } });
      res.json({
        document: sanitizeDocumentForClient(updatedDoc),
        ...buildCountsSummary(allDocs, req.authUser.role)
      });
    } catch (error) {
      console.error('POST /api/employee-documents/:docId/upload error:', error);
      res.status(500).json({ error: 'Failed to upload document.', details: error.message });
    }
  });

  // 8. Employee: Delete eligible document (ONLY Pending Verification or Rejected; NEVER Verified)
  app.delete('/api/employee-documents/:docId', requireAuth, async (req, res) => {
    try {
      await ensureEmployeeDocumentSchema(prisma);
      const { docId } = req.params;
      const doc = await prisma.employeeDocument.findUnique({ where: { id: docId } });
      if (!doc) {
        return res.status(404).json({ error: 'Document not found.' });
      }

      if (doc.employeeId !== req.authUser.id) {
        return res.status(403).json({ error: 'You do not have permission to delete this document.' });
      }
      if (!(await loadMayEditOwnDetails(prisma, req.authUser.id))) {
        return res.status(403).json({ error: SELF_EDIT_OFF_MESSAGE });
      }

      if (doc.status === 'Verified') {
        return res.status(403).json({ error: 'Verified documents cannot be deleted.' });
      }

      if (doc.status === 'Not Uploaded') {
        return res.status(400).json({ error: 'No uploaded file exists to delete.' });
      }

      let updatedDoc = null;
      await prisma.$transaction(async (tx) => {
        if (doc.currentVersion > 0) {
          const latestVer = await tx.employeeDocumentVersion.findFirst({
            where: { documentId: doc.id, versionNumber: doc.currentVersion }
          });
          if (latestVer && latestVer.status !== 'Rejected') {
            await tx.employeeDocumentVersion.update({
              where: { id: latestVer.id },
              data: { status: 'Deleted' }
            });
          }
        }

        if (doc.isRequired || doc.requiredOverride === true) {
          // Required requirement slot remains assigned, reset to Not Uploaded while keeping history
          updatedDoc = await tx.employeeDocument.update({
            where: { id: doc.id },
            data: {
              status: 'Not Uploaded',
              fileName: null,
              mimeType: null,
              fileSize: null,
              storageProvider: null,
              storagePath: null,
              uploadedById: null,
              uploadedAt: null,
              reviewedById: null,
              reviewedByName: null,
              reviewedAt: null,
              rejectionReason: null
            }
          });
        } else {
          // Additional employee-submitted document: delete slot completely
          await tx.employeeDocument.delete({ where: { id: doc.id } });
        }
      });

      const allDocs = await prisma.employeeDocument.findMany({ where: { employeeId: doc.employeeId } });
      res.json({
        success: true,
        removed: !(doc.isRequired || doc.requiredOverride === true),
        document: updatedDoc ? sanitizeDocumentForClient(updatedDoc) : null,
        ...buildCountsSummary(allDocs, req.authUser.role)
      });
    } catch (error) {
      console.error('DELETE /api/employee-documents/:docId error:', error);
      res.status(500).json({ error: 'Failed to delete document.', details: error.message });
    }
  });

  // 9. Admin: Verify a document
  // Admin: make one employee's document mandatory (required: true), not mandatory (false), or back to the usual (null)
  app.post('/api/employee-documents/:docId/requirement', requireAuth, requireAdmin, async (req, res) => {
    try {
      await ensureEmployeeDocumentSchema(prisma);
      const { required } = req.body || {};
      if (required !== null && typeof required !== 'boolean') {
        return res.status(400).json({ error: 'Say whether the document is mandatory.' });
      }
      const doc = await prisma.employeeDocument.findUnique({ where: { id: req.params.docId } });
      if (!doc || doc.status === REMOVED_STATUS) return res.status(404).json({ error: 'Document not found.' });
      const owner = await prisma.user.findUnique({ where: { id: doc.employeeId }, select: { role: true } });
      // Store no choice when it matches the usual, so a later change to the standard list still applies
      const [usual] = toVisibleDocuments([{ ...doc, requiredOverride: null }], owner?.role);
      const requiredOverride = required === null || required === usual?.requiredByDefault ? null : required;
      const updated = await prisma.employeeDocument.update({ where: { id: doc.id }, data: { requiredOverride } });
      const allDocs = await prisma.employeeDocument.findMany({ where: { employeeId: doc.employeeId } });
      const [visible] = toVisibleDocuments([updated], owner?.role);
      res.json({ document: sanitizeDocumentForClient(visible), ...buildCountsSummary(allDocs, owner?.role) });
    } catch (error) {
      console.error('POST /api/employee-documents/:docId/requirement error:', error);
      res.status(500).json({ error: 'Failed to change the document.', details: error.message });
    }
  });

  app.post('/api/employee-documents/:docId/verify', requireAuth, requireAdmin, async (req, res) => {
    try {
      await ensureEmployeeDocumentSchema(prisma);
      const { docId } = req.params;
      const doc = await prisma.employeeDocument.findUnique({ where: { id: docId } });
      if (!doc) {
        return res.status(404).json({ error: 'Document not found.' });
      }
      if (doc.status === 'Not Uploaded' || !doc.storagePath) {
        return res.status(400).json({ error: 'Cannot verify a document before it has been uploaded.' });
      }

      const reviewerName = req.authUser.fullName || `${req.authUser.firstName || ''} ${req.authUser.lastName || ''}`.trim() || req.authUser.email || 'Admin';
      const now = new Date();

      const updatedDoc = await prisma.$transaction(async (tx) => {
        if (doc.currentVersion > 0) {
          await tx.employeeDocumentVersion.updateMany({
            where: { documentId: doc.id, versionNumber: doc.currentVersion },
            data: {
              status: 'Verified',
              rejectionReason: null,
              reviewedById: req.authUser.id,
              reviewedByName: reviewerName,
              reviewedAt: now
            }
          });
        }

        return tx.employeeDocument.update({
          where: { id: doc.id },
          data: {
            status: 'Verified',
            rejectionReason: null,
            reviewedById: req.authUser.id,
            reviewedByName: reviewerName,
            reviewedAt: now
          }
        });
      });

      const [allDocs, owner] = await Promise.all([
        prisma.employeeDocument.findMany({ where: { employeeId: doc.employeeId } }),
        prisma.user.findUnique({ where: { id: doc.employeeId }, select: { role: true } })
      ]);
      res.json({
        document: sanitizeDocumentForClient(updatedDoc),
        ...buildCountsSummary(allDocs, owner?.role)
      });
    } catch (error) {
      console.error('POST /api/employee-documents/:docId/verify error:', error);
      res.status(500).json({ error: 'Failed to verify document.', details: error.message });
    }
  });

  // 10. Admin: Reject a document with mandatory rejection reason
  app.post('/api/employee-documents/:docId/reject', requireAuth, requireAdmin, async (req, res) => {
    try {
      await ensureEmployeeDocumentSchema(prisma);
      const { docId } = req.params;
      const reason = String(req.body.rejectionReason || req.body.reason || '').trim();
      if (!reason) {
        return res.status(400).json({ error: 'Rejection reason is mandatory.' });
      }

      const doc = await prisma.employeeDocument.findUnique({ where: { id: docId } });
      if (!doc) {
        return res.status(404).json({ error: 'Document not found.' });
      }
      if (doc.status === 'Not Uploaded' || !doc.storagePath) {
        return res.status(400).json({ error: 'Cannot reject a document that has not been uploaded.' });
      }

      const reviewerName = req.authUser.fullName || `${req.authUser.firstName || ''} ${req.authUser.lastName || ''}`.trim() || req.authUser.email || 'Admin';
      const now = new Date();

      const updatedDoc = await prisma.$transaction(async (tx) => {
        if (doc.currentVersion > 0) {
          await tx.employeeDocumentVersion.updateMany({
            where: { documentId: doc.id, versionNumber: doc.currentVersion },
            data: {
              status: 'Rejected',
              rejectionReason: reason,
              reviewedById: req.authUser.id,
              reviewedByName: reviewerName,
              reviewedAt: now
            }
          });
        }

        return tx.employeeDocument.update({
          where: { id: doc.id },
          data: {
            status: 'Rejected',
            rejectionReason: reason,
            reviewedById: req.authUser.id,
            reviewedByName: reviewerName,
            reviewedAt: now
          }
        });
      });

      const [allDocs, owner] = await Promise.all([
        prisma.employeeDocument.findMany({ where: { employeeId: doc.employeeId } }),
        prisma.user.findUnique({ where: { id: doc.employeeId }, select: { role: true } })
      ]);
      res.json({
        document: sanitizeDocumentForClient(updatedDoc),
        ...buildCountsSummary(allDocs, owner?.role)
      });
    } catch (error) {
      console.error('POST /api/employee-documents/:docId/reject error:', error);
      res.status(500).json({ error: 'Failed to reject document.', details: error.message });
    }
  });

  // 11. Owner or Admin: Get document version history
  app.get('/api/employee-documents/:docId/history', requireAuth, async (req, res) => {
    try {
      await ensureEmployeeDocumentSchema(prisma);
      const { docId } = req.params;
      const doc = await prisma.employeeDocument.findUnique({ where: { id: docId } });
      if (!doc) {
        return res.status(404).json({ error: 'Document not found.' });
      }
      if (!isAdminUser(req.authUser) && doc.employeeId !== req.authUser.id) {
        return res.status(403).json({ error: 'Access denied.' });
      }

      const versions = await prisma.employeeDocumentVersion.findMany({
        where: { documentId: doc.id },
        orderBy: { versionNumber: 'desc' }
      });

      res.json({
        document: sanitizeDocumentForClient(doc),
        versions: versions.map(sanitizeVersionForClient)
      });
    } catch (error) {
      console.error('GET /api/employee-documents/:docId/history error:', error);
      res.status(500).json({ error: 'Failed to retrieve document history.', details: error.message });
    }
  });

  // 12. Owner or Admin: Generate short-lived (5 minute) authorized URL for view / download
  app.get('/api/employee-documents/:docId/access', requireAuth, async (req, res) => {
    try {
      await ensureEmployeeDocumentSchema(prisma);
      const { docId } = req.params;
      const versionId = req.query.versionId ? String(req.query.versionId) : null;
      const mode = req.query.mode === 'download' ? 'download' : 'view';

      const doc = await prisma.employeeDocument.findUnique({ where: { id: docId } });
      if (!doc) {
        return res.status(404).json({ error: 'Document not found.' });
      }
      if (!isAdminUser(req.authUser) && doc.employeeId !== req.authUser.id) {
        return res.status(403).json({ error: 'Access denied.' });
      }

      let target = doc;
      if (versionId) {
        const ver = await prisma.employeeDocumentVersion.findUnique({ where: { id: versionId } });
        if (!ver || ver.documentId !== doc.id) {
          return res.status(404).json({ error: 'Document version not found.' });
        }
        if (ver.status === 'Deleted') {
          return res.status(410).json({ error: 'This document version was deleted.' });
        }
        target = ver;
      } else if (doc.status === 'Not Uploaded' || !doc.storagePath) {
        return res.status(400).json({ error: 'No uploaded file found for this document.' });
      }

      const expiresInSeconds = 300; // 5 minutes short-lived URL
      const streamToken = jwt.sign(
        {
          purpose: 'employee-doc-stream',
          docId: doc.id,
          versionId: versionId || null,
          userId: req.authUser.id,
          mode
        },
        JWT_SECRET,
        { expiresIn: expiresInSeconds }
      );

      const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';
      const host = req.get('host');
      const accessUrl = `${protocol}://${host}/api/employee-documents/stream?token=${encodeURIComponent(streamToken)}`;

      res.json({
        accessUrl,
        expiresInSeconds,
        fileName: target.fileName,
        mimeType: target.mimeType || 'application/octet-stream',
        mode
      });
    } catch (error) {
      console.error('GET /api/employee-documents/:docId/access error:', error);
      res.status(500).json({ error: 'Failed to generate authorized document URL.', details: error.message });
    }
  });

  // 13. Secure Stream Endpoint validating short-lived signed token
  app.get('/api/employee-documents/stream', async (req, res) => {
    try {
      const token = String(req.query.token || '').trim();
      if (!token) {
        return res.status(401).json({ error: 'Missing access token.' });
      }

      let payload;
      try {
        payload = jwt.verify(token, JWT_SECRET);
      } catch (err) {
        return res.status(401).json({ error: 'Access link expired or invalid.' });
      }

      if (!payload || payload.purpose !== 'employee-doc-stream' || !payload.docId || !payload.userId) {
        return res.status(401).json({ error: 'Invalid access token payload.' });
      }

      const [requester, doc] = await Promise.all([
        prisma.user.findUnique({ where: { id: payload.userId } }),
        prisma.employeeDocument.findUnique({ where: { id: payload.docId } })
      ]);

      if (!requester || requester.status !== 'Active') {
        return res.status(401).json({ error: 'User unauthorized.' });
      }
      if (!doc) {
        return res.status(404).json({ error: 'Document not found.' });
      }
      if (!isAdminUser(requester) && doc.employeeId !== requester.id) {
        return res.status(403).json({ error: 'Access denied.' });
      }

      let target = doc;
      if (payload.versionId) {
        const ver = await prisma.employeeDocumentVersion.findUnique({ where: { id: payload.versionId } });
        if (!ver || ver.documentId !== doc.id || ver.status === 'Deleted') {
          return res.status(404).json({ error: 'Document version unavailable.' });
        }
        target = ver;
      }

      if (!target.storagePath || !target.storageProvider) {
        return res.status(404).json({ error: 'Document file is missing.' });
      }

      const safeFileName = (target.fileName || 'document').replace(/["\r\n]/g, '_');
      const dispositionType = payload.mode === 'download' ? 'attachment' : 'inline';
      res.setHeader('Content-Type', target.mimeType || 'application/octet-stream');
      res.setHeader('Content-Disposition', `${dispositionType}; filename="${safeFileName}"`);
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (target.storageProvider === 'database') {
        const file = await prisma.employeeDocumentFile.findUnique({ where: { id: target.storagePath } });
        if (!file) return res.status(404).json({ error: 'Stored file not found.' });
        return res.send(Buffer.from(file.data));
      }

      if (target.storageProvider === 'local_private') {
        const filePath = getSafeLocalPath(target.storagePath);
        if (!filePath || !fs.existsSync(filePath)) {
          return res.status(404).json({ error: 'Stored file not found on server.' });
        }
        return fs.createReadStream(filePath).pipe(res);
      }

      if (target.storageProvider === 'cloudinary') {
        const upstream = await fetch(target.storagePath);
        if (!upstream.ok) {
          return res.status(502).json({ error: 'Unable to retrieve file from storage.' });
        }
        const arrBuf = await upstream.arrayBuffer();
        return res.send(Buffer.from(arrBuf));
      }

      return res.status(500).json({ error: 'Unsupported storage provider.' });
    } catch (error) {
      console.error('GET /api/employee-documents/stream error:', error);
      res.status(500).json({ error: 'Failed to stream document.', details: error.message });
    }
  });
}

module.exports = {
  DEFAULT_REQUIRED_DOCUMENTS,
  PREDEFINED_DOCUMENTS,
  getDocumentTypes,
  ensureEmployeeDocumentSchema,
  ensureDefaultRequiredDocumentsForAllEmployees,
  addRequiredDocumentsForEmployee,
  computeEmployeeDocumentStatus,
  toVisibleDocuments,
  validateUploadedFile,
  registerEmployeeDocumentRoutes
};
