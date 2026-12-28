/* ---- Risk ---- */
const audits = (own = inReach) => {
  const m = new Map();
  for (const n of G.main)
    if (!n.off && own(n))
      for (const x of n.risks) {
        const k = x.level + x.text;
        (m.get(k) || m.set(k, { ...x, l: [] }).get(k)).l.push(n);
      }
  const o = { high: 0, medium: 1, low: 2 };
  return [...m.values()].sort((a, b) => o[a.level] - o[b.level]);
};
const riskTab = () => {
  const R = audits(),
    T = {
      high: ['High risk', 'Read these before you keep using them.'],
      medium: ['Medium risk', 'May be legitimate. Confirm that you know why it is there.'],
      low: ['Low risk', 'Good to know.'],
    };
  return `<div class="det">${
    R.length
      ? Object.keys(T)
          .map(k => {
            const l = R.filter(x => x.level === k);
            return l.length
              ? `<h2 class="sec">${T[k][0]} (${l.length})</h2><p class="meta">${T[k][1]}</p><ul class="du">${l.map(x => `<li><p>${esc(x.text)}</p>${chips(x.l)}${x.path ? `<div class="da"><button data-file="${esc(x.path)}" data-of="${esc(x.l[0].id)}">Read the file</button></div>` : ''}${todo(having(`risk:${x.level}:${x.text}`))}</li>`).join('')}</ul>`
              : '';
          })
          .join('')
      : '<p><b>No sign of risk found.</b></p>'
  }
 <p class="meta">The audit looks for known patterns in hooks, scripts, permissions, MCPs and skills. It is a heuristic: a sign doesn't prove a problem, and no signs don't guarantee safety. Risks don't count towards the score.</p></div>`;
};
