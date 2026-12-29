/**
 * The frame of every Fitwell email: a sheet of paper on the wall, with the name on a strip. Colours and plain boxes only, in a table with inline styles, because
 * email apps drop the rest. No pictures: many apps block them, and a sign-in email must look right without.
 */
export const MAIL = { text: '#1f1d1a', muted: '#5d574f', line: '#ddd3c0', button: '#b04f2f', onButton: '#fffdf8' } as const;

export const mailHtml = (body: string) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#ebe5d8">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ebe5d8"><tr><td align="center" style="padding:28px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fffdf8;border-radius:12px"><tr><td style="padding:24px;text-align:left;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;font-size:16px;line-height:1.5;color:${MAIL.text}">
<p style="margin:0 0 18px"><span style="display:inline-block;background:${MAIL.button};color:${MAIL.onButton};font-size:18px;font-weight:800;padding:3px 12px 4px;border-radius:4px">Fitwell</span></p>
${body}
</td></tr></table>
</td></tr></table>
</body></html>`;

/** The lines of a digest, an empty one being a gap, and what goes under the rule. */
export const mailLines = (lines: string[], escape: (s: string) => string) => lines.map((l) => (l === '' ? '' : `<p style="margin:8px 0">${escape(l)}</p>`)).join('\n');
export const mailFooter = (lines: string[], escape: (s: string) => string) =>
  `<hr style="border:none;border-top:1px solid ${MAIL.line};margin:24px 0 12px">\n${lines.map((l) => `<p style="margin:4px 0;font-size:13px;color:${MAIL.muted}">${escape(l)}</p>`).join('\n')}`;
