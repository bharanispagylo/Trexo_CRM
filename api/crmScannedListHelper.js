const SCANNED_LIST_NAME = 'Scanned List';

const isScannedEmailList = (list) =>
  String(list?.name || '')
    .trim()
    .toLowerCase() === SCANNED_LIST_NAME.toLowerCase();

async function ensureScannedEmailList(prisma) {
  const existing = await prisma.crmEmailList.findFirst({
    where: { name: { equals: SCANNED_LIST_NAME, mode: 'insensitive' } }
  });
  if (existing) {
    if (existing.description === 'Default email list automatically populated when visiting cards are scanned') {
      return prisma.crmEmailList.update({
        where: { id: existing.id },
        data: { description: null }
      });
    }
    return existing;
  }

  return prisma.crmEmailList.create({
    data: {
      name: SCANNED_LIST_NAME,
      description: null
    }
  });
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

module.exports = {
  SCANNED_LIST_NAME,
  isScannedEmailList,
  ensureScannedEmailList,
  fetchScannedListSubscribers
};
