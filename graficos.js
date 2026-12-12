/* ============================================================
   graficos.js — gráficos em SVG (string), sem bibliotecas.
   Usado pela aba Análise. Todas as funções devolvem HTML pronto.
   ============================================================ */

const Graficos = (() => {

  const r2 = n => Math.round(n * 100) / 100;
  const temValor = v => v != null && Number.isFinite(Number(v));

  // ── Datas e séries ───────────────────────────────────────────────────

  function _data(s) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function _iso(dt) {
    const p = x => String(x).padStart(2, '0');
    return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`;
  }

  // Os últimos `n` dias terminando em `hoje` (inclusive), YYYY-MM-DD
  function ultimosDias(n, hoje) {
    const fim = _data(hoje);
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      out.push(_iso(new Date(fim.getFullYear(), fim.getMonth(), fim.getDate() - i)));
    }
    return out;
  }

  // Dias entre duas datas YYYY-MM-DD (b - a)
  function diasEntre(a, b) {
    return Math.round((Date.UTC(...b.split('-').map((x, i) => i === 1 ? x - 1 : +x)) -
                       Date.UTC(...a.split('-').map((x, i) => i === 1 ? x - 1 : +x))) / 86400000);
  }

  function _ordenado(historico) {
    return (Array.isArray(historico) ? historico : [])
      .filter(h => h && typeof h.data === 'string')
      .slice()
      .sort((a, b) => `${a.data} ${a.hora || ''}`.localeCompare(`${b.data} ${b.hora || ''}`));
  }

  // Para cada dia: o último `novo` registrado até aquele dia (valor
  // carregado adiante). Dia antes do primeiro registro = null.
  function serieDiaria(historico, datas) {
    const h = _ordenado(historico);
    let i = 0, atual = null;
    return datas.map(d => {
      while (i < h.length && h[i].data <= d) { atual = Number(h[i].novo) || 0; i++; }
      return atual;
    });
  }

  // Soma índice a índice; null onde nenhuma série tem valor
  function somarSeries(series, tamanho) {
    const n = tamanho ?? (series[0]?.length || 0);
    const out = new Array(n).fill(null);
    series.forEach(s => s.forEach((v, i) => {
      if (temValor(v)) out[i] = (out[i] || 0) + Number(v);
    }));
    return out;
  }

  // ── Escala ───────────────────────────────────────────────────────────

  // Escala raiz quadrada (0–100) para valores pequenos continuarem visíveis
  function pctRaiz(v, max) {
    if (!(max > 0) || !(v > 0)) return 0;
    return Math.min(100, Math.sqrt(v / max) * 100);
  }

  // ── Sparkline ────────────────────────────────────────────────────────

  // Pontos em degrau (valor carregado adiante): muda no dia do registro
  function _pontosDegrau(valores, w, h, pad, min, max) {
    const n = Math.max(1, valores.length - 1);
    const x = i => r2(pad + (i / n) * (w - 2 * pad));
    const y = v => max === min ? r2(h / 2) : r2(h - pad - ((v - min) / (max - min)) * (h - 2 * pad));
    const pts = [];
    let ant = null;
    valores.forEach((v, i) => {
      if (!temValor(v)) { ant = null; return; }
      if (ant != null) pts.push([x(i), y(ant)]);
      pts.push([x(i), y(v)]);
      ant = v;
    });
    return { pts, x, y };
  }

  // Um ponto só (no fim) + "1 checagem": sem linha
  function _pontoUnico(h, cor) {
    return `<span class="an-spark-unico" style="height:${h}px" title="Só 1 dia de checagem"><svg class="an-spark" width="8" height="8" viewBox="0 0 8 8" aria-hidden="true" focusable="false"><circle cx="4" cy="4" r="3.2" fill="${cor}"/></svg><span class="an-spark-unico__txt">1 checagem</span></span>`;
  }

  // opts.checagens: nº de dias distintos com registro. Linha só com 2+.
  function sparkline(valores, opts = {}) {
    const { w = 100, h = 34, cor = '#9a9a9a', area = true, checagens = null } = opts;
    const validos = (valores || []).filter(temValor).map(Number);
    if (!validos.length) return '<span class="an-spark-vazio" aria-hidden="true">—</span>';
    if (validos.length < 2 || (checagens != null && checagens < 2)) return _pontoUnico(h, cor);
    const min = Math.min(...validos), max = Math.max(...validos);
    const pad = 2;
    const { pts } = _pontosDegrau(valores.map(v => temValor(v) ? Number(v) : null), w, h, pad, min, max);
    const linha = pts.map(p => p.join(',')).join(' ');
    const base = r2(h - pad);
    const areaPath = area && pts.length
      ? `<path d="M${pts[0][0]},${base} L${pts.map(p => p.join(',')).join(' L')} L${pts[pts.length - 1][0]},${base} Z" fill="${cor}" fill-opacity="0.15" stroke="none"/>`
      : '';
    return `<svg class="an-spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true" focusable="false">${areaPath}<polyline points="${linha}" fill="none" stroke="${cor}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
  }

  // ── Barra ────────────────────────────────────────────────────────────

  function barra(pct, cor, altura = 6) {
    const p = Math.max(0, Math.min(100, Number(pct) || 0));
    return `<div class="an-bar" style="height:${altura}px"><span style="width:${r2(p)}%;background:${cor}"></span></div>`;
  }

  // ── Linhas (várias séries) ───────────────────────────────────────────

  function _escAttr(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _fmtDia(d) {
    const p = d.split('-');
    return p.length === 3 ? `${p[2]}/${p[1]}` : d;
  }

  // series: [{ nome, cor, valores }], datas: [YYYY-MM-DD]
  function linhas(series, datas, opts = {}) {
    const { altura = 180, vazio = 'Sem histórico nos últimos 14 dias.' } = opts;
    const comDado = (series || []).filter(s => (s.valores || []).some(temValor));
    if (!comDado.length) return `<div class="an-linhas-vazio">${_escAttr(vazio)}</div>`;

    const W = 600, H = altura, pad = 6;
    const todos = comDado.flatMap(s => s.valores.filter(temValor).map(Number));
    const max = Math.max(1, ...todos);
    const min = 0;
    const grade = [0.25, 0.5, 0.75].map(f => {
      const y = r2(pad + f * (H - 2 * pad));
      return `<line x1="0" x2="${W}" y1="${y}" y2="${y}" stroke="#2c2c31" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>`;
    }).join('');
    const polis = comDado.map(s => {
      const { pts } = _pontosDegrau(s.valores.map(v => temValor(v) ? Number(v) : null), W, H, pad, min, max);
      if (pts.length === 1) pts.push([pts[0][0] + 0.01, pts[0][1]]);
      return `<polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="${_escAttr(s.cor)}" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"><title>${_escAttr(s.nome)}</title></polyline>`;
    }).join('');

    const legenda = comDado.map(s =>
      `<span class="an-legenda__item"><span class="an-legenda__cor" style="background:${_escAttr(s.cor)}"></span>${_escAttr(s.nome)}</span>`).join('');
    const n = datas.length;
    const idxDatas = n <= 4 ? datas.map((_, i) => i) : [0, Math.round((n - 1) / 3), Math.round(2 * (n - 1) / 3), n - 1];
    const eixo = idxDatas.map(i => `<span>${_escAttr(_fmtDia(datas[i]))}</span>`).join('');

    return `<div class="an-linhas">
      <div class="an-legenda">${legenda}</div>
      <div class="an-linhas__area">
        <span class="an-linhas__max">${_escAttr(max.toLocaleString('pt-BR'))}</span>
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" width="100%" height="${H}" aria-hidden="true" focusable="false">${grade}${polis}</svg>
      </div>
      <div class="an-linhas__eixo">${eixo}</div>
    </div>`;
  }

  // Menos de 2 dias de histórico: um ponto por série no último dia, com o
  // valor ao lado, e um aviso. series/datas como em linhas().
  function pontosUltimoDia(series, datas, opts = {}) {
    const { altura = 180, aviso = '', vazio = 'Sem histórico nos últimos 14 dias.' } = opts;
    const comDado = (series || [])
      .map(s => {
        const vs = (s.valores || []).filter(temValor).map(Number);
        return vs.length ? { ...s, valor: vs[vs.length - 1] } : null;
      })
      .filter(Boolean);
    if (!comDado.length) return `<div class="an-linhas-vazio">${_escAttr(vazio)}</div>`;

    const max = Math.max(1, ...comDado.map(s => s.valor));
    const pad = 14, util = altura - 2 * pad, gap = 16;
    // posição vertical (px do topo); afasta rótulos que se sobrepõem
    const ord = comDado.map(s => ({ ...s, y: pad + (1 - s.valor / max) * util })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < ord.length; i++) if (ord[i].y - ord[i - 1].y < gap) ord[i].y = ord[i - 1].y + gap;
    const excesso = ord.length ? ord[ord.length - 1].y - (altura - pad) : 0;
    if (excesso > 0) ord.forEach(p => { p.y = Math.max(pad / 2, p.y - excesso); });
    const altTotal = Math.max(altura, ord.length ? ord[ord.length - 1].y + pad : altura);

    const pontos = ord.map(p => `<span class="an-ponto" style="top:${r2(p.y)}px" title="${_escAttr(p.nome)}: ${_escAttr(p.valor.toLocaleString('pt-BR'))}">
        <span class="an-ponto__val">${_escAttr(p.valor.toLocaleString('pt-BR'))}</span><span class="an-ponto__dot" style="background:${_escAttr(p.cor)}"></span>
      </span>`).join('');
    const legenda = comDado.map(s =>
      `<span class="an-legenda__item"><span class="an-legenda__cor" style="background:${_escAttr(s.cor)}"></span>${_escAttr(s.nome)}</span>`).join('');
    const ult = datas.length ? datas[datas.length - 1] : '';

    return `<div class="an-linhas">
      <div class="an-legenda">${legenda}</div>
      <div class="an-linhas__area an-pontos-dia" style="height:${r2(altTotal)}px">
        ${aviso ? `<span class="an-pontos-dia__aviso">${_escAttr(aviso)}</span>` : ''}
        ${pontos}
      </div>
      <div class="an-linhas__eixo"><span></span><span>${_escAttr(ult ? _fmtDia(ult) : '')}</span></div>
    </div>`;
  }

  return { ultimosDias, diasEntre, serieDiaria, somarSeries, pctRaiz, sparkline, barra, linhas, pontosUltimoDia };
})();

if (typeof window !== 'undefined') window.Graficos = Graficos;
