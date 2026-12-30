import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';

// Rich text for policies. It is saved as plain data, not HTML (see api/richText.js):
//   { blocks: [{ type: 'h2' | 'h3' | 'p', runs }, { type: 'ul' | 'ol', items: [runs] }, { type: 'hr' }] }
//   run: { text, b?, i?, u?, href? }
// The editor is the browser's own editable area. Whatever ends up in it, typed or pasted, is read back
// into that shape, so formatting from Word or Google Docs is kept only as far as it fits.

const POINT = /^\s*[•*-]\s+(.*)$/; // Plain-text points, from policies saved before rich text
const SAFE_LINK = /^(https?:\/\/|mailto:)[^\s<>"]+$/i;
const HEADINGS = { H1: 'h2', H2: 'h2', H3: 'h3', H4: 'h3', H5: 'h3', H6: 'h3' };
const SKIP = new Set(['SCRIPT', 'STYLE', 'HEAD', 'TITLE', 'META', 'LINK', 'NOSCRIPT', 'TEMPLATE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'IMG', 'VIDEO', 'AUDIO', 'CANVAS', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA']);
const INLINE = new Set(['A', 'ABBR', 'B', 'BDI', 'BDO', 'CITE', 'CODE', 'DATA', 'DFN', 'EM', 'FONT', 'I', 'INS', 'KBD', 'LABEL', 'MARK', 'Q', 'S', 'SAMP', 'SMALL', 'SPAN', 'STRIKE', 'STRONG', 'SUB', 'SUP', 'TIME', 'U', 'VAR']);

export const hasText = (doc) => (doc?.blocks || []).some(block =>
  (block.runs || []).some(run => run.text.trim()) || (block.items || []).some(item => item.some(run => run.text.trim())));

// ── From the page into data ──

const isBold = (el, marks) => {
  const weight = el.style?.fontWeight;
  if (weight === 'normal' || weight === '400' || weight === 'lighter') return false; // Google Docs wraps everything in <b style="font-weight:normal">
  return marks.b || el.tagName === 'B' || el.tagName === 'STRONG' || weight === 'bold' || weight === 'bolder' || Number(weight) >= 600;
};

function marksOf(el, marks) {
  const next = { ...marks };
  next.b = isBold(el, marks);
  if (el.tagName === 'I' || el.tagName === 'EM' || el.style?.fontStyle === 'italic') next.i = true;
  if (el.tagName === 'U' || el.tagName === 'INS' || /underline/.test(el.style?.textDecoration || el.style?.textDecorationLine || '')) next.u = true;
  if (el.tagName === 'A') {
    const href = (el.getAttribute('href') || '').trim();
    if (SAFE_LINK.test(href)) next.href = href;
  }
  return next;
}

// The text inside an element, with its formatting. Anything block-like inside it becomes a line break.
function inlineRuns(node, marks = {}, runs = []) {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.nodeValue.replace(/[\t\n\r ]+/g, ' ').replace(/\u00a0/g, ' ');
    if (text) runs.push({ text, ...(marks.b && { b: true }), ...(marks.i && { i: true }), ...(marks.u && { u: true }), ...(marks.href && { href: marks.href }) });
    return runs;
  }
  if (node.nodeType !== Node.ELEMENT_NODE || SKIP.has(node.tagName)) return runs;
  if (node.tagName === 'BR') {
    runs.push({ text: '\n' });
    return runs;
  }
  const inner = marksOf(node, marks);
  const isBlock = !INLINE.has(node.tagName);
  if (isBlock && runs.length && !runs[runs.length - 1].text.endsWith('\n')) runs.push({ text: '\n' });
  node.childNodes.forEach(child => inlineRuns(child, inner, runs));
  return runs;
}

