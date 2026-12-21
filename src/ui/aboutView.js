// Fills the Versions and Credits panes (index.html #mp-versions, #mp-credits) from src/ui/changelog.js.
import { CHANGELOG, CREDITS, formatDate } from './changelog.js';

const REPO = 'https://github.com/Greiye/IronSparrow-DroneGame/pull/';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function versionsHTML(current, log = CHANGELOG) {
  return log.map((v, i) => `
    <details class="cl-ver"${i === 0 ? ' open' : ''}>
      <summary><span class="cl-v">v${esc(v.version)}</span><span class="cl-title">${esc(v.title)}</span>${v.version === current ? '<span class="cl-now">current</span>' : ''}<time datetime="${esc(v.date)}">${esc(formatDate(v.date))}</time></summary>
      <ul>${v.items.map((it) => `<li>${esc(it.text)}${it.pr ? ` <a class="cl-pr" href="${REPO}${it.pr}" target="_blank" rel="noopener">#${it.pr}</a>` : ''}</li>`).join('')}</ul>
    </details>`).join('');
}

export function creditsHTML(credits = CREDITS) {
  return credits.map((c) => `
    <div class="cr-block"><small>${esc(c.role)}</small>${c.names.map((n) => `<p>${esc(n)}</p>`).join('')}</div>`).join('');
}

export function mountAbout(doc = document, current = '') {
  const v = doc.getElementById('cl-list'); if (v) v.innerHTML = versionsHTML(current);
  const c = doc.getElementById('cr-list'); if (c) c.innerHTML = creditsHTML();
}
