/* ============================================================
   ofertas.js — agrupamento de funis em ofertas e dados de contas
   Lógica pura (sem DOM): a aba Análise (analise.js) só renderiza.

   Oferta = componente conexo sobre TODOS os funis: dois funis ficam
   na mesma oferta se têm o mesmo domínio de anúncio normalizado ou
   algum domínio final em comum (transitivo), desde que o domínio seja
   EXCLUSIVO. Domínio COMPARTILHADO (muitos produtos/nichos, rede,
   inválido, ignorado ou checkout) não liga, mas continua aparecendo
   nas ofertas onde está.
   ============================================================ */

const Ofertas = (() => {

  // Domínios genéricos que não devem ligar ofertas (ex.: encurtadores,
  // hospedagens compartilhadas). Use a forma normalizada: "site.com".
  const DOMINIOS_IGNORADOS = [];

  // Redes, encurtadores e sites genéricos: nunca ligam ofertas. Lista
  // editável; vale o domínio e seus subdomínios (l.facebook.com).
  const DOMINIOS_GENERICOS = [
    'facebook.com', 'fb.com', 'fb.me', 'instagram.com', 'l.instagram.com',
    'linktr.ee', 'bit.ly', 'tinyurl.com', 'wa.me',
    'amazon.com', 'google.com', 'youtube.com',
  ];

  // Domínio usado por >= LIMITE_PRODUTOS produtos distintos ou por
  // >= LIMITE_NICHOS nichos distintos vira compartilhado.
  const LIMITE_PRODUTOS = 3;
  const LIMITE_NICHOS   = 2;

  // Domínio compartilhado só pelos limites acima ainda liga funis do
  // MESMO produto e nicho (não liga produtos diferentes). Sem isso, um
  // domínio que também aparece com outros produtos parte a oferta
  // legítima em funis soltos. Redes, inválidos, ignorados e checkout
  // nunca ligam.
  const LIGAR_MESMO_PRODUTO = true;

  // Produto: compara ignorando espaços, hífens, _ e caixa. Genéricos e
  // desconhecidos não contam como produto.
  const PRODUTOS_GENERICOS = ['INFO'];
  const chaveProduto = p => String(p ?? '').toUpperCase().replace(/[\s\-_]+/g, '');
  function produtoValido(p) {
    if (Storage.isProdutoDesconhecido(p)) return false;
    const k = chaveProduto(p);
    return !!k && !PRODUTOS_GENERICOS.some(g => chaveProduto(g) === k);
  }

  const DIAS_NOVO = 7;
  const RE_ID_VALIDO = /^\d{14,17}$/;

  const chave = s => Dominio.chave(s);

  function linhas(s) {
    return String(s ?? '').split('\n').map(l => l.trim()).filter(Boolean);
  }

  function ignorado(dom) {
    return DOMINIOS_IGNORADOS.some(d => chave(d) === dom);
  }

  // Domínio normalizado que não é domínio: vazio, sem ponto, com espaço
  // (ex.: "a.com / b.com" numa linha só vira "a.com ").
  const dominioInvalido = dom => !dom || /\s/.test(dom) || !dom.includes('.');

  const dominioGenerico = dom => DOMINIOS_GENERICOS.some(d => { d = chave(d); return dom === d || dom.endsWith('.' + d); });

  // ── Domínios de um funil ──────────────────────────────────────────────

  // Cada linha de domFinal (normalizada); se domFinal vazio, o host de
  // cada linha de domFinalFull. Sem checkout.
  function dominiosFinais(f) {
    if (!f) return [];
    let fonte = linhas(f.domFinal);
    if (!fonte.length) fonte = linhas(f.domFinalFull);
    const out = [];
    fonte.forEach(l => {
      if (Checkout.ehCheckout(l)) return;
      const d = chave(l);
      if (d && !out.includes(d)) out.push(d);
    });
    return out;
  }

  function dominioAnuncio(f) {
    if (!f || !f.domAnuncio) return '';
    const d = chave(f.domAnuncio);
    return d && !Checkout.ehCheckout(d) ? d : '';
  }

  // URLs/domínios de checkout do funil: campo checkout + o que ainda
  // estiver em domFinal/domFinalFull e for checkout.
  function checkoutsDoFunil(f) {
    if (!f) return [];
    const todos = [...linhas(f.checkout), ...linhas(f.domFinalFull), ...linhas(f.domFinal)]
      .filter(l => Checkout.ehCheckout(l));
    return [...new Set(todos)];
  }

  // Plataforma do checkout: entrada da lista PLATAFORMAS_CHECKOUT que
  // casa com o host, senão o próprio host normalizado.
  function plataformaCheckout(url) {
    const host = chave(url);
    const p = (Checkout.PLATAFORMAS_CHECKOUT || []).find(d => host === d || host.endsWith('.' + d));
    return p || host;
  }

  // ── Conta ────────────────────────────────────────────────────────────

  // → { chave, id, nome, status: 'ok' | 'suspeito' | 'semId' }
  function infoConta(f) {
    const contaStr = String(f?.conta ?? '').trim();
    const m = contaStr.match(/^\s*(\d{5,})\s*-/);
    const id = String(f?.adId ?? '').trim() || (m ? m[1] : '');
    const nome = contaStr.replace(/^\s*\d+\s*-\s*/, '').trim() || contaStr;
    const k = id ? id : 'nome:' + nome.toLowerCase();
    const status = !id ? 'semId' : (RE_ID_VALIDO.test(id) ? 'ok' : 'suspeito');
    return { chave: k, id, nome: nome || '(sem conta)', status };
  }

  function urlBibliotecaPagina(id) {
    return `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=ALL&view_all_page_id=${encodeURIComponent(id)}`;
  }

  // ── Agrupamento ──────────────────────────────────────────────────────

  function maisFrequente(lista) {
    const c = new Map();
    lista.forEach(v => c.set(v, (c.get(v) || 0) + 1));
    let melhor = null, n = 0;
    c.forEach((qtd, v) => { if (qtd > n) { melhor = v; n = qtd; } });
    return melhor;
  }

  // Domínios compartilhados (não ligam ofertas), sobre todos os funis.
  // dados: [{ f, an, fin }] → Map(dom → { motivos: [..], produtos: [nome], nichos: [..], funis })
  function classificarDominios(dados) {
    const st = new Map();
    const conta = (dom, f) => {
      if (!st.has(dom)) st.set(dom, { produtos: new Map(), nichos: new Set(), funis: 0 });
      const s = st.get(dom);
      s.funis++;
      if (f.nicho) s.nichos.add(f.nicho);
      if (produtoValido(f.produto)) {
        const k = chaveProduto(f.produto);
        if (!s.produtos.has(k)) s.produtos.set(k, new Map());
        const g = String(f.produto).trim().replace(/\s+/g, ' ').toUpperCase();
        s.produtos.get(k).set(g, (s.produtos.get(k).get(g) || 0) + 1);
      }
    };
    dados.forEach(({ f, an, fin }) => {
      const doms = new Set([an, ...fin].filter(Boolean));
      doms.forEach(d => conta(d, f));
    });

    const out = new Map();
    st.forEach((s, dom) => {
      const motivos = [];
      if (s.produtos.size >= LIMITE_PRODUTOS) motivos.push(`${s.produtos.size} produtos`);
      if (s.nichos.size >= LIMITE_NICHOS) motivos.push(`${s.nichos.size} nichos`);
      if (dominioInvalido(dom)) motivos.push('valor inválido');
      if (dominioGenerico(dom)) motivos.push('rede ou site genérico');
      if (ignorado(dom)) motivos.push('na lista de ignorados');
      if (Checkout.ehCheckout(dom)) motivos.push('checkout');
      if (!motivos.length) return;
      const soLimite = !dominioInvalido(dom) && !dominioGenerico(dom) && !ignorado(dom) && !Checkout.ehCheckout(dom);
      // nome de cada produto: grafia mais frequente; mais usado primeiro
      const produtos = [...s.produtos.values()]
        .map(m => { let nome = '', tot = 0, n = 0; m.forEach((q, g) => { tot += q; if (q > n) { nome = g; n = q; } }); return { nome, tot }; })
        .sort((a, b) => b.tot - a.tot || a.nome.localeCompare(b.nome))
        .map(x => x.nome);
      out.set(dom, { motivos, produtos, nichos: [...s.nichos].sort(), funis: s.funis, soLimite });
    });
    return out;
  }

  // Agrupa TODOS os funis. Funis sem nenhum domínio ficam de fora.
  // → { ofertas: [...], porFunil: Map(funilId → oferta),
  //     porDominioAnuncio: Map(dom → oferta),
  //     primeiroPorDominio: Map, primeiroPorConta: Map }
  function agrupar(funnels) {
    const lista = (funnels || []).filter(Boolean);
    const pai = lista.map((_, i) => i);
    const raiz = i => { while (pai[i] !== i) { pai[i] = pai[pai[i]]; i = pai[i]; } return i; };
    const unir = (a, b) => { const ra = raiz(a), rb = raiz(b); if (ra !== rb) pai[rb] = ra; };

    const dados = lista.map(f => ({ f, an: dominioAnuncio(f), fin: dominiosFinais(f), conta: infoConta(f) }));
    const compartilhados = classificarDominios(dados);
    // Chave que liga o funil por este domínio ('' = não liga)
    const chaveLiga = (dom, f) => {
      const c = compartilhados.get(dom);
      if (!c) return dom;
      if (!LIGAR_MESMO_PRODUTO || !c.soLimite || !produtoValido(f.produto)) return '';
      return `${dom}|${chaveProduto(f.produto)}|${f.nicho || ''}`;
    };
    const ligacoesPorRaiz = [];   // { dominio, mesmoProduto?, a: idx, b: idx }
    const ligar = (dono, k, dom, i) => {
      if (!k) return;
      if (dono.has(k)) {
        unir(dono.get(k), i);
        ligacoesPorRaiz.push({ dominio: dom, mesmoProduto: k !== dom, a: dono.get(k), b: i });
      } else dono.set(k, i);
    };

    const donoAn = new Map(), donoFin = new Map();
    const primeiroPorDominio = new Map(), primeiroPorConta = new Map();
    const marcarPrimeiro = (map, k, data) => {
      if (!k || !data) return;
      if (!map.has(k) || data < map.get(k)) map.set(k, data);
    };

    dados.forEach((d, i) => {
      const data = d.f.data || '';
      marcarPrimeiro(primeiroPorConta, d.conta.chave, data);
      if (d.an) {
        marcarPrimeiro(primeiroPorDominio, d.an, data);
        ligar(donoAn, chaveLiga(d.an, d.f), d.an, i);
      }
      d.fin.forEach(dom => {
        marcarPrimeiro(primeiroPorDominio, dom, data);
        ligar(donoFin, chaveLiga(dom, d.f), dom, i);
      });
    });

    const grupos = new Map();
    dados.forEach((d, i) => {
      if (!d.an && !d.fin.length) return;
      const r = raiz(i);
      if (!grupos.has(r)) grupos.set(r, []);
      grupos.get(r).push(d);
    });

    // ligações (funil A ↔ funil B via domínio), por grupo
    const ligacoesGrupo = new Map();
    ligacoesPorRaiz.forEach(l => {
      const r = raiz(l.a);
      if (!ligacoesGrupo.has(r)) ligacoesGrupo.set(r, []);
      ligacoesGrupo.get(r).push({ dominio: l.dominio, mesmoProduto: l.mesmoProduto, a: dados[l.a].f, b: dados[l.b].f });
    });

    const ofertas = [];
    const porFunil = new Map(), porDominioAnuncio = new Map(), ofertasPorDominioAnuncio = new Map();

    grupos.forEach((itens, r) => {
      const contas = new Map();
      const domsAnuncio = new Map();
      const domsFinais = new Map();
      const checkouts = new Set();
      const nichos = new Set();
      const produtos = [];
      const finaisTodos = [];
      const datas = [];

      itens.forEach(({ f, an, fin, conta }) => {
        if (f.data) datas.push(f.data);
        if (f.nicho) nichos.add(f.nicho);
        if (!Storage.isProdutoDesconhecido(f.produto)) produtos.push(String(f.produto).trim().toUpperCase());

        if (!contas.has(conta.chave)) contas.set(conta.chave, { ...conta, funis: [], dominios: new Set(), ultimaData: '' });
        const c = contas.get(conta.chave);
        c.funis.push(f);
        if ((f.data || '') >= c.ultimaData) { c.ultimaData = f.data || ''; c.nome = conta.nome; }

        if (an) {
          c.dominios.add(an);
          if (!domsAnuncio.has(an)) domsAnuncio.set(an, { dom: an, bruto: String(f.domAnuncio).trim(), url: null, funis: [], contas: new Set() });
          const da = domsAnuncio.get(an);
          da.funis.push(f);
          da.contas.add(conta.chave);
          if (!da.url && f.domAnuncioFull) da.url = f.domAnuncioFull;
        }
        fin.forEach(dom => {
          c.dominios.add(dom);
          domsFinais.set(dom, (domsFinais.get(dom) || 0) + 1);
          finaisTodos.push(dom);
        });
        checkoutsDoFunil(f).forEach(u => checkouts.add(u));
      });

      datas.sort();
      const funis = itens.map(d => d.f).sort((a, b) => (b.data || '').localeCompare(a.data || ''));
      const titulo = maisFrequente(produtos)
        || maisFrequente(finaisTodos)
        || maisFrequente(itens.map(d => d.an).filter(Boolean))
        || '(sem nome)';

      const oferta = {
        chave: funis.map(f => String(f.id)).sort()[0],
        titulo,
        funis,
        contas,
        domsAnuncio,
        domsFinais,
        checkouts: [...checkouts],
        plataformas: [...new Set([...checkouts].map(plataformaCheckout))],
        nichos: [...nichos].sort(),
        produtos: [...new Set(produtos)],
        primeiro: datas[0] || '',
        ultimo: datas[datas.length - 1] || '',
        ligacoes: ligacoesGrupo.get(r) || [],
      };
      ofertas.push(oferta);
      funis.forEach(f => porFunil.set(f.id, oferta));
      domsAnuncio.forEach((_, dom) => {
        if (!porDominioAnuncio.has(dom)) porDominioAnuncio.set(dom, oferta);
        if (!ofertasPorDominioAnuncio.has(dom)) ofertasPorDominioAnuncio.set(dom, []);
        ofertasPorDominioAnuncio.get(dom).push(oferta);
      });
    });

    return { ofertas, porFunil, porDominioAnuncio, ofertasPorDominioAnuncio, compartilhados,
             primeiroPorDominio, primeiroPorConta };
  }

  // ── Biblioteca de anúncios (leitura normalizada) ──────────────────────

  function _ultimoRegistro(hist) {
    let melhor = '';
    (hist || []).forEach(h => {
      const k = `${h?.data || ''} ${h?.hora || ''}`;
      if (k > melhor) melhor = k;
    });
    return melhor;
  }

  // Índice dom normalizado → { chave (crua, como está no banco), adsAtivos, historico }.
  // Duas chaves cruas que viram a mesma: fica a de registro mais recente.
  function indiceBiblioteca(cache) {
    const idx = new Map();
    Object.entries(cache || {}).forEach(([bruto, v]) => {
      const k = chave(bruto);
      if (!k) return;
      const entrada = { chave: bruto, adsAtivos: Number(v?.adsAtivos) || 0, adMaisAntigo: v?.adMaisAntigo || null,
                        midia: v?.midia || null, historico: Array.isArray(v?.historico) ? v.historico : [] };
      const atual = idx.get(k);
      if (!atual || _ultimoRegistro(entrada.historico) > _ultimoRegistro(atual.historico)) idx.set(k, entrada);
    });
    return idx;
  }

  // Soma de ads ativos dos domínios de anúncio da oferta.
  // → { temDados, atual, anterior, crescimento }
  function adsAtivos(oferta, idx) {
    let temDados = false, atual = 0, anterior = 0;
    oferta.domsAnuncio.forEach((_, dom) => {
      const e = idx.get(dom);
      if (!e) return;
      temDados = true;
      atual += e.adsAtivos;
      const ult = e.historico[e.historico.length - 1];
      anterior += ult && ult.anterior != null ? Number(ult.anterior) || 0 : e.adsAtivos;
    });
    return { temDados, atual, anterior, crescimento: temDados ? atual - anterior : null };
  }

  // ── Contas na Biblioteca (chave = ID da página) ───────────────────────

  // Registros de conta da oferta: [{ conta, reg }] só das contas com ID e dado
  function _contasComDado(oferta, contasCache) {
    const out = [];
    oferta.contas.forEach(c => {
      const reg = c.id ? contasCache?.[c.id] : null;
      if (reg) out.push({ conta: c, reg });
    });
    return out;
  }

  // Soma de ads ativos das contas da oferta. → { temDados, atual, anterior, crescimento }
  function adsContas(oferta, contasCache) {
    let temDados = false, atual = 0, anterior = 0;
    _contasComDado(oferta, contasCache).forEach(({ reg }) => {
      temDados = true;
      const ads = Number(reg.adsAtivos) || 0;
      atual += ads;
      const h = reg.historico || [];
      const ult = h[h.length - 1];
      anterior += ult && ult.anterior != null ? Number(ult.anterior) || 0 : ads;
    });
    return { temDados, atual, anterior, crescimento: temDados ? atual - anterior : null };
  }

  // Registros de domínio + conta da oferta (para data, mídia e checagem)
  function _registros(oferta, idx, contasCache) {
    const regs = [];
    oferta.domsAnuncio.forEach((_, dom) => { const e = idx.get(dom); if (e) regs.push(e); });
    _contasComDado(oferta, contasCache).forEach(({ reg }) => regs.push(reg));
    return regs;
  }

  // Data mais antiga entre domínios e contas (YYYY-MM-DD) ou null
  function adMaisAntigo(oferta, idx, contasCache) {
    const datas = _registros(oferta, idx, contasCache).map(r => r.adMaisAntigo).filter(Boolean).sort();
    return datas[0] || null;
  }

  function midia(oferta, idx, contasCache) {
    return Biblioteca.combinarMidias(_registros(oferta, idx, contasCache).map(r => r.midia));
  }

  // Data da última checagem (último registro do histórico) entre domínios e contas
  function ultimaChecagem(oferta, idx, contasCache) {
    let ult = null;
    _registros(oferta, idx, contasCache).forEach(r => {
      (r.historico || []).forEach(h => { if (h?.data && (!ult || h.data > ult)) ult = h.data; });
    });
    return ult;
  }

  // ── Alertas ──────────────────────────────────────────────────────────

  const DIAS_DADO_VELHO = 3;

  function _zerou(reg) {
    const h = reg?.historico || [];
    if (!h.length) return false;
    const ult = h[h.length - 1];
    if (Number(ult.novo) !== 0 || (Number(reg.adsAtivos) || 0) !== 0) return false;
    return h.some(x => Number(x.novo) > 0 || Number(x.anterior) > 0);
  }

  function _diasAtras(hoje, n) {
    const [y, m, d] = hoje.split('-').map(Number);
    const dt = new Date(y, m - 1, d - n);
    const p = x => String(x).padStart(2, '0');
    return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`;
  }

  // → [{ tipo, texto }]
  function alertas(oferta, idx, grupo, hoje, contasCache = {}) {
    const out = [];
    const limite = _diasAtras(hoje, DIAS_NOVO - 1);
    const contasDado = _contasComDado(oferta, contasCache);
    const contaAtiva = contasDado.some(({ reg }) => (Number(reg.adsAtivos) || 0) > 0);

    // domínio zerou (com conta ativa vira "conta segue ativa")
    oferta.domsAnuncio.forEach((_, dom) => {
      if (!_zerou(idx.get(dom))) return;
      if (contaAtiva) { out.push({ tipo: 'zerou', texto: `domínio ${dom} zerou, conta segue ativa` }); return; }
      const outroAtivo = [...oferta.domsAnuncio.keys()].some(o => o !== dom && (idx.get(o)?.adsAtivos || 0) > 0);
      if (outroAtivo) out.push({ tipo: 'zerou', texto: `domínio ${dom} zerou` });
    });

    // conta zerou (mesma lógica: outra conta da oferta segue > 0)
    contasDado.forEach(({ conta, reg }) => {
      if (!_zerou(reg)) return;
      const outraAtiva = contasDado.some(x => x.conta.chave !== conta.chave && (Number(x.reg.adsAtivos) || 0) > 0);
      if (outraAtiva) out.push({ tipo: 'zerou', texto: `conta ${conta.nome} zerou` });
    });

    if (midia(oferta, idx, contasCache) === 'catalogo') out.push({ tipo: 'catalogo', texto: '🛍 só catálogo' });

    const ult = ultimaChecagem(oferta, idx, contasCache);
    const dias = ult ? Biblioteca.diasDesde(ult, hoje) : null;
    if (dias != null && dias > DIAS_DADO_VELHO) out.push({ tipo: 'dadoVelho', texto: `📅 dado velho (${dias} dias)` });

    // domínio novo
    const doms = new Set([...oferta.domsAnuncio.keys(), ...oferta.domsFinais.keys()]);
    doms.forEach(dom => {
      const p = grupo.primeiroPorDominio.get(dom);
      if (p && p >= limite) out.push({ tipo: 'domNovo', texto: `🆕 domínio novo: ${dom}` });
    });

    // conta nova / ID
    oferta.contas.forEach(c => {
      const p = grupo.primeiroPorConta.get(c.chave);
      if (p && p >= limite) out.push({ tipo: 'contaNova', texto: `🆕 conta nova: ${c.nome}` });
    });
    if ([...oferta.contas.values()].some(c => c.status === 'suspeito')) out.push({ tipo: 'idSuspeito', texto: '⚠ ID suspeito' });
    if ([...oferta.contas.values()].some(c => c.status === 'semId'))    out.push({ tipo: 'semId',      texto: 'sem ID' });

    return out;
  }

  // ── Diagnóstico do agrupamento (só leitura; rodar no console) ─────────
  // Ofertas.diagnosticar()                → objeto com o relatório
  // Ofertas.diagnosticar({ baixar: true }) → também baixa diagnostico-ofertas.json

  const VALORES_INVALIDOS = ['-', 's', 'n/a', 'na', 'n'];

  // Motivo de um valor de domínio ser inválido (ou null se parece domínio)
  function _motivoInvalido(bruto) {
    const t = String(bruto ?? '').trim();
    const k = chave(t);
    if (VALORES_INVALIDOS.includes(t.toLowerCase())) return `valor "${t}"`;
    if (!k) return 'vazio após normalizar';
    if (/\s/.test(k)) return 'com espaço';
    if (!k.includes('.')) return 'sem ponto';
    return null;
  }

  const _ehRede = dominioGenerico;

  function _resumoFunil(f) {
    return { id: f.id, data: f.data || '', conta: f.conta || '', nicho: f.nicho || '', produto: f.produto || '' };
  }

  // Componentes conexos de `itens` ([{ f, doms: [chave] }]) ligando por domínio,
  // sem usar os domínios de `excluir`. → [[item]]
  function _componentes(itens, excluir = new Set()) {
    const pai = itens.map((_, i) => i);
    const raiz = i => { while (pai[i] !== i) { pai[i] = pai[pai[i]]; i = pai[i]; } return i; };
    const dono = new Map();
    itens.forEach((it, i) => it.doms.forEach(d => {
      if (excluir.has(d)) return;
      if (dono.has(d)) { const a = raiz(dono.get(d)), b = raiz(i); if (a !== b) pai[b] = a; }
      else dono.set(d, i);
    }));
    const g = new Map();
    itens.forEach((it, i) => { const r = raiz(i); if (!g.has(r)) g.set(r, []); g.get(r).push(it); });
    return [...g.values()];
  }

  function _resumoPedaco(itens) {
    const prods = new Map(), nichos = new Set(), doms = new Set();
    itens.forEach(({ f, doms: ds }) => {
      if (produtoValido(f.produto)) {
        const k = chaveProduto(f.produto);
        prods.set(k, (prods.get(k) || 0) + 1);
      }
      if (f.nicho) nichos.add(f.nicho);
      ds.forEach(d => doms.add(d));
    });
    return {
      funis: itens.length,
      produtos: [...prods.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} (${n})`),
      nichos: [...nichos].sort(),
      dominios: doms.size,
    };
  }

  function diagnosticar(opts = {}) {
    const funnels = (opts.funis || (typeof window !== 'undefined' && window._funnelsGlobal) || []).filter(Boolean);

    // 1) Domínios por nº de produtos distintos
    const porDom = new Map();   // `${tipo}|${dom}` → dados
    const reg = (tipo, dom, f) => {
      const k = `${tipo}|${dom}`;
      if (!porDom.has(k)) porDom.set(k, { dominio: dom, tipo, produtos: new Map(), nichos: new Set(), funis: 0 });
      const d = porDom.get(k);
      d.funis++;
      if (f.nicho) d.nichos.add(f.nicho);
      if (produtoValido(f.produto)) {
        const kp = chaveProduto(f.produto);
        d.produtos.set(kp, (d.produtos.get(kp) || 0) + 1);
      }
    };

    // 2) Inválidos e redes; 3) checkout no domínio final
    const invalidos = new Map();   // `${campo}|${bruto}` → { valor, campo, motivo, funis }
    const redes = new Map();       // dom → { dominio, campos:Set, funis }
    const checkoutNoFinal = [];

    const marcarInvalido = (campo, bruto, motivo) => {
      const k = `${campo}|${String(bruto).trim()}`;
      if (!invalidos.has(k)) invalidos.set(k, { valor: String(bruto).trim(), campo, motivo, funis: 0 });
      invalidos.get(k).funis++;
    };
    const marcarRede = (campo, dom) => {
      if (!redes.has(dom)) redes.set(dom, { dominio: dom, campos: new Set(), funis: 0 });
      const r = redes.get(dom); r.campos.add(campo); r.funis++;
    };

    funnels.forEach(f => {
      // anúncio
      if (f.domAnuncio != null && String(f.domAnuncio).trim()) {
        const m = _motivoInvalido(f.domAnuncio);
        if (m) marcarInvalido('domAnuncio', f.domAnuncio, m);
        const an = dominioAnuncio(f);
        if (an) { reg('anúncio', an, f); if (_ehRede(an)) marcarRede('domAnuncio', an); }
      }
      // finais (mesma fonte do agrupamento: domFinal, senão domFinalFull)
      const campoFin = linhas(f.domFinal).length ? 'domFinal' : 'domFinalFull';
      const fonte = linhas(f[campoFin]);
      fonte.forEach(l => {
        if (Checkout.ehCheckout(l)) {
          checkoutNoFinal.push({ ..._resumoFunil(f), campo: campoFin, valor: l });
          return;
        }
        const m = _motivoInvalido(l);
        if (m) marcarInvalido(campoFin, l, m);
      });
      dominiosFinais(f).forEach(d => { reg('final', d, f); if (_ehRede(d)) marcarRede(campoFin, d); });
    });

    const dominios = [...porDom.values()].map(d => ({
      dominio: d.dominio, tipo: d.tipo, nProdutos: d.produtos.size, nNichos: d.nichos.size, nFunis: d.funis,
      produtos: [...d.produtos.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} (${n})`),
      nichos: [...d.nichos].sort(),
    })).sort((a, b) => b.nProdutos - a.nProdutos || b.nNichos - a.nNichos || b.nFunis - a.nFunis);

    // 4) Maior oferta (ou a que contém o produto opts.oferta) e domínios ponte
    const grupo = agrupar(funnels);
    const ordenadas = [...grupo.ofertas].sort((a, b) => b.funis.length - a.funis.length);
    const alvo = opts.oferta ? chaveProduto(opts.oferta) : null;
    const maior = alvo
      ? ordenadas.find(o => o.funis.some(f => chaveProduto(f.produto) === alvo))
      : ordenadas[0];
    let maiorOferta = null;
    if (maior) {
      const itens = maior.funis.map(f => {
        const doms = [];
        const an = dominioAnuncio(f);
        const liga = d => !grupo.compartilhados.has(d);
        if (an && liga(an)) doms.push(an);
        dominiosFinais(f).forEach(d => { if (liga(d) && !doms.includes(d)) doms.push(d); });
        return { f, doms };
      });
      const todosDoms = [...new Set(itens.flatMap(i => i.doms))];
      const pontes = [];
      todosDoms.forEach(dom => {
        const partes = _componentes(itens, new Set([dom]));
        if (partes.length < 2) return;
        const pedacos = partes.map(_resumoPedaco).sort((a, b) => b.funis - a.funis);
        pontes.push({
          dominio: dom,
          nPedacos: pedacos.length,
          maiorPedaco: pedacos[0].funis,
          funisComODominio: itens.filter(i => i.doms.includes(dom)).length,
          pedacos,
        });
      });
      // ponte que mais separa primeiro: menor "maior pedaço", depois mais pedaços
      pontes.sort((a, b) => a.maiorPedaco - b.maiorPedaco || b.nPedacos - a.nPedacos);
      maiorOferta = {
        titulo: maior.titulo,
        resumo: _resumoPedaco(itens),
        contas: maior.contas.size,
        dominiosAnuncio: maior.domsAnuncio.size,
        dominiosFinais: maior.domsFinais.size,
        pontes,
      };
    }

    const resultado = {
      geradoEm: new Date().toISOString(),
      totais: {
        funis: funnels.length,
        ofertas: grupo.ofertas.length,
        dominios: dominios.length,
        compartilhados: grupo.compartilhados.size,
        dominiosCom3MaisProdutos: dominios.filter(d => d.nProdutos >= 3).length,
        dominiosCom2MaisNichos: dominios.filter(d => d.nNichos >= 2).length,
        maioresOfertas: ordenadas.slice(0, 10).map(o => ({
          titulo: o.titulo, funis: o.funis.length, nichos: o.nichos, contas: o.contas.size,
          dominiosAnuncio: o.domsAnuncio.size, dominiosFinais: o.domsFinais.size,
        })),
      },
      dominios,
      invalidos: [...invalidos.values()].sort((a, b) => b.funis - a.funis),
      redes: [...redes.values()].map(r => ({ ...r, campos: [...r.campos] })).sort((a, b) => b.funis - a.funis),
      checkoutNoFinal,
      maiorOferta,
    };

    if (opts.console !== false && typeof console !== 'undefined') {
      console.log('[diagnóstico] totais', resultado.totais);
      console.table(dominios.slice(0, 40).map(d => ({ ...d, produtos: d.produtos.join(', '), nichos: d.nichos.join(',') })));
      if (resultado.invalidos.length) console.table(resultado.invalidos);
      if (resultado.redes.length) console.table(resultado.redes);
      if (checkoutNoFinal.length) console.table(checkoutNoFinal);
      if (maiorOferta) console.table(maiorOferta.pontes.map(p => ({ dominio: p.dominio, nPedacos: p.nPedacos, maiorPedaco: p.maiorPedaco, pedacos: p.pedacos.map(x => `${x.funis}f [${x.nichos}] ${x.produtos.slice(0, 4).join(', ')}`).join(' | ') })));
    }
    if (opts.baixar && typeof document !== 'undefined') {
      const blob = new Blob([JSON.stringify(resultado, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'diagnostico-ofertas.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
    return resultado;
  }

  return {
    diagnosticar,
    DOMINIOS_IGNORADOS, DOMINIOS_GENERICOS, LIMITE_PRODUTOS, LIMITE_NICHOS, LIGAR_MESMO_PRODUTO, PRODUTOS_GENERICOS,
    RE_ID_VALIDO, chaveProduto, produtoValido, dominioInvalido, dominioGenerico,
    dominiosFinais, dominioAnuncio, checkoutsDoFunil, plataformaCheckout,
    infoConta, urlBibliotecaPagina,
    agrupar, indiceBiblioteca, adsAtivos, alertas,
    adsContas, adMaisAntigo, midia, ultimaChecagem,
  };
})();

if (typeof window !== 'undefined') window.Ofertas = Ofertas;