// Trims the spaces and line breaks at both ends of a paragraph
function tidy(runs) {
  const result = runs.map(run => ({ ...run }));
  while (result.length && !result[0].text.replace(/^[ \n]+/, '')) result.shift();
  while (result.length && !result[result.length - 1].text.replace(/[ \n]+$/, '')) result.pop();
  if (result.length) {
    result[0].text = result[0].text.replace(/^[ \n]+/, '');
    result[result.length - 1].text = result[result.length - 1].text.replace(/[ \n]+$/, '');
  }
  return result;
}

function listItems(list, items = []) {
  list.childNodes.forEach(child => {
    if (child.nodeType !== Node.ELEMENT_NODE) return;
    if (child.tagName === 'UL' || child.tagName === 'OL') {
      listItems(child, items);
      return;
    }
    const nested = [];
    const own = [];
    child.childNodes.forEach(part => (part.nodeType === Node.ELEMENT_NODE && (part.tagName === 'UL' || part.tagName === 'OL') ? nested.push(part) : own.push(part)));
    const runs = tidy(own.reduce((all, part) => inlineRuns(part, {}, all), []));
    if (runs.length) items.push(runs);
    nested.forEach(sub => listItems(sub, items)); // Nested points are kept as points of the same list
  });
  return items;
}

const BLOCK_INSIDE = 'p,div,h1,h2,h3,h4,h5,h6,ul,ol,li,table,hr,section,article,blockquote,header,footer,pre,figure';

export function domToDoc(root) {
  const blocks = [];
  let loose = []; // Text sitting directly in the editor or in a <div>
  const flush = () => {
    const runs = tidy(loose);
    if (runs.length) blocks.push({ type: 'p', runs });
    loose = [];
  };
  const walk = (node, marks = {}) => {
    node.childNodes.forEach(child => {
      if (child.nodeType === Node.TEXT_NODE) {
        inlineRuns(child, marks, loose);
        return;
      }
      if (child.nodeType !== Node.ELEMENT_NODE || SKIP.has(child.tagName)) return;
      const tag = child.tagName;
      if (HEADINGS[tag] || tag === 'P') {
        flush();
        const runs = tidy(inlineRuns(child, marks));
        if (runs.length) blocks.push({ type: HEADINGS[tag] || 'p', runs });
      } else if (tag === 'UL' || tag === 'OL') {
        flush();
        const items = listItems(child);
        if (items.length) blocks.push({ type: tag.toLowerCase(), items });
      } else if (tag === 'HR') {
        flush();
        blocks.push({ type: 'hr' });
      } else if (tag === 'BR') {
        loose.push({ text: '\n' }); // Shift+Enter: a new line in the same paragraph
      } else if (INLINE.has(tag) && !child.querySelector(BLOCK_INSIDE)) {
        inlineRuns(child, marks, loose);
      } else if (INLINE.has(tag)) {
        walk(child, marksOf(child, marks)); // Google Docs wraps a whole paste in one <b>
      } else {
        flush(); // <div>, <section>, <blockquote>, tables…: read what is inside
        walk(child, marks);
        flush();
      }
    });
  };
  walk(root);
  flush();
  return { blocks: blocks.filter((block, i) => block.type !== 'hr' || (i > 0 && blocks[i - 1].type !== 'hr')) };
}

// Policies saved before rich text: lines that start with a bullet become points
export function plainToDoc(content = '') {
  const blocks = [];
  content.split(/\r?\n/).forEach(line => {
    const point = line.match(POINT);
    const last = blocks[blocks.length - 1];
    if (point) {
      if (last?.type === 'ul') last.items.push([{ text: point[1] }]);
      else blocks.push({ type: 'ul', items: [[{ text: point[1] }]] });
    } else if (line.trim()) {
      blocks.push({ type: 'p', runs: [{ text: line.trim() }] });
    }
  });
  return { blocks };
}

// ── From data into the editor ──

const escapeHtml = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function runsToHtml(runs) {
  return runs.map(run => {
    let html = escapeHtml(run.text).replace(/\n/g, '<br>');
    if (run.u) html = `<u>${html}</u>`;
    if (run.i) html = `<i>${html}</i>`;
    if (run.b) html = `<b>${html}</b>`;
    if (run.href && SAFE_LINK.test(run.href)) html = `<a href="${escapeHtml(run.href)}">${html}</a>`;
    return html;
  }).join('');
}

