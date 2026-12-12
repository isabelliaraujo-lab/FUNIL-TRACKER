/* ============================================================
   analise.js — aba de análise e cruzamento de dados

   Só apresentação: agrupamento (ofertas.js), gravação (supabase.js)
   e regras da Biblioteca (storage.js) não mudam aqui. Os cálculos
   deste arquivo (séries de 14 dias, indicadores, tendência) são só
   de exibição.
   ============================================================ */

const Analise = (() => {

  let _getFunnels     = () => [];
  let _domAnuncioSort = 'funis';     // funis | biblioteca | pico | media
  let _contasSort     = 'funis';     // funis | ads | antigo

  // Ofertas: agrupadas uma vez por refresh(); linhas abertas sobrevivem a re-render
  let _grupoOfertas    = null;
  const _ofertasAbertas = new Set();
  const _ofertasFunisAbertos = new Set();
  const _ofertasLigacoesAbertas = new Set();
  let _ofertaOrdem = 'ads';          // ads | crescimento | contas | recente | ad-antigo | antigo
  let _ofertaSeg   = 'todas';        // todas | sobe | cai | alertas
  let _pgOfertas  = 1;
  let _perOfertas = 10;
  let _pgContas   = 1;

  let _pgDomAnuncio = 1;
  let _pgDomFinal   = 1;
  let _pgProduto    = 1;
  let _pgVsl        = 1;
  const _ANALISE_PER = 10;

  let _editando = null;              // { tipo: 'dominio' | 'conta', chave }

  const esc      = Storage.escHtml;
  const fmtViews = v => Parser.formatViews(v);
  const fmtNum   = n => Number(n || 0).toLocaleString('pt-BR');

  // ── Cores e constantes visuais ────────────────────────────────────────

  const COR = {
    destaque: '#00d4ff', sobe: '#34d399', cai: '#ff6b6b', atencao: '#f5b544',
    tempo: '#a78bfa', info: '#8cbcff', neutro: '#9a9a9a', dominio: '#3f7f8c',
  };

  // Mapa único de cores por nicho (todos os nichos usados nos funis)
  const NICHO_CORES = {
    WL: '#34d399', DB: '#60a5fa', MM: '#fb923c', ED: '#e879f9', NR: '#a78bfa',
    DA: '#f87171', PT: '#86efac', VL: '#f472b6', TN: '#fbbf24', PU: '#38bdf8',
    RJ: '#fdba74', RE: '#fb7185', PA: '#2dd4bf', CP: '#facc15', LF: '#c4b5fd',
    BP: '#5eead4', FG: '#a3e635', HP: '#f9a8d4', HL: '#67e8f9', LP: '#fcd34d',
  };
  const NICHO_PALETA_EXTRA = ['#93c5fd', '#fca5a5', '#bef264', '#fde68a', '#d8b4fe', '#99f6e4'];
  const NICHOS_LISTA = Object.keys(NICHO_CORES);

  function corNicho(n) {
    const k = String(n || '').toUpperCase();
    if (NICHO_CORES[k]) return NICHO_CORES[k];
    let h = 0;
    for (const ch of k) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return NICHO_PALETA_EXTRA[h % NICHO_PALETA_EXTRA.length];
  }

  function tagNicho(n) {
    if (!n) return '';
    return `<span class="an-tag" style="--c:${corNicho(n)}">${esc(n)}</span>`;
  }

  function opcoesNicho(sel = '') {
    return `<option value="">Todos os nichos</option>` +
      NICHOS_LISTA.map(n => `<option value="${n}"${sel === n ? ' selected' : ''}>${n}</option>`).join('');
  }

  // ── Ícones (SVG de traço, 14px) ───────────────────────────────────────

  const ICON = {
    busca:     '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    historico: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
    editar:    '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    olho:      '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    chevron:   '<path d="m9 6 6 6-6 6"/>',
    seta:      '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>',
    alerta:    '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    play:      '<path d="M7 5v14l11-7Z"/>',
    grade:     '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
    mais:      '<path d="M12 5v14"/><path d="M5 12h14"/>',
    split:     '<path d="M16 3h5v5"/><path d="M8 3H3v5"/><path d="M12 22v-8.3a4 4 0 0 0-1.2-2.8L3 3"/><path d="m15 9 6-6"/>',
    destino:   '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/>',
  };

  function icon(nome, tam = 14) {
    return `<svg class="an-ic" width="${tam}" height="${tam}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICON[nome] || ''}</svg>`;
  }

  function iconBtn(nome, rotulo, attrs = '') {
    return `<button type="button" class="an-icon-btn" aria-label="${esc(rotulo)}" title="${esc(rotulo)}" ${attrs}>${icon(nome)}</button>`;
  }

  function iconLink(nome, rotulo, href) {
    return `<a class="an-icon-btn" href="${esc(href)}" target="_blank" rel="noopener" aria-label="${esc(rotulo)}" title="${esc(rotulo)}">${icon(nome)}</a>`;
  }

  // ── Produto na exibição ───────────────────────────────────────────────
  // Compara ignorando espaços, hífens e caixa; mostra a grafia mais
  // frequente. Genéricos contam como produto desconhecido (só na tela).

  // Mesma comparação do agrupamento (Ofertas.chaveProduto / produtoValido)
  const chaveProduto  = p => Ofertas.chaveProduto(p);
  const produtoValido = p => Ofertas.produtoValido(p);

  // ── Domínio compartilhado (não agrupa ofertas) ────────────────────────

  const infoCompartilhado = dom => _grupoOfertas?.compartilhados?.get(Dominio.chave(dom)) || null;

  function textoCompartilhado(c) {
    const n = c.produtos.length;
    const prods = n ? `usado por ${n} ${n === 1 ? 'produto' : 'produtos'}: ${c.produtos.join(', ')}` : 'sem produto identificado';
    return `${prods}; não agrupa ofertas (${c.motivos.join(', ')})${c.soLimite && Ofertas.LIGAR_MESMO_PRODUTO ? '. Só liga funis do mesmo produto e nicho' : ''}`;
  }

  function seloCompartilhado(dom) {
    const c = infoCompartilhado(dom);
    if (!c) return '';
    return `<span class="an-selo-comp" title="${esc(textoCompartilhado(c))}">compartilhado</span>`;
  }

  let _grafias = new Map();   // chave → grafia mais frequente

  function calcularGrafias(funis) {
    const cont = new Map();
    funis.forEach(f => {
      if (!produtoValido(f.produto)) return;
      const k = chaveProduto(f.produto);
      const g = String(f.produto).trim().replace(/\s+/g, ' ');
      if (!cont.has(k)) cont.set(k, new Map());
      cont.get(k).set(g, (cont.get(k).get(g) || 0) + 1);
    });
    _grafias = new Map();
    cont.forEach((m, k) => {
      let melhor = '', n = 0;
      m.forEach((q, g) => { if (q > n || (q === n && g < melhor)) { melhor = g; n = q; } });
      _grafias.set(k, melhor);
    });
  }

  const nomeProduto = p => _grafias.get(chaveProduto(p)) || String(p ?? '').trim();

  // Produtos distintos (por chave) de uma lista de funis → [nome], mais frequente primeiro
  function produtosDe(funis) {
    const cont = new Map();
    funis.forEach(f => {
      if (!produtoValido(f.produto)) return;
      const k = chaveProduto(f.produto);
      cont.set(k, (cont.get(k) || 0) + 1);
    });
    return [...cont.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => _grafias.get(k) || k);
  }

  // Produtos distintos de uma lista de funis, com o que cada um junta:
  // → [{ chave, nome, nichos: [..], contas: Set(chave conta), doms: Set(dom anúncio), funis: n }]
  // ordenados por nº de funis (desempate: nome)
  function produtosDetalhe(funis) {
    const mapa = new Map();
    funis.forEach(f => {
      if (!produtoValido(f.produto)) return;
      const k = chaveProduto(f.produto);
      if (!mapa.has(k)) mapa.set(k, { chave: k, nome: _grafias.get(k) || nomeProduto(f.produto), nichosCont: new Map(), contas: new Set(), doms: new Set(), funis: 0 });
      const p = mapa.get(k);
      p.funis++;
      if (f.nicho) p.nichosCont.set(f.nicho, (p.nichosCont.get(f.nicho) || 0) + 1);
      p.contas.add(Ofertas.infoConta(f).chave);
      const an = Ofertas.dominioAnuncio(f);
      if (an) p.doms.add(an);
    });
    return [...mapa.values()].map(p => {
      const nichos = [...p.nichosCont.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n]) => n);
      const { nichosCont, ...resto } = p;
      return { ...resto, nichos };
    }).sort((a, b) => b.funis - a.funis || a.nome.localeCompare(b.nome));
  }

  // Produtos de uma oferta (cache por oferta; zera a cada refresh)
  let _produtosOferta = new WeakMap();
  function produtosOferta(o) {
    if (!_produtosOferta.has(o)) _produtosOferta.set(o, produtosDetalhe(o.funis));
    return _produtosOferta.get(o);
  }

  const rotuloProduto = p => `${p.nome}${p.nichos.length ? ' [' + p.nichos.join('/') + ']' : ''}`;

  // Chip de produto na cor do (primeiro) nicho: "COGNICLEAR · MM"
  function chipProduto(p, { comNicho = true } = {}) {
    const n = p.nichos[0];
    const estilo = n ? ` style="--c:${corNicho(n)}"` : '';
    const txt = comNicho && p.nichos.length ? `${p.nome} · ${p.nichos.join('/')}` : p.nome;
    return `<span class="an-chip${n ? ' an-chip--nicho' : ''}"${estilo} title="${esc(rotuloProduto(p))}">${esc(txt)}</span>`;
  }

  function produtosTagsHTML(prods, max = 2) {
    if (!prods.length) return '';
    const vis = prods.slice(0, max).map(p => chipProduto(p, { comNicho: false })).join('');
    const resto = prods.length - max;
    return vis + (resto > 0 ? `<span class="an-chip an-chip--mais" title="${esc(prods.map(rotuloProduto).join(', '))}">+${resto}</span>` : '');
  }

  // Título da linha da oferta: "A [MM] · B [WL]" (máx. 2 + "+N")
  function tituloOfertaHTML(x) {
    const prods = produtosOferta(x.o);
    if (!prods.length) {
      return `<span class="an-nome-15" title="${esc(x.nome)}">${esc(x.nome)}</span>${x.o.nichos.map(tagNicho).join('')}`;
    }
    const todos = prods.map(rotuloProduto).join(' · ');
    const vis = prods.slice(0, 2).map(p =>
      `<span class="an-of-prod"><span class="an-nome-15">${esc(p.nome)}</span>${p.nichos.map(tagNicho).join('')}</span>`)
      .join('<span class="an-of-prod__sep" aria-hidden="true">·</span>');
    const resto = prods.length - 2;
    return `<span class="an-of-prods" title="${esc(todos)}">${vis}${resto > 0 ? `<span class="an-chip an-chip--mais">+${resto}</span>` : ''}</span>`;
  }

  // Nome curto da oferta: primeiro produto + " +N"; sem produto, o
  // título do agrupamento (domínio), trocando produto genérico por domínio.
  function nomeOferta(o) {
    const prods = produtosOferta(o);
    if (prods.length) return prods[0].nome + (prods.length > 1 ? ` +${prods.length - 1}` : '');
    if (o.titulo && produtoValido(o.titulo)) return o.titulo;
    if (o.titulo && !o.produtos.includes(o.titulo)) return o.titulo;
    const fin = [...o.domsFinais.entries()].sort((a, b) => b[1] - a[1])[0];
    if (fin) return fin[0];
    const an = [...o.domsAnuncio.keys()][0];
    return an || '(sem nome)';
  }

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
  // Supabase, em Biblioteca.aplicar) e grava em segundo plano, numa só
  // chamada com todos os campos alterados.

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

  function _cache(tipo) {
    return tipo === 'conta'
      ? (_contasBibliotecaCache || (_contasBibliotecaCache = {}))
      : (_dominiosBibliotecaCache || (_dominiosBibliotecaCache = {}));
  }

  // entrada: { adsAtivos?, adMaisAntigo?, midia? } (valores crus dos campos)
  // → true se gravou (ou não havia mudança), false se a validação recusou
  function salvarBibliotecaCampos(tipo, chave, entradaCrua, nome) {
    const ehConta = tipo === 'conta';
    const cache = _cache(tipo);
    const reg = cache[chave];

    const entrada = {};
    Object.entries(entradaCrua).forEach(([campo, valor]) => {
      if (_mesmoValor(reg, campo, valor)) return;
      entrada[campo] = campo === 'adsAtivos' ? (valor === '' ? 0 : valor) : (valor || null);
    });
    if (!Object.keys(entrada).length) return true;
    if (ehConta && nome && !reg?.nome) entrada.nome = nome;

    const v = Biblioteca.validar(entrada);
    if (!v.ok) { _showToast(v.erro, 4000); return false; }

    cache[chave] = { ...(ehConta ? { nome: reg?.nome ?? null } : {}), ...Biblioteca.aplicar(reg || {}, v.campos) };

    const gravar = ehConta
      ? SupabaseStorage.salvarContaBiblioteca(chave, v.campos)
      : SupabaseStorage.salvarAdsAtivos(chave, v.campos);
    gravar.then(r => { if (r && !r.ok) _showToast('Não foi possível salvar na Biblioteca: ' + r.erro, 5000); })
          .catch(e => { console.error(e); _showToast('Erro ao salvar na Biblioteca.', 4000); });
    return true;
  }

  // Re-renderiza o que mostra dados da Biblioteca (sem reagrupar ofertas)
  function atualizarBlocosBiblioteca() {
    setTimeout(() => {
      const funis = GlobalFilters.filter(_getFunnels());
      renderCabecalho();
      renderIndicadores();
      refreshDomAnuncioList(funis);
      refreshContasList();
      renderOfertasLista();
    }, 0);
  }

  // ── Helpers de domínio ────────────────────────────────────────────────

  // Domínios finais normalizados, sem checkout (Ofertas.dominiosFinais)
  function finalDomains(f) {
    return Ofertas.dominiosFinais(f);
  }

  // ── Séries de 14 dias e variação ──────────────────────────────────────

  const DIAS_SERIE = 14;
  let _dias = [];

  function hoje() { return LinkAnuncio.hoje(); }

  function prepararDias() { _dias = Graficos.ultimosDias(DIAS_SERIE, hoje()); }

  function serieReg(reg) { return Graficos.serieDiaria(reg?.historico, _dias); }

  const nHist = reg => (Array.isArray(reg?.historico) ? reg.historico.length : 0);

  // Nº de dias distintos com checagem (até hoje) somando os registros
  function diasComChecagem(regs) {
    const h = hoje();
    const datas = new Set();
    (regs || []).forEach(r => (r?.historico || []).forEach(x => { if (x?.data && x.data <= h) datas.add(x.data); }));
    return datas.size;
  }

  // → { delta, tipo: 'novo' | 'sobe' | 'cai' | 'igual' | null }
  function variacaoDe(regs, serie) {
    const comDado = regs.filter(Boolean);
    if (!comDado.length) return { delta: null, tipo: null };
    if (comDado.every(r => nHist(r) <= 1)) return { delta: null, tipo: 'novo' };
    const pts = serie.filter(v => v != null);
    let delta;
    if (pts.length >= 2) delta = pts[pts.length - 1] - pts[0];
    else {
      // tudo registrado hoje: compara com o `anterior` do registro
      delta = comDado.reduce((s, r) => {
        const h = r.historico[r.historico.length - 1] || {};
        return s + ((Number(h.novo) || 0) - (h.anterior != null ? Number(h.anterior) || 0 : Number(h.novo) || 0));
      }, 0);
    }
    return { delta, tipo: delta > 0 ? 'sobe' : delta < 0 ? 'cai' : 'igual' };
  }

  function variacaoHTML(v) {
    if (!v || !v.tipo) return '<span class="an-var an-var--neutro">—</span>';
    if (v.tipo === 'novo') return '<span class="an-var an-var--novo" title="Primeiro registro">novo</span>';
    if (v.tipo === 'igual') return '<span class="an-var an-var--neutro" title="Sem mudança em 14 dias">=</span>';
    const txt = v.delta > 0 ? `+${fmtNum(v.delta)}` : `−${fmtNum(Math.abs(v.delta))}`;
    return `<span class="an-var an-var--${v.tipo}" title="Variação em 14 dias">${txt}</span>`;
  }

  const corVar = v => v?.tipo === 'sobe' ? COR.sobe : v?.tipo === 'cai' ? COR.cai : COR.neutro;

  // Tendência nas últimas 3 checagens (datas distintas de registro) até `ateDia`:
  // compara o total da checagem mais recente com o da 3ª mais recente
  // (ou a mais antiga disponível). → 'sobe' | 'cai' | 'igual' | null
  function tendencia3(regs, ateDia) {
    const datas = new Set();
    regs.forEach(r => (r?.historico || []).forEach(h => { if (h?.data && h.data <= ateDia) datas.add(h.data); }));
    const ult = [...datas].sort().slice(-3);
    if (ult.length < 2) return null;
    const total = d => regs.reduce((s, r) => s + (Graficos.serieDiaria(r?.historico, [d])[0] || 0), 0);
    const a = total(ult[0]), b = total(ult[ult.length - 1]);
    return b > a ? 'sobe' : b < a ? 'cai' : 'igual';
  }

  // ── Informações de exibição de uma oferta ─────────────────────────────

  // Registros-fonte da oferta: contas com dado; senão domínios de anúncio com dado
  function fonteOferta(o, idx, contas) {
    const regsC = [];
    o.contas.forEach(c => { const r = c.id ? contas[c.id] : null; if (r) regsC.push(r); });
    if (regsC.length) return { tipo: 'contas', regs: regsC };
    const regsD = [];
    o.domsAnuncio.forEach((_, dom) => { const e = idx.get(dom); if (e) regsD.push(e); });
    return regsD.length ? { tipo: 'dominios', regs: regsD } : { tipo: null, regs: [] };
  }

  // Ofertas com pelo menos um funil no filtro global, com tudo que a tela usa
  function ofertasDoPeriodo() {
    if (!_grupoOfertas) return [];
    const idx    = Ofertas.indiceBiblioteca(_dominiosBibliotecaCache);
    const contas = _contasBibliotecaCache || {};
    const h      = hoje();
    const noPeriodo = new Set(GlobalFilters.filter(_getFunnels()).map(f => f.id));

    const lista = [];
    _grupoOfertas.ofertas.forEach(o => {
      const funisPeriodo = o.funis.filter(f => noPeriodo.has(f.id));
      if (!funisPeriodo.length) return;
      const ads     = Ofertas.adsAtivos(o, idx);
      const adsC    = Ofertas.adsContas(o, contas);
      const adsOrdem = adsC.temDados ? adsC : ads;
      const fonte   = fonteOferta(o, idx, contas);
      const serie   = Graficos.somarSeries(fonte.regs.map(serieReg), _dias.length);
      const antigo  = Ofertas.adMaisAntigo(o, idx, contas);
      lista.push({
        o, funisPeriodo, idx, contas, ads, adsC, adsOrdem, fonte, serie,
        total: adsOrdem.temDados ? adsOrdem.atual : null,
        variacao: variacaoDe(fonte.regs, serie),
        tendencia: tendencia3(fonte.regs, h),
        antigo,
        dias: antigo ? Biblioteca.diasDesde(antigo, h) : null,
        midia: Ofertas.midia(o, idx, contas),
        alertas: agruparAlertas(Ofertas.alertas(o, idx, _grupoOfertas, h, contas), o, h),
        nome: nomeOferta(o),
      });
    });
    return lista;
  }

  // ── Alertas ──────────────────────────────────────────────────────────

  const ALERTA_NIVEL = {
    zerou: 'critico', dadoVelho: 'atencao', catalogo: 'atencao',
    domNovo: 'info', contaNova: 'info', ofertaNova: 'info', idSuspeito: 'atencao', semId: 'atencao',
  };
  const ALERTAS_SO_DETALHE = new Set(['idSuspeito', 'semId']);

  const textoAlerta = a => String(a.texto || '').replace(/[\p{Extended_Pictographic}️]/gu, '').replace(/\s+/g, ' ').trim();
  const textoAlertaCompleto = a => textoAlerta(a) + (a.nomes?.length ? ': ' + a.nomes.join(', ') : '');

  const DIAS_OFERTA_NOVA = 7;

  // "domínio novo"/"conta nova" viram um chip só cada ("3 domínios novos");
  // oferta com menos de 7 dias: tudo nela é novo → chip único "oferta nova".
  function agruparAlertas(alertas, o, h) {
    const idade = o.primeiro ? Biblioteca.diasDesde(o.primeiro, h) : null;
    const ofertaNova = idade != null && idade < DIAS_OFERTA_NOVA;
    const doms = [], contas = [], out = [];
    alertas.forEach(a => {
      const t = textoAlerta(a);
      if (a.tipo === 'domNovo') doms.push(t.replace(/^domínio novo:\s*/i, ''));
      else if (a.tipo === 'contaNova') contas.push(t.replace(/^conta nova:\s*/i, ''));
      else out.push(a);
    });
    if (ofertaNova) {
      out.unshift({ tipo: 'ofertaNova', texto: 'oferta nova', nomes: [], detalhe: `primeiro funil em ${fmtDataCompleta(o.primeiro)}` });
      return out;
    }
    if (doms.length) out.push({ tipo: 'domNovo', texto: doms.length === 1 ? '1 domínio novo' : `${doms.length} domínios novos`, nomes: doms });
    if (contas.length) out.push({ tipo: 'contaNova', texto: contas.length === 1 ? '1 conta nova' : `${contas.length} contas novas`, nomes: contas });
    return out;
  }

  // comNomes: no detalhe, mostra os nomes junto do texto
  function chipAlerta(a, comNomes = false) {
    const titulo = esc(textoAlertaCompleto(a) + (a.detalhe ? ` (${a.detalhe})` : ''));
    const t = esc(comNomes ? textoAlertaCompleto(a) : textoAlerta(a));
    return `<span class="an-alerta an-alerta--${ALERTA_NIVEL[a.tipo] || 'info'}${comNomes ? ' an-alerta--longo' : ''}" title="${titulo}">${t}</span>`;
  }

  function chipsAlertas(alertas, max = 2) {
    if (!alertas.length) return '<span class="an-muted">—</span>';
    const vis = alertas.slice(0, max).map(a => chipAlerta(a)).join('');
    const resto = alertas.length - max;
    return vis + (resto > 0
      ? `<span class="an-alerta an-alerta--mais" title="${esc(alertas.slice(max).map(textoAlertaCompleto).join(' · '))}">+${resto}</span>` : '');
  }

  // ── Mídia ────────────────────────────────────────────────────────────

  const MIDIA = {
    video:    { ic: 'play',  txt: 'Vídeo',    cor: COR.destaque },
    catalogo: { ic: 'grade', txt: 'Catálogo', cor: COR.atencao },
    misto:    { ic: 'mais',  txt: 'Misto',    cor: COR.tempo },
  };

  function seloMidia(m) {
    const d = MIDIA[m];
    if (!d) return '<span class="an-muted" aria-label="Sem mídia">—</span>';
    return `<span class="an-midia" style="--c:${d.cor}">${icon(d.ic, 12)}${d.txt}</span>`;
  }

  // ── Datas ────────────────────────────────────────────────────────────

  function fmtData(d) {
    if (!d) return '—';
    const p = d.split('-');
    return p.length === 3 ? `${p[2]}/${p[1]}` : d;
  }

  function fmtDataCompleta(d) {
    if (!d) return '—';
    const p = d.split('-');
    return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : d;
  }

  function haDiasTxt(data) {
    const d = Biblioteca.diasDesde(data);
    if (d == null) return '';
    return d === 0 ? 'hoje' : d === 1 ? 'há 1 dia' : `há ${d} dias`;
  }

  const diasTxt = d => d == null ? '—' : d === 1 ? '1 dia' : `${d} dias`;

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
      const fmt = v => v > 0 ? `${s} ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '—';
      const roas = Storage.calcRoas(t.gasto, t.conversao);
      return `
        <div class="an-mini-kpi"><div class="an-mini-kpi__val" style="color:${COR.cai}">${esc(fmt(t.gasto))}</div><div class="an-rotulo">gasto total ${esc(moeda)}</div></div>
        <div class="an-mini-kpi"><div class="an-mini-kpi__val" style="color:${COR.sobe}">${esc(fmt(t.conversao))}</div><div class="an-rotulo">conversão total ${esc(moeda)}</div></div>
        <div class="an-mini-kpi"><div class="an-mini-kpi__val" style="color:${Storage.corRoas(roas)}">${Storage.fmtRoas(roas)}</div><div class="an-rotulo">ROAS ${esc(moeda)}</div></div>`;
    }).join('');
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

  // ── Linha de funil (lista de funis) ───────────────────────────────────

  function funilRowHtml(f) {
    const meta = [
      fmtData(f.data),
      f.nicho   || '',
      produtoValido(f.produto) ? nomeProduto(f.produto) : '',
      f.views   ? Parser.formatViews(f.views) : '',
      f.famoso  === 'sim' ? 'Famoso' : (f.famoso === 'nao' ? 'Não famoso' : ''),
    ].filter(Boolean).map(esc).join(' · ');

    const perf = renderPerfIndividual(f);
    const url  = (f.urlAnuncioFull || f.urlAnuncio)
      ? `<a class="af-funil-link" href="${esc(f.urlAnuncioFull || f.urlAnuncio)}" target="_blank" rel="noopener">Ver anúncio</a>`
      : '';

    return `<div class="af-funil-row an-funil" data-funnel-id="${esc(f.id)}">
      <span class="af-funil-meta">${f.conta ? `<strong>${esc(f.conta)}</strong> · ` : ''}${meta}</span>
      ${perf}${url}
      ${iconBtn('olho', 'Ver detalhes do funil', `onclick="abrirDetalhe('${esc(f.id)}')"`)}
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

  // ── Componentes das buscas ────────────────────────────────────────────

  function metricsHtml(metrics, extraHtml = '') {
    return `<div class="an-mini-kpis">
      ${metrics.map(m => `
        <div class="an-mini-kpi">
          <div class="an-mini-kpi__val">${m.val}</div>
          <div class="an-rotulo">${esc(m.lbl)}</div>
        </div>`).join('')}
      ${extraHtml}
    </div>`;
  }

  function listHtml(items) {
    if (!items.length) return '<p class="an-vazio">Nenhum resultado.</p>';
    return `<div class="an-res-lista">
      ${items.map(item => {
        const perfHtml = renderTotaisPerf(item.funnels || []);
        const hasBody  = (item.funnels || []).length > 0;
        const bodyHtml = hasBody ? item.funnels.map(funilRowHtml).join('') : '';

        const titleEl = item.titleFunnelId
          ? `<span class="an-res__titulo conta-clicavel" data-funnel-id="${esc(item.titleFunnelId)}">${esc(item.title)}</span>`
          : `<span class="an-res__titulo">${esc(item.title)}</span>`;

        const pillsHtml = item.pills.map(p => {
          if (typeof p === 'string') return `<span class="an-chip">${esc(p)}</span>`;
          return p.funnelId
            ? `<span class="an-chip conta-clicavel" data-funnel-id="${esc(p.funnelId)}">${esc(p.label)}</span>`
            : `<span class="an-chip">${esc(p.label)}</span>`;
        }).join('');

        return `
        <div class="an-res${hasBody ? ' an-res--expansivel' : ''}">
          <div class="an-res__cab">
            <div class="an-res__linha">
              ${titleEl}
              ${hasBody ? `<span class="an-res__toggle">${icon('chevron')}</span>` : ''}
            </div>
            <div class="an-res__meta">${pillsHtml}${perfHtml}</div>
          </div>
          ${hasBody ? `<div class="an-res__corpo">${bodyHtml}</div>` : ''}
        </div>`;
      }).join('')}
    </div>`;
  }

  function twoColHtml(leftTitle, leftItems, rightTitle, rightItems) {
    return `<div class="an-res-2col">
      <div><div class="an-rotulo an-rotulo--bloco">${esc(leftTitle)}</div>${listHtml(leftItems)}</div>
      <div><div class="an-rotulo an-rotulo--bloco">${esc(rightTitle)}</div>${listHtml(rightItems)}</div>
    </div>`;
  }

  // ── Delegação de eventos (buscas e listas de funis) ───────────────────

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

    const header = e.target.closest('.an-res--expansivel .an-res__cab');
    if (header) header.closest('.an-res').classList.toggle('an-res--aberto');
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
      el.innerHTML = '<p class="an-vazio">Nenhum resultado para esta busca.</p>';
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
      el.innerHTML = '<p class="an-vazio">Nenhum resultado para esta busca.</p>';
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
      el.innerHTML = '<p class="an-vazio">Nenhum resultado para esta busca.</p>';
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

  // ── Cabeçalho ─────────────────────────────────────────────────────────

  function ultimaChecagemGeral() {
    let melhor = '';
    [_dominiosBibliotecaCache, _contasBibliotecaCache].forEach(cache => {
      Object.values(cache || {}).forEach(r => (r?.historico || []).forEach(h => {
        if (!h?.data) return;
        const k = `${h.data} ${h.hora || ''}`.trim();
        if (k > melhor) melhor = k;
      }));
    });
    return melhor;
  }

  function renderCabecalho() {
    const el = document.getElementById('an-sub');
    if (!el) return;
    const de = GlobalFilters.de, ate = GlobalFilters.ate;
    const periodo = de || ate
      ? `${de ? fmtDataCompleta(de) : 'início'} a ${ate ? fmtDataCompleta(ate) : 'hoje'}`
      : 'Todo o período';
    const nicho = GlobalFilters.nicho ? `Nicho ${GlobalFilters.nicho}` : 'Todos os nichos';
    const ult = ultimaChecagemGeral();
    let ultTxt = 'sem checagens na Biblioteca';
    if (ult) {
      const [d, hora] = ult.split(' ');
      ultTxt = `última checagem ${fmtDataCompleta(d)}${hora ? ' às ' + hora : ''} (${haDiasTxt(d)})`;
    }
    el.innerHTML = [periodo, nicho, ultTxt].map(t => `<span>${esc(t)}</span>`).join('<span class="an-sep" aria-hidden="true">·</span>');
  }

  // ── Indicadores ───────────────────────────────────────────────────────

  function mediana(nums) {
    if (!nums.length) return null;
    const s = [...nums].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
  }

  // Valores atuais e séries de 14 dias dos 5 indicadores
  function calcularIndicadores(base) {
    const atual = {
      ativas:   base.filter(x => (x.total || 0) > 0).length,
      sobe:     base.filter(x => x.tendencia === 'sobe').length,
      cai:      base.filter(x => x.tendencia === 'cai').length,
      ads:      base.reduce((s, x) => s + (x.total || 0), 0),
      mediana:  mediana(base.filter(x => x.dias != null).map(x => x.dias)),
    };
    const series = { ativas: [], sobe: [], cai: [], ads: [], mediana: [] };
    _dias.forEach((d, i) => {
      let ativas = 0, sobe = 0, cai = 0, ads = null;
      const diasAntigo = [];
      base.forEach(x => {
        const v = x.serie[i];
        if (v != null) { ads = (ads || 0) + v; if (v > 0) ativas++; }
        const t = tendencia3(x.fonte.regs, d);
        if (t === 'sobe') sobe++; else if (t === 'cai') cai++;
        if (x.antigo && x.antigo <= d) diasAntigo.push(Graficos.diasEntre(x.antigo, d));
      });
      series.ativas.push(ativas); series.sobe.push(sobe); series.cai.push(cai);
      series.ads.push(ads); series.mediana.push(mediana(diasAntigo));
    });
    return { atual, series };
  }

  function renderIndicadores() {
    const el = document.getElementById('an-indicadores');
    if (!el) return;
    const base = ofertasDoPeriodo();
    const { atual, series } = calcularIndicadores(base);
    const card = (k, rotulo, valor, legenda, cor, filtro) => {
      const tag = filtro ? 'button' : 'div';
      const attrs = filtro ? ` type="button" data-kpi-filtro="${filtro}" aria-label="${esc(rotulo)}: ${esc(String(valor))}. Filtrar ofertas"` : '';
      return `<${tag} class="an-kpi${filtro ? ' an-kpi--clicavel' : ''}${filtro && _ofertaSeg === filtro ? ' an-kpi--ativo' : ''}" data-kpi="${k}"${attrs} style="--c:${cor}">
        <span class="an-rotulo">${esc(rotulo)}</span>
        <span class="an-kpi__val">${esc(String(valor))}</span>
        <span class="an-kpi__leg">${esc(legenda)}</span>
        <span class="an-kpi__spark">${Graficos.sparkline(series[k], { w: 120, h: 30, cor })}</span>
      </${tag}>`;
    };
    el.innerHTML = [
      card('ativas', 'Ofertas ativas', fmtNum(atual.ativas), `de ${fmtNum(base.length)} ofertas no período`, COR.destaque),
      card('sobe', 'Escalando', fmtNum(atual.sobe), 'total subiu nas últimas 3 checagens', COR.sobe, 'sobe'),
      card('cai', 'Caindo', fmtNum(atual.cai), 'total caiu nas últimas 3 checagens', COR.cai, 'cai'),
      card('ads', 'Ads ativos', fmtNum(atual.ads), 'soma por contas (ou domínios)', COR.destaque),
      card('mediana', 'Ativo há (mediana)', atual.mediana == null ? '—' : diasTxt(atual.mediana), 'desde o ad mais antigo', COR.tempo),
    ].join('');
  }

  // ── BLOCO OFERTAS ─────────────────────────────────────────────────────

  const ORDEM_COLUNA = {
    oferta: ['recente', 'antigo'], ads: ['ads'], var: ['crescimento'],
    antigo: ['ad-antigo'], contas: ['contas'],
  };
  const ORDEM_TITULO = {
    recente: 'Cadastro mais recente', antigo: '1º cadastro mais antigo', ads: 'Ads ativos',
    crescimento: 'Crescimento', 'ad-antigo': 'Ad mais antigo', contas: 'Nº de contas',
  };

  function renderOfertas() {
    const el = document.getElementById('analise-ofertas');
    if (!el) return;
    if (!el.dataset.pronto) {
      el.dataset.pronto = '1';
      el.innerHTML = `
        <div class="an-of-barra">
          <h2 class="an-bloco-titulo">Ofertas <span class="an-contador" id="oferta-contador"></span></h2>
          <input type="search" id="oferta-busca" class="an-input an-of-busca" autocomplete="off"
                 placeholder="Buscar domínio, conta, ID ou produto" aria-label="Buscar ofertas">
          <div class="an-seg" id="oferta-seg" role="group" aria-label="Filtrar ofertas"></div>
          <select id="oferta-nicho" class="an-select" aria-label="Nicho">${opcoesNicho()}</select>
        </div>
        <div id="oferta-lista"></div>`;
    }
    renderOfertasLista();
  }

  // Lista com busca, nicho e segmento aplicados, já ordenada (lógica da Fase 2)
  function ofertasVisiveis(base = ofertasDoPeriodo()) {
    const busca = (document.getElementById('oferta-busca')?.value || '').trim().toLowerCase();
    const nicho = document.getElementById('oferta-nicho')?.value || '';
    const ordem = _ofertaOrdem;

    const filtrada = base.filter(x => {
      const { o, funisPeriodo } = x;
      // nicho/busca valem para qualquer produto ou nicho da oferta
      const prods = produtosOferta(o);
      if (nicho && !o.nichos.includes(nicho) && !funisPeriodo.some(f => f.nicho === nicho)) return false;
      if (busca) {
        const hay = [
          ...o.domsAnuncio.keys(), ...o.domsFinais.keys(), ...o.produtos, o.titulo, x.nome,
          ...prods.map(p => p.nome),
          ...[...o.contas.values()].flatMap(c => [c.nome, c.id]),
        ].join(' ').toLowerCase();
        if (!hay.includes(busca)) return false;
      }
      return true;
    });

    const contagem = {
      todas: filtrada.length,
      sobe: filtrada.filter(x => x.tendencia === 'sobe').length,
      cai: filtrada.filter(x => x.tendencia === 'cai').length,
      alertas: filtrada.filter(x => x.alertas.length).length,
    };

    const lista = filtrada.filter(x =>
      _ofertaSeg === 'sobe' ? x.tendencia === 'sobe'
      : _ofertaSeg === 'cai' ? x.tendencia === 'cai'
      : _ofertaSeg === 'alertas' ? x.alertas.length > 0
      : true);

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
    return { lista, contagem };
  }

  function segmentoHTML(contagem) {
    const b = (k, txt, n) => `<button type="button" class="an-seg__btn${_ofertaSeg === k ? ' is-ativo' : ''}" data-oferta-seg="${k}" aria-pressed="${_ofertaSeg === k}">${txt}${n != null ? ` <span class="an-seg__n">${fmtNum(n)}</span>` : ''}</button>`;
    return b('todas', 'Todas') +
      b('sobe', '<span class="an-cor-sobe" aria-hidden="true">▲</span> Escalando', contagem.sobe) +
      b('cai', '<span class="an-cor-cai" aria-hidden="true">▼</span> Caindo', contagem.cai) +
      b('alertas', 'Com alertas', contagem.alertas);
  }

  function cabecalhoOfertasHTML() {
    const col = (k, txt, extra = '') => {
      if (!ORDEM_COLUNA[k]) return `<div class="an-of-th ${extra}" role="columnheader">${txt}</div>`;
      const ativo = ORDEM_COLUNA[k].includes(_ofertaOrdem);
      const titulo = ativo ? ORDEM_TITULO[_ofertaOrdem] : ORDEM_TITULO[ORDEM_COLUNA[k][0]];
      return `<div class="an-of-th ${extra}" role="columnheader" aria-sort="${ativo ? 'descending' : 'none'}">
        <button type="button" class="an-of-ordem${ativo ? ' is-ativo' : ''}" data-oferta-col="${k}" title="Ordenar: ${esc(titulo)}">${txt}${ativo ? ` <span class="an-of-ordem__seta" aria-hidden="true">▾</span>` : ''}</button>
      </div>`;
    };
    return `<div class="an-of-row an-of-head" role="row">
      ${col('oferta', 'Oferta')}${col('ads', 'Ads ativos')}${col('var', 'Últimos 14 dias')}${col('antigo', 'Ativo há')}
      ${col('midia', 'Mídia')}${col('contas', 'Contas · Dom.')}${col('alertas', 'Alertas')}<div class="an-of-th" role="columnheader"><span class="an-sr">Abrir</span></div>
    </div>`;
  }

  function pontosHTML(n, forma) {
    const vis = Math.min(n, 8);
    const pts = Array.from({ length: vis }, () => `<span class="an-pt an-pt--${forma}"></span>`).join('');
    return pts + (n > 8 ? '<span class="an-pt-mais">8+</span>' : '') + (n === 0 ? '<span class="an-muted">0</span>' : '');
  }

  function renderOfertasLista() {
    const el = document.getElementById('oferta-lista');
    if (!el) return;
    const { lista, contagem } = ofertasVisiveis();
    const segEl = document.getElementById('oferta-seg');
    if (segEl) segEl.innerHTML = segmentoHTML(contagem);
    const contEl = document.getElementById('oferta-contador');
    if (contEl) contEl.textContent = fmtNum(lista.length);

    if (!lista.length) {
      el.innerHTML = '<p class="an-vazio">Nenhuma oferta para os filtros atuais.</p>';
      return;
    }
    const maxC = Math.max(0, ...lista.map(x => x.adsC.temDados ? x.adsC.atual : 0));
    const maxD = Math.max(0, ...lista.map(x => x.ads.temDados ? x.ads.atual : 0));
    const { items, page, totalPages, total } = Pagination.paginate(lista, _pgOfertas, _perOfertas);
    _pgOfertas = page;
    el.innerHTML = `<div class="an-tabela-scroll"><div class="an-ofertas" role="table" aria-label="Ofertas">
        ${cabecalhoOfertasHTML()}
        ${items.map(x => ofertaLinhaHTML(x, maxC, maxD)).join('')}
      </div></div>` +
      Pagination.controlsHTML(page, totalPages, total, _perOfertas, 'ofertas');
    ajustarLarguraDetalhe();
  }

  // O detalhe aberto acompanha a largura visível quando a tabela rola na horizontal
  function ajustarLarguraDetalhe() {
    const sc = document.querySelector('#oferta-lista .an-tabela-scroll');
    if (sc) sc.style.setProperty('--an-scroll-w', sc.clientWidth + 'px');
  }

  function ofertaLinhaHTML(x, maxC, maxD) {
    const { o, funisPeriodo, ads, adsC } = x;
    const aberta = _ofertasAbertas.has(o.chave);
    const plat = o.plataformas.length ? `checkout ${o.plataformas.join(', ')} · ` : '';
    const sub = `${plat}${funisPeriodo.length} ${funisPeriodo.length === 1 ? 'funil' : 'funis'} no período`;

    let adsHtml;
    if (adsC.temDados) {
      adsHtml = `<div class="an-num an-num--18">${fmtNum(adsC.atual)}</div>
        <div class="an-mini">contas · ${ads.temDados ? fmtNum(ads.atual) : '—'} dom.</div>
        ${Graficos.barra(Graficos.pctRaiz(adsC.atual, maxC), COR.destaque, 6)}
        ${Graficos.barra(ads.temDados ? Graficos.pctRaiz(ads.atual, maxD) : 0, COR.dominio, 3)}`;
    } else if (ads.temDados) {
      adsHtml = `<div class="an-num an-num--18">${fmtNum(ads.atual)}</div>
        <div class="an-mini">domínios</div>
        ${Graficos.barra(0, COR.destaque, 6)}
        ${Graficos.barra(Graficos.pctRaiz(ads.atual, maxD), COR.dominio, 3)}`;
    } else {
      adsHtml = '<div class="an-num an-num--18 an-muted">—</div><div class="an-mini">sem checagem</div>';
    }

    const alertasLinha = x.alertas.filter(a => !ALERTAS_SO_DETALHE.has(a.tipo));
    const doms = o.domsAnuncio.size;

    return `<div class="an-of-item${aberta ? ' is-aberta' : ''}" data-oferta="${esc(o.chave)}">
      <div class="an-of-row an-of-linha" role="row" tabindex="0" data-oferta-toggle="${esc(o.chave)}" aria-expanded="${aberta}">
        <div class="an-of-td an-of-nome" role="cell">
          <div class="an-of-nome__topo">${tituloOfertaHTML(x)}</div>
          <div class="an-mini an-ellipsis" title="${esc(sub)}">${esc(sub)}</div>
        </div>
        <div class="an-of-td" role="cell">${adsHtml}</div>
        <div class="an-of-td an-of-spark" role="cell">${Graficos.sparkline(x.serie, { w: 100, h: 34, cor: corVar(x.variacao), checagens: diasComChecagem(x.fonte.regs) })}${variacaoHTML(x.variacao)}</div>
        <div class="an-of-td" role="cell">
          ${x.dias == null ? '<span class="an-muted">—</span>' : `<div class="an-of-dias">${esc(diasTxt(x.dias))}</div>${Graficos.barra(Math.min(100, x.dias / 120 * 100), COR.tempo, 4)}`}
        </div>
        <div class="an-of-td" role="cell">${seloMidia(x.midia)}</div>
        <div class="an-of-td an-of-pontos" role="cell" aria-label="${o.contas.size} contas, ${doms} domínios de anúncio">
          <div class="an-pontos" title="${o.contas.size} conta(s)">${pontosHTML(o.contas.size, 'conta')}</div>
          <div class="an-pontos" title="${doms} domínio(s) de anúncio">${pontosHTML(doms, 'dom')}</div>
        </div>
        <div class="an-of-td an-of-alertas" role="cell">${chipsAlertas(alertasLinha)}</div>
        <div class="an-of-td an-of-chev" role="cell">${icon('chevron')}</div>
      </div>
      ${aberta ? ofertaDetalheHTML(x) : ''}
    </div>`;
  }

  // Tons de ciano para as linhas das contas
  const TONS_CIANO = ['#00d4ff', '#5ee6ff', '#00a3c4', '#9eefff', '#0089a8', '#38bdf8', '#7dd3fc'];

  function zerado(reg) {
    if (!reg) return false;
    const h = reg.historico || [];
    return (Number(reg.adsAtivos) || 0) === 0 && h.some(x => Number(x.novo) > 0 || Number(x.anterior) > 0);
  }

  function ofertaDetalheHTML(x) {
    const { o, idx, contas: cache } = x;
    const contas = [...o.contas.values()].sort((a, b) => b.funis.length - a.funis.length);
    const doms = [...o.domsAnuncio.values()].sort((a, b) => b.funis.length - a.funis.length);
    const prods = produtosOferta(o);
    const chipsProdutos = lista => lista.length ? `<div class="an-chips an-det-prods">${lista.map(p => chipProduto(p)).join('')}</div>` : '';

    const series = [];
    const regsGrafico = [];
    contas.forEach((c, i) => {
      const reg = c.id ? cache[c.id] : null;
      if (reg) { series.push({ nome: `Conta ${c.nome}`, cor: TONS_CIANO[i % TONS_CIANO.length], valores: serieReg(reg) }); regsGrafico.push(reg); }
    });
    doms.forEach(d => {
      const e = idx.get(d.dom);
      if (e) { series.push({ nome: d.dom, cor: (e.adsAtivos > 0 ? COR.sobe : COR.cai), valores: serieReg(e) }); regsGrafico.push(e); }
    });

    const contasHtml = contas.map(c => {
      const reg = c.id ? cache[c.id] : null;
      const selo = c.status === 'suspeito'
        ? `<span class="an-aviso" title="ID fora do padrão (14 a 17 dígitos)">${icon('alerta', 12)} ID suspeito</span>`
        : c.status === 'semId' ? `<span class="an-aviso">${icon('alerta', 12)} sem ID</span>` : '';
      const v = reg ? variacaoDe([reg], serieReg(reg)) : null;
      return `<li class="an-det-item">
        <div class="an-det-item__nome"><span class="an-ellipsis" title="${esc(c.nome)}">${esc(c.nome)}</span>
          <span class="an-det-item__dir"><strong class="an-num">${reg ? fmtNum(reg.adsAtivos) : '—'}</strong>${variacaoHTML(v)}
          ${c.status === 'ok' ? iconLink('busca', 'Ver anúncios ativos da página na Biblioteca', Ofertas.urlBibliotecaPagina(c.id)) : ''}</span></div>
        <div class="an-det-item__sub">${c.id ? `<code class="an-mono">${esc(c.id)}</code>` : ''}${selo}<span class="an-muted">${c.funis.length} funil(s)</span></div>
        ${chipsProdutos(prods.filter(p => p.contas.has(c.chave)))}
      </li>`;
    }).join('');

    const domsHtml = doms.length ? doms.map(d => {
      const e = idx.get(d.dom);
      const z = zerado(e);
      const v = e ? variacaoDe([e], serieReg(e)) : null;
      return `<li class="an-det-item${z ? ' is-zerado' : ''}">
        <div class="an-det-item__nome"><span class="an-det-dom-wrap"><span class="an-ellipsis an-det-dom" title="${esc(d.dom)}">${esc(d.dom)}</span>${seloCompartilhado(d.dom)}</span>
          <span class="an-det-item__dir"><strong class="an-num">${e ? fmtNum(e.adsAtivos) : '—'}</strong>${variacaoHTML(v)}
          ${iconLink('busca', 'Buscar na Biblioteca de Anúncios', libDominioUrl(d.dom))}
          ${iconBtn('historico', 'Ver histórico de ads ativos', `data-hist-dom="${esc(e ? e.chave : d.bruto)}"`)}</span></div>
        <div class="an-det-item__sub"><span class="an-muted">${d.funis.length} funil(s)${z ? ' · zerou' : ''}</span></div>
        ${chipsProdutos(prods.filter(p => p.doms.has(d.dom)))}
      </li>`;
    }).join('') : '<li class="an-muted">Nenhum domínio de anúncio.</li>';

    const finais = [...o.domsFinais.entries()].sort((a, b) => b[1] - a[1]);
    const chipsDestino = finais.map(([d, n]) => {
      const c = infoCompartilhado(d);
      return c
        ? `<span class="an-chip an-chip--comp" title="${esc(`${n} funil(s) · compartilhado: ${textoCompartilhado(c)}`)}">${esc(d)}</span>`
        : `<span class="an-chip" title="${n} funil(s)">${esc(d)}</span>`;
    }).join('') +
      o.checkouts.map(u => `<a class="an-chip an-chip--checkout" href="${esc(/^https?:\/\//i.test(u) ? u : 'https://' + u)}" target="_blank" rel="noopener" title="${esc(u)}">${esc(Dominio.chave(u) || u)}</a>`).join('');
    const funisAbertos = _ofertasFunisAbertos.has(o.chave);
    const ligAbertas = _ofertasLigacoesAbertas.has(o.chave);

    const plural = (n, um, varios) => `${fmtNum(n)} ${n === 1 ? um : varios}`;
    const produtosCard = prods.length >= 2 ? `<div class="an-det-card">
            <div class="an-rotulo an-rotulo--bloco">Produtos</div>
            <ul class="an-det-lista">${prods.map(p => `<li class="an-det-item">
              <div class="an-det-item__nome"><span class="an-det-prod">${p.nichos.map(tagNicho).join('')}<span class="an-ellipsis" title="${esc(p.nome)}">${esc(p.nome)}</span></span></div>
              <div class="an-det-item__sub"><span class="an-muted">${plural(p.contas.size, 'conta', 'contas')} · ${fmtNum(p.doms.size)} dom. · ${plural(p.funis, 'funil', 'funis')}</span></div>
            </li>`).join('')}</ul>
          </div>` : '';

    const grafico = diasComChecagem(regsGrafico) < 2
      ? Graficos.pontosUltimoDia(series, _dias, { aviso: 'O gráfico aparece a partir da 2ª checagem em dias diferentes' })
      : Graficos.linhas(series, _dias);

    return `<div class="an-of-detalhe">
      <div class="an-of-detalhe__grid">
        <div class="an-det-card">
          <div class="an-rotulo an-rotulo--bloco">Ads ativos · últimos 14 dias</div>
          ${grafico}
          ${x.alertas.length ? `<div class="an-rotulo an-rotulo--bloco">Alertas</div><div class="an-det-alertas">${x.alertas.map(a => chipAlerta(a, true)).join('')}</div>` : ''}
        </div>
        <div class="an-det-col">
          ${produtosCard}
          <div class="an-det-card"><div class="an-rotulo an-rotulo--bloco">Contas</div><ul class="an-det-lista">${contasHtml}</ul></div>
          <div class="an-det-card"><div class="an-rotulo an-rotulo--bloco">Domínios de anúncio</div><ul class="an-det-lista">${domsHtml}</ul></div>
          <div class="an-det-card">
            <div class="an-rotulo an-rotulo--bloco">Destino e checkout</div>
            <div class="an-chips">${chipsDestino || '<span class="an-muted">—</span>'}</div>
            <div class="an-det-acoes">
              <button type="button" class="an-link" data-oferta-funis="${esc(o.chave)}" aria-expanded="${funisAbertos}">${o.funis.length} ${o.funis.length === 1 ? 'funil' : 'funis'} →</button>
              ${o.funis.length > 1 ? `<button type="button" class="an-link an-link--discreto" data-oferta-ligacoes="${esc(o.chave)}" aria-expanded="${ligAbertas}">Por que estão juntas?</button>` : ''}
            </div>
          </div>
        </div>
      </div>
      ${ligAbertas ? ligacoesHTML(o) : ''}
      ${funisAbertos ? `<div class="an-det-funis">${o.funis.map(funilRowHtml).join('')}</div>` : ''}
    </div>`;
  }

  function libDominioUrl(dom) {
    const d = String(dom || '').toLowerCase().replace(/^www\./i, '');
    return `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=ALL&q=${encodeURIComponent(d)}&search_type=keyword_unordered`;
  }

  // Filtra a lista de Ofertas pelo domínio e rola até ela
  function buscarOfertasPorDominio(dom) {
    _ofertaSeg = 'todas';
    const busca = document.getElementById('oferta-busca'); if (busca) busca.value = dom;
    const nicho = document.getElementById('oferta-nicho'); if (nicho) nicho.value = '';
    _pgOfertas = 1;
    renderOfertasLista();
    renderIndicadores();
    document.getElementById('analise-ofertas')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // Leva até a oferta: limpa filtros locais que a escondem, acha a página, abre e destaca
  function irParaOferta(chave) {
    let { lista } = ofertasVisiveis();
    if (!lista.some(x => x.o.chave === chave)) {
      _ofertaSeg = 'todas';
      const busca = document.getElementById('oferta-busca'); if (busca) busca.value = '';
      const nicho = document.getElementById('oferta-nicho'); if (nicho) nicho.value = '';
      ({ lista } = ofertasVisiveis());
    }
    const pos = lista.findIndex(x => x.o.chave === chave);
    if (pos < 0) { _showToast('Essa oferta não tem funis no período filtrado.', 3000); return; }
    _pgOfertas = Math.floor(pos / _perOfertas) + 1;
    _ofertasAbertas.add(chave);
    renderOfertasLista();
    renderIndicadores();
    const item = document.querySelector(`.an-of-item[data-oferta="${CSS.escape(chave)}"]`);
    if (!item) return;
    item.scrollIntoView({ behavior: 'smooth', block: 'start' });
    item.classList.add('is-destaque');
    setTimeout(() => item.classList.remove('is-destaque'), 1500);
  }

  // "Por que estão juntas?": ligações funil A ↔ funil B, agrupadas por domínio
  function ligacoesHTML(o) {
    const lig = o.ligacoes || [];
    const rotulo = f => [f.conta ? Ofertas.infoConta(f).nome : '(sem conta)', produtoValido(f.produto) ? nomeProduto(f.produto) : null, f.nicho || null, fmtData(f.data)]
      .filter(Boolean).join(' · ');
    const funil = f => `<button type="button" class="an-lig__funil" onclick="abrirDetalhe('${esc(f.id)}')" title="Ver detalhes do funil">${esc(rotulo(f))}</button>`;
    if (!lig.length) return `<div class="an-det-lig"><p class="an-muted">Sem ligações: a oferta tem um funil só, ou só domínios compartilhados.</p></div>`;
    const porDom = new Map();
    lig.forEach(l => { if (!porDom.has(l.dominio)) porDom.set(l.dominio, []); porDom.get(l.dominio).push(l); });
    const blocos = [...porDom.entries()].sort((a, b) => b[1].length - a[1].length).map(([dom, ls]) => `
      <li class="an-lig">
        <div class="an-lig__dom">via <strong>${esc(dom)}</strong>${ls[0].mesmoProduto ? ` ${seloCompartilhado(dom)} <span class="an-muted">só funis do mesmo produto e nicho ·</span>` : ''} <span class="an-muted">${ls.length} ${ls.length === 1 ? 'ligação' : 'ligações'}</span></div>
        <ul class="an-lig__lista">${ls.map(l => `<li>${funil(l.a)}<span class="an-lig__seta" aria-label="ligado a">↔</span>${funil(l.b)}</li>`).join('')}</ul>
      </li>`).join('');
    return `<div class="an-det-lig">
      <div class="an-rotulo an-rotulo--bloco">Por que estão juntas? · ${lig.length} ${lig.length === 1 ? 'ligação' : 'ligações'} por ${porDom.size} ${porDom.size === 1 ? 'domínio' : 'domínios'}</div>
      <p class="an-mini">Dois funis ficam na mesma oferta quando têm o mesmo domínio exclusivo (de anúncio ou final). Domínio compartilhado não junta produtos diferentes: só liga funis do mesmo produto e nicho (redes, sites genéricos e valores inválidos não ligam nada).</p>
      <ul class="an-lig-blocos">${blocos}</ul>
    </div>`;
  }

  // Domínio em mais de uma oferta: "N ofertas" (filtra a lista de Ofertas pelo domínio)
  function pillOfertasDominioHTML(dom) {
    const lista = _grupoOfertas?.ofertasPorDominioAnuncio?.get(Dominio.chave(dom)) || [];
    if (lista.length <= 1) return pillOfertaHTML(lista[0]);
    const nomes = lista.map(nomeOferta).join(', ');
    return `<button type="button" class="an-pill-oferta" data-buscar-oferta="${esc(Dominio.chave(dom))}" title="Ver as ${lista.length} ofertas com este domínio: ${esc(nomes)}"><span class="an-ellipsis">${lista.length} ofertas</span>${icon('seta', 11)}</button>`;
  }

  function pillOfertaHTML(oferta) {
    if (!oferta) return '';
    const nome = nomeOferta(oferta);
    return `<button type="button" class="an-pill-oferta" data-ir-oferta="${esc(oferta.chave)}" title="Ir para a oferta ${esc(nome)}"><span class="an-ellipsis">${esc(nome)}</span>${icon('seta', 11)}</button>`;
  }

  // ── Domínios do anúncio ───────────────────────────────────────────────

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

  function segOrdemHTML(atual, opcoes, attr) {
    return `<div class="an-seg an-seg--compacto" role="group" aria-label="Ordenar">${opcoes.map(([k, txt]) =>
      `<button type="button" class="an-seg__btn${atual === k ? ' is-ativo' : ''}" ${attr}="${k}" aria-pressed="${atual === k}">${txt}</button>`).join('')}</div>`;
  }

  // Lado direito comum (domínio e conta): número, sparkline, variação, mídia e botões
  function ladoDireitoHTML(reg, botoes) {
    const serie = serieReg(reg);
    const v = reg ? variacaoDe([reg], serie) : null;
    return `<div class="an-lin__dir">
      <span class="an-num an-num--17">${reg && reg.adsAtivos != null ? fmtNum(reg.adsAtivos) : '<span class="an-muted">—</span>'}</span>
      <span class="an-lin__spark">${Graficos.sparkline(serie, { w: 64, h: 26, cor: corVar(v), checagens: diasComChecagem([reg]) })}</span>
      <span class="an-lin__var">${variacaoHTML(v)}</span>
      <span class="an-lin__midia">${seloMidia(reg?.midia)}</span>
      <span class="an-lin__botoes">${botoes}</span>
    </div>`;
  }

  function editorHTML(tipo, chave, nome, reg) {
    const pre = tipo === 'conta' ? 'conta' : 'dom';
    const attrs = tipo === 'conta'
      ? `data-page-id="${esc(chave)}" data-nome="${esc(nome || '')}"`
      : `data-dom="${esc(chave)}"`;
    const midia = reg?.midia || '';
    const opt = (v, l) => `<option value="${v}"${midia === v ? ' selected' : ''}>${l}</option>`;
    const ads = reg && reg.adsAtivos != null ? String(reg.adsAtivos) : '';
    return `<div class="an-editor" data-editor-tipo="${tipo}" data-editor-chave="${esc(chave)}" data-nome="${esc(nome || '')}" role="group" aria-label="Editar ${esc(nome || chave)}">
      <label class="an-editor__campo"><span class="an-rotulo">Ads ativos</span>
        <input type="number" min="0" step="1" class="an-input ${pre}-lib-input" ${attrs} value="${esc(ads)}" placeholder="—" data-editor-campo="adsAtivos"></label>
      <label class="an-editor__campo"><span class="an-rotulo">Ad mais antigo</span>
        <input type="date" class="an-input ${pre}-lib-data" ${attrs} value="${esc(reg?.adMaisAntigo || '')}" max="${esc(hoje())}" data-editor-campo="adMaisAntigo"></label>
      <label class="an-editor__campo"><span class="an-rotulo">Mídia</span>
        <select class="an-select ${pre}-lib-midia" ${attrs} data-editor-campo="midia">${opt('', '—')}${opt('video', 'Vídeo')}${opt('catalogo', 'Catálogo')}${opt('misto', 'Misto')}</select></label>
      <div class="an-editor__acoes">
        <button type="button" class="an-btn an-btn--sec" data-editor-cancelar>Cancelar</button>
        <button type="button" class="an-btn an-btn--pri" data-editor-salvar>Salvar</button>
      </div>
    </div>`;
  }

  const editando = (tipo, chave) => _editando && _editando.tipo === tipo && _editando.chave === chave;

  function intelDomAnuncioSortableHTML(funis) {
    const domMap = {};
    funis.forEach(f => {
      if (!f.domAnuncio) return;
      const d = f.domAnuncio.trim();
      if (!domMap[d]) domMap[d] = { count: 0, funis: [], url: null };
      domMap[d].count++;
      domMap[d].funis.push(f);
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

    if (!items.length) return '<p class="an-vazio">Nenhum domínio de anúncio no período.</p>';

    const maxAds = Math.max(0, ...items.map(([dom]) => Number(_dominiosBibliotecaCache?.[dom]?.adsAtivos) || 0));

    return items.map(([dom, d]) => {
      const reg = _dominiosBibliotecaCache?.[dom];
      const v = reg ? variacaoDe([reg], serieReg(reg)) : null;
      const pico  = _domAnuncioSort === 'pico'  ? picoNoPeriodo(dom)  : null;
      const media = _domAnuncioSort === 'media' ? mediaNoPeriodo(dom) : null;
      const dias = reg?.adMaisAntigo ? Biblioteca.diasDesde(reg.adMaisAntigo) : null;
      const meta = [
        `${d.count} ${d.count === 1 ? 'funil' : 'funis'}`,
        dias != null ? `${dias} d` : null,
        pico != null ? `pico ${fmtNum(pico)}` : null,
        media != null ? `média ${fmtNum(Math.round(media.media))} (${media.registros}× checado)` : null,
      ].filter(Boolean).join(' · ');
      const ads = Number(reg?.adsAtivos) || 0;
      const botoes =
        iconLink('busca', 'Buscar na Biblioteca de Anúncios', libDominioUrl(dom)) +
        iconBtn('historico', 'Ver histórico de ads ativos', `data-hist-dom="${esc(dom)}"`) +
        iconBtn('editar', 'Editar ads ativos, ad mais antigo e mídia', `data-editar-dom="${esc(dom)}" aria-expanded="${editando('dominio', dom)}"`);

      return `<div class="an-lin-wrap">
        <div class="an-lin">
          <div class="an-lin__main">
            <div class="an-lin__topo">
              <button type="button" class="an-lin__nome" data-funis-dom="${esc(dom)}" title="${esc(dom)}">${esc(dom)}</button>
              ${seloCompartilhado(dom)}
              ${pillOfertasDominioHTML(dom)}
            </div>
            ${(() => { const p = produtosDetalhe(d.funis); return p.length ? `<div class="an-chips an-chips--linha">${produtosTagsHTML(p)}</div>` : ''; })()}
            <div class="an-lin__sub">
              <span class="an-lin__barra">${Graficos.barra(Graficos.pctRaiz(ads, maxAds), v?.tipo === 'cai' ? COR.cai : COR.destaque, 4)}</span>
              <span class="an-mini">${esc(meta)}</span>
            </div>
          </div>
          ${ladoDireitoHTML(reg, botoes)}
        </div>
        ${editando('dominio', dom) ? editorHTML('dominio', dom, dom, reg) : ''}
      </div>`;
    }).join('');
  }

  // ── Contas ────────────────────────────────────────────────────────────

  function intelContasHTML(funisTodos) {
    const nicho = document.getElementById('analise-contas-nicho')?.value || '';
    const funis = nicho ? funisTodos.filter(f => f.nicho === nicho) : funisTodos;
    const mapa = new Map();
    funis.forEach(f => {
      const c = Ofertas.infoConta(f);
      if (!mapa.has(c.chave)) mapa.set(c.chave, { ...c, funis: 0, lista: [], ultimaData: '', ofertas: new Map() });
      const item = mapa.get(c.chave);
      item.funis++;
      item.lista.push(f);
      if ((f.data || '') >= item.ultimaData) { item.ultimaData = f.data || ''; item.nome = c.nome; }
      const o = _grupoOfertas?.porFunil.get(f.id);
      if (o) item.ofertas.set(o.chave, o);
    });

    const cache = _contasBibliotecaCache || {};
    const regDe = c => c.id ? cache[c.id] : null;
    const porFunis = (a, b) => b.funis - a.funis || a.nome.localeCompare(b.nome);
    const todos = [...mapa.values()];
    if (_contasSort === 'ads') {
      todos.sort((a, b) => {
        const va = regDe(a)?.adsAtivos, vb = regDe(b)?.adsAtivos;
        if (va == null && vb == null) return porFunis(a, b);
        if (va == null) return 1;
        if (vb == null) return -1;
        return (vb - va) || porFunis(a, b);
      });
    } else if (_contasSort === 'antigo') {
      todos.sort((a, b) => (regDe(a)?.adMaisAntigo || '9999').localeCompare(regDe(b)?.adMaisAntigo || '9999') || porFunis(a, b));
    } else {
      todos.sort(porFunis);
    }
    if (!todos.length) return '<p class="an-vazio">Nenhuma conta no período.</p>';

    const maxAds = Math.max(0, ...todos.map(c => Number(regDe(c)?.adsAtivos) || 0));
    const { items, page, totalPages, total } = Pagination.paginate(todos, _pgContas, _ANALISE_PER);
    _pgContas = page;

    return items.map(c => {
      const reg = regDe(c);
      const v = reg ? variacaoDe([reg], serieReg(reg)) : null;
      const dias = reg?.adMaisAntigo ? Biblioteca.diasDesde(reg.adMaisAntigo) : null;
      const selo = c.status === 'suspeito'
        ? `<span class="an-aviso" title="ID fora do padrão (14 a 17 dígitos)">${icon('alerta', 12)} ID suspeito</span>`
        : c.status === 'semId' ? `<span class="an-aviso" title="Sem ID da página: não dá para registrar na Biblioteca">${icon('alerta', 12)} sem ID</span>` : '';
      const meta = [`${c.funis} ${c.funis === 1 ? 'funil' : 'funis'}`, dias != null ? `${dias} d` : null].filter(Boolean).join(' · ');
      const botoes = c.id
        ? (c.status === 'ok' ? iconLink('busca', 'Ver anúncios ativos da página na Biblioteca', Ofertas.urlBibliotecaPagina(c.id)) : '') +
          iconBtn('historico', 'Ver histórico da conta', `data-hist-conta="${esc(c.id)}" data-nome="${esc(c.nome)}"`) +
          iconBtn('editar', 'Editar ads ativos, ad mais antigo e mídia', `data-editar-conta="${esc(c.id)}" data-nome="${esc(c.nome)}" aria-expanded="${editando('conta', c.id)}"`)
        : '';
      const pills = [...c.ofertas.values()].map(pillOfertaHTML).join('');
      const prods = produtosDetalhe(c.lista);
      const ads = Number(reg?.adsAtivos) || 0;
      return `<div class="an-lin-wrap">
        <div class="an-lin">
          <div class="an-lin__main">
            <div class="an-lin__topo">
              <span class="an-lin__nome an-lin__nome--texto" title="${esc(c.nome)}">${esc(c.nome)}</span>
              ${pills}
            </div>
            ${prods.length ? `<div class="an-chips an-chips--linha">${produtosTagsHTML(prods)}</div>` : ''}
            <div class="an-lin__sub">
              <span class="an-lin__barra">${Graficos.barra(Graficos.pctRaiz(ads, maxAds), v?.tipo === 'cai' ? COR.cai : COR.destaque, 4)}</span>
              <span class="an-mini">${c.id ? `<code class="an-mono">${esc(c.id)}</code> · ` : ''}${esc(meta)}</span>
              ${selo}
            </div>
          </div>
          ${ladoDireitoHTML(reg, botoes)}
        </div>
        ${c.id && editando('conta', c.id) ? editorHTML('conta', c.id, c.nome, reg) : ''}
      </div>`;
    }).join('') + Pagination.controlsHTML(page, totalPages, total, _ANALISE_PER, 'contas');
  }

  function refreshContasList() {
    const el = document.getElementById('analise-contas-list');
    if (el) el.innerHTML = intelContasHTML(GlobalFilters.filter(_getFunnels()));
    const seg = document.getElementById('analise-contas-ordem');
    if (seg) seg.innerHTML = segOrdemHTML(_contasSort, [['ads', 'Ads'], ['funis', 'Funis'], ['antigo', 'Mais antigo']], 'data-sort-contas');
  }

  function refreshDomAnuncioList(allFunis) {
    const listEl = document.getElementById('analise-dom-anuncio-list');
    if (!listEl) return;
    const nichoFiltro = document.getElementById('analise-dom-nicho')?.value || '';
    const funisFiltrados = nichoFiltro ? allFunis.filter(f => f.nicho === nichoFiltro) : allFunis;
    listEl.innerHTML = intelDomAnuncioSortableHTML(funisFiltrados);
    const seg = document.getElementById('analise-dom-ordem');
    if (seg) seg.innerHTML = segOrdemHTML(_domAnuncioSort, [['biblioteca', 'Ads'], ['funis', 'Funis'], ['pico', 'Pico'], ['media', 'Média']], 'data-sort-dom-anuncio');
  }

  // ── Nichos, top produtos, top views ───────────────────────────────────

  function intelNichosHTML(funis) {
    const counts = {};
    funis.forEach(f => { if (f.nicho) counts[f.nicho] = (counts[f.nicho] || 0) + 1; });
    const items = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    if (!items.length) return '<p class="an-vazio">Nenhum funil no período.</p>';
    const max = items[0][1];
    return `<div class="an-nichos">${items.map(([nicho, count]) => `
      <div class="an-nicho-linha">
        ${tagNicho(nicho)}
        <span class="an-nicho-linha__barra">${Graficos.barra(count / max * 100, corNicho(nicho), 8)}</span>
        <span class="an-num">${fmtNum(count)}</span>
      </div>`).join('')}</div>`;
  }

  function top3ProdutosPorNichoHTML(funis) {
    const nichoMap = {};
    funis.forEach(f => {
      if (!f.nicho) return;
      if (!nichoMap[f.nicho]) nichoMap[f.nicho] = { total: 0, produtos: new Map() };
      nichoMap[f.nicho].total++;
      if (produtoValido(f.produto)) {
        const k = chaveProduto(f.produto);
        nichoMap[f.nicho].produtos.set(k, (nichoMap[f.nicho].produtos.get(k) || 0) + 1);
      }
    });

    const nichos = Object.entries(nichoMap).sort((a, b) => b[1].total - a[1].total);
    if (!nichos.length) return '<p class="an-vazio">Nenhum nicho no período.</p>';

    return `<div class="an-subcards">${nichos.map(([nicho, d]) => {
      const top3 = [...d.produtos.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
      const cor = corNicho(nicho);
      return `<div class="an-subcard">
        <div class="an-subcard__cab">${tagNicho(nicho)}<span class="an-mini">${fmtNum(d.total)} funis</span></div>
        ${top3.length ? top3.map(([k, cnt]) => {
          const nome = _grafias.get(k) || k;
          return `<div class="an-rank">
            <div class="an-rank__txt"><span class="an-ellipsis" title="${esc(nome)}">${esc(nome)}</span>
            ${Graficos.barra(cnt / top3[0][1] * 100, cor, 3)}</div>
            <span class="an-num">${fmtNum(cnt)}</span>
          </div>`;
        }).join('') : '<div class="an-mini">sem produtos identificados</div>'}
      </div>`;
    }).join('')}</div>`;
  }

  function top3ViewsPorNichoHTML(funis) {
    const nichoMap = {};
    funis.filter(f => f.views > 0 && f.nicho).forEach(f => {
      if (!nichoMap[f.nicho]) nichoMap[f.nicho] = { maxViews: 0, funnels: [] };
      if (f.views > nichoMap[f.nicho].maxViews) nichoMap[f.nicho].maxViews = f.views;
      nichoMap[f.nicho].funnels.push(f);
    });

    const nichos = Object.entries(nichoMap).sort((a, b) => b[1].maxViews - a[1].maxViews);
    if (!nichos.length) return '<p class="an-vazio">Nenhum funil com views no período.</p>';

    return `<div class="an-subcards">${nichos.map(([nicho, d]) => {
      const top3 = [...d.funnels].sort((a, b) => b.views - a.views).slice(0, 3);
      return `<div class="an-subcard">
        <div class="an-subcard__cab">${tagNicho(nicho)}</div>
        ${top3.map(f => {
          const prod = produtoValido(f.produto) ? nomeProduto(f.produto) : '';
          return `<div class="an-rank">
            <div class="an-rank__txt">
              <span class="an-ellipsis" title="${esc(f.conta || '—')}">${esc(f.conta || '—')}</span>
              ${prod ? `<span class="an-mini an-ellipsis">${esc(prod)}</span>` : ''}
              ${Graficos.barra(f.views / top3[0].views * 100, COR.tempo, 3)}
            </div>
            <span class="an-num an-cor-tempo">${esc(fmtViews(f.views))}</span>
            ${iconBtn('olho', 'Ver detalhes do funil', `onclick="abrirDetalhe('${esc(f.id)}')"`)}
          </div>`;
        }).join('')}
      </div>`;
    }).join('')}</div>`;
  }

  // ── VSLs em destaque ──────────────────────────────────────────────────

  function intelVslHTML(funis) {
    const nichoFiltro = document.getElementById('analise-vsl-nicho')?.value || '';
    const funisFiltrados = nichoFiltro ? funis.filter(f => f.nicho === nichoFiltro) : funis;
    const map = {};
    funisFiltrados.forEach(f => {
      if (!f.urlVsl) return;
      const key = f.urlVsl.trim();
      if (!map[key]) map[key] = { urlVsl: key, funis: 0, views: 0, nichos: new Set(), produtos: [], ids: [] };
      map[key].funis++;
      map[key].views += f.views || 0;
      if (f.nicho) map[key].nichos.add(f.nicho);
      map[key].produtos.push(f);
      map[key].ids.push(f.id);
    });

    const allItems = Object.values(map)
      .map(v => ({ ...v, score: v.funis * 10 + Math.floor(v.views / 1000) + v.nichos.size * 5 }))
      .sort((a, b) => b.score - a.score);

    if (!allItems.length) return '<p class="an-vazio">Nenhuma VSL cadastrada nos funis do período.</p>';

    const { items, page: pg, totalPages, total } = Pagination.paginate(allItems, _pgVsl, _ANALISE_PER);
    _pgVsl = pg;

    const cards = items.map((v, i) => {
      const globalIdx = (pg - 1) * _ANALISE_PER + i;
      const prods = produtosDe(v.produtos);
      // Split (2+ URLs finais) grava as CDNs da VSL juntas, separadas por \n
      const cdns = v.urlVsl.split('\n').map(u => u.trim()).filter(Boolean);
      const isSplit = cdns.length > 1;
      const links = cdns.map((cdn, ci) =>
        `<a class="an-vsl__cdn" href="${esc(cdn)}" target="_blank" rel="noopener" title="${esc(cdn)}">${isSplit ? `CDN ${ci + 1}: ` : ''}${esc(cdn)}</a>`).join('');

      return `<article class="an-vsl">
        <div class="an-vsl__thumb" data-vsl-url="${esc(cdns[0] || '')}">
          <canvas style="display:none"></canvas>
          <div class="an-vsl__loading">carregando...</div>
          <span class="an-vsl__pos">#${globalIdx + 1}</span>
          ${isSplit ? `<span class="an-vsl__split">${icon('split', 11)} split · ${cdns.length} CDNs</span>` : ''}
        </div>
        <div class="an-vsl__corpo">
          <div class="an-chips">${[...v.nichos].map(tagNicho).join('')}${prods.slice(0, 3).map(p => `<span class="an-chip">${esc(p)}</span>`).join('')}</div>
          <div class="an-vsl__meta">
            <span class="an-mini">${fmtNum(v.funis)} ${v.funis === 1 ? 'funil' : 'funis'} · <span class="an-cor-tempo">${esc(fmtViews(v.views))} views</span></span>
            <span class="an-score">Score ${fmtNum(v.score)}</span>
          </div>
          <div class="an-vsl__cdns">${links}</div>
          <button type="button" class="an-btn an-btn--sec an-btn--sm" onclick="analiseVerFunisVsl('${esc(v.ids.join(','))}')">Ver funis</button>
        </div>
      </article>`;
    }).join('');

    return `<div class="an-vsl-grade">${cards}</div>` + Pagination.controlsHTML(pg, totalPages, total, _ANALISE_PER, 'vsl');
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

  function refreshVslList(allFunis) {
    const listEl = document.getElementById('analise-vsl-list');
    if (!listEl) return;
    listEl.innerHTML = intelVslHTML(allFunis);
    initVslFrames();
  }

  // ── Painel do período (Domínios, Contas, Nichos, Tops, VSLs) ──────────

  function renderIntel() {
    const el = document.getElementById('analise-intel');
    if (!el) return;
    const funis = GlobalFilters.filter(_getFunnels());
    const nichoDom   = document.getElementById('analise-dom-nicho')?.value || '';
    const nichoConta = document.getElementById('analise-contas-nicho')?.value || '';
    const nichoVsl   = document.getElementById('analise-vsl-nicho')?.value || '';

    el.innerHTML = `
      <div class="an-grade an-grade--2">
        <section class="an-card" aria-labelledby="an-tit-dom">
          <div class="an-card__cab">
            <h2 class="an-bloco-titulo" id="an-tit-dom">Domínios do anúncio</h2>
            <div class="an-card__ctrl">
              <span id="analise-dom-ordem"></span>
              <select id="analise-dom-nicho" class="an-select an-select--compacto" aria-label="Nicho">${opcoesNicho(nichoDom)}</select>
            </div>
          </div>
          <div id="analise-dom-anuncio-list" class="an-lista"></div>
        </section>
        <section class="an-card" aria-labelledby="an-tit-contas">
          <div class="an-card__cab">
            <h2 class="an-bloco-titulo" id="an-tit-contas">Contas</h2>
            <div class="an-card__ctrl">
              <span id="analise-contas-ordem"></span>
              <select id="analise-contas-nicho" class="an-select an-select--compacto" aria-label="Nicho">${opcoesNicho(nichoConta)}</select>
            </div>
          </div>
          <div id="analise-contas-list" class="an-lista"></div>
        </section>
      </div>
      <div class="an-grade an-grade--3">
        <section class="an-card"><h2 class="an-bloco-titulo">Nichos em volume</h2>${intelNichosHTML(funis)}</section>
        <section class="an-card"><h2 class="an-bloco-titulo">Top 3 produtos por nicho</h2>${top3ProdutosPorNichoHTML(funis)}</section>
        <section class="an-card"><h2 class="an-bloco-titulo">Top 3 ads por views</h2>${top3ViewsPorNichoHTML(funis)}</section>
      </div>
      <section class="an-card">
        <div class="an-card__cab">
          <h2 class="an-bloco-titulo">VSLs em destaque</h2>
          <div class="an-card__ctrl"><select id="analise-vsl-nicho" class="an-select an-select--compacto" aria-label="Nicho">${opcoesNicho(nichoVsl)}</select></div>
        </div>
        <div id="analise-vsl-list">${intelVslHTML(funis)}</div>
      </section>`;
    refreshDomAnuncioList(funis);
    refreshContasList();
  }

  // ── Buscas avançadas (recolhível) ─────────────────────────────────────

  const CHAVE_BUSCAS = 'funil-tracker-analise-buscas-aberto';

  function setBuscasAberto(aberto, salvar = true) {
    const btn = document.getElementById('an-buscas-toggle');
    const corpo = document.getElementById('an-buscas-corpo');
    if (!btn || !corpo) return;
    btn.setAttribute('aria-expanded', String(aberto));
    corpo.hidden = !aberto;
    if (salvar) { try { localStorage.setItem(CHAVE_BUSCAS, aberto ? '1' : '0'); } catch {} }
  }

  // ── Refresh geral ─────────────────────────────────────────────────────

  function refresh() {
    prepararDias();
    calcularGrafias(_getFunnels());
    _produtosOferta = new WeakMap();
    _grupoOfertas = Ofertas.agrupar(_getFunnels());
    renderCabecalho();
    renderIndicadores();
    renderOfertas();
    renderIntel();
    initVslFrames();
    searchDomAnuncio();
    searchDomFinal();
    searchProduto();
  }

  // ── Editor embutido ───────────────────────────────────────────────────

  function abrirEditor(tipo, chave) {
    _editando = editando(tipo, chave) ? null : { tipo, chave };
    if (tipo === 'conta') refreshContasList(); else refreshDomAnuncioList(GlobalFilters.filter(_getFunnels()));
    if (_editando) {
      const ed = document.querySelector(`.an-editor[data-editor-tipo="${tipo}"][data-editor-chave="${CSS.escape(chave)}"]`);
      ed?.querySelector('input')?.focus();
    }
  }

  function fecharEditor() {
    if (!_editando) return;
    const { tipo, chave } = _editando;
    _editando = null;
    if (tipo === 'conta') refreshContasList(); else refreshDomAnuncioList(GlobalFilters.filter(_getFunnels()));
    const sel = tipo === 'conta' ? `[data-editar-conta="${CSS.escape(chave)}"]` : `[data-editar-dom="${CSS.escape(chave)}"]`;
    document.querySelector(sel)?.focus();
  }

  function salvarEditor(ed) {
    const tipo = ed.dataset.editorTipo;
    const chave = ed.dataset.editorChave;
    const campos = {};
    ed.querySelectorAll('[data-editor-campo]').forEach(i => { campos[i.dataset.editorCampo] = String(i.value ?? '').trim(); });
    if (!salvarBibliotecaCampos(tipo, chave, campos, ed.dataset.nome)) return;
    _editando = null;
    atualizarBlocosBiblioteca();
  }

  // ── Inicialização ─────────────────────────────────────────────────────

  function init(getFunnels, showToast) {
    _getFunnels = getFunnels;
    if (showToast) _showToast = showToast;
    prepararDias();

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

    // Buscas avançadas: estado lembrado
    let aberto = false;
    try { aberto = localStorage.getItem(CHAVE_BUSCAS) === '1'; } catch {}
    setBuscasAberto(aberto, false);
    document.getElementById('an-buscas-toggle')?.addEventListener('click', e => {
      setBuscasAberto(e.currentTarget.getAttribute('aria-expanded') !== 'true');
    });

    const pagina = (atual, action) =>
      action === 'first' ? 1 : action === 'prev' ? Math.max(1, atual - 1) : action === 'next' ? atual + 1 : 9999;

    document.getElementById('tab-analise').addEventListener('click', e => {
      const btn = e.target.closest('.pg-btn[data-pg]');
      if (!btn) return;
      const section = btn.dataset.pgSection;
      const action  = btn.dataset.pg;
      if (section === 'dom-anuncio')    { _pgDomAnuncio = pagina(_pgDomAnuncio, action); searchDomAnuncio(); }
      else if (section === 'dom-final') { _pgDomFinal = pagina(_pgDomFinal, action); searchDomFinal(); }
      else if (section === 'ofertas')   { _pgOfertas = pagina(_pgOfertas, action); renderOfertasLista(); }
      else if (section === 'contas')    { _pgContas = pagina(_pgContas, action); refreshContasList(); }
      else if (section === 'vsl')       { _pgVsl = pagina(_pgVsl, action); refreshVslList(GlobalFilters.filter(_getFunnels())); }
    });

    window.addEventListener('resize', ajustarLarguraDetalhe);

    // Indicadores: Escalando/Caindo filtram as Ofertas
    document.getElementById('an-indicadores')?.addEventListener('click', e => {
      const k = e.target.closest('[data-kpi-filtro]');
      if (!k) return;
      _ofertaSeg = _ofertaSeg === k.dataset.kpiFiltro ? 'todas' : k.dataset.kpiFiltro;
      _pgOfertas = 1;
      renderOfertasLista();
      renderIndicadores();
      document.getElementById('analise-ofertas')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
        if (e.target.id === 'oferta-nicho') { _pgOfertas = 1; renderOfertasLista(); }
      });
      const alternar = k => {
        if (_ofertasAbertas.has(k)) _ofertasAbertas.delete(k); else _ofertasAbertas.add(k);
        renderOfertasLista();
        document.querySelector(`.an-of-linha[data-oferta-toggle="${CSS.escape(k)}"]`)?.focus();
      };
      ofertasEl.addEventListener('click', e => {
        const seg = e.target.closest('[data-oferta-seg]');
        if (seg) { _ofertaSeg = seg.dataset.ofertaSeg; _pgOfertas = 1; renderOfertasLista(); renderIndicadores(); return; }
        const col = e.target.closest('[data-oferta-col]');
        if (col) {
          const ops = ORDEM_COLUNA[col.dataset.ofertaCol];
          const i = ops.indexOf(_ofertaOrdem);
          _ofertaOrdem = i < 0 ? ops[0] : ops[(i + 1) % ops.length];
          _pgOfertas = 1;
          renderOfertasLista();
          return;
        }
        const hist = e.target.closest('[data-hist-dom]');
        if (hist) { abrirHistoricoDominio(hist.dataset.histDom); return; }
        const ligBtn = e.target.closest('[data-oferta-ligacoes]');
        if (ligBtn) {
          const k = ligBtn.dataset.ofertaLigacoes;
          if (_ofertasLigacoesAbertas.has(k)) _ofertasLigacoesAbertas.delete(k); else _ofertasLigacoesAbertas.add(k);
          renderOfertasLista();
          return;
        }
        const funisBtn = e.target.closest('[data-oferta-funis]');
        if (funisBtn) {
          const k = funisBtn.dataset.ofertaFunis;
          if (_ofertasFunisAbertos.has(k)) _ofertasFunisAbertos.delete(k); else _ofertasFunisAbertos.add(k);
          renderOfertasLista();
          return;
        }
        if (e.target.closest('.an-of-detalhe')) { onAnaliseClick(e); return; }
        const head = e.target.closest('[data-oferta-toggle]');
        if (!head || e.target.closest('a, button, input, select')) return;
        alternar(head.dataset.ofertaToggle);
      });
      ofertasEl.addEventListener('keydown', e => {
        const head = e.target.closest?.('[data-oferta-toggle]');
        if (!head || e.target !== head || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        alternar(head.dataset.ofertaToggle);
      });
    }

    const intelEl = document.getElementById('analise-intel');
    intelEl.addEventListener('click', e => {
      const t = e.target;
      const sortDom = t.closest('[data-sort-dom-anuncio]');
      if (sortDom) { _domAnuncioSort = sortDom.dataset.sortDomAnuncio; refreshDomAnuncioList(GlobalFilters.filter(_getFunnels())); return; }
      const sortConta = t.closest('[data-sort-contas]');
      if (sortConta) { _contasSort = sortConta.dataset.sortContas; _pgContas = 1; refreshContasList(); return; }

      const ir = t.closest('[data-ir-oferta]');
      if (ir) { irParaOferta(ir.dataset.irOferta); return; }
      const buscar = t.closest('[data-buscar-oferta]');
      if (buscar) { buscarOfertasPorDominio(buscar.dataset.buscarOferta); return; }
      const nomeDom = t.closest('[data-funis-dom]');
      if (nomeDom) { abrirFunisDodominio(nomeDom.dataset.funisDom); return; }

      const histDom = t.closest('[data-hist-dom]');
      if (histDom) { abrirHistoricoDominio(histDom.dataset.histDom); return; }
      const histConta = t.closest('[data-hist-conta]');
      if (histConta) { abrirHistoricoConta(histConta.dataset.histConta, histConta.dataset.nome); return; }

      const edDom = t.closest('[data-editar-dom]');
      if (edDom) { abrirEditor('dominio', edDom.dataset.editarDom); return; }
      const edConta = t.closest('[data-editar-conta]');
      if (edConta) { abrirEditor('conta', edConta.dataset.editarConta); return; }

      if (t.closest('[data-editor-cancelar]')) { fecharEditor(); return; }
      const salvar = t.closest('[data-editor-salvar]');
      if (salvar) { salvarEditor(salvar.closest('.an-editor')); return; }
    });
    intelEl.addEventListener('keydown', e => {
      const ed = e.target.closest?.('.an-editor');
      if (!ed) return;
      if (e.key === 'Escape') { e.preventDefault(); fecharEditor(); }
      else if (e.key === 'Enter' && !e.target.matches('button')) { e.preventDefault(); salvarEditor(ed); }
    });
    intelEl.addEventListener('change', e => {
      if (e.target.id === 'analise-dom-nicho') { refreshDomAnuncioList(GlobalFilters.filter(_getFunnels())); return; }
      if (e.target.id === 'analise-contas-nicho') { _pgContas = 1; refreshContasList(); return; }
      if (e.target.id === 'analise-vsl-nicho') { _pgVsl = 1; refreshVslList(GlobalFilters.filter(_getFunnels())); }
    });

    document.getElementById('btn-fechar-mfd').addEventListener('click', fecharModalFunil);
    document.getElementById('modal-funil-detalhe').addEventListener('click', e => {
      if (e.target === document.getElementById('modal-funil-detalhe')) fecharModalFunil();
    });
  }

  return {
    init, refresh, searchDomAnuncio, searchDomFinal, searchProduto,
    // expostos para testes / verificação
    _interno: { ofertasDoPeriodo, calcularIndicadores, tendencia3, variacaoDe, chaveProduto, produtoValido, nomeOferta, corNicho, NICHO_CORES },
  };
})();

function analiseVerFunisVsl(idsStr) {
  const ids   = idsStr.split(',');
  const funis = (window._funnelsGlobal || []).filter(f => ids.includes(f.id));
  if (!funis.length) return;
  const esc = Storage.escHtml;
  const olho = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';

  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.7);z-index:999;display:flex;align-items:center;justify-content:center;padding:20px';
  overlay.innerHTML = `
    <div style="background:var(--bg);border:1px solid var(--border);border-radius:14px;padding:24px;max-width:600px;width:100%;max-height:80vh;overflow-y:auto">
      <div style="font-size:13px;font-weight:700;margin-bottom:16px">Funis com esta VSL (${funis.length})</div>
      ${funis.map(f => `
        <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border);gap:8px">
          <div>
            <div style="font-size:12px;font-weight:600">${esc(f.conta || '—')}</div>
            <div style="font-size:11px;color:#9a9a9a">${esc(f.nicho || '')} · ${esc(f.produto || '—')} · ${f.views ? Parser.formatViews(f.views) + ' views' : 'sem views'}</div>
          </div>
          <button class="btn btn-sm btn-secondary" aria-label="Ver detalhes do funil" title="Ver detalhes" onclick="abrirDetalhe('${esc(f.id)}');this.closest('div[style*=fixed]').remove()">${olho}</button>
        </div>`).join('')}
      <button class="btn btn-secondary" style="width:100%;margin-top:16px" onclick="this.closest('div[style*=fixed]').remove()">Fechar</button>
    </div>`;
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
}
