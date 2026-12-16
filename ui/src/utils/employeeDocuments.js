// Keep in step with OPTIONAL_DOCUMENTS_BY_ROLE in api/employeeDocuments.js
const OPTIONAL_DOCUMENTS_BY_ROLE = {
  intern: ['Experience / Relieving Letter']
};

/** Documents that people in this role may skip; everything else on the standard list is required. */
export const isOptionalDocument = (documentName, role) =>
  (OPTIONAL_DOCUMENTS_BY_ROLE[(role || '').trim().toLowerCase()] || []).includes(documentName);
