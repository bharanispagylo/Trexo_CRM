const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const multer = require('multer');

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

// Documents people in a role may skip (lower case); they are required for every other role.
// Keep in step with ui/src/utils/employeeDocuments.js
const OPTIONAL_DOCUMENTS_BY_ROLE = {
  intern: new Set(['experience / relieving letter'])
};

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

function ensurePrivateDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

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
function toVisibleDocuments(docs = [], role = '') {
  const optionalForRole = OPTIONAL_DOCUMENTS_BY_ROLE[String(role || '').trim().toLowerCase()];
  return docs
    .filter(d => d.status !== REMOVED_STATUS)
    .filter(d => d.isCustom || d.status !== 'Not Uploaded' || !RETIRED_DOCUMENTS.has(d.documentName.trim().toLowerCase()))
    .map(d => {
      const name = d.documentName.trim().toLowerCase();
      const isOptional = !d.isCustom && (Boolean(optionalForRole?.has(name)) || RETIRED_DOCUMENTS.has(name));
      return isOptional ? { ...d, isRequired: false, isOptional: true } : d;
    });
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

async function storeDocumentFile(employeeId, file, validation) {
  const isImage = ['.png', '.jpg', '.jpeg', '.webp'].includes(validation.ext);
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME || process.env.REACT_APP_CLOUDINARY_CLOUD_NAME;
  const uploadPreset = process.env.CLOUDINARY_UPLOAD_PRESET || process.env.REACT_APP_CLOUDINARY_UPLOAD_PRESET || 'img_default';

  // Store image documents in Cloudinary bucket when configured (and stream via backend short-lived signed URLs)
  if (isImage && cloudName && cloudName !== 'undefined') {
    try {
      const fd = new FormData();
      const blob = new Blob([file.buffer], { type: validation.mimeType });
      const safeOriginal = path.basename(file.originalname || `doc${validation.ext}`);
      fd.append('file', blob, safeOriginal);
      fd.append('upload_preset', uploadPreset);
      fd.append('folder', `employee-documents/${employeeId}`);

      const resp = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
        method: 'POST',
        body: fd
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data && data.secure_url) {
          return {
            storageProvider: 'cloudinary',
            storagePath: data.secure_url
          };
        }
      }
    } catch (cloudErr) {
      console.warn('[EmployeeDocs] Cloudinary image upload fallback to local private storage:', cloudErr.message);
    }
  }

  // Note: Cloudinary raw delivery returns 401 on this account and Supabase storage is over egress quota,
  // so PDF/DOC/DOCX and fallback files are stored in the private non-static backend vault (outside public webroot).
  const empDir = path.join(PRIVATE_UPLOAD_ROOT, employeeId);
  ensurePrivateDir(empDir);
  const uniqueName = `${Date.now()}_${crypto.randomUUID()}${validation.ext}`;
  const fullPath = path.join(empDir, uniqueName);
  fs.writeFileSync(fullPath, file.buffer);
  return {
    storageProvider: 'local_private',
    storagePath: path.join(employeeId, uniqueName)
  };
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
  if (employeeDocSchemaEnsured) return;
  try {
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

async function ensureDefaultRequiredDocumentsForAllEmployees(prisma) {
  const docsList = DEFAULT_REQUIRED_DOCUMENTS;
  if (!docsList.length) return 0;

  // Bulk insert any missing default required documents for all existing users in one round-trip
  const users = await prisma.user.findMany({ select: { id: true } });
  if (!users.length) return 0;

  const existingDocs = await prisma.employeeDocument.findMany({
    select: { employeeId: true, documentName: true }
  });
  const existingMap = new Map();
  for (const row of existingDocs) {
    if (!existingMap.has(row.employeeId)) existingMap.set(row.employeeId, new Set());
    existingMap.get(row.employeeId).add(String(row.documentName || '').trim().toLowerCase());
  }

  const rowsToCreate = [];
  for (const u of users) {
    const empSet = existingMap.get(u.id) || new Set();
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
  const predefinedLower = new Set(PREDEFINED_DOCUMENTS.map(n => n.toLowerCase()));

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

async function addRequiredDocumentsForEmployee(prisma, employeeId, rawList, createdById = null) {
  await ensureEmployeeDocumentSchema(prisma);
  const items = normalizeRequiredDocsPayload(rawList);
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
    const removedId = removedIds.get(item.documentName.toLowerCase());
    if (removedId) {
      created.push(await prisma.employeeDocument.update({ where: { id: removedId }, data: { status: 'Not Uploaded' } }));
      continue;
    }
    const doc = await prisma.employeeDocument.create({
      data: {
        employeeId,
        documentName: item.documentName,
        isRequired: true,
        isCustom: item.isCustom,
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
    res.json({
      predefinedDocuments: PREDEFINED_DOCUMENTS,
      allowedExtensions: Object.keys(ALLOWED_FILE_TYPES),
      maxFileSizeBytes: MAX_FILE_SIZE_BYTES
    });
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
      res.json({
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

      const stored = await storeDocumentFile(req.authUser.id, req.file, validation);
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

      if (doc.status === 'Verified') {
        return res.status(403).json({ error: 'Verified documents cannot be modified or replaced.' });
      }

      const validation = validateUploadedFile(req.file);
      if (!validation.valid) {
        return res.status(400).json({ error: validation.error });
      }

      const stored = await storeDocumentFile(doc.employeeId, req.file, validation);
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

        if (doc.isRequired) {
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
        removed: !doc.isRequired,
        document: updatedDoc ? sanitizeDocumentForClient(updatedDoc) : null,
        ...buildCountsSummary(allDocs, req.authUser.role)
      });
    } catch (error) {
      console.error('DELETE /api/employee-documents/:docId error:', error);
      res.status(500).json({ error: 'Failed to delete document.', details: error.message });
    }
  });

  // 9. Admin: Verify a document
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
  ensureEmployeeDocumentSchema,
  ensureDefaultRequiredDocumentsForAllEmployees,
  addRequiredDocumentsForEmployee,
  computeEmployeeDocumentStatus,
  toVisibleDocuments,
  registerEmployeeDocumentRoutes
};