export function docToHtml(doc) {
  const html = (doc?.blocks || []).map(block => {
    if (block.type === 'hr') return '<hr>';
    if (block.type === 'ul' || block.type === 'ol') return `<${block.type}>${block.items.map(item => `<li>${runsToHtml(item)}</li>`).join('')}</${block.type}>`;
    const tag = block.type === 'h2' || block.type === 'h3' ? block.type : 'p';
    return `<${tag}>${runsToHtml(block.runs)}</${tag}>`;
  }).join('');
  return html || '<p><br></p>';
}

// ── Showing it ──

function Runs({ runs }) {
  return runs.map((run, i) => {
    let node = run.text;
    if (run.u) node = <u>{node}</u>;
    if (run.i) node = <em>{node}</em>;
    if (run.b) node = <strong>{node}</strong>;
    if (run.href && SAFE_LINK.test(run.href)) node = <a href={run.href} target="_blank" rel="noopener noreferrer">{node}</a>;
    return <React.Fragment key={i}>{node}</React.Fragment>;
  });
}

export function RichTextView({ doc }) {
  return (
    <div className="emp-rich">
      {(doc?.blocks || []).map((block, i) => {
        if (block.type === 'hr') return <hr key={i} />;
        if (block.type === 'ul' || block.type === 'ol') {
          const List = block.type;
          return <List key={i}>{block.items.map((item, j) => <li key={j}><Runs runs={item} /></li>)}</List>;
        }
        const Tag = block.type === 'h2' || block.type === 'h3' ? block.type : 'p';
        return <Tag key={i}><Runs runs={block.runs} /></Tag>;
      })}
    </div>
  );
}

// A policy's details: rich text, or the plain text of a policy saved before rich text
export function PolicyBody({ body, content }) {
  if (body?.blocks?.length) return <RichTextView doc={body} />;
  if (content) return <RichTextView doc={plainToDoc(content)} />;
  return null;
}

// ── The editor ──

const TOOLS = [
  { label: 'Heading', title: 'Heading', run: (exec) => exec('formatBlock', '<h2>'), block: 'h2' },
  { label: 'Subheading', title: 'Subheading', run: (exec) => exec('formatBlock', '<h3>'), block: 'h3' },
  { label: 'Text', title: 'Normal text', run: (exec) => exec('formatBlock', '<p>'), block: 'p' },
  { sep: true },
  { label: 'B', title: 'Bold (Ctrl+B)', run: (exec) => exec('bold'), state: 'bold', className: 'emp-rte-b' },
  { label: 'I', title: 'Italic (Ctrl+I)', run: (exec) => exec('italic'), state: 'italic', className: 'emp-rte-i' },
  { label: 'U', title: 'Underline (Ctrl+U)', run: (exec) => exec('underline'), state: 'underline', className: 'emp-rte-u' },
  { sep: true },
  { label: '• List', title: 'Bulleted list', run: (exec) => exec('insertUnorderedList'), state: 'insertUnorderedList' },
  { label: '1. List', title: 'Numbered list', run: (exec) => exec('insertOrderedList'), state: 'insertOrderedList' },
  { sep: true },
  { label: 'Link', title: 'Add a link to the selected text', link: true },
  { label: 'Line', title: 'Dividing line', run: (exec) => exec('insertHorizontalRule') },
  { label: 'Clear', title: 'Remove formatting from the selection', run: (exec) => { exec('removeFormat'); exec('unlink'); exec('formatBlock', '<p>'); } }
];

const BLOCK_OF = { H1: 'h2', H2: 'h2', H3: 'h3', H4: 'h3', H5: 'h3', H6: 'h3', P: 'p', DIV: 'p' };

