const escape = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const BUTTONS: [string, string][] = [
  ['/reset-password', 'Choose a new password'],
  ['/verify-email', 'Confirm my email'],
  ['/orders', 'View the order'],
  ['/bookings', 'View the booking'],
];

// A line that is only a link becomes a button. Tables and inline styles, because email apps need them.
export function emailHtml(subject: string, text: string): string {
  const body = text
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => {
      if (!/^https?:\/\/\S+$/.test(line)) {
        return `<p style="margin:0 0 16px;font-size:16px;line-height:1.6">${escape(line)}</p>`;
      }
      const label =
        BUTTONS.find(([path]) => line.includes(path))?.[1] ?? 'Open Salekfeg';
      const url = escape(line);
      return `<p style="margin:24px 0"><a href="${url}" style="background:#e87524;color:#231f1d;text-decoration:none;font-weight:bold;padding:14px 28px;border-radius:999px;display:inline-block">${label}</a></p><p style="margin:0 0 16px;font-size:12px;color:#6b625c;word-break:break-all">Button not working? Copy this link: ${url}</p>`;
    })
    .join('');
  return `<!doctype html><html><body style="margin:0;background:#fdf4e9;font-family:Arial,Helvetica,sans-serif;color:#231f1d">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #eeddc9;border-radius:16px;overflow:hidden">
<tr><td style="background:#e87524;padding:20px 28px"><span style="display:inline-block;width:36px;height:36px;line-height:36px;text-align:center;border-radius:10px;background:#ffffff;color:#c2540a;font-size:22px;font-weight:bold;vertical-align:middle">S</span><span style="font-size:20px;font-weight:bold;color:#231f1d;vertical-align:middle;padding-left:12px">Salekfeg Marketplace</span></td></tr>
<tr><td style="padding:32px 28px"><h1 style="margin:0 0 20px;font-size:22px">${escape(subject)}</h1>${body}</td></tr>
<tr><td style="padding:20px 28px;background:#fdf4e9;border-top:1px solid #eeddc9;font-size:12px;line-height:1.7;color:#6b625c"><b>SALEKFEG TECHNOLOGY LIMITED</b><br>6 Seathwaite Close, Middleton, Manchester, England, M24 5YB<br>(+44) 1619 483 390 &middot; support@salekfeg.com<br>Company number 17410016</td></tr>
</table></td></tr></table></body></html>`;
}
