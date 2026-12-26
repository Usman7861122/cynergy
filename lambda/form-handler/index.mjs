// Receives the website forms (contact, careers, appointment) and emails them
// through Amazon SES. Runs as an AWS Lambda behind a Function URL.
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';

const ses = new SESv2Client({ region: process.env.SES_REGION || 'us-east-1' });
const FROM = process.env.FROM || 'Cynergy Website <noreply@ironhealthsolutions.com>';
const TO = (process.env.TO || '').split(',').map((s) => s.trim()).filter(Boolean);
const ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://cynergypt.com,https://www.cynergypt.com').split(',');

const MAX_FILE = 4 * 1024 * 1024; // 4 MB resume (Lambda requests are limited to 6 MB)

// What each form must contain, and how to label it in the email.
const KINDS = {
  contact: {
    subject: 'Website message',
    required: ['name', 'email', 'message'],
    labels: { name: 'Name', email: 'Email', phone: 'Phone', message: 'Message' },
  },
  careers: {
    subject: 'Job application',
    required: ['name', 'email', 'phone', 'position', 'ny_license', 'experience', 'resume'],
    labels: { name: 'Name', email: 'Email', phone: 'Phone', position: 'Position', ny_license: 'Active NY PT license', experience: 'Experience level', location: 'Preferred location', link: 'LinkedIn / portfolio', message: 'About them' },
  },
  appointment: {
    subject: 'Appointment request',
    required: ['name', 'email', 'phone', 'dob', 'location', 'interested_in', 'referral_source', 'insurance_carrier', 'member_id'],
    labels: { name: 'Name', dob: 'Date of birth', phone: 'Phone', email: 'Email', location: 'Location', interested_in: 'Interested in', referral_source: 'Referral source', referral_name: 'Name of referral source', insurance_carrier: 'Insurance carrier', member_id: 'Member ID', group_number: 'Group number' },
  },
};

const reply = (status, body) => ({ statusCode: status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const clean = (v, max = 300) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const wrap = (s) => Buffer.from(s).toString('base64').replace(/(.{76})/g, '$1\r\n');

function buildMime({ subject, text, html, replyTo, file }) {
  const id = Math.random().toString(36).slice(2);
  const mixed = `mixed_${id}`;
  const alt = `alt_${id}`;
  const lines = [
    `From: ${FROM}`,
    `To: ${TO.join(', ')}`,
    `Reply-To: ${replyTo}`,
    `Subject: =?UTF-8?B?${Buffer.from(subject).toString('base64')}?=`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${mixed}"`,
    '',
    `--${mixed}`,
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    '',
    `--${alt}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrap(text),
    `--${alt}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrap(html),
    `--${alt}--`,
  ];
  if (file) {
    lines.push(
      `--${mixed}`,
      `Content-Type: ${file.type}; name="${file.name}"`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${file.name}"`,
      '',
      file.data.replace(/(.{76})/g, '$1\r\n'),
    );
  }
  lines.push(`--${mixed}--`, '');
  return lines.join('\r\n');
}

export const handler = async (event) => {
  try {
    const origin = event.headers?.origin || '';
    if (origin && !ORIGINS.includes(origin)) return reply(403, { ok: false });

    let body;
    try {
      const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString() : event.body || '{}';
      body = JSON.parse(raw);
    } catch {
      return reply(400, { ok: false, error: 'bad_request' });
    }

    const kind = KINDS[body.kind];
    if (!kind) return reply(400, { ok: false, error: 'bad_request' });

    // Bot traps. Bots get a "success" answer so they do not try again.
    if (clean(body.company_website)) return reply(200, { ok: true });
    if (!(Number(body.elapsed_ms) >= 2500)) return reply(200, { ok: true });
    if ((clean(body.message, 5000).match(/https?:\/\//gi) || []).length > 2) return reply(200, { ok: true });

    // Collect and check the fields.
    const values = {};
    for (const key of Object.keys(kind.labels)) values[key] = clean(body[key], key === 'message' ? 5000 : 300);
    const missing = kind.required.filter((k) => k !== 'resume' && !values[k]);
    if (missing.length) return reply(422, { ok: false, error: 'missing', fields: missing });
    if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(values.email)) return reply(422, { ok: false, error: 'email' });

    let file = null;
    if (body.kind === 'careers') {
      const f = body.resume || {};
      const name = clean(f.name, 120).replace(/[^\w.\- ]/g, '_');
      const ext = (name.split('.').pop() || '').toLowerCase();
      const types = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
      const data = String(f.data || '').replace(/\s/g, '');
      if (!types[ext] || !/^[A-Za-z0-9+/=]+$/.test(data)) return reply(422, { ok: false, error: 'resume' });
      if (Buffer.byteLength(data, 'base64') > MAX_FILE) return reply(413, { ok: false, error: 'resume_size' });
      file = { name, type: types[ext], data };
    }

    const sms = body.sms_consent === 'yes' ? 'Yes' : 'No';
    const rows = Object.entries(kind.labels).filter(([k]) => values[k]).map(([k, label]) => [label, values[k]]);
    rows.push(['SMS consent', sms]);
    if (file) rows.push(['Resume', `${file.name} (attached)`]);

    const subject = `Cynergy website: ${kind.subject} from ${values.name}`.replace(/[\r\n]/g, ' ');
    const text = rows.map(([l, v]) => `${l}: ${v}`).join('\n') + `\n\nSent from the ${body.kind} form on cynergypt.com`;
    const html =
      `<div style="font-family:Arial,sans-serif;font-size:15px;color:#11211b">` +
      `<h2 style="margin:0 0 12px">${esc(kind.subject)}</h2>` +
      `<table cellpadding="6" style="border-collapse:collapse">` +
      rows.map(([l, v]) => `<tr><td style="vertical-align:top;font-weight:bold;white-space:nowrap">${esc(l)}</td><td>${esc(v).replace(/\n/g, '<br>')}</td></tr>`).join('') +
      `</table><p style="color:#666;font-size:13px">Sent from the ${esc(body.kind)} form on cynergypt.com. Reply to this email to answer ${esc(values.name)}.</p></div>`;

    await ses.send(
      new SendEmailCommand({
        FromEmailAddress: FROM,
        Destination: { ToAddresses: TO },
        Content: { Raw: { Data: Buffer.from(buildMime({ subject, text, html, replyTo: values.email, file })) } },
      }),
    );
    return reply(200, { ok: true });
  } catch (err) {
    console.error('form handler error', err);
    return reply(500, { ok: false, error: 'server' });
  }
};
