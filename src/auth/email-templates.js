/**
 * Branded transactional email templates (HTML + plain text).
 *
 * Design: GLOVERA Figma identity — dark green #1F382E header,
 * warm off-white #F6F5F2 page, white card, lime #C7E08C accent.
 * Table layout + inline styles only (email-client safe, no external
 * assets/fonts). Burmese primary copy with a small English line.
 * Every interpolated value is HTML-escaped; action URLs are built
 * by email-service from APP_PUBLIC_URL + a base64url token.
 */

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const FONT =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Noto Sans Myanmar',sans-serif";

/**
 * Render one branded email.
 * @returns {{ html: string, text: string }}
 */
export function renderBrandedEmail({
  preheader,
  headingMy,
  headingEn,
  bodyMy = [],
  bodyEn,
  buttonLabelMy,
  buttonLabelEn,
  actionUrl,
  expiryMy,
  ignoreMy,
}) {
  const url = escapeHtml(actionUrl);
  const bodyHtml = bodyMy
    .map(
      (line) =>
        `<p style="margin:0 0 14px;font-size:15px;line-height:1.75;color:#1C2B23;">${escapeHtml(line)}</p>`,
    )
    .join('');
  const html = `<!doctype html>
<html lang="my">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(headingMy)}</title></head>
<body style="margin:0;padding:0;background:#F6F5F2;font-family:${FONT};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F6F5F2;padding:32px 16px;">
<tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;background:#FFFFFF;border:1px solid #E7E5DC;border-radius:16px;overflow:hidden;">
<tr><td style="background:#1F382E;padding:28px 32px;">
<img src="https://api.glovera.app/glovera-logo.png" alt="GLOVERA" width="48" height="48" style="display:block;border-radius:11px;margin-bottom:12px;"><div style="font-size:24px;font-weight:700;letter-spacing:2px;color:#C7E08C;">GLOVERA</div>
<div style="margin-top:4px;font-size:10px;letter-spacing:3px;color:#B9C4B4;">SHOP MANAGEMENT</div>
</td></tr>
<tr><td style="padding:32px;">
<h1 style="margin:0 0 6px;font-size:21px;line-height:1.5;color:#1F382E;">${escapeHtml(headingMy)}</h1>
<p style="margin:0 0 20px;font-size:13px;color:#7A857C;">${escapeHtml(headingEn)}</p>
${bodyHtml}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0;">
<tr><td style="border-radius:10px;background:#1F382E;">
<a href="${url}" style="display:inline-block;padding:14px 28px;font-size:15px;font-weight:600;color:#FFFFFF;text-decoration:none;">${escapeHtml(buttonLabelMy)} · ${escapeHtml(buttonLabelEn)}</a>
</td></tr></table>
<p style="margin:0 0 8px;font-size:13px;line-height:1.7;color:#5F6B62;">${escapeHtml(expiryMy)}</p>
<p style="margin:0 0 20px;font-size:13px;line-height:1.7;color:#5F6B62;">${escapeHtml(ignoreMy)}</p>
<p style="margin:0;font-size:12px;line-height:1.7;color:#7A857C;">${escapeHtml(bodyEn)}</p>
<p style="margin:16px 0 0;font-size:12px;line-height:1.7;color:#7A857C;word-break:break-all;">ခလုတ် မနှိပ်ရရင် ဒီလင့်ခ်ကို browser မှာ ကူးထည့်ပါ:<br><a href="${url}" style="color:#2E5A44;">${url}</a></p>
</td></tr>
<tr><td style="padding:20px 32px;border-top:1px solid #E7E5DC;background:#FFFFFB;">
<p style="margin:0;font-size:12px;line-height:1.7;color:#7A857C;">GLOVERA — ဆိုင်စီမံခန့်ခွဲမှု စနစ်<br><a href="https://glovera.app" style="color:#2E5A44;text-decoration:none;">glovera.app</a> · ဒီ email ကို ပြန်မဖြေပါနဲ့ (no-reply)</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const text = [
    'GLOVERA — ဆိုင်စီမံခန့်ခွဲမှု စနစ်',
    '',
    headingMy,
    headingEn,
    '',
    ...bodyMy,
    '',
    `${buttonLabelMy}: ${actionUrl}`,
    '',
    expiryMy,
    ignoreMy,
    '',
    bodyEn,
    '',
    '— GLOVERA · glovera.app (no-reply)',
  ].join('\n');

  return { html, text };
}

export function passwordResetEmail({ actionUrl }) {
  return {
    subject: 'GLOVERA password ပြန်သတ်မှတ်ရန်',
    ...renderBrandedEmail({
      preheader: 'Password ပြန်သတ်မှတ်ရန် လင့်ခ် — ၁ နာရီအတွင်း သုံးပါ',
      headingMy: 'Password ပြန်သတ်မှတ်ရန်',
      headingEn: 'Reset your GLOVERA password',
      bodyMy: [
        'မင်္ဂလာပါ၊',
        'သင့် GLOVERA အကောင့်အတွက် password ပြန်သတ်မှတ်ရန် တောင်းဆိုမှု ရရှိပါတယ်။ အောက်က ခလုတ်ကို နှိပ်ပြီး password အသစ် သတ်မှတ်နိုင်ပါတယ်။',
      ],
      bodyEn:
        'We received a request to reset the password for your GLOVERA account.',
      buttonLabelMy: 'Password ပြန်သတ်မှတ်မယ်',
      buttonLabelEn: 'Reset password',
      actionUrl,
      expiryMy: '⏱ ဒီလင့်ခ်က ၁ နာရီအတွင်းပဲ အသုံးပြုလို့ရပါတယ်။',
      ignoreMy:
        'သင် မတောင်းဆိုခဲ့ရင် ဒီ email ကို လျစ်လျူရှုလိုက်ပါ — သင့် password မပြောင်းလဲပါဘူး။',
    }),
  };
}

export function verificationEmail({ actionUrl }) {
  return {
    subject: 'GLOVERA email အတည်ပြုရန်',
    ...renderBrandedEmail({
      preheader: 'Email အတည်ပြုရန် လင့်ခ် — ၂၄ နာရီအတွင်း သုံးပါ',
      headingMy: 'Email အတည်ပြုရန်',
      headingEn: 'Verify your GLOVERA email',
      bodyMy: [
        'မင်္ဂလာပါ၊ GLOVERA မှ ကြိုဆိုပါတယ်။',
        'သင့်အကောင့်ကို အပြည့်အဝ သုံးနိုင်ဖို့ ဒီ email လိပ်စာ မှန်ကန်ကြောင်း အတည်ပြုပေးပါ။',
      ],
      bodyEn:
        'Welcome to GLOVERA. Please confirm this email address to fully activate your account.',
      buttonLabelMy: 'Email အတည်ပြုမယ်',
      buttonLabelEn: 'Verify email',
      actionUrl,
      expiryMy: '⏱ ဒီလင့်ခ်က ၂၄ နာရီအတွင်းပဲ အသုံးပြုလို့ရပါတယ်။',
      ignoreMy:
        'သင် အကောင့် မဖွင့်ခဲ့ရင် ဒီ email ကို လျစ်လျူရှုလိုက်ပါ။',
    }),
  };
}

export function inviteEmail({ actionUrl, shopName, role }) {
  const shop = shopName ? `“${shopName}”` : 'GLOVERA';
  const roleMy = role === 'OWNER' ? 'ဆိုင်ရှင် (Owner)' : 'မန်နေဂျာ (Manager)';
  return {
    subject: 'GLOVERA ဆိုင်အဖွဲ့ဝင် ဖိတ်ခေါ်စာ',
    ...renderBrandedEmail({
      preheader: `${shop} ဆိုင်အဖွဲ့ဝင်အဖြစ် ဖိတ်ခေါ်ထားပါတယ်`,
      headingMy: 'ဆိုင်အဖွဲ့ဝင် ဖိတ်ခေါ်စာ',
      headingEn: 'You are invited to join a GLOVERA shop',
      bodyMy: [
        'မင်္ဂလာပါ၊',
        `သင့်ကို ${shop} ဆိုင်မှာ ${roleMy} အဖြစ် ဝင်ရောက်ရန် ဖိတ်ခေါ်ထားပါတယ်။ လက်ခံရန် အောက်က ခလုတ်ကို နှိပ်ပါ။ အကောင့် မရှိသေးရင် အရင် အကောင့်ဖွင့်ပြီး ဒီ email နဲ့ပဲ ဝင်ပေးပါ။`,
      ],
      bodyEn: `You have been invited to join ${shop} on GLOVERA as ${role === 'OWNER' ? 'Owner' : 'Manager'}.`,
      buttonLabelMy: 'ဖိတ်ခေါ်မှု လက်ခံမယ်',
      buttonLabelEn: 'Accept invite',
      actionUrl,
      expiryMy: '⏱ ဒီဖိတ်ခေါ်စာက ၇ ရက်အတွင်းပဲ အသုံးပြုလို့ရပါတယ်။',
      ignoreMy:
        'သင့်ကို မဖိတ်ခေါ်ထားဘူးဆိုရင် ဒီ email ကို လျစ်လျူရှုလိုက်ပါ။',
    }),
  };
}
