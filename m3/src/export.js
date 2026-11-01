// Export: static HTML (rendered with Puck's <Render>) and project JSON. Saving uses the claude.ai
// preview's download capability when present, otherwise a normal browser download.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Render } from '@puckeditor/core';
import { config } from './blocks.jsx';
import { buildDocument, slug } from './html-doc.js';
import { wrapProject } from './schema.js';
import css from './theme.css?raw';

export function exportHtml(data) {
  const bodyHtml = renderToStaticMarkup(createElement(Render, { config, data }));
  return buildDocument({ title: data?.root?.props?.title, description: data?.root?.props?.description, bodyHtml, css });
}
export function exportJson(data) {
  return JSON.stringify(wrapProject(data), null, 2);
}
export function fileName(data, ext) {
  return `${slug(data?.root?.props?.title)}.${ext}`;
}

let dl = null;
export function initDownloads() {
  try {
    if (window.claude && typeof window.claude.use === 'function') {
      dl = window.claude.use('downloads').catch(() => null);
    }
  } catch { dl = null; }
}
export async function saveFile(filename, text, mime) {
  const viaHost = dl ? await dl : null;
  if (viaHost) {
    try { await viaHost.save({ filename, data: text }); return 'saved'; }
    catch (e) { return e && e.code === 'declined' ? 'declined' : 'failed'; }
  }
  try {
    const url = URL.createObjectURL(new Blob([text], { type: mime }));
    const a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return 'saved';
  } catch { return 'failed'; }
}
