/* ---- Risco ---- */
const audits = () => {
  const m = new Map();
  for (const n of G.main)
    if (!n.off)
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
      high: ['Risco alto', 'Leia antes de continuar usando.'],
      medium: ['Risco médio', 'Pode ser legítimo. Confirme se você sabe por que está aí.'],
      low: ['Risco baixo', 'Bom saber.'],
    };
  return `<div class="det">${
    R.length
      ? Object.keys(T)
          .map(k => {
            const l = R.filter(x => x.level === k);
            return l.length
              ? `<h2 class="sec">${T[k][0]} (${l.length})</h2><p class="meta">${T[k][1]}</p><ul class="du">${l.map(x => `<li><p>${esc(x.text)}</p>${chips(x.l)}${x.path ? `<div class="da"><button data-file="${esc(x.path)}" data-of="${esc(x.l[0].id)}">Ler o arquivo</button></div>` : ''}${todo(having(`risk:${x.level}:${x.text}`))}</li>`).join('')}</ul>`
              : '';
          })
          .join('')
      : '<p><b>Nenhum sinal de risco encontrado.</b></p>'
  }
 <p class="meta">A auditoria procura padrões conhecidos em hooks, scripts, permissões, MCPs e skills. É uma heurística: um sinal não prova problema, e a falta de sinal não garante segurança. Os riscos não entram na nota.</p></div>`;
};
