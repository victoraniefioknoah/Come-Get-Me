// Builds branded HTML and plain-text email content with safe site links.
function getEmailFooter(siteOrigin, footerNote) {
  let origin;
  try {
    const parsedOrigin = new URL(siteOrigin);
    if (parsedOrigin.protocol === 'https:' || parsedOrigin.protocol === 'http:') {
      origin = parsedOrigin.origin;
    }
  } catch {
    origin = undefined;
  }

  const links = [
    ['Help Center', '/pages/account-help.html'],
    ['Safety & Privacy', '/pages/safety-privacy.html'],
    ['Terms', '/pages/terms.html'],
    ['Contact Us', '/pages/contact.html'],
  ].map(([label, path]) => ({
    label,
    url: origin ? new URL(path, origin).href : null,
  }));
  const htmlLinks = links
    .filter((link) => link.url)
    .map((link) => `<a href="${link.url}" style="color:#7560c9;text-decoration:underline;">${link.label.replace(/&/g, '&amp;')}</a>`)
    .join('<span style="color:#b4a9a2;">&nbsp;|&nbsp;</span>');
  const textLinks = links
    .filter((link) => link.url)
    .map((link) => `${link.label}: ${link.url}`)
    .join('\n');

  return {
    html: `<tr><td class="cgm-email-pad cgm-email-footer" style="padding:24px 32px;background:#fff0eb;border-top:1px solid #f2dcd4;text-align:center;font-family:Arial,Helvetica,sans-serif;">
      <div style="font-size:14px;font-weight:700;line-height:1.4;color:#29231f;">Come &amp; Get Me</div>
      <p style="margin:6px 0 12px;color:#6d7180;font-size:12px;font-weight:400;line-height:1.6;">Thoughtful connections, at your pace.</p>
      ${htmlLinks ? `<div style="font-size:12px;line-height:1.7;">${htmlLinks}</div>` : ''}
      <p style="margin:12px 0 0;color:#847a74;font-size:11px;font-weight:400;line-height:1.5;">&copy; ${new Date().getFullYear()} Come &amp; Get Me</p>
      ${footerNote ? `<p style="margin:6px 0 0;color:#847a74;font-size:11px;font-weight:400;line-height:1.5;">${escapeHtml(footerNote)}</p>` : ''}
    </td></tr>`,
    text: [
      'Come & Get Me',
      'Thoughtful connections, at your pace.',
      textLinks,
      `© ${new Date().getFullYear()} Come & Get Me`,
      footerNote,
    ].filter(Boolean).join('\n'),
  };
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildEmailTemplate({
  title,
  bodyHtml,
  bodyText,
  preheader = '',
  footerNote = 'You are receiving this email from Come & Get Me.',
  siteOrigin = process.env.CLIENT_ORIGIN,
}) {
  if (typeof title !== 'string' || !title.trim()
    || typeof bodyHtml !== 'string' || !bodyHtml.trim()
    || typeof bodyText !== 'string' || !bodyText.trim()) {
    throw new TypeError('Email templates require a title and HTML and plain-text content.');
  }

  const footer = getEmailFooter(siteOrigin, footerNote);
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>
      body, table, td, p, h1, h2, h3, a { font-family: Arial, Helvetica, sans-serif; box-sizing: border-box; }
      img { max-width: 100%; height: auto; border: 0; display: block; }
      .cgm-email-wrap { width: 100% !important; max-width: 560px !important; }
      .cgm-email-body, .cgm-email-body p, .cgm-email-body h1, .cgm-email-body h2, .cgm-email-footer {
        overflow-wrap: anywhere;
        word-break: break-word;
      }
      @media only screen and (max-width: 600px) {
        .cgm-email-outer { padding: 12px !important; }
        .cgm-email-pad { padding-left: 20px !important; padding-right: 20px !important; }
        .cgm-email-title { font-size: 22px !important; }
        .cgm-email-btn { display: block !important; width: 100% !important; }
      }
    </style>
  </head>
  <body class="cgm-email-outer" style="margin:0;padding:24px;background:#F3F5FA;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:400;line-height:1.6;color:#29231f;-webkit-text-size-adjust:100%;">
    <span style="display:none!important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;overflow:hidden;">${escapeHtml(preheader)}</span>
    <table role="presentation" class="cgm-email-wrap" width="100%" cellspacing="0" cellpadding="0" style="width:100%;max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e5ef;border-radius:16px;border-collapse:separate;overflow:hidden;table-layout:fixed;">
      <tr><td class="cgm-email-pad" style="padding:28px 32px 16px;text-align:center;border-bottom:1px solid #f0f2f8;">
        <div style="font-size:20px;font-weight:700;line-height:1.2;letter-spacing:-0.5px;color:#29231f;">c<span style="color:#7560c9;">&amp;</span>g</div>
        <div style="margin-top:6px;font-size:12px;font-weight:600;line-height:1.4;letter-spacing:0.4px;color:#6d7180;">COME &amp; GET ME</div>
      </td></tr>
      <tr><td class="cgm-email-pad cgm-email-body" style="padding:24px 32px 28px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:400;line-height:1.6;color:#29231f;">
        <h1 class="cgm-email-title" style="margin:0 0 16px;text-align:center;font-family:Arial,Helvetica,sans-serif;font-size:24px;font-weight:700;line-height:1.3;color:#29231f;">${escapeHtml(title)}</h1>
        ${bodyHtml}
      </td></tr>
      ${footer.html}
    </table>
  </body>
</html>`;
  return {
    html,
    text: [bodyText, footer.text].filter(Boolean).join('\n\n'),
  };
}

function buildEmailButton({ label, url }) {
  return `<div style="margin:24px 0 8px;text-align:center;">
    <a class="cgm-email-btn" href="${escapeHtml(url)}" style="display:inline-block;height:44px;line-height:44px;padding:0 24px;border-radius:10px;background:#7560c9;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:600;text-decoration:none;text-align:center;">${escapeHtml(label)}</a>
  </div>`;
}

module.exports = { buildEmailButton, buildEmailTemplate };
