/* ============================================================
   ofertas.js — agrupamento de funis em ofertas e dados de contas
   Lógica pura (sem DOM): a aba Análise (analise.js) só renderiza.

   Oferta = componente conexo sobre TODOS os funis: dois funis ficam
   na mesma oferta se têm o mesmo domínio de anúncio normalizado ou
   algum domínio final em comum (transitivo). Checkout nunca liga.
   ============================================================ */

const Ofertas = (() => {

  // Domínios genéricos que não devem ligar ofertas (ex.: encurtadores,
  // hospedagens compartilhadas). Use a forma normalizada: "site.com".
  const DOMINIOS_IGNORADOS = [];

  const DIAS_NOVO = 7;
  const RE_ID_VALIDO = /^\d{14,17}$/;

  const chave = s => Dominio.chave(s);

  function linhas(s) {
    return String(s ?? '').split('\n').map(l => l.trim()).filter(Boolean);
  }

  function ignorado(dom) {
    return DOMINIOS_IGNORADOS.some(d => chave(d) === dom);
  }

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
        if (!ignorado(d.an)) {
          if (donoAn.has(d.an)) unir(donoAn.get(d.an), i); else donoAn.set(d.an, i);
        }
      }
      d.fin.forEach(dom => {
        marcarPrimeiro(primeiroPorDominio, dom, data);
        if (ignorado(dom)) return;
        if (donoFin.has(dom)) unir(donoFin.get(dom), i); else donoFin.set(dom, i);
      });
    });

    const grupos = new Map();
    dados.forEach((d, i) => {
      if (!d.an && !d.fin.length) return;
      const r = raiz(i);
      if (!grupos.has(r)) grupos.set(r, []);
      grupos.get(r).push(d);
    });

    const ofertas = [];
    const porFunil = new Map(), porDominioAnuncio = new Map();

    grupos.forEach(itens => {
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
      };
      ofertas.push(oferta);
      funis.forEach(f => porFunil.set(f.id, oferta));
      domsAnuncio.forEach((_, dom) => { if (!porDominioAnuncio.has(dom)) porDominioAnuncio.set(dom, oferta); });
    });

    return { ofertas, porFunil, porDominioAnuncio, primeiroPorDominio, primeiroPorConta };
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

  return {
    DOMINIOS_IGNORADOS, RE_ID_VALIDO,
    dominiosFinais, dominioAnuncio, checkoutsDoFunil, plataformaCheckout,
    infoConta, urlBibliotecaPagina,
    agrupar, indiceBiblioteca, adsAtivos, alertas,
    adsContas, adMaisAntigo, midia, ultimaChecagem,
  };
})();

if (typeof window !== 'undefined') window.Ofertas = Ofertas;
