// Wraps rendered page markup into one self-contained HTML file: inline CSS, no scripts, no external requests.
export function escapeText(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export function buildDocument({ title, description, bodyHtml, css }) {
  // M3-i: search and link-preview tags. Text only, escaped, one line, at most 300 characters.
  const t = escapeText(title || 'My starter page');
  const d = String(description ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const meta = (d ? `<meta name="description" content="${escapeText(d)}">\n<meta property="og:description" content="${escapeText(d)}">\n` : '') + `<meta property="og:title" content="${t}">\n<meta property="og:type" content="website">\n`;
  const safeCss = String(css).replace(/</g, '\\3C '); // CSS escape: no tag can appear inside <style>
  const body = String(bodyHtml).replace(/<script[\s\S]*?<\/script>/gi, '');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action mailto:">
${meta}<title>${t}</title>
<style>html,body{margin:0;height:100%}body{background:#070f24}${safeCss}</style>
</head>
<body>
${body}
</body>
</html>
`;
}
export function slug(s) {
  return String(s || 'page').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'page';
}
