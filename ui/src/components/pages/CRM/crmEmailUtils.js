export const isHtmlContent = (str = '') => /<[a-z][\s\S]*>/i.test(String(str || ''));

export const isRichHtmlTemplate = (tpl) => {
  if (!tpl) return false;
  const html = String(tpl.htmlBody || '').trim();
  const text = String(tpl.textBody || '').trim();
  if (!html) return false;
  if (!text) return true;
  if (/<!doctype|<html|<head|<body|<style|<table|<div|<section|<header|<footer|<h[1-6]\b|<a\s|<img\b|<ul\b|<ol\b|<button\b|style\s*=/i.test(html)) {
    return true;
  }
  const autoWrapped = `<p>${text.replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br/>')}</p>`;
  return html !== autoWrapped;
};

export const plainTextToHtml = (text = '') => {
  const raw = String(text || '');
  if (!raw.trim()) return '';
  if (isHtmlContent(raw)) return raw;
  return `<p>${raw.replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br/>')}</p>`;
};

export const stripHtmlToText = (html = '') => {
  const raw = String(html || '');
  if (!raw.trim()) return '';
  return raw
    .replace(/<head[\s\S]*?<\/head>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|section|header|footer|table)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
};

export const applyTemplatePreviewTags = (str = '', ctx = {}) =>
  String(str || '')
    .replace(/\{\{\s*name\s*\}\}/gi, ctx.name || '')
    .replace(/\{\{\s*company\s*\}\}/gi, ctx.company || '')
    .replace(/\{\{\s*designation\s*\}\}/gi, ctx.designation || '')
    .replace(/\{\{\s*email\s*\}\}/gi, ctx.email || '');

export const SAMPLE_HTML_TEMPLATE = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
</head>
<body style="margin:0;padding:24px;background-color:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#1e293b;">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
    <tr>
      <td style="background:#2563eb;padding:20px 28px;color:#ffffff;">
        <h2 style="margin:0;font-size:20px;">Spagylo</h2>
      </td>
    </tr>
    <tr>
      <td style="padding:28px;font-size:14px;line-height:1.65;">
        <p style="margin-top:0;">Hi <strong>{{name}}</strong>,</p>
        <p>We are excited to share our latest capabilities tailored for <strong>{{company}}</strong>.</p>
        <ul style="padding-left:18px;color:#334155;">
          <li>Streamlined project &amp; operations tracking</li>
          <li>Centralized leads, contacts, and campaigns</li>
        </ul>
        <p style="margin:24px 0;">
          <a href="https://spagylo.com" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;padding:10px 20px;border-radius:6px;font-weight:600;">Book a Quick Demo</a>
        </p>
        <p style="margin-bottom:0;">Best regards,<br/><strong>Spagylo Team</strong></p>
      </td>
    </tr>
  </table>
</body>
</html>`;
