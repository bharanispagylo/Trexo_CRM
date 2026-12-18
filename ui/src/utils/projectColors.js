export const PROJECT_PILL_PALETTE = [
  { bg: '#eff6ff', border: '#bfdbfe', text: '#1d4ed8', activeBg: '#2563eb' }, // Blue
  { bg: '#ecfdf5', border: '#a7f3d0', text: '#047857', activeBg: '#059669' }, // Emerald
  { bg: '#f5f3ff', border: '#ddd6fe', text: '#6d28d9', activeBg: '#7c3aed' }, // Violet
  { bg: '#fffbeb', border: '#fde68a', text: '#b45309', activeBg: '#d97706' }, // Amber
  { bg: '#fff1f2', border: '#fecdd3', text: '#be123c', activeBg: '#e11d48' }, // Rose
  { bg: '#ecfeff', border: '#a5f3fc', text: '#0e7490', activeBg: '#0891b2' }, // Cyan
  { bg: '#eef2ff', border: '#c7d2fe', text: '#4338ca', activeBg: '#4f46e5' }, // Indigo
  { bg: '#fff7ed', border: '#fed7aa', text: '#c2410c', activeBg: '#ea580c' }, // Orange
  { bg: '#f0fdfa', border: '#99f6e4', text: '#0f766e', activeBg: '#0d9488' }, // Teal
  { bg: '#fdf4ff', border: '#f5d0fe', text: '#a21caf', activeBg: '#c026d3' }, // Fuchsia
  { bg: '#f7fee7', border: '#bef264', text: '#4d7c0f', activeBg: '#65a30d' }, // Lime
  { bg: '#fef2f2', border: '#fecaca', text: '#b91c1c', activeBg: '#dc2626' }, // Red
  { bg: '#f0f9ff', border: '#bae6fd', text: '#0369a1', activeBg: '#0284c7' }, // Sky
  { bg: '#fdf2f8', border: '#fbcfe8', text: '#be185d', activeBg: '#db2777' }, // Pink
  { bg: '#fafaf9', border: '#d6d3d1', text: '#44403c', activeBg: '#57534e' }, // Stone
  { bg: '#fefce8', border: '#fef08a', text: '#a16207', activeBg: '#ca8a04' }  // Yellow
];

/**
 * Deterministically assigns a palette color to each project by sorted (name, id)
 * so every project displays the same color in both Wishlist and Projects.
 */
export const buildProjectColorMap = (projects) => {
  const map = new Map();
  if (!Array.isArray(projects)) return map;
  const sorted = [...projects].sort((a, b) =>
    (a?.name || '').localeCompare(b?.name || '') || (a?.id || '').localeCompare(b?.id || '')
  );
  sorted.forEach((p, idx) => {
    if (p?.id) {
      map.set(p.id, PROJECT_PILL_PALETTE[idx % PROJECT_PILL_PALETTE.length]);
    }
  });
  return map;
};