export const RichTextEditor = forwardRef(function RichTextEditor({ initial, id, label, disabled = false, onLinkError }, ref) {
  const box = useRef(null);
  const [active, setActive] = useState({});

  useEffect(() => {
    box.current.innerHTML = docToHtml(initial); // Our own markup, built from checked data with every text escaped
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- Only the first value: after that the person is typing

  useImperativeHandle(ref, () => ({ getDoc: () => domToDoc(box.current) }), []);

  const exec = (command, value) => document.execCommand(command, false, value);

  const refresh = () => {
    const selection = window.getSelection();
    if (!box.current || !selection?.anchorNode || !box.current.contains(selection.anchorNode)) return;
    let node = selection.anchorNode.nodeType === Node.ELEMENT_NODE ? selection.anchorNode : selection.anchorNode.parentElement;
    while (node && node !== box.current && !BLOCK_OF[node.tagName]) node = node.parentElement;
    const next = { block: node && node !== box.current ? BLOCK_OF[node.tagName] : 'p' };
    for (const tool of TOOLS) if (tool.state) next[tool.state] = document.queryCommandState(tool.state);
    setActive(next);
  };

  useEffect(() => {
    document.addEventListener('selectionchange', refresh);
    return () => document.removeEventListener('selectionchange', refresh);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- refresh only reads refs and the page

  const use = (tool) => {
    box.current.focus();
    exec('styleWithCSS', false);
    exec('defaultParagraphSeparator', 'p');
    if (tool.link) {
      if (window.getSelection().isCollapsed) {
        onLinkError?.('Select the words to turn into a link first.');
        return;
      }
      let href = (window.prompt('Link address (https://…)') || '').trim();
      if (!href) return;
      if (!/^[a-z]+:/i.test(href)) href = href.includes('@') && !href.includes('/') ? `mailto:${href}` : `https://${href}`;
      if (!SAFE_LINK.test(href)) {
        onLinkError?.('Use a link that starts with https://, http:// or mailto:.');
        return;
      }
      exec('createLink', href);
    } else {
      tool.run(exec);
    }
    refresh();
  };

  // Pasted text keeps only the formatting the policy can hold
  const handlePaste = (e) => {
    e.preventDefault();
    const html = e.clipboardData.getData('text/html');
    if (html) {
      const pasted = new DOMParser().parseFromString(html, 'text/html'); // An inert document: nothing in it runs or loads
      exec('insertHTML', docToHtml(domToDoc(pasted.body)));
    } else {
      exec('insertText', e.clipboardData.getData('text/plain'));
    }
  };

  return (
    <div className={`emp-rte${disabled ? ' emp-rte-disabled' : ''}`}>
      <div className="emp-rte-toolbar" role="toolbar" aria-label={`${label} formatting`}>
        {TOOLS.map((tool, i) => (tool.sep ? <span key={i} className="emp-rte-sep" aria-hidden="true" /> : (
          <button
            key={tool.label} type="button" title={tool.title} aria-label={tool.title} disabled={disabled}
            className={`emp-rte-tool${tool.className ? ` ${tool.className}` : ''}${(tool.state && active[tool.state]) || (tool.block && active.block === tool.block) ? ' emp-rte-on' : ''}`}
            aria-pressed={tool.state || tool.block ? Boolean((tool.state && active[tool.state]) || (tool.block && active.block === tool.block)) : undefined}
            onMouseDown={e => e.preventDefault()} // Keeps the selection in the text
            onClick={() => use(tool)}
          >{tool.label}</button>
        )))}
      </div>
      <div
        ref={box} id={id} className="emp-rich emp-rte-area" role="textbox" aria-multiline="true" aria-label={label}
        contentEditable={!disabled} suppressContentEditableWarning
        onPaste={handlePaste} onKeyUp={refresh} onMouseUp={refresh}
        onFocus={() => { exec('defaultParagraphSeparator', 'p'); exec('styleWithCSS', false); }}
      />
    </div>
  );
});
