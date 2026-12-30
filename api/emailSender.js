require('dotenv').config();
const AWS = require('aws-sdk');
const { getAppUrl, PRODUCTION_URL } = require('./appUrl');

function getSesClient() {
  return new AWS.SES({
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
    region: process.env.AWS_REGION || 'ap-south-1',
  });
}

// Utility function to parse email addresses from environment variables
function parseDevEmails(devEmailString) {
  if (!devEmailString) return [];

  let emails = [];

  if (devEmailString.includes(',')) {
    emails = devEmailString.split(',').map(email => email.trim());
  } else if (devEmailString.startsWith('[') && devEmailString.endsWith(']')) {
    try {
      emails = JSON.parse(devEmailString);
    } catch (err) {
      emails = [devEmailString];
    }
  } else {
    emails = [devEmailString];
  }

  return emails.filter(email => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
}

// Get development email addresses as array
function getDevEmails() {
  let devEmailString = process.env.DEV_TEST_EMAIL || '';

  if (devEmailString.startsWith('"') && devEmailString.endsWith('"')) {
    devEmailString = devEmailString.slice(1, -1);
  }
  if (devEmailString.startsWith("'") && devEmailString.endsWith("'")) {
    devEmailString = devEmailString.slice(1, -1);
  }

  return parseDevEmails(devEmailString);
}

/**
 * Send an email notification via AWS SES
 * @param {string|string[]} to - recipient email or array of emails
 * @param {string} subject - email subject
 * @param {object} context - context object for template
 * @param {string} type - task, project, comment
 */
async function sendNotificationEmail(to, subject, context, type = 'notification') {
  if (!to || (Array.isArray(to) && to.length === 0)) return;

  const getInitials = (name) => name ? name.split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase() : 'U';
  
  // Format avatar block
  const avatarInitials = getInitials(context.author);
  const avatarHtml = `<div style="display:inline-block; width:36px; height:36px; border-radius:50%; background-color:#1f2937; color:#fff; text-align:center; line-height:36px; font-weight:bold; font-size:14px; margin-right:12px; vertical-align:middle;">${avatarInitials}</div>`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; background-color: #f4f5f7; padding: 40px 20px;">
      
      <div style="background-color: #ffffff; border-radius: 8px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
        
        <!-- Top header with logo -->
        <div style="border-top: 4px solid #000000; padding: 20px 32px; border-bottom: 1px solid #e5e7eb;">
          <table cellpadding="0" cellspacing="0" border="0">
            <tr>
              <td valign="middle" style="padding-right: 10px;">
                <img src="https://crm.spagylo.com/spagylo-logo.png" alt="Spagylo" width="36" height="36" style="display:block; border-radius:6px;" />
              </td>
            </tr>
          </table>
          ${context.taskId ? `
            <div style="font-size:13px; font-weight:600; color:#6b7280; margin-top:6px;">
              ${context.taskId}
            </div>
          ` : ''}
        </div>
        
        <!-- Main Content -->
        <div style="padding: 32px 40px;">
          
          <div style="display: flex; align-items: flex-start; margin-bottom: 16px;">
            <table cellpadding="0" cellspacing="0" border="0" width="100%">
              <tr>
                <td width="48" valign="top">
                  ${avatarHtml}
                </td>
                <td valign="top" style="padding-top: 6px;">
                  <span style="font-size: 16px; color: #333333;">
                    <strong>${context.author || 'Admin'}</strong> ${context.action || 'updated'} 
                    <strong>${context.itemTitle || ''}</strong>
                  </span>
                </td>
              </tr>
            </table>
          </div>

          <!-- Board/Project Info -->
          <div style="margin-bottom: 24px; margin-left: 48px;">
             <div style="font-size: 13px; color: #6b7280; margin-bottom: 4px;">
                <strong>Task Group:</strong> ${context.boardName || 'To Do'}
             </div>
             <div style="font-size: 13px; color: #6b7280;">
                <strong>Project:</strong> ${context.projectName || 'General'}
             </div>
          </div>
          
          <!-- Comment Block (if any) -->
          ${context.commentText ? `
            <div style="margin-bottom: 24px; margin-left: 48px;">
               <div style="font-size: 12px; color: #9ca3af; margin-bottom: 8px;">
                 ${new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata'})}
               </div>
               <div style="font-size: 15px; color: #111827; line-height: 1.6; padding-right: 20px;">
                 ${context.commentText.replace(/\n/g, '<br/>')}
               </div>
            </div>
          ` : ''}

          <!-- Action Button -->
          <div style="margin-left: 48px; margin-top: 16px;">
            <a href="${context.buttonLink || getAppUrl()}" style="display: inline-block; background-color: #ffffff; color: #000000; text-decoration: none; font-size: 14px; font-weight: 600; padding: 10px 24px; border-radius: 4px; border: 1px solid #d1d5db;">
              ${context.buttonText || 'View Item'}
            </a>
          </div>
        </div>
      </div>
      
    </div>
  `;

  if (!process.env.AWS_ACCESS_KEY_ID || !process.env.AWS_SECRET_ACCESS_KEY) {
    console.warn(`[Mailer Warning] AWS credentials missing in environment (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY). Email to ${to} skipped.`);
    return;
  }

  // Redirect recipient in development mode
  let recipients = Array.isArray(to) ? to : [to];
  const isDev = process.env.NODE_ENV === 'DEV' || process.env.NODE_ENV === 'development';
  if (isDev && process.env.SEND_REAL_EMAILS !== 'true') {
    const devEmails = getDevEmails();
    if (devEmails.length > 0) {
      console.log(`[Mailer DEV Mode] SEND_REAL_EMAILS is not 'true'. Redirecting recipients [${recipients.join(', ')}] -> [${devEmails.join(', ')}]`);
      recipients = devEmails;
    }
  }

  let fromAddress = process.env.EMAIL_FROM || '"Admin" <admin@spagylo.com>';
  if (context && context.author) {
    const match = fromAddress.match(/<([^>]+)>/);
    const rawEmail = match ? match[1] : 'admin@spagylo.com';
    const displayAuthor = context.author.replace(/["<>]/g, '');
    fromAddress = `"${displayAuthor}" <${rawEmail}>`;
  }

  console.log(`[Mailer] Dispatching email via SES: To: [${recipients.join(', ')}] | From: ${fromAddress} | Subject: "${subject}" (${type})`);

  const emailParams = {
    Destination: {
      ToAddresses: recipients,
    },
    Message: {
      Body: {
        Html: {
          Charset: 'UTF-8',
          Data: html,
        },
      },
      Subject: {
        Charset: 'UTF-8',
        Data: subject,
      },
    },
    Source: fromAddress,
  };

  try {
    const ses = getSesClient();
    const data = await ses.sendEmail(emailParams).promise();
    console.log(`[Mailer SUCCESS] Email sent successfully to ${recipients.join(', ')}. Message ID: ${data.MessageId}`);
  } catch (mailErr) {
    console.error(`[Mailer ERROR] Failed to send email via SES to ${recipients.join(', ')}: ${mailErr.message}`);
  }
}

/**
 * Send a Password Reset OTP email via AWS SES
 * @param {string} to - recipient email
 * @param {string|number} otp - 6-digit OTP code
 */
async function sendOtpEmail(to, otp) {
  if (!to) return false;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; background-color: #f4f5f7; padding: 40px 20px;">
      <div style="background-color: #ffffff; border-radius: 8px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
        <div style="border-top: 4px solid #000000; padding: 20px 32px; border-bottom: 1px solid #e5e7eb; text-align: center;">
          <table cellpadding="0" cellspacing="0" border="0" style="margin: 0 auto;">
            <tr>
              <td valign="middle" style="padding-right: 10px;">
                <img src="https://crm.spagylo.com/spagylo-logo.png" alt="Spagylo" width="36" height="36" style="display:block; border-radius:6px;" />
              </td>
              <td valign="middle">
                <span style="font-size:20px; font-weight:700; color:#dc2626;">Spagylo CRM Password Reset</span>
              </td>
            </tr>
          </table>
        </div>
        <div style="padding: 32px 40px; text-align: center;">
          <h2 style="color: #1f2937; margin-bottom: 8px;">Verification Code</h2>
          <p style="color: #4b5563; font-size: 15px; line-height: 1.6; margin-bottom: 24px;">
            Please use the verification code below to reset your password. This OTP is valid for 10 minutes.
          </p>
          <div style="display: inline-block; background-color: #f3f4f6; color: #111827; font-size: 32px; font-weight: 700; letter-spacing: 6px; padding: 12px 36px; border-radius: 8px; border: 1px solid #e5e7eb; margin-bottom: 24px;">
            ${otp}
          </div>
          <p style="color: #9ca3af; font-size: 13px; margin: 0;">
            If you did not request a password reset, please ignore this email.
          </p>
        </div>
      </div>
    </div>
  `;

  let recipients = [to];
  if ((process.env.NODE_ENV === 'DEV' || process.env.NODE_ENV === 'development') && process.env.SEND_REAL_EMAILS !== 'true') {
    const devEmails = getDevEmails();
    if (devEmails.length > 0) {
      recipients = devEmails;
    }
  }

  const fromAddress = process.env.EMAIL_FROM || '"Admin" <admin@spagylo.com>';

  const emailParams = {
    Destination: {
      ToAddresses: recipients,
    },
    Message: {
      Body: {
        Html: {
          Charset: 'UTF-8',
          Data: html,
        },
      },
      Subject: {
        Charset: 'UTF-8',
        Data: 'Your Password Reset OTP - Spagylo CRM',
      },
    },
    Source: fromAddress,
  };

  try {
    const ses = getSesClient();
    const data = await ses.sendEmail(emailParams).promise();
    console.log(`[Mailer] OTP Email sent successfully to ${recipients.join(', ')}. Message ID: ${data.MessageId}`);
    return true;
  } catch (mailErr) {
    console.warn(`[Mailer Warning] Failed to send OTP email via SES to ${recipients.join(', ')}: ${mailErr.message}`);
    return false;
  }
}

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The application's colours (see ui/src/components/LoginWithRoles.css)
const BRAND = { primary: '#2563eb', heading: '#0f172a', body: '#475569', muted: '#64748b', border: '#e2e8f0', page: '#f8fafc' };
// Logos come from a public address: a local or protected dev address would not load in someone's inbox
const LOGO_BASE_URL = String(process.env.FRONTEND_URL || '').trim() || PRODUCTION_URL;

/**
 * An email in the application's style: logo, heading, text, a box of details and a button.
 * Values are escaped here; `intro` and `note` are plain text.
 */
function renderBrandedEmail({ heading, intro, rows = [], buttonText, buttonUrl, note }) {
  const c = BRAND;
  const url = buttonUrl || getAppUrl();
  // Served by the web app, so it is the same logo as on the sign-in page
  const logoUrl = new URL('/spagylo-logo.png', LOGO_BASE_URL).href;
  const row = ([label, value], i) => {
    const line = i < rows.length - 1 ? `border-bottom:1px solid ${c.border};` : '';
    return `
    <tr>
      <td style="padding:12px 16px;color:${c.muted};font-size:13px;width:150px;${line}">${escapeHtml(label)}</td>
      <td style="padding:12px 16px;color:${c.heading};font-weight:600;font-family:Consolas,Menlo,monospace;font-size:15px;${line}">${escapeHtml(value)}</td>
    </tr>`;
  };
  return `
    <div style="background:${c.page};padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
      <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid ${c.border};border-radius:12px;overflow:hidden;">
        <div style="height:4px;background:${c.primary};"></div>
        <div style="padding:24px 32px;border-bottom:1px solid ${c.border};">
          <table cellpadding="0" cellspacing="0" border="0"><tr>
            <td valign="middle" style="padding-right:10px;"><img src="${escapeHtml(logoUrl)}" alt="Spagylo" width="36" height="34" style="display:block;border:0;" /></td>
            <td valign="middle" style="color:${c.heading};font-size:18px;font-weight:900;letter-spacing:-0.02em;">Spagylo CRM</td>
          </tr></table>
        </div>
        <div style="padding:32px;">
          <h1 style="margin:0 0 8px;color:${c.heading};font-size:22px;font-weight:800;letter-spacing:-0.02em;">${escapeHtml(heading)}</h1>
          <p style="margin:0 0 24px;color:${c.body};font-size:15px;line-height:1.6;">${escapeHtml(intro)}</p>
          ${rows.length ? `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 28px;border:1px solid ${c.border};border-radius:8px;background:${c.page};border-collapse:separate;">${rows.map(row).join('')}</table>` : ''}
          ${buttonText ? `<a href="${escapeHtml(url)}" style="display:inline-block;background:${c.primary};color:#ffffff;text-decoration:none;padding:12px 28px;border-radius:12px;font-weight:600;font-size:15px;">${escapeHtml(buttonText)}</a>` : ''}
          ${note ? `<p style="margin:28px 0 0;color:${c.muted};font-size:13px;line-height:1.6;">${escapeHtml(note)}</p>` : ''}
        </div>
      </div>
      <p style="max-width:560px;margin:16px auto 0;text-align:center;color:${c.muted};font-size:12px;">© ${new Date().getFullYear()} Spagylo CRM</p>
    </div>`;
}

const toPlainText = ({ heading, intro, rows = [], buttonText, buttonUrl, note }) =>
  [heading, '', intro, '', ...rows.map(([label, value]) => `${label}: ${value}`), '',
    buttonText ? `${buttonText}: ${buttonUrl || getAppUrl()}` : '', note || ''].join('\n').trim();

// Sends an email built with renderBrandedEmail. Returns true when sent.
async function sendBrandedEmail(to, subject, parts) {
  if (!to) return false;
  if (!process.env.AWS_ACCESS_KEY_ID || !process.env.AWS_SECRET_ACCESS_KEY) {
    console.warn(`[Mailer Warning] AWS credentials missing, so "${subject}" was not sent.`);
    return false;
  }
  let recipients = [to];
  if ((process.env.NODE_ENV === 'DEV' || process.env.NODE_ENV === 'development') && process.env.SEND_REAL_EMAILS !== 'true') {
    const devEmails = getDevEmails();
    if (devEmails.length > 0) recipients = devEmails;
  }
  try {
    const data = await getSesClient().sendEmail({
      Destination: { ToAddresses: recipients },
      Message: {
        Body: { Html: { Charset: 'UTF-8', Data: renderBrandedEmail(parts) }, Text: { Charset: 'UTF-8', Data: toPlainText(parts) } },
        Subject: { Charset: 'UTF-8', Data: subject }
      },
      Source: process.env.EMAIL_FROM || '"Admin" <admin@spagylo.com>'
    }).promise();
    console.log(`[Mailer] "${subject}" sent. Message ID: ${data.MessageId}`);
    return true;
  } catch (mailErr) {
    console.warn(`[Mailer Warning] Failed to send "${subject}" via SES: ${mailErr.message}`);
    return false;
  }
}

/**
 * Sends someone the email they sign in with and a temporary password. Returns true when sent.
 * @param {string} to - their personal email
 * @param {boolean} [prospective] - a prospective employee, who signs in to submit their documents
 */
async function sendLoginEmail(to, { name, workEmail, password, loginUrl, prospective = false }) {
  return sendBrandedEmail(to, prospective ? 'Complete your joining formalities - Spagylo' : 'Your Spagylo CRM login details', {
    heading: `Welcome, ${name || 'there'}`,
    intro: prospective
      ? 'Your candidate account is ready. Sign in to upload the documents we need.'
      : 'Your CRM account is ready. Sign in with these details:',
    rows: [[prospective ? 'Sign-in email' : 'Work email', workEmail], ['Temporary password', password]],
    buttonText: 'Sign in',
    buttonUrl: loginUrl,
    note: 'You will be asked to choose a new password when you first sign in. Do not share this email with anyone.'
  });
}

module.exports = {
  sendNotificationEmail,
  sendOtpEmail,
  sendLoginEmail,
  sendBrandedEmail
};

