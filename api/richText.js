// Rich text for policies, kept as plain data rather than HTML so nothing a browser could run is ever stored.
//
//   { blocks: [
//       { type: 'h2' | 'h3' | 'p', runs: [Run] },
//       { type: 'ul' | 'ol', items: [[Run]] },
//       { type: 'hr' }
//   ] }
//   Run: { text, b?: true, i?: true, u?: true, href?: 'https://…' | 'mailto:…' }
//
// The page builds it from the editor (ui/src/components/pages/Operations/RichText.jsx) and draws it with React.

const MAX_BLOCKS = 1000;
const MAX_RUNS = 1000; // In one paragraph or list item
const MAX_ITEMS = 500; // In one list
const MAX_TEXT = 50000; // In the whole document
const MAX_HREF = 2000;
const TEXT_BLOCKS = new Set(['h2', 'h3', 'p']);
const LISTS = new Set(['ul', 'ol']);
const SAFE_LINK = /^(https?:\/\/|mailto:)[^\s<>"]+$/i;

class RichTextError extends Error {}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const sameMarks = (a, b) => a.b === b.b && a.i === b.i && a.u === b.u && a.href === b.href;

// Checks one paragraph's runs and joins neighbours with the same marks. Counts the text into `total`.
function parseRuns(runs, total) {
  if (!Array.isArray(runs) || runs.length > MAX_RUNS) throw new RichTextError('A paragraph is too long.');
  const result = [];
  for (const run of runs) {
    if (!isObject(run) || typeof run.text !== 'string') throw new RichTextError('The text could not be read.');
    const text = run.text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
    if (!text) continue;
    total.chars += text.length;
    const clean = { text };
    if (run.b === true) clean.b = true;
    if (run.i === true) clean.i = true;
    if (run.u === true) clean.u = true;
    if (run.href !== undefined && run.href !== null && run.href !== '') {
      const href = String(run.href).trim();
      if (href.length > MAX_HREF || !SAFE_LINK.test(href)) throw new RichTextError('Links must start with https://, http:// or mailto:.');
      clean.href = href;
    }
    const last = result[result.length - 1];
    if (last && sameMarks(last, clean)) last.text += text;
    else result.push(clean);
  }
  return result;
}

const hasText = (runs) => runs.some(run => run.text.trim());

// Returns a cleaned copy of the document, or throws a RichTextError with a message for the person
function parseRichText(doc) {
  if (!isObject(doc) || !Array.isArray(doc.blocks)) throw new RichTextError('The policy details could not be read.');
  if (doc.blocks.length > MAX_BLOCKS) throw new RichTextError('The policy details are too long.');
  const total = { chars: 0 };
  const blocks = [];
  for (const block of doc.blocks) {
    if (!isObject(block)) throw new RichTextError('The policy details could not be read.');
    if (TEXT_BLOCKS.has(block.type)) {
      const runs = parseRuns(block.runs, total);
      if (hasText(runs)) blocks.push({ type: block.type, runs });
    } else if (LISTS.has(block.type)) {
      if (!Array.isArray(block.items) || block.items.length > MAX_ITEMS) throw new RichTextError('A list is too long.');
      const items = block.items.map(item => parseRuns(item, total)).filter(hasText);
      if (items.length) blocks.push({ type: block.type, items });
    } else if (block.type === 'hr') {
      if (blocks.length && blocks[blocks.length - 1].type !== 'hr') blocks.push({ type: 'hr' });
    } else {
      throw new RichTextError('The policy details could not be read.');
    }
    if (total.chars > MAX_TEXT) throw new RichTextError(`The policy details can be up to ${MAX_TEXT} characters.`);
  }
  while (blocks.length && blocks[blocks.length - 1].type === 'hr') blocks.pop();
  return { blocks };
}

// A plain-text copy, kept in the content column for older screens and searching
function richTextToPlain(doc) {
  const line = (runs) => runs.map(run => run.text).join('');
  return (doc?.blocks || []).map(block => {
    if (block.type === 'hr') return '';
    if (block.type === 'ul') return block.items.map(item => `• ${line(item)}`).join('\n');
    if (block.type === 'ol') return block.items.map((item, i) => `${i + 1}. ${line(item)}`).join('\n');
    return line(block.runs);
  }).join('\n').trim();
}

module.exports = { parseRichText, richTextToPlain, RichTextError };
