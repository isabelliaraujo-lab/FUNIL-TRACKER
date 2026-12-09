/* ============================================================
   analise.js — aba de análise e cruzamento de dados
   ============================================================ */

const Analise = (() => {

  let _getFunnels     = () => [];
  let _domAnuncioSort = 'funis';

  // Ofertas: agrupadas uma vez por refresh(); cards abertos sobrevivem a re-render
  let _grupoOfertas    = null;
  const _ofertasAbertas = new Set();
  let _pgOfertas  = 1;
  let _perOfertas = 10;
  let _pgContas   = 1;

  let _pgDomAnuncio = 1;
  let _pgDomFinal   = 1;
  let _pgProduto    = 1;
  let _pgVsl        = 1;
  const _ANALISE_PER = 10;

  const esc      = Storage.escHtml;
  const fmtViews = v => Parser.formatViews(v);

  // ── Ads na biblioteca (Supabase + localStorage fallback) ─────────────

  let _dominiosBibliotecaCache = null;
  let _contasBibliotecaCache   = null;
  let _showToast = () => {};

  async function _ensureDominiosCache() {
    const [doms, contas] = await Promise.all([
      _dominiosBibliotecaCache ? _dominiosBibliotecaCache : SupabaseStorage.loadDominiosBiblioteca(),
      _contasBibliotecaCache   ? _contasBibliotecaCache   : SupabaseStorage.loadContasBiblioteca(),
    ]);
    _dominiosBibliotecaCache = doms || {};
    _contasBibliotecaCache   = contas || {};
    return _dominiosBibliotecaCache;
  }

  function getAdsLibraryCounts() {
    if (_dominiosBibliotecaCache) {
      const map = {};
      Object.entries(_dominiosBibliotecaCache).forEach(([dom, v]) => {
        if (v.adsAtivos > 0) map[dom] = v.adsAtivos;
      });
      return map;
    }
    try { return JSON.parse(localStorage.getItem('funil-tracker-ads-library-counts') || '{}'); }
    catch { return {}; }
  }

  // ── Gravação na Biblioteca (domínio ou conta) ─────────────────────────
  // Valida, atualiza o cache local na hora (mesma regra de histórico do
  // Supabase, em Biblioteca.aplicar) e grava em segundo plano.

  const CAMPO_POR_CLASSE = {
    'dom-lib-input': 'adsAtivos', 'dom-lib-data': 'adMaisAntigo', 'dom-lib-midia': 'midia',
    'conta-lib-input': 'adsAtivos', 'conta-lib-data': 'adMaisAntigo', 'conta-lib-midia': 'midia',
  };

  function _valorAtual(reg, campo) {
    if (!reg) return campo === 'adsAtivos' ? '' : null;
    return reg[campo] ?? null;
  }

  function _mesmoValor(reg, campo, valor) {
    const atual = _valorAtual(reg, campo);
    if (campo === 'adsAtivos') {
      if (valor === '' || valor == null) return atual === '' || atual === 0;
      return Number(valor) === Number(atual);
    }
    return (valor || null) === (atual || null);
  }

  function salvarBiblioteca(tipo, chave, campo, valor, nome) {
    const ehConta = tipo === 'conta';
    const cache = ehConta
      ? (_contasBibliotecaCache || (_contasBibliotecaCache = {}))
      : (_dominiosBibliotecaCache || (_dominiosBibliotecaCache = {}));
    const reg = cache[chave];
    if (_mesmoValor(reg, campo, valor)) return;

    const entrada = { [campo]: campo === 'adsAtivos' ? (valor === '' ? 0 : valor) : (valor || null) };
    if (ehConta && nome && !reg?.nome) entrada.nome = nome;
    const v = Biblioteca.validar(entrada);
    if (!v.ok) {
      _showToast(v.erro, 4000);
      atualizarBlocosBiblioteca();   // volta o campo ao valor salvo
      return;
    }

    cache[chave] = { ...(ehConta ? { nome: reg?.nome ?? null } : {}), ...Biblioteca.aplicar(reg || {}, v.campos) };

    const gravar = ehConta
      ? SupabaseStorage.salvarContaBiblioteca(chave, v.campos)
      : SupabaseStorage.salvarAdsAtivos(chave, v.campos);
    gravar.then(r => { if (r && !r.ok) _showToast('Não foi possível salvar na Biblioteca: ' + r.erro, 5000); })
          .catch(e => { console.error(e); _showToast('Erro ao salvar na Biblioteca.', 4000); });

    atualizarBlocosBiblioteca();
  }

  // Re-renderiza o que mostra dados da Biblioteca (sem reagrupar ofertas)
  function atualizarBlocosBiblioteca() {
    setTimeout(() => {
      const ativo = document.activeElement;
      const classe = ativo && Object.keys(CAMPO_POR_CLASSE).find(c => ativo.classList?.contains(c));
      const alvo = classe ? { classe, dom: ativo.dataset.dom, page: ativo.dataset.pageId } : null;

      refreshDomAnuncioList(GlobalFilters.filter(_getFunnels()));
      refreshContasList();
      renderOfertasLista();

      if (alvo) {
        const sel = '.' + alvo.classe + (alvo.dom != null ? `[data-dom="${CSS.escape(alvo.dom)}"]` : `[data-page-id="${CSS.escape(alvo.page || '')}"]`);
        document.querySelector(sel)?.focus();
      }
    }, 0);
  }

  // ── Helpers de domínio ────────────────────────────────────────────────

  // Domínios finais normalizados, sem checkout (Ofertas.dominiosFinais)
  function finalDomains(f) {
    return Ofertas.dominiosFinais(f);
  }

  // ── Helpers de performance ────────────────────────────────────────────

  const SIMBOLOS = { BRL: 'R$', USD: '$', INR: '₹' };

  function fmtMoeda(simbolo, val) {
    return `${simbolo} ${val.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
  }

  function calcularTotaisPorMoeda(funis) {
    const totais = {};
    funis.forEach(f => {
      if (f.gasto == null && f.conversao == null) return;
      const m = f.moeda || 'BRL';
      if (!totais[m]) totais[m] = { gasto: 0, conversao: 0, simbolo: SIMBOLOS[m] || 'R$' };
      totais[m].gasto     += parseFloat(f.gasto)     || 0;
      totais[m].conversao += parseFloat(f.conversao) || 0;
    });
    return totais;
  }

  function renderCardsTotais(funis) {
    const totais = calcularTotaisPorMoeda(funis);
    if (!Object.keys(totais).length) return '';
    return Object.entries(totais).map(([moeda, t]) => {
      const s   = t.simbolo;
      const fmt = v => v > 0
        ? `${s} ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
        : '—';
      return `
        <div class="analysis-metric" style="border-top:2px solid #ff4d4d">
          <div class="analysis-metric__val" style="color:#ff4d4d">${fmt(t.gasto)}</div>
          <div class="analysis-metric__lbl">gasto total ${esc(moeda)}</div>
        </div>
        <div class="analysis-metric" style="border-top:2px solid #00c47a">
          <div class="analysis-metric__val" style="color:#00c47a">${fmt(t.conversao)}</div>
          <div class="analysis-metric__lbl">conversão total ${esc(moeda)}</div>
        </div>
        ${roasCardHtml(t, moeda)}`;
    }).join('');
  }

  // ROAS consolidado da moeda: soma conversão ÷ soma gasto (nunca média de ROAS)
  function roasCardHtml(t, moeda) {
    const roas = Storage.calcRoas(t.gasto, t.conversao);
    const cor  = Storage.corRoas(roas);
    return `
        <div class="analysis-metric" style="border-top:2px solid ${cor}">
          <div class="analysis-metric__val" style="color:${cor}">${Storage.fmtRoas(roas)}</div>
          <div class="analysis-metric__lbl">ROAS ${esc(moeda)}</div>
        </div>`;
  }

  function renderTotaisPerf(funis) {
    const totais = calcularTotaisPorMoeda(funis);
    if (!Object.keys(totais).length) return '';
    return Object.entries(totais).map(([, t]) => {
      const parts = [];
      if (t.gasto     > 0) parts.push(`<span class="af-perf-gasto">${esc(fmtMoeda(t.simbolo, t.gasto))} gasto</span>`);
      if (t.conversao > 0) parts.push(`<span class="af-perf-conv">${esc(fmtMoeda(t.simbolo, t.conversao))} conv.</span>`);
      return parts.join('');
    }).join('');
  }

  function renderPerfIndividual(f) {
    if (f.gasto == null && f.conversao == null) return '';
    const s   = SIMBOLOS[f.moeda || 'BRL'] || 'R$';
    const fmt = v => fmtMoeda(s, parseFloat(v));
    let txt;
    if (f.gasto != null && f.conversao != null) txt = `${fmt(f.gasto)} / ${fmt(f.conversao)} · ${Storage.fmtRoas(Storage.calcRoas(f.gasto, f.conversao))}`;
    else if (f.gasto != null)                   txt = `${fmt(f.gasto)} gasto`;
    else                                         txt = `${fmt(f.conversao)} conv.`;
    return `<span class="af-perf-individual">${esc(txt)}</span>`;
  }

  function fmtData(d) {
    if (!d) return '—';
    const p = d.split('-');
    return p.length === 3 ? `${p[2]}/${p[1]}` : d;
  }

  // ── Linha de funil no corpo expandido ────────────────────────────────

  function funilRowHtml(f) {
    const meta = [
      fmtData(f.data),
      f.nicho   || '',
      f.produto || '',
      f.views   ? Parser.formatViews(f.views) : '',
      f.famoso  === 'sim' ? 'Famoso' : (f.famoso === 'nao' ? 'Não famoso' : ''),
    ].filter(Boolean).map(esc).join(' · ');

    const perf = renderPerfIndividual(f);
    const url  = (f.urlAnuncioFull || f.urlAnuncio)
      ? `<a class="af-funil-link" href="${esc(f.urlAnuncioFull || f.urlAnuncio)}" target="_blank" rel="noopener">Ver anúncio</a>`
      : '';

    return `<div class="af-funil-row" data-funnel-id="${esc(f.id)}">
      <span class="af-funil-meta">${meta}</span>
      ${perf}${url}
      <button class="btn btn-sm btn-secondary" onclick="abrirDetalhe('${esc(f.id)}')" title="Ver detalhes">👁</button>
    </div>`;
  }

  // ── Modal de detalhe (v1) ─────────────────────────────────────────────

  function abrirModalFunil(id) {
    const f = _getFunnels().find(x => x.id === id);
    if (!f) return;

    const s   = SIMBOLOS[f.moeda || 'BRL'] || 'R$';
    const fmt = v => v != null
      ? `${s} ${parseFloat(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
      : '—';
    const roas        = Storage.calcRoas(f.gasto, f.conversao);
    const janelasHtml = janelasCurtasHtml(f);

    const urlA  = f.urlAnuncioFull || f.urlAnuncio || '';
    const urlDA = f.domAnuncioFull || '';
    const urlF  = (f.domFinalFull || '').split('\n')[0] || '';
    const urlsCheckout = String(f.checkout || '').split('\n').map(l => l.trim()).filter(Boolean);

    document.getElementById('mfd-titulo').textContent = f.conta || '—';
    document.getElementById('mfd-conteudo').innerHTML = `
      <div class="mfd-grid">
        <div class="mfd-campo">
          <span class="mfd-label">Data</span>
          <span class="mfd-valor">${esc(f.data || '—')}</span>
        </div>
        <div class="mfd-campo">
          <span class="mfd-label">Nicho</span>
          <span class="mfd-valor">${esc(f.nicho || '—')}</span>
        </div>
        <div class="mfd-campo">
          <span class="mfd-label">Produto</span>
          <span class="mfd-valor">${esc(f.produto || '—')}</span>
        </div>
        <div class="mfd-campo">
          <span class="mfd-label">Views</span>
          <span class="mfd-valor">${f.views ? esc(Parser.formatViews(f.views)) : '—'}</span>
        </div>
        <div class="mfd-campo">
          <span class="mfd-label">Famoso</span>
          <span class="mfd-valor">${f.famoso === 'sim' ? 'Sim' : f.famoso === 'nao' ? 'Não' : '—'}</span>
        </div>
        <div class="mfd-campo">
          <span class="mfd-label">Split</span>
          <span class="mfd-valor">${(f.split === true || f.split === 'true') ? 'Sim' : 'Não'}</span>
        </div>
        <div class="mfd-campo mfd-campo--full">
          <span class="mfd-label">URL do anúncio</span>
          ${urlA ? `<a class="mfd-link" href="${esc(urlA)}" target="_blank" rel="noopener">${esc(urlA)}</a>` : '<span class="mfd-valor">—</span>'}
        </div>
        <div class="mfd-campo">
          <span class="mfd-label">Dom. anúncio</span>
          <span class="mfd-valor">${esc(f.domAnuncio || '—')}</span>
        </div>
        <div class="mfd-campo mfd-campo--full">
          <span class="mfd-label">URL nativa (dom. anúncio)</span>
          ${urlDA ? `<a class="mfd-link" href="${esc(urlDA)}" target="_blank" rel="noopener">${esc(urlDA)}</a>` : '<span class="mfd-valor">—</span>'}
        </div>
        <div class="mfd-campo">
          <span class="mfd-label">Dom. final</span>
          <span class="mfd-valor">${esc(f.domFinal || '—')}</span>
        </div>
        <div class="mfd-campo mfd-campo--full">
          <span class="mfd-label">URL final</span>
          ${urlF ? `<a class="mfd-link" href="${esc(urlF)}" target="_blank" rel="noopener">${esc(urlF)}</a>` : '<span class="mfd-valor">—</span>'}
        </div>
        <div class="mfd-campo mfd-campo--full">
          <span class="mfd-label">Checkout</span>
          ${urlsCheckout.length
            ? urlsCheckout.map(u => `<a class="mfd-link" href="${esc(u)}" target="_blank" rel="noopener" style="display:block">${esc(u)}</a>`).join('')
            : '<span class="mfd-valor">—</span>'}
        </div>
        <div class="mfd-campo">
          <span class="mfd-label">Gasto</span>
          <span class="mfd-valor mfd-gasto">${esc(fmt(f.gasto))}</span>
        </div>
        <div class="mfd-campo">
          <span class="mfd-label">Conversão</span>
          <span class="mfd-valor mfd-conv">${esc(fmt(f.conversao))}</span>
        </div>
        <div class="mfd-campo">
          <span class="mfd-label">ROAS</span>
          <span class="mfd-valor" style="color:${Storage.corRoas(roas)};font-weight:700">${Storage.fmtRoas(roas)}</span>
        </div>
        ${janelasHtml ? `<div class="mfd-campo mfd-campo--full">
          <span class="mfd-label">Janelas</span>
          ${janelasHtml}
        </div>` : ''}
        ${f.obs ? `<div class="mfd-campo mfd-campo--full">
          <span class="mfd-label">Obs.</span>
          <span class="mfd-valor">${esc(f.obs)}</span>
        </div>` : ''}
      </div>`;

    document.getElementById('modal-funil-detalhe').hidden = false;
  }

  function fecharModalFunil() {
    document.getElementById('modal-funil-detalhe').hidden = true;
  }

  // ── Componentes HTML ──────────────────────────────────────────────────

  function metricsHtml(metrics, extraHtml = '') {
    return `<div class="analysis-metrics">
      ${metrics.map(m => `
        <div class="analysis-metric">
          <div class="analysis-metric__val">${m.val}</div>
          <div class="analysis-metric__lbl">${esc(m.lbl)}</div>
        </div>`).join('')}
      ${extraHtml}
    </div>`;
  }

  function listHtml(items) {
    if (!items.length) return '<p class="analysis-no-results">Nenhum resultado.</p>';
    return `<div class="analysis-list">
      ${items.map(item => {
        const perfHtml = renderTotaisPerf(item.funnels || []);
        const hasBody  = (item.funnels || []).length > 0;
        const bodyHtml = hasBody ? item.funnels.map(funilRowHtml).join('') : '';

        const titleEl = item.titleFunnelId
          ? `<span class="analysis-item__title conta-clicavel" data-funnel-id="${esc(item.titleFunnelId)}">${esc(item.title)}</span>`
          : `<span class="analysis-item__title">${esc(item.title)}</span>`;

        const pillsHtml = item.pills.map(p => {
          if (typeof p === 'string') {
            return `<span class="analysis-item__pill">${esc(p)}</span>`;
          }
          return p.funnelId
            ? `<span class="analysis-item__pill conta-clicavel" data-funnel-id="${esc(p.funnelId)}">${esc(p.label)}</span>`
            : `<span class="analysis-item__pill">${esc(p.label)}</span>`;
        }).join('');

        return `
        <div class="analysis-item${hasBody ? ' analysis-item--expandable' : ''}">
          <div class="analysis-item__header">
            <div class="analysis-item__title-row">
              ${titleEl}
              ${hasBody ? '<span class="analysis-item__toggle">▸</span>' : ''}
            </div>
            <div class="analysis-item__meta">
              ${pillsHtml}
              ${perfHtml}
            </div>
          </div>
          ${hasBody ? `<div class="analysis-item__body">${bodyHtml}</div>` : ''}
        </div>`;
      }).join('')}
    </div>`;
  }

  function twoColHtml(leftTitle, leftItems, rightTitle, rightItems) {
    return `<div class="analysis-list--two-col">
      <div>
        <div class="analysis-list__heading">${esc(leftTitle)}</div>
        ${listHtml(leftItems)}
      </div>
      <div>
        <div class="analysis-list__heading">${esc(rightTitle)}</div>
        ${listHtml(rightItems)}
      </div>
    </div>`;
  }

  // ── Delegação de eventos ──────────────────────────────────────────────

  function onAnaliseClick(e) {
    const funiRow = e.target.closest('.af-funil-row[data-funnel-id]');
    if (funiRow && !e.target.closest('a') && !e.target.closest('button')) {
      abrirModalFunil(funiRow.dataset.funnelId);
      return;
    }

    const contaBtn = e.target.closest('.conta-clicavel[data-funnel-id]');
    if (contaBtn) {
      abrirModalFunil(contaBtn.dataset.funnelId);
      return;
    }

    const header = e.target.closest('.analysis-item--expandable .analysis-item__header');
    if (header) {
      const item     = header.closest('.analysis-item');
      const expanded = item.classList.toggle('analysis-item--expanded');
      header.querySelector('.analysis-item__toggle').textContent = expanded ? '▾' : '▸';
    }
  }

  // ── Busca por domínio de anúncio ──────────────────────────────────────

  function searchDomAnuncio() {
    const q  = document.getElementById('search-dom-anuncio').value.trim().toUpperCase();
    const el = document.getElementById('result-dom-anuncio');
    if (!q) { el.innerHTML = ''; return; }

    const matched = GlobalFilters.filter(_getFunnels()).filter(
      f => (f.domAnuncio || '').toUpperCase().includes(q)
    );

    if (!matched.length) {
      el.innerHTML = '<p class="analysis-no-results">Nenhum resultado para esta busca.</p>';
      return;
    }

    const contas   = new Set(matched.map(f => f.conta).filter(Boolean));
    const produtos = new Set(matched.map(f => f.produto).filter(p => !Storage.isProdutoDesconhecido(p)));
    const destinos = new Set();
    matched.forEach(f => finalDomains(f).forEach(d => destinos.add(d)));

    const byContas = {};
    matched.forEach(f => {
      const k = f.conta || '(sem conta)';
      if (!byContas[k]) byContas[k] = { produtos: new Set(), funnels: [] };
      byContas[k].funnels.push(f);
      if (!Storage.isProdutoDesconhecido(f.produto)) byContas[k].produtos.add(f.produto);
    });

    const allItems = Object.entries(byContas)
      .sort((a, b) => b[1].funnels.length - a[1].funnels.length)
      .map(([conta, d]) => ({
        title:         conta,
        titleFunnelId: d.funnels[0]?.id,
        pills:         [`${d.funnels.length} funil(s)`, ...[...d.produtos]],
        funnels:       d.funnels,
      }));

    const { items: pageItems, page: pg, totalPages, total } = Pagination.paginate(allItems, _pgDomAnuncio, _ANALISE_PER);
    _pgDomAnuncio = pg;

    el.innerHTML =
      metricsHtml([
        { val: contas.size,    lbl: 'Contas'          },
        { val: matched.length, lbl: 'Funis'           },
        { val: produtos.size,  lbl: 'Produtos'        },
        { val: destinos.size,  lbl: 'Destinos finais' },
      ], renderCardsTotais(matched)) +
      listHtml(pageItems) +
      Pagination.controlsHTML(pg, totalPages, total, _ANALISE_PER, 'dom-anuncio');
  }

  // ── Busca por domínio final ───────────────────────────────────────────

  function searchDomFinal() {
    const q  = document.getElementById('search-dom-final').value.trim().toUpperCase();
    const el = document.getElementById('result-dom-final');
    if (!q) { el.innerHTML = ''; return; }

    const matched = GlobalFilters.filter(_getFunnels()).filter(
      f => finalDomains(f).some(d => d.toUpperCase().includes(q))
    );

    if (!matched.length) {
      el.innerHTML = '<p class="analysis-no-results">Nenhum resultado para esta busca.</p>';
      return;
    }

    const contas   = new Set(matched.map(f => f.conta).filter(Boolean));
    const produtos = new Set(matched.map(f => f.produto).filter(p => !Storage.isProdutoDesconhecido(p)));
    const domsAn   = new Set(matched.map(f => f.domAnuncio).filter(Boolean));

    const byContas = {};
    matched.forEach(f => {
      const k = f.conta || '(sem conta)';
      if (!byContas[k]) byContas[k] = { domsAn: new Set(), produtos: new Set(), funnels: [] };
      byContas[k].funnels.push(f);
      if (f.domAnuncio) byContas[k].domsAn.add(f.domAnuncio);
      if (!Storage.isProdutoDesconhecido(f.produto)) byContas[k].produtos.add(f.produto);
    });

    const allItems = Object.entries(byContas)
      .sort((a, b) => b[1].funnels.length - a[1].funnels.length)
      .map(([conta, d]) => ({
        title:         conta,
        titleFunnelId: d.funnels[0]?.id,
        pills:         [`${d.funnels.length} funil(s)`, ...[...d.domsAn], ...[...d.produtos]],
        funnels:       d.funnels,
      }));

    const { items: pageItems, page: pg, totalPages, total } = Pagination.paginate(allItems, _pgDomFinal, _ANALISE_PER);
    _pgDomFinal = pg;

    el.innerHTML =
      metricsHtml([
        { val: contas.size,    lbl: 'Contas'        },
        { val: matched.length, lbl: 'Funis'         },
        { val: domsAn.size,    lbl: 'Dom. anúncio'  },
        { val: produtos.size,  lbl: 'Produtos'      },
      ], renderCardsTotais(matched)) +
      listHtml(pageItems) +
      Pagination.controlsHTML(pg, totalPages, total, _ANALISE_PER, 'dom-final');
  }

  // ── Busca por produto ─────────────────────────────────────────────────

  function searchProduto() {
    const q  = document.getElementById('search-produto').value.trim().toUpperCase();
    const el = document.getElementById('result-produto');
    if (!q) { el.innerHTML = ''; return; }

    const matched = GlobalFilters.filter(_getFunnels()).filter(
      f => (f.produto || '').toUpperCase().includes(q)
    );

    if (!matched.length) {
      el.innerHTML = '<p class="analysis-no-results">Nenhum resultado para esta busca.</p>';
      return;
    }

    const contas    = new Set(matched.map(f => f.conta).filter(Boolean));
    const domsAn    = new Set(matched.map(f => f.domAnuncio).filter(Boolean));
    const domsFinal = new Set();
    matched.forEach(f => finalDomains(f).forEach(d => domsFinal.add(d)));

    const byDomAn = {};
    matched.forEach(f => {
      const k = f.domAnuncio || '(sem dom. anúncio)';
      if (!byDomAn[k]) byDomAn[k] = { contas: new Map(), funnels: [] };
      byDomAn[k].funnels.push(f);
      if (f.conta && !byDomAn[k].contas.has(f.conta)) byDomAn[k].contas.set(f.conta, f.id);
    });

    const byDomFin = {};
    matched.forEach(f => {
      finalDomains(f).forEach(d => {
        if (!byDomFin[d]) byDomFin[d] = { contas: new Map(), funnels: [] };
        byDomFin[d].funnels.push(f);
        if (f.conta && !byDomFin[d].contas.has(f.conta)) byDomFin[d].contas.set(f.conta, f.id);
      });
    });

    const domAnItems = Object.entries(byDomAn)
      .sort((a, b) => b[1].funnels.length - a[1].funnels.length)
      .map(([dom, d]) => ({
        title:   dom,
        pills:   [...d.contas.entries()].map(([label, funnelId]) => ({ label, funnelId })),
        funnels: d.funnels,
      }));

    const domFinItems = Object.entries(byDomFin)
      .sort((a, b) => b[1].funnels.length - a[1].funnels.length)
      .map(([dom, d]) => ({
        title:   dom,
        pills:   [...d.contas.entries()].map(([label, funnelId]) => ({ label, funnelId })),
        funnels: d.funnels,
      }));

    el.innerHTML =
      metricsHtml([
        { val: contas.size,    lbl: 'Contas'        },
        { val: domsAn.size,    lbl: 'Dom. anúncio'  },
        { val: domsFinal.size, lbl: 'Dom. finais'   },
        { val: matched.length, lbl: 'Funis'         },
      ], renderCardsTotais(matched)) + twoColHtml(
        'Domínios de anúncio', domAnItems,
        'Domínios finais',     domFinItems
      );
  }

  // ── BLOCO 1: Nichos em volume ─────────────────────────────────────────

  function intelNichosHTML(funis) {
    const counts = {};
    funis.forEach(f => { if (f.nicho) counts[f.nicho] = (counts[f.nicho] || 0) + 1; });
    const items = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    if (!items.length) return '<p class="analysis-no-results">Nenhum funil no período.</p>';
    const max = items[0][1];
    return items.map(([nicho, count]) => {
      const pct = Math.round((count / max) * 100);
      return `<div style="margin-bottom:9px">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:3px">
          <span class="tag tag-nicho nicho-${esc(nicho)}" style="font-size:10px;padding:1px 7px;min-width:34px;text-align:center">${esc(nicho)}</span>
          <span style="font-size:12px;color:var(--text);font-weight:600">${count}</span>
        </div>
        <div style="background:var(--border);border-radius:4px;height:5px;overflow:hidden">
          <div style="width:${pct}%;height:100%;background:var(--accent);border-radius:4px"></div>
        </div>
      </div>`;
    }).join('');
  }

  // ── BLOCO 2: Domínios do anúncio (sortable + ads na biblioteca) ──────

  // Tendência de ads ativos com base no último registro do histórico do domínio
  function trendTagHTML(dom, libCount) {
    if (libCount === '') return '';
    return trendHistHTML(_dominiosBibliotecaCache?.[dom]?.historico || [], libCount);
  }

  function trendHistHTML(hist, libCount) {
    if (hist.length < 2) {
      return `<span title="Primeiro registro de ads ativos para este domínio" style="font-size:9px;font-weight:700;padding:1px 6px;border-radius:10px;background:#00143a;color:#60a5fa;white-space:nowrap">🆕 Novo</span>`;
    }

    const anterior = hist[hist.length - 1].anterior;
    const atual    = Number(libCount);
    if (atual > anterior) {
      return `<span title="Subiu em relação ao registro anterior (${anterior})" style="font-size:9px;font-weight:700;padding:1px 6px;border-radius:10px;background:#002a1a;color:#00c47a;white-space:nowrap">📈 Subindo</span>`;
    }
    if (atual < anterior) {
      return `<span title="Caiu em relação ao registro anterior (${anterior})" style="font-size:9px;font-weight:700;padding:1px 6px;border-radius:10px;background:#2a0a0a;color:#ff4d4d;white-space:nowrap">📉 Caindo</span>`;
    }
    return `<span title="Igual ao registro anterior" style="font-size:9px;font-weight:700;padding:1px 6px;border-radius:10px;background:#1e1e1e;color:#9ca3af;white-space:nowrap">➡️ Estável</span>`;
  }

  // Tendência de uma soma (oferta): atual vs. soma dos `anterior`
  function trendSomaHTML(atual, anterior) {
    const base = 'font-size:9px;font-weight:700;padding:1px 6px;border-radius:10px;white-space:nowrap';
    if (atual > anterior) return `<span title="Subiu: antes ${anterior}" style="${base};background:#002a1a;color:#00c47a">📈 Subindo</span>`;
    if (atual < anterior) return `<span title="Caiu: antes ${anterior}" style="${base};background:#2a0a0a;color:#ff4d4d">📉 Caindo</span>`;
    return `<span title="Igual ao registro anterior" style="${base};background:#1e1e1e;color:#9ca3af">➡️ Estável</span>`;
  }

  function historicoNoPeriodo(dom) {
    const hist = _dominiosBibliotecaCache?.[dom]?.historico || [];
    const de  = GlobalFilters.de;
    const ate = GlobalFilters.ate;
    return hist.filter(h => (!de || h.data >= de) && (!ate || h.data <= ate));
  }

  function picoNoPeriodo(dom) {
    const filtrado = historicoNoPeriodo(dom);
    if (!filtrado.length) return null;
    return Math.max(...filtrado.map(h => h.novo));
  }

  function mediaNoPeriodo(dom) {
    const filtrado = historicoNoPeriodo(dom);
    if (!filtrado.length) return null;
    const soma = filtrado.reduce((s, h) => s + h.novo, 0);
    return { media: soma / filtrado.length, registros: filtrado.length };
  }

  function intelDomAnuncioSortableHTML(funis) {
    const domMap = {};
    funis.forEach(f => {
      if (!f.domAnuncio) return;
      const d = f.domAnuncio.trim();
      if (!domMap[d]) domMap[d] = { count: 0, produtos: new Set(), url: null };
      domMap[d].count++;
      if (f.produto && !Storage.isProdutoDesconhecido(f.produto)) domMap[d].produtos.add(f.produto);
      if (!domMap[d].url && f.domAnuncioFull) domMap[d].url = f.domAnuncioFull;
    });

    const counts = getAdsLibraryCounts();
    let items = Object.entries(domMap);

    if (_domAnuncioSort === 'biblioteca') {
      items.sort((a, b) => {
        const ca = counts[a[0]] != null ? counts[a[0]] : -1;
        const cb = counts[b[0]] != null ? counts[b[0]] : -1;
        if (ca === -1 && cb === -1) return b[1].count - a[1].count;
        if (ca === -1) return 1;
        if (cb === -1) return -1;
        return cb - ca;
      });
    } else if (_domAnuncioSort === 'pico') {
      items.sort((a, b) => {
        const pa = picoNoPeriodo(a[0]);
        const pb = picoNoPeriodo(b[0]);
        if (pa == null && pb == null) return b[1].count - a[1].count;
        if (pa == null) return 1;
        if (pb == null) return -1;
        return pb - pa;
      });
    } else if (_domAnuncioSort === 'media') {
      items.sort((a, b) => {
        const ma = mediaNoPeriodo(a[0]);
        const mb = mediaNoPeriodo(b[0]);
        if (!ma && !mb) return b[1].count - a[1].count;
        if (!ma) return 1;
        if (!mb) return -1;
        return mb.media - ma.media;
      });
    } else {
      items.sort((a, b) => b[1].count - a[1].count);
    }

    if (!items.length) return '<p class="analysis-no-results">Nenhum domínio final no período.</p>';

    return items.map(([dom, d], i) => {
      const prodTags = [...d.produtos].map(p =>
        `<span class="tag" style="font-size:10px;padding:1px 5px">${esc(p)}</span>`
      ).join('');
      const libCount = counts[dom] != null ? counts[dom] : '';
      const pico  = _domAnuncioSort === 'pico'  ? picoNoPeriodo(dom)  : null;
      const media = _domAnuncioSort === 'media' ? mediaNoPeriodo(dom) : null;
      const domLower = dom.toLowerCase().replace(/^www\./i, '');
      const fbLibUrl = `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=ALL&q=${encodeURIComponent(domLower)}&search_type=keyword_unordered`;
      const domUrl   = d.url || ('https://' + domLower);

      return `<div class="rank-item" style="align-items:flex-start;gap:6px">
        <span class="rank-pos ${i < 3 ? 'top' : ''}">#${i + 1}</span>
        <div style="flex:1;min-width:0;overflow:hidden">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:2px">
            <span class="dom-anuncio-link" onclick="abrirFunisDodominio('${esc(dom)}')" style="font-weight:600;font-size:12px;color:var(--accent);cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:130px;display:inline-block" title="${esc(dom)}">${esc(dom)}</span>
            <span style="font-size:10px;color:var(--text-muted);flex-shrink:0">${d.count} funis</span>
          </div>
          ${prodTags ? `<div style="display:flex;flex-wrap:wrap;gap:3px;margin-bottom:4px">${prodTags}</div>` : ''}
          ${ofertaPillHTML(_grupoOfertas?.porDominioAnuncio.get(Dominio.chave(dom)))}
          <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
            <span style="font-size:10px;color:var(--text-muted);white-space:nowrap">Ads ativos:</span>
            <input type="number" min="0" class="dom-lib-input" data-dom="${esc(dom)}" value="${esc(String(libCount))}" placeholder="—" style="width:56px;padding:2px 5px;font-size:11px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text)">
            ${trendTagHTML(dom, libCount)}
            ${camposExtrasHTML('dom', `data-dom="${esc(dom)}"`, _dominiosBibliotecaCache?.[dom])}
            ${pico != null ? `<span style="font-size:10px;color:#a78bfa;white-space:nowrap">🔺 pico: ${pico.toLocaleString('pt-BR')}</span>` : ''}
            ${media != null ? `<span style="font-size:10px;color:#60a5fa;white-space:nowrap">📊 média: ${Math.round(media.media).toLocaleString('pt-BR')} (${media.registros}× checado)</span>` : ''}
            <a href="${esc(fbLibUrl)}" target="_blank" rel="noopener" title="Buscar na Biblioteca de Anúncios" style="text-decoration:none;line-height:1;font-size:14px">🔍</a>
            <span style="cursor:pointer;font-size:14px;line-height:1" onclick="abrirHistoricoDominio('${esc(dom)}')" title="Ver histórico de Ads ativos">📋</span>
          </div>
        </div>
      </div>`;
    }).join('');
  }

  // ── BLOCO 3: Top 3 produtos por nicho ─────────────────────────────────

  function top3ProdutosPorNichoHTML(funis) {
    const nichoMap = {};
    funis.forEach(f => {
      if (!f.nicho) return;
      if (!nichoMap[f.nicho]) nichoMap[f.nicho] = { total: 0, produtos: {} };
      nichoMap[f.nicho].total++;
      if (f.produto && !Storage.isProdutoDesconhecido(f.produto)) {
        nichoMap[f.nicho].produtos[f.produto] = (nichoMap[f.nicho].produtos[f.produto] || 0) + 1;
      }
    });

    const nichos = Object.entries(nichoMap).sort((a, b) => b[1].total - a[1].total);
    if (!nichos.length) return '<p class="analysis-no-results">Nenhum nicho no período.</p>';

    return `<div style="display:flex;flex-direction:column;gap:10px">
      ${nichos.map(([nicho, d]) => {
        const top3 = Object.entries(d.produtos).sort((a, b) => b[1] - a[1]).slice(0, 3);
        return `<div style="background:var(--bg);border-radius:6px;padding:8px 10px">
          <div style="display:flex;align-items:center;gap:6px;margin-bottom:6px">
            <span class="tag tag-nicho nicho-${esc(nicho)}" style="font-size:10px;padding:2px 8px">${esc(nicho)}</span>
            <span style="font-size:10px;color:var(--text-muted)">${d.total} funis</span>
          </div>
          ${top3.length
            ? top3.map(([prod, cnt]) => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;padding:3px 0;border-top:1px solid var(--border)">
                <span style="font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1" title="${esc(prod)}">${esc(prod)}</span>
                <span style="font-size:11px;font-weight:700;color:var(--accent);flex-shrink:0;margin-left:6px">${cnt}</span>
              </div>`).join('')
            : `<div style="font-size:10px;color:var(--text-muted);padding-top:4px;border-top:1px solid var(--border)">sem produtos identificados</div>`
          }
        </div>`;
      }).join('')}
    </div>`;
  }

  // ── BLOCO 4: Top 3 ads por views por nicho ────────────────────────────

  function top3ViewsPorNichoHTML(funis) {
    const nichoMap = {};
    funis.filter(f => f.views > 0 && f.nicho).forEach(f => {
      if (!nichoMap[f.nicho]) nichoMap[f.nicho] = { maxViews: 0, funnels: [] };
      if (f.views > nichoMap[f.nicho].maxViews) nichoMap[f.nicho].maxViews = f.views;
      nichoMap[f.nicho].funnels.push(f);
    });

    const nichos = Object.entries(nichoMap).sort((a, b) => b[1].maxViews - a[1].maxViews);
    if (!nichos.length) return '<p class="analysis-no-results">Nenhum funil com views no período.</p>';

    return `<div style="display:flex;flex-direction:column;gap:10px">
      ${nichos.map(([nicho, d]) => {
        const top3 = [...d.funnels].sort((a, b) => b.views - a.views).slice(0, 3);
        return `<div style="background:var(--bg);border-radius:6px;padding:8px 10px">
          <div style="margin-bottom:6px">
            <span class="tag tag-nicho nicho-${esc(nicho)}" style="font-size:10px;padding:2px 8px">${esc(nicho)}</span>
          </div>
          ${top3.map(f => {
            const prod = (!f.produto || Storage.isProdutoDesconhecido(f.produto)) ? '' : f.produto;
            return `<div style="display:flex;align-items:center;gap:4px;padding:3px 0;border-top:1px solid var(--border)">
              <div style="flex:1;min-width:0;overflow:hidden">
                <div style="font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(f.conta || '—')}">${esc(f.conta || '—')}</div>
                ${prod ? `<div style="font-size:10px;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(prod)}</div>` : ''}
              </div>
              <div style="display:flex;align-items:center;gap:3px;flex-shrink:0">
                <span style="font-size:11px;font-weight:700;color:#a78bfa">${Parser.formatViews(f.views)}</span>
                <button class="btn btn-sm btn-secondary" onclick="abrirDetalhe('${esc(f.id)}')" title="Ver detalhes" style="padding:1px 4px;font-size:11px;min-width:auto">👁</button>
              </div>
            </div>`;
          }).join('')}
        </div>`;
      }).join('')}
    </div>`;
  }

  // ── BLOCO 5: VSLs em destaque ─────────────────────────────────────────

  function intelVslHTML(funis) {
    const nichoFiltro = document.getElementById('analise-vsl-nicho')?.value || '';
    const funisFiltrados = nichoFiltro ? funis.filter(f => f.nicho === nichoFiltro) : funis;
    const map = {};
    funisFiltrados.forEach(f => {
      if (!f.urlVsl) return;
      const key = f.urlVsl.trim();
      if (!map[key]) map[key] = { urlVsl: key, funis: 0, views: 0, nichos: new Set(), produtos: new Set(), ids: [] };
      map[key].funis++;
      map[key].views += f.views || 0;
      if (f.nicho) map[key].nichos.add(f.nicho);
      if (f.produto && !Storage.isProdutoDesconhecido(f.produto)) map[key].produtos.add(f.produto);
      map[key].ids.push(f.id);
    });

    const allItems = Object.values(map)
      .map(v => ({ ...v, score: v.funis * 10 + Math.floor(v.views / 1000) + v.nichos.size * 5 }))
      .sort((a, b) => b.score - a.score);

    if (!allItems.length) return '<p class="analysis-no-results">Nenhuma VSL cadastrada nos funis do período.</p>';

    const { items, page: pg, totalPages, total } = Pagination.paginate(allItems, _pgVsl, _ANALISE_PER);
    _pgVsl = pg;

    const rows = items.map((v, i) => {
      const globalIdx = (pg - 1) * _ANALISE_PER + i;
      const nichoTags = [...v.nichos].map(n =>
        `<span class="tag tag-nicho nicho-${esc(n)}" style="font-size:10px;padding:1px 6px">${esc(n)}</span>`
      ).join('');
      const prodTags = [...v.produtos].slice(0, 4).map(p =>
        `<span class="tag" style="font-size:10px">${esc(p)}</span>`
      ).join('');
      const verFunisIds = v.ids.join(',');

      // Split (2+ URLs finais) grava as CDNs da VSL juntas em v.urlVsl,
      // separadas por \n — extrai cada uma pra ter sua própria preview/link,
      // mas todas seguem agrupadas neste mesmo card (mesmo "v", mesmo funil).
      const cdns = v.urlVsl.split('\n').map(u => u.trim()).filter(Boolean);
      const isSplit = cdns.length > 1;

      const previews = cdns.map((cdn, ci) => `
        <div style="flex-shrink:0">
          ${isSplit ? `<div style="font-size:9px;color:var(--text-muted);margin-bottom:3px;text-transform:uppercase;letter-spacing:.06em">CDN ${ci + 1}</div>` : ''}
          <div style="width:160px;height:90px;background:#000;border-radius:8px;overflow:hidden;position:relative"
               data-vsl-url="${esc(cdn)}">
            <canvas style="width:100%;height:100%;display:none"></canvas>
            <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#ffffff66;font-size:10px;font-family:monospace">carregando...</div>
          </div>
        </div>
      `).join('');

      const links = cdns.map((cdn, ci) => `
        <a href="${esc(cdn)}" target="_blank"
           style="font-family:monospace;font-size:10px;color:var(--accent);word-break:break-all;max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:block"
           title="${esc(cdn)}">${isSplit ? `CDN ${ci + 1}: ` : ''}${esc(cdn)}</a>
      `).join('');

      return `
        <div class="rank-item" style="align-items:flex-start;gap:14px;padding:14px 0">
          <span class="rank-pos ${globalIdx < 3 ? 'top' : ''}">#${globalIdx + 1}</span>
          <div style="display:flex;gap:8px;flex-wrap:wrap;flex-shrink:0">${previews}</div>
          <div style="flex:1;min-width:0">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
              ${nichoTags}
              ${isSplit ? `<span class="tag" style="font-size:10px">🔀 split · ${cdns.length} CDNs</span>` : ''}
              <span style="font-family:monospace;font-size:10px;color:var(--text-muted)">${v.funis} funil(s)</span>
              <span style="font-family:monospace;font-size:10px;color:#a78bfa">${fmtViews(v.views)} views</span>
            </div>
            ${prodTags ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:8px">${prodTags}</div>` : ''}
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <div style="display:flex;flex-direction:column;gap:2px">${links}</div>
              <button class="btn btn-sm btn-secondary" style="flex-shrink:0;font-size:11px"
                onclick="analiseVerFunisVsl('${esc(verFunisIds)}')">Ver funis</button>
            </div>
          </div>
          <div style="text-align:right;flex-shrink:0">
            <div style="font-size:13px;font-weight:700;color:var(--accent)">Score ${v.score}</div>
            <div style="font-size:10px;color:var(--text-muted);margin-top:2px">${v.nichos.size} nicho(s)</div>
          </div>
        </div>`;
    }).join('');

    return rows + Pagination.controlsHTML(pg, totalPages, total, _ANALISE_PER, 'vsl');
  }

  function capturarFrameVslEmContainer(url, container) {
    if (!window.Hls || !Hls.isSupported()) return;
    const canvas  = container.querySelector('canvas');
    const loading = container.querySelector('div');
    if (!canvas) return;

    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.style.display = 'none';
    document.body.appendChild(video);

    const hls = new Hls({ enableWorker: false });
    hls.loadSource(url);
    hls.attachMedia(video);

    let done = false;

    function capture() {
      if (done) return;
      done = true;
      try {
        canvas.width  = video.videoWidth  || 320;
        canvas.height = video.videoHeight || 180;
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.style.display = 'block';
        if (loading) loading.style.display = 'none';
      } catch {
        if (loading) loading.textContent = 'CORS';
      }
      cleanup();
    }

    hls.on(Hls.Events.MANIFEST_PARSED, () => { video.currentTime = 1; video.play().catch(() => {}); });
    video.addEventListener('seeked', capture);
    video.addEventListener('loadeddata', () => setTimeout(capture, 300));

    const t = setTimeout(() => { if (loading) loading.textContent = '—'; cleanup(); }, 10000);

    function cleanup() { clearTimeout(t); try { hls.destroy(); } catch {} video.remove(); }

    hls.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) { if (loading) loading.textContent = '—'; cleanup(); } });
  }

  function initVslFrames() {
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        const container = entry.target;
        const url = container.dataset.vslUrl;
        if (!url || container.dataset.vslLoaded) return;
        container.dataset.vslLoaded = '1';
        observer.unobserve(container);
        capturarFrameVslEmContainer(url, container);
      });
    }, { threshold: 0.1 });
    document.querySelectorAll('[data-vsl-url]').forEach(el => observer.observe(el));
  }

  // ── Ofertas e Contas: helpers de exibição ────────────────────────────

  function haDiasTxt(data) {
    const d = Biblioteca.diasDesde(data);
    if (d == null) return '';
    return d === 0 ? 'hoje' : d === 1 ? 'há 1 dia' : `há ${d} dias`;
  }

  function fmtDataCompleta(d) {
    if (!d) return '—';
    const p = d.split('-');
    return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : d;
  }

  function midiaTxt(m) { return m ? (Biblioteca.MIDIA_LABEL[m] || m) : '—'; }

  function adMaisAntigoTxt(d) {
    return d ? `${fmtDataCompleta(d)} <span class="oferta-muted">(${esc(haDiasTxt(d))})</span>` : '—';
  }

  // Inputs "mais antigo" (date) e mídia (select). prefixo: 'dom' | 'conta'
  function camposExtrasHTML(prefixo, attrs, reg) {
    const data  = reg?.adMaisAntigo || '';
    const midia = reg?.midia || '';
    const opt = (v, l) => `<option value="${v}"${midia === v ? ' selected' : ''}>${l}</option>`;
    return `
      <span class="bib-campo"><span class="bib-rotulo">mais antigo:</span>
        <input type="date" class="${prefixo}-lib-data bib-data" ${attrs} value="${esc(data)}" max="${esc(LinkAnuncio.hoje())}">
        ${data ? `<span class="bib-rotulo">${esc(haDiasTxt(data))}</span>` : ''}</span>
      <select class="${prefixo}-lib-midia bib-midia" ${attrs} title="Tipo de mídia na Biblioteca">
        ${opt('', '—')}${opt('video', '🎬 vídeo')}${opt('catalogo', '🛍 catálogo')}${opt('misto', '🔀 misto')}
      </select>`;
  }

  const NICHO_OPTIONS = `<option value="">Todos os nichos</option>
                  <option>WL</option><option>DB</option><option>MM</option>
                  <option>ED</option><option>NR</option><option>DA</option>
                  <option>PT</option><option>VL</option><option>TN</option>
                  <option>PU</option><option>RJ</option><option>RE</option><option>PA</option><option>CP</option><option>LF</option>`;


  function ofertaPillHTML(oferta) {
    if (!oferta) return '';
    return `<div style="margin-bottom:4px"><span class="analysis-item__pill oferta-pill" title="Oferta: ${esc(oferta.titulo)}">🧩 ${esc(oferta.titulo)}</span></div>`;
  }

  function seloContaHTML(c) {
    if (c.status === 'suspeito') return '<span class="oferta-selo oferta-selo--alerta" title="ID fora do padrão (14 a 17 dígitos)">⚠ ID suspeito</span>';
    if (c.status === 'semId')    return '<span class="oferta-selo">sem ID</span>';
    return '';
  }

  function idContaHTML(c) {
    if (!c.id) return seloContaHTML(c);
    const lupa = c.status === 'ok'
      ? ` <a href="${esc(Ofertas.urlBibliotecaPagina(c.id))}" target="_blank" rel="noopener" title="Ver anúncios ativos da página na Biblioteca" style="text-decoration:none">🔍</a>`
      : '';
    return `<code class="oferta-id">${esc(c.id)}</code>${lupa} ${seloContaHTML(c)}`;
  }

  function libDominioUrl(dom) {
    return `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=ALL&q=${encodeURIComponent(dom)}&search_type=keyword_unordered`;
  }

  // ── BLOCO OFERTAS ─────────────────────────────────────────────────────

  function renderOfertas() {
    const el = document.getElementById('analise-ofertas');
    if (!el) return;
    if (!el.dataset.pronto) {
      el.dataset.pronto = '1';
      el.innerHTML = `
        <div class="escalada-section">
          <h3 class="escalada-section__title">🧩 Ofertas</h3>
          <div class="oferta-toolbar">
            <input type="search" id="oferta-busca" class="analysis-search" autocomplete="off"
                   placeholder="Buscar domínio, conta, ID ou produto" style="max-width:280px;padding:6px 10px;font-size:12px;margin:0">
            <select id="oferta-ordem" class="oferta-select">
              <option value="ads">Ads ativos</option>
              <option value="crescimento">Crescimento</option>
              <option value="contas">Nº de contas</option>
              <option value="recente">Cadastro mais recente</option>
              <option value="ad-antigo">Ad mais antigo</option>
              <option value="antigo">1º cadastro mais antigo</option>
            </select>
            <select id="oferta-nicho" class="oferta-select">${NICHO_OPTIONS}</select>
            <label class="oferta-check"><input type="checkbox" id="oferta-alertas"> só com alertas</label>
          </div>
          <div id="oferta-lista"></div>
        </div>`;
    }
    renderOfertasLista();
  }

  // Ofertas visíveis: pelo menos um funil no período (GlobalFilters) e no nicho
  function ofertasVisiveis() {
    if (!_grupoOfertas) return [];
    const busca  = (document.getElementById('oferta-busca')?.value || '').trim().toLowerCase();
    const nicho  = document.getElementById('oferta-nicho')?.value || '';
    const soAlerta = !!document.getElementById('oferta-alertas')?.checked;
    const ordem  = document.getElementById('oferta-ordem')?.value || 'ads';
    const idx    = Ofertas.indiceBiblioteca(_dominiosBibliotecaCache);
    const hoje   = LinkAnuncio.hoje();
    const noPeriodo = new Set(GlobalFilters.filter(_getFunnels()).map(f => f.id));

    const lista = [];
    _grupoOfertas.ofertas.forEach(o => {
      const funisPeriodo = o.funis.filter(f => noPeriodo.has(f.id));
      if (!funisPeriodo.length) return;
      if (nicho && !funisPeriodo.some(f => f.nicho === nicho)) return;
      if (busca) {
        const hay = [
          ...o.domsAnuncio.keys(), ...o.domsFinais.keys(), ...o.produtos, o.titulo,
          ...[...o.contas.values()].flatMap(c => [c.nome, c.id]),
        ].join(' ').toLowerCase();
        if (!hay.includes(busca)) return;
      }
      const contas  = _contasBibliotecaCache || {};
      const ads     = Ofertas.adsAtivos(o, idx);
      const adsC    = Ofertas.adsContas(o, contas);
      const antigo  = Ofertas.adMaisAntigo(o, idx, contas);
      const midia   = Ofertas.midia(o, idx, contas);
      const alertas = Ofertas.alertas(o, idx, _grupoOfertas, hoje, contas);
      if (soAlerta && !alertas.length) return;
      // Ordenação por ads: contas quando houver dado, senão domínios
      const adsOrdem = adsC.temDados ? adsC : ads;
      lista.push({ o, funisPeriodo, ads, adsC, adsOrdem, antigo, midia, alertas, idx, contas });
    });

    const nulosNoFim = (a, b, fn) => {
      const va = fn(a), vb = fn(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      return vb - va;
    };
    const desempate = (a, b) => b.o.funis.length - a.o.funis.length || a.o.chave.localeCompare(b.o.chave);
    lista.sort((a, b) => {
      let r = 0;
      if (ordem === 'ads')              r = nulosNoFim(a, b, x => x.adsOrdem.temDados ? x.adsOrdem.atual : null);
      else if (ordem === 'crescimento') r = nulosNoFim(a, b, x => x.adsOrdem.crescimento);
      else if (ordem === 'ad-antigo')   r = (a.antigo || '9999').localeCompare(b.antigo || '9999');
      else if (ordem === 'contas')      r = b.o.contas.size - a.o.contas.size;
      else if (ordem === 'recente')     r = (b.o.ultimo || '').localeCompare(a.o.ultimo || '');
      else if (ordem === 'antigo')      r = (a.o.primeiro || '9999').localeCompare(b.o.primeiro || '9999');
      return r || desempate(a, b);
    });
    return lista;
  }

  function renderOfertasLista() {
    const el = document.getElementById('oferta-lista');
    if (!el) return;
    const lista = ofertasVisiveis();
    if (!lista.length) {
      el.innerHTML = '<p class="analysis-no-results">Nenhuma oferta para os filtros atuais.</p>';
      return;
    }
    const { items, page, totalPages, total } = Pagination.paginate(lista, _pgOfertas, _perOfertas);
    _pgOfertas = page;
    el.innerHTML = `<div class="oferta-lista">${items.map(ofertaCardHTML).join('')}</div>` +
      Pagination.controlsHTML(page, totalPages, total, _perOfertas, 'ofertas');
  }

  function ofertaCardHTML({ o, funisPeriodo, ads, adsC, antigo, midia, alertas, idx, contas }) {
    const aberta = _ofertasAbertas.has(o.chave);
    const nichoTags = o.nichos.map(n =>
      `<span class="tag tag-nicho nicho-${esc(n)}" style="font-size:10px;padding:1px 6px">${esc(n)}</span>`).join('');
    const funisTxt = funisPeriodo.length < o.funis.length
      ? `${o.funis.length} funis (${funisPeriodo.length} no período)`
      : `${o.funis.length} funis`;
    const contagens = [
      `${o.contas.size} conta(s)`,
      `${o.domsAnuncio.size} dom. anúncio`,
      `${o.domsFinais.size} dom. finais`,
      funisTxt,
      `1º ${fmtData(o.primeiro)}`,
      `último ${fmtData(o.ultimo)}`,
    ].map(esc).join(' · ');
    const plataformas = o.plataformas.length
      ? `<span class="oferta-checkout" title="Plataformas de checkout (só informação)">🛒 ${esc(o.plataformas.join(', '))}</span>` : '';
    const somaHtml = x => x.temDados
      ? `<strong>${x.atual.toLocaleString('pt-BR')}</strong> ${trendSomaHTML(x.atual, x.anterior)}`
      : '—';
    const alertasHtml = alertas.map(a =>
      `<span class="oferta-alerta oferta-alerta--${esc(a.tipo)}">${esc(a.texto)}</span>`).join('');

    return `<div class="escalada-card oferta-card${aberta ? ' oferta-card--aberta' : ''}" data-oferta="${esc(o.chave)}">
      <div class="oferta-card__head" data-oferta-toggle="${esc(o.chave)}">
        <div class="oferta-card__titulo">
          <span class="analysis-item__toggle">${aberta ? '▾' : '▸'}</span>
          <span class="analysis-item__title">${esc(o.titulo)}</span>
          ${nichoTags}
        </div>
        <div class="oferta-card__meta">${contagens} ${plataformas}</div>
        <div class="oferta-card__ads">
          <span>Ads ativos (contas): ${somaHtml(adsC)}</span>
          <span>Ads ativos (domínios): ${somaHtml(ads)}</span>
          <span>Ad mais antigo: ${adMaisAntigoTxt(antigo)}</span>
          <span>Mídia: ${esc(midiaTxt(midia))}</span>
        </div>
        ${alertasHtml ? `<div class="oferta-card__alertas">${alertasHtml}</div>` : ''}
      </div>
      ${aberta ? ofertaCorpoHTML(o, idx, contas) : ''}
    </div>`;
  }

  function ofertaCorpoHTML(o, idx, contasCache) {
    const contas = [...o.contas.values()].sort((a, b) => b.funis.length - a.funis.length);
    const contasRows = contas.map(c => {
      const reg = c.id ? contasCache[c.id] : null;
      return `<tr>
        <td>${esc(c.nome)}</td>
        <td>${idContaHTML(c)}</td>
        <td>${c.funis.length}</td>
        <td class="oferta-tabela__doms">${esc([...c.dominios].join(', ') || '—')}</td>
        <td>${reg ? `${Number(reg.adsAtivos || 0).toLocaleString('pt-BR')} ${trendHistHTML(reg.historico || [], reg.adsAtivos || 0)}` : '—'}</td>
        <td>${adMaisAntigoTxt(reg?.adMaisAntigo)}</td>
        <td>${esc(midiaTxt(reg?.midia))}</td>
      </tr>`;
    }).join('');

    const nomeConta = k => o.contas.get(k)?.nome || k;
    const doms = [...o.domsAnuncio.values()].sort((a, b) => b.funis.length - a.funis.length);
    const domsRows = doms.map(d => {
      const e = idx.get(d.dom);
      const chaveBib = e ? e.chave : d.bruto;
      return `<tr>
        <td><a href="${esc(d.url || 'https://' + d.dom)}" target="_blank" rel="noopener">${esc(d.dom)}</a></td>
        <td>${e ? e.adsAtivos.toLocaleString('pt-BR') : '—'}</td>
        <td>${e ? trendHistHTML(e.historico, e.adsAtivos) : ''}</td>
        <td>${adMaisAntigoTxt(e?.adMaisAntigo)}</td>
        <td>${esc(midiaTxt(e?.midia))}</td>
        <td>${d.funis.length}</td>
        <td class="oferta-tabela__doms">${esc([...d.contas].map(nomeConta).join(', '))}</td>
        <td style="white-space:nowrap">
          <a href="${esc(libDominioUrl(d.dom))}" target="_blank" rel="noopener" title="Buscar na Biblioteca de Anúncios" style="text-decoration:none">🔍</a>
          <span style="cursor:pointer" data-hist-dom="${esc(chaveBib)}" title="Ver histórico de Ads ativos">📋</span>
        </td>
      </tr>`;
    }).join('');

    const finais = [...o.domsFinais.entries()].sort((a, b) => b[1] - a[1]);
    const lista = itens => itens.length
      ? `<ul class="oferta-lista-simples">${itens.join('')}</ul>`
      : '<p class="analysis-no-results">—</p>';

    return `<div class="oferta-card__corpo">
      <div class="analysis-list__heading">Contas</div>
      <div class="oferta-tabela-wrap"><table class="oferta-tabela">
        <thead><tr><th>Nome</th><th>ID</th><th>Funis</th><th>Domínios usados</th><th>Ads ativos</th><th>Mais antigo</th><th>Mídia</th></tr></thead>
        <tbody>${contasRows}</tbody>
      </table></div>

      <div class="analysis-list__heading">Domínios de anúncio</div>
      ${doms.length ? `<div class="oferta-tabela-wrap"><table class="oferta-tabela">
        <thead><tr><th>Domínio</th><th>Ads ativos</th><th>Tendência</th><th>Mais antigo</th><th>Mídia</th><th>Funis</th><th>Contas</th><th></th></tr></thead>
        <tbody>${domsRows}</tbody>
      </table></div>` : '<p class="analysis-no-results">Nenhum domínio de anúncio.</p>'}

      <div class="analysis-list--two-col">
        <div>
          <div class="analysis-list__heading">Domínios finais</div>
          ${lista(finais.map(([d, n]) => `<li>${esc(d)} <span class="oferta-muted">${n} funil(s)</span></li>`))}
        </div>
        <div>
          <div class="analysis-list__heading">Checkouts</div>
          ${lista(o.checkouts.map(u => `<li><a href="${esc(/^https?:\/\//i.test(u) ? u : 'https://' + u)}" target="_blank" rel="noopener" title="${esc(u)}">${esc(u)}</a></li>`))}
        </div>
      </div>

      <div class="analysis-list__heading">Funis</div>
      <div>${o.funis.map(funilRowHtml).join('')}</div>
    </div>`;
  }

  // ── BLOCO CONTAS (grade do período) ───────────────────────────────────

  function intelContasHTML(funis) {
    const mapa = new Map();
    funis.forEach(f => {
      const c = Ofertas.infoConta(f);
      if (!mapa.has(c.chave)) mapa.set(c.chave, { ...c, funis: 0, ultimaData: '', ofertas: new Map() });
      const item = mapa.get(c.chave);
      item.funis++;
      if ((f.data || '') >= item.ultimaData) { item.ultimaData = f.data || ''; item.nome = c.nome; }
      const o = _grupoOfertas?.porFunil.get(f.id);
      if (o) item.ofertas.set(o.chave, o);
    });

    const todos = [...mapa.values()].sort((a, b) => b.funis - a.funis || a.nome.localeCompare(b.nome));
    if (!todos.length) return '<p class="analysis-no-results">Nenhuma conta no período.</p>';

    const { items, page, totalPages, total } = Pagination.paginate(todos, _pgContas, _ANALISE_PER);
    _pgContas = page;

    return items.map((c, i) => {
      const pos = (page - 1) * _ANALISE_PER + i;
      const pills = [...c.ofertas.values()].map(o =>
        `<span class="analysis-item__pill oferta-pill" title="Oferta: ${esc(o.titulo)}">🧩 ${esc(o.titulo)}</span>`).join('');
      return `<div class="rank-item" style="align-items:flex-start;gap:6px">
        <span class="rank-pos ${pos < 3 ? 'top' : ''}">#${pos + 1}</span>
        <div style="flex:1;min-width:0;overflow:hidden">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:2px">
            <span style="font-weight:600;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:180px" title="${esc(c.nome)}">${esc(c.nome)}</span>
            <span style="font-size:10px;color:var(--text-muted);flex-shrink:0">${c.funis} funis</span>
          </div>
          <div style="font-size:10px;margin-bottom:4px">${idContaHTML(c)}</div>
          ${pills ? `<div style="display:flex;flex-wrap:wrap;gap:3px;margin-bottom:4px">${pills}</div>` : ''}
          ${contaCamposHTML(c)}
        </div>
      </div>`;
    }).join('') + Pagination.controlsHTML(page, totalPages, total, _ANALISE_PER, 'contas');
  }

  // Campos da Biblioteca de uma conta (só com ID da página)
  function contaCamposHTML(c) {
    if (!c.id) return '<div style="font-size:10px;color:var(--text-muted)">sem ID da página: não dá para registrar na Biblioteca</div>';
    const reg = _contasBibliotecaCache?.[c.id];
    const ads = reg && reg.adsAtivos != null ? String(reg.adsAtivos) : '';
    const attrs = `data-page-id="${esc(c.id)}" data-nome="${esc(c.nome)}"`;
    return `<div class="bib-linha">
      <span class="bib-rotulo">Ads ativos:</span>
      <input type="number" min="0" class="conta-lib-input bib-ads" ${attrs} value="${esc(ads)}" placeholder="—">
      ${reg ? trendHistHTML(reg.historico || [], reg.adsAtivos || 0) : ''}
      ${camposExtrasHTML('conta', attrs, reg)}
      <span style="cursor:pointer;font-size:14px;line-height:1" data-hist-conta="${esc(c.id)}" data-nome="${esc(c.nome)}" title="Ver histórico da conta">📋</span>
      ${c.status === 'ok' ? `<a href="${esc(Ofertas.urlBibliotecaPagina(c.id))}" target="_blank" rel="noopener" title="Ver anúncios ativos da página na Biblioteca" style="text-decoration:none;font-size:14px;line-height:1">🔍</a>` : ''}
    </div>`;
  }

  function refreshContasList() {
    const el = document.getElementById('analise-contas-list');
    if (el) el.innerHTML = intelContasHTML(GlobalFilters.filter(_getFunnels()));
  }

  // ── Atualiza apenas a lista do BLOCO 2 ───────────────────────────────

  function refreshDomAnuncioList(allFunis) {
    const listEl = document.getElementById('analise-dom-anuncio-list');
    if (!listEl) return;
    const nichoFiltro = document.getElementById('analise-dom-nicho')?.value || '';
    const funisFiltrados = nichoFiltro ? allFunis.filter(f => f.nicho === nichoFiltro) : allFunis;
    listEl.innerHTML = intelDomAnuncioSortableHTML(funisFiltrados);
  }

  // ── Atualiza apenas a lista do BLOCO 5 ───────────────────────────────

  function refreshVslList(allFunis) {
    const listEl = document.getElementById('analise-vsl-list');
    if (!listEl) return;
    listEl.innerHTML = intelVslHTML(allFunis);
    initVslFrames();
  }

  // ── Painel de inteligência do período ────────────────────────────────

  function renderIntel() {
    const el = document.getElementById('analise-intel');
    if (!el) return;
    const funis = GlobalFilters.filter(_getFunnels());
    const sortCls = v => `btn btn-sm ${_domAnuncioSort === v ? 'btn-primary' : 'btn-secondary'}`;

    el.innerHTML = `
      <div class="escalada-section">
        <h3 class="escalada-section__title">🧠 Inteligência do período</h3>
        <div class="escalada-grid">
          <div class="escalada-card">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:14px;flex-wrap:wrap">
              <span class="escalada-card__title" style="margin-bottom:0">Domínios do anúncio</span>
              <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap">
                <button class="${sortCls('funis')}" data-sort-dom-anuncio="funis" style="font-size:10px;padding:2px 8px">Por funis</button>
                <button class="${sortCls('biblioteca')}" data-sort-dom-anuncio="biblioteca" style="font-size:10px;padding:2px 8px">Por biblioteca</button>
                <button class="${sortCls('pico')}" data-sort-dom-anuncio="pico" style="font-size:10px;padding:2px 8px">Pico no período</button>
                <button class="${sortCls('media')}" data-sort-dom-anuncio="media" style="font-size:10px;padding:2px 8px">Média no período</button>
                <select id="analise-dom-nicho" style="background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:11px;padding:4px 8px;cursor:pointer;margin-left:4px">
                  ${NICHO_OPTIONS}
                </select>
              </div>
            </div>
            <div id="analise-dom-anuncio-list">${intelDomAnuncioSortableHTML(funis)}</div>
          </div>
          <div class="escalada-card">
            <div class="escalada-card__title">Contas</div>
            <div id="analise-contas-list">${intelContasHTML(funis)}</div>
          </div>
          <div class="escalada-card">
            <div class="escalada-card__title">Nichos em volume</div>
            ${intelNichosHTML(funis)}
          </div>
          <div class="escalada-card">
            <div class="escalada-card__title">Top 3 produtos por nicho</div>
            ${top3ProdutosPorNichoHTML(funis)}
          </div>
          <div class="escalada-card" style="grid-column:span 2">
            <div class="escalada-card__title">Top 3 ads por views por nicho</div>
            ${top3ViewsPorNichoHTML(funis)}
          </div>
          <div class="escalada-card" style="grid-column:span 2">
            <div style="display:flex;align-items:center;margin-bottom:14px">
              <span class="escalada-card__title" style="margin-bottom:0">🎬 VSLs em destaque</span>
              <select id="analise-vsl-nicho" style="background:var(--bg);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:11px;padding:4px 8px;cursor:pointer;margin-left:8px">
                <option value="">Todos os nichos</option>
                <option>WL</option><option>DB</option><option>MM</option>
                <option>ED</option><option>NR</option><option>DA</option>
                <option>PT</option><option>VL</option><option>TN</option>
                <option>PU</option><option>RJ</option><option>RE</option><option>PA</option><option>CP</option><option>LF</option>
              </select>
            </div>
            <div id="analise-vsl-list">${intelVslHTML(funis)}</div>
          </div>
        </div>
      </div>`;
  }

  // ── Re-executa todas as buscas ativas ─────────────────────────────────

  function refresh() {
    _grupoOfertas = Ofertas.agrupar(_getFunnels());
    renderOfertas();
    renderIntel();
    initVslFrames();
    searchDomAnuncio();
    searchDomFinal();
    searchProduto();
  }

  // ── Inicialização ─────────────────────────────────────────────────────

  // change/focusout de um campo da Biblioteca (domínio ou conta)
  function salvarCampoBiblioteca(el) {
    const classe = el && Object.keys(CAMPO_POR_CLASSE).find(c => el.classList?.contains(c));
    if (!classe) return;
    const campo = CAMPO_POR_CLASSE[classe];
    const valor = String(el.value ?? '').trim();
    if (classe.startsWith('dom-')) salvarBiblioteca('dominio', el.dataset.dom, campo, valor);
    else                           salvarBiblioteca('conta', el.dataset.pageId, campo, valor, el.dataset.nome);
  }

  function init(getFunnels, showToast) {
    _getFunnels = getFunnels;
    if (showToast) _showToast = showToast;

    // Pré-carregar dados do Supabase para ter ads_ativos disponíveis no primeiro render
    _ensureDominiosCache().then(() => refresh()).catch(console.error);

    document.getElementById('search-dom-anuncio')
      .addEventListener('input', () => { _pgDomAnuncio = 1; searchDomAnuncio(); });
    document.getElementById('search-dom-final')
      .addEventListener('input', () => { _pgDomFinal = 1; searchDomFinal(); });
    document.getElementById('search-produto')
      .addEventListener('input', () => { _pgProduto = 1; searchProduto(); });

    ['result-dom-anuncio', 'result-dom-final', 'result-produto'].forEach(id => {
      document.getElementById(id).addEventListener('click', onAnaliseClick);
    });

    document.getElementById('tab-analise').addEventListener('click', e => {
      const btn = e.target.closest('.pg-btn[data-pg]');
      if (!btn) return;
      const section = btn.dataset.pgSection;
      const action  = btn.dataset.pg;
      if (section === 'dom-anuncio') {
        if      (action === 'first') _pgDomAnuncio = 1;
        else if (action === 'prev')  _pgDomAnuncio = Math.max(1, _pgDomAnuncio - 1);
        else if (action === 'next')  _pgDomAnuncio++;
        else if (action === 'last')  _pgDomAnuncio = 9999;
        searchDomAnuncio();
      } else if (section === 'dom-final') {
        if      (action === 'first') _pgDomFinal = 1;
        else if (action === 'prev')  _pgDomFinal = Math.max(1, _pgDomFinal - 1);
        else if (action === 'next')  _pgDomFinal++;
        else if (action === 'last')  _pgDomFinal = 9999;
        searchDomFinal();
      } else if (section === 'ofertas') {
        if      (action === 'first') _pgOfertas = 1;
        else if (action === 'prev')  _pgOfertas = Math.max(1, _pgOfertas - 1);
        else if (action === 'next')  _pgOfertas++;
        else if (action === 'last')  _pgOfertas = 9999;
        renderOfertasLista();
      } else if (section === 'contas') {
        if      (action === 'first') _pgContas = 1;
        else if (action === 'prev')  _pgContas = Math.max(1, _pgContas - 1);
        else if (action === 'next')  _pgContas++;
        else if (action === 'last')  _pgContas = 9999;
        refreshContasList();
      }
    });

    // Bloco Ofertas
    const ofertasEl = document.getElementById('analise-ofertas');
    if (ofertasEl) {
      ofertasEl.addEventListener('input', e => {
        if (e.target.id !== 'oferta-busca') return;
        _pgOfertas = 1;
        renderOfertasLista();
      });
      ofertasEl.addEventListener('change', e => {
        if (e.target.matches('.pg-per-page[data-pg-section="ofertas"]')) {
          _perOfertas = parseInt(e.target.value, 10) || 10;
          _pgOfertas = 1;
          renderOfertasLista();
          return;
        }
        if (['oferta-ordem', 'oferta-nicho', 'oferta-alertas'].includes(e.target.id)) {
          _pgOfertas = 1;
          renderOfertasLista();
        }
      });
      ofertasEl.addEventListener('click', e => {
        const hist = e.target.closest('[data-hist-dom]');
        if (hist) { abrirHistoricoDominio(hist.dataset.histDom); return; }
        if (e.target.closest('.oferta-card__corpo')) { onAnaliseClick(e); return; }
        const head = e.target.closest('[data-oferta-toggle]');
        if (!head || e.target.closest('a, button, input, select')) return;
        const k = head.dataset.ofertaToggle;
        if (_ofertasAbertas.has(k)) _ofertasAbertas.delete(k); else _ofertasAbertas.add(k);
        renderOfertasLista();
      });
    }

    const intelEl = document.getElementById('analise-intel');
    intelEl.addEventListener('click', e => {
      const pgBtn = e.target.closest('.pg-btn[data-pg]');
      if (pgBtn && pgBtn.dataset.pgSection === 'vsl') {
        const action = pgBtn.dataset.pg;
        if      (action === 'first') _pgVsl = 1;
        else if (action === 'prev')  _pgVsl = Math.max(1, _pgVsl - 1);
        else if (action === 'next')  _pgVsl++;
        else if (action === 'last')  _pgVsl = 9999;
        refreshVslList(GlobalFilters.filter(_getFunnels()));
        return;
      }

      const sortBtn = e.target.closest('[data-sort-dom-anuncio]');
      if (!sortBtn) return;
      _domAnuncioSort = sortBtn.dataset.sortDomAnuncio;
      intelEl.querySelectorAll('[data-sort-dom-anuncio]').forEach(btn => {
        btn.className = `btn btn-sm ${btn.dataset.sortDomAnuncio === _domAnuncioSort ? 'btn-primary' : 'btn-secondary'}`;
      });
      refreshDomAnuncioList(GlobalFilters.filter(_getFunnels()));
    });
    intelEl.addEventListener('change', e => {
      if (e.target.id === 'analise-dom-nicho') {
        refreshDomAnuncioList(GlobalFilters.filter(_getFunnels()));
        return;
      }
      if (e.target.id === 'analise-vsl-nicho') {
        _pgVsl = 1;
        refreshVslList(GlobalFilters.filter(_getFunnels()));
        return;
      }
      salvarCampoBiblioteca(e.target);
    });
    intelEl.addEventListener('focusout', e => salvarCampoBiblioteca(e.target));
    intelEl.addEventListener('click', e => {
      const h = e.target.closest('[data-hist-conta]');
      if (h) abrirHistoricoConta(h.dataset.histConta, h.dataset.nome);
    });

    document.getElementById('btn-fechar-mfd').addEventListener('click', fecharModalFunil);
    document.getElementById('modal-funil-detalhe').addEventListener('click', e => {
      if (e.target === document.getElementById('modal-funil-detalhe')) fecharModalFunil();
    });
  }

  return { init, refresh, searchDomAnuncio, searchDomFinal, searchProduto };
})();

function analiseVerFunisVsl(idsStr) {
  const ids   = idsStr.split(',');
  const funis = (window._funnelsGlobal || []).filter(f => ids.includes(f.id));
  if (!funis.length) return;

  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.7);z-index:999;display:flex;align-items:center;justify-content:center;padding:20px';
  overlay.innerHTML = `
    <div style="background:var(--bg);border:1px solid var(--border);border-radius:14px;padding:24px;max-width:600px;width:100%;max-height:80vh;overflow-y:auto">
      <div style="font-size:13px;font-weight:700;margin-bottom:16px">Funis com esta VSL (${funis.length})</div>
      ${funis.map(f => `
        <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border);gap:8px">
          <div>
            <div style="font-size:12px;font-weight:600">${Storage.escHtml(f.conta || '—')}</div>
            <div style="font-size:11px;color:var(--text-muted)">${Storage.escHtml(f.nicho || '')} · ${Storage.escHtml(f.produto || '—')} · ${f.views ? Parser.formatViews(f.views) + ' views' : 'sem views'}</div>
          </div>
          <button class="btn btn-sm btn-secondary" onclick="abrirDetalhe('${f.id}');this.closest('div[style*=fixed]').remove()">👁</button>
        </div>`).join('')}
      <button class="btn btn-secondary" style="width:100%;margin-top:16px" onclick="this.closest('div[style*=fixed]').remove()">Fechar</button>
    </div>`;
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
}
