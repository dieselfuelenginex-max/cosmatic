/**
 * Branded transactional email templates (HTML + plain text).
 *
 * Design: clean white transactional layout (Bitget-style) with
 * the hosted GLOVERA logo, dark-green CTA, and light-gray info box.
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
        `<p style="margin:0 0 16px;font-size:15px;line-height:1.7;color:#374151;">${escapeHtml(line)}</p>`,
    )
    .join('');
  const html = `<!doctype html>
<html lang="my">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(headingMy)}</title>
<style>
  :root { color-scheme: light; supported-color-schemes: light; }
  body { margin:0 !important; padding:0 !important; background:#FFFFFF !important; }
  @media only screen and (max-width:620px) {
    .email-shell { padding:0 !important; }
    .email-content { padding:28px 22px 32px !important; }
    .email-heading { font-size:23px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:#FFFFFF;font-family:${FONT};color:#111827;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;background:#FFFFFF;">
<tr><td align="center" class="email-shell" style="padding:24px 16px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#FFFFFF;border:1px solid #E5E7EB;border-radius:16px;overflow:hidden;">
<tr><td style="height:4px;line-height:4px;font-size:4px;background:#1F382E;">&nbsp;</td></tr>
<tr><td class="email-content" style="padding:34px 40px 38px;background:#FFFFFF;">
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 34px;">
<tr>
<td style="padding-right:12px;vertical-align:middle;"><img src="https://api.glovera.app/glovera-logo.png" alt="GLOVERA logo" width="42" height="42" style="display:block;width:42px;height:42px;border:0;border-radius:10px;"></td>
<td style="vertical-align:middle;"><div style="font-size:20px;line-height:1.2;font-weight:700;letter-spacing:1.6px;color:#111827;">GLOVERA</div><div style="margin-top:3px;font-size:10px;line-height:1.4;letter-spacing:2px;color:#6B7280;">SHOP MANAGEMENT</div></td>
</tr>
</table>
<h1 class="email-heading" style="margin:0 0 8px;font-size:25px;line-height:1.45;font-weight:700;color:#111827;">${escapeHtml(headingMy)}</h1>
<p style="margin:0 0 28px;font-size:13px;line-height:1.6;color:#6B7280;">${escapeHtml(headingEn)}</p>
${bodyHtml}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:28px 0 24px;">
<tr><td align="center">
<table role="presentation" cellpadding="0" cellspacing="0">
<tr><td align="center" style="border-radius:10px;background:#1F382E;">
<a href="${url}" style="display:inline-block;padding:13px 30px;font-size:15px;line-height:1.5;font-weight:600;color:#FFFFFF;text-decoration:none;">${escapeHtml(buttonLabelMy)} · ${escapeHtml(buttonLabelEn)}</a>
</td></tr>
</table>
</td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;background:#F3F4F6;border-radius:12px;">
<tr><td style="padding:16px 18px;">
<p style="margin:0 0 6px;font-size:14px;line-height:1.7;color:#374151;">${escapeHtml(expiryMy)}</p>
<p style="margin:0;font-size:14px;line-height:1.7;color:#4B5563;">${escapeHtml(ignoreMy)}</p>
</td></tr>
</table>
<p style="margin:0 0 18px;font-size:13px;line-height:1.7;color:#6B7280;">${escapeHtml(bodyEn)}</p>
<p style="margin:0;font-size:12px;line-height:1.7;color:#6B7280;word-break:break-all;">ခလုတ် မနှိပ်ရရင် ဒီလင့်ခ်ကို browser မှာ ကူးထည့်ပါ:<br><a href="${url}" style="color:#1F382E;text-decoration:underline;">${url}</a></p>
</td></tr>
<tr><td style="padding:20px 40px 26px;border-top:1px solid #E5E7EB;background:#FFFFFF;">
<p style="margin:0;font-size:12px;line-height:1.7;color:#6B7280;">GLOVERA — ဆိုင်စီမံခန့်ခွဲမှု စနစ်<br><a href="https://glovera.app" style="color:#374151;text-decoration:none;">glovera.app</a> · ဒီ email ကို ပြန်မဖြေပါနဲ့ (no-reply)</p>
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
      expiryMy: 'ဒီလင့်ခ်က ၁ နာရီအတွင်းပဲ အသုံးပြုလို့ရပါတယ်။',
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
      expiryMy: 'ဒီလင့်ခ်က ၂၄ နာရီအတွင်းပဲ အသုံးပြုလို့ရပါတယ်။',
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
      expiryMy: 'ဒီဖိတ်ခေါ်စာက ၇ ရက်အတွင်းပဲ အသုံးပြုလို့ရပါတယ်။',
      ignoreMy:
        'သင့်ကို မဖိတ်ခေါ်ထားဘူးဆိုရင် ဒီ email ကို လျစ်လျူရှုလိုက်ပါ။',
    }),
  };
}
