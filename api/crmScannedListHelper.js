const SCANNED_LIST_NAME = 'Scanned List';

const isScannedEmailList = (list) =>
  Boolean(list?.isScannedList || list?.is_scanned_list) ||
  String(list?.name || '')
    .trim()
    .toLowerCase() === SCANNED_LIST_NAME.toLowerCase();

async function ensureScannedEmailList(prisma) {
  const flaggedRows = await prisma.$queryRawUnsafe(`
    SELECT "id", "name", "description"
    FROM "crm_email_lists"
    WHERE COALESCE("is_scanned_list", FALSE) = TRUE
       OR LOWER(TRIM("name")) = 'scanned list'
    ORDER BY "created_at" ASC
    LIMIT 1
  `);
  const existing = Array.isArray(flaggedRows) && flaggedRows[0] ? flaggedRows[0] : null;
  if (existing) {
    await prisma.$executeRawUnsafe(
      'UPDATE "crm_email_lists" SET "is_scanned_list" = TRUE WHERE "id" = $1',
      existing.id
    );
    return existing;
  }

  const created = await prisma.crmEmailList.create({
    data: {
      name: SCANNED_LIST_NAME,
      description: null
    }
  });
  await prisma.$executeRawUnsafe(
    'UPDATE "crm_email_lists" SET "is_scanned_list" = TRUE WHERE "id" = $1',
    created.id
  );
  return created;
}

async function fetchScannedListSubscribers(prisma, { listId = null, subscribedOnly = false } = {}) {
  const rows = await prisma.$queryRawUnsafe(`
    SELECT
      "id",
      "name",
      "company",
      "designation",
      "email",
      "alternate_email" AS "alternateEmail",
      "phone",
      "alternate_phone" AS "alternatePhone",
      "created_at" AS "createdAt",
      COALESCE("in_scanned_list", TRUE) AS "inScannedList",
      COALESCE("list_status", 'Subscribed') AS "listStatus"
    FROM "crm_scanned_contacts"
    WHERE COALESCE("in_scanned_list", TRUE) = TRUE
    ${subscribedOnly ? `AND COALESCE("list_status", 'Subscribed') <> 'Unsubscribed'` : ''}
    ORDER BY "created_at" DESC
  `);

  return (Array.isArray(rows) ? rows : []).map((row) => ({
    id: `scanned_${row.id}`,
    listId,
    contactId: row.id,
    isScannedMember: true,
    status: row.listStatus === 'Unsubscribed' ? 'Unsubscribed' : 'Subscribed',
    addedAt: row.createdAt,
    contactRef: {
      id: row.id,
      name: row.name,
      email: row.email || row.alternateEmail || null,
      alternateEmail: row.alternateEmail || null,
      phone: row.phone || row.alternatePhone || null,
      alternatePhone: row.alternatePhone || null,
      designation: row.designation || null,
      company: row.company || null
    }
  }));
}

async function getScannedFlaggedListIds(prisma) {
  const rows = await prisma.$queryRawUnsafe(`
    SELECT "id"
    FROM "crm_email_lists"
    WHERE COALESCE("is_scanned_list", FALSE) = TRUE
       OR LOWER(TRIM("name")) = 'scanned list'
  `);
  return new Set((Array.isArray(rows) ? rows : []).map((r) => r.id));
}

module.exports = {
  SCANNED_LIST_NAME,
  isScannedEmailList,
  ensureScannedEmailList,
  fetchScannedListSubscribers,
  getScannedFlaggedListIds
};
