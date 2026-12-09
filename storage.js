/* ============================================================
   storage.js — persistência (localStorage) + utilitários de dados
   ============================================================ */

const Storage = (() => {

  const KEY = 'funil-tracker-v1';

  // ── CRUD básico ───────────────────────────────────────────────────────

  function load() {
    try {
      return JSON.parse(localStorage.getItem(KEY) || '[]');
    } catch {
      return [];
    }
  }

  function save(funnels) {
    localStorage.setItem(KEY, JSON.stringify(funnels));
  }

  function genId() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }

  // ── Métricas de domínio ───────────────────────────────────────────────

  // Retorna { 'DOMINIO.COM': n } — quantos funis cada dom. final aparece.
  // Funis com split contam separadamente para cada domínio. Checkout nunca conta.
  function getDomainCounts(funnels) {
    const counts = {};
    for (const f of funnels) {
      for (const d of Checkout.dominiosFinais(f)) {
        counts[d] = (counts[d] || 0) + 1;
      }
    }
    return counts;
  }

  // Verifica se algum domínio final do funil está repetido (count > 1)
  function isRepeated(funnel, domCounts) {
    return Checkout.dominiosFinais(funnel).some(d => (domCounts[d] || 0) > 1);
  }

  // ── Formatação de valores ────────────────────────────────────────────

  const CURRENCY_LOCALES = { BRL: 'pt-BR', USD: 'en-US', INR: 'en-IN' };
  const CURRENCY_SYMBOLS = { BRL: 'R$',    USD: '$',     INR: '₹'     };

  function formatCurrency(amount, moeda) {
    if (amount == null || amount === '') return '';
    const locale    = CURRENCY_LOCALES[moeda] || 'pt-BR';
    const symbol    = CURRENCY_SYMBOLS[moeda] || moeda;
    const formatted = parseFloat(amount).toLocaleString(locale, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return `${symbol} ${formatted}`;
  }

  // ── Performance: ROAS / ROI / janelas ────────────────────────────────
  // As colunas `gasto` / `conversao` representam a janela de 30 dias.
  // 7d e 14d ficam em campos próprios (gasto7d, conversao7d, ...).

  const ROAS_LIMITES = { ruim: 1, bom: 2 };

  function calcRoas(gasto, conversao) {
    const g = parseFloat(gasto), c = parseFloat(conversao);
    if (!(g > 0) || isNaN(c)) return null;
    return c / g;
  }

  function calcRoi(gasto, conversao) {
    const g = parseFloat(gasto), c = parseFloat(conversao);
    if (!(g > 0) || isNaN(c)) return null;
    return ((c - g) / g) * 100;
  }

  function fmtRoas(v) { return v == null ? '—' : v.toFixed(2) + 'x'; }

  function fmtRoi(v) {
    if (v == null) return '—';
    return (v >= 0 ? '+' : '') + v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
  }

  function corRoas(v) {
    if (v == null) return 'var(--text-muted)';
    if (v < ROAS_LIMITES.ruim) return '#ff4d4d';
    if (v < ROAS_LIMITES.bom)  return '#f59e0b';
    return '#00c47a';
  }

  // Retorna [{ key:'d7', label:'7d', gasto, conversao }, ...] na ordem 7d, 14d, 30d
  function janelasPerf(f) {
    return [
      { key: 'd7',  label: '7d',  gasto: f.gasto7d  ?? null, conversao: f.conversao7d  ?? null },
      { key: 'd14', label: '14d', gasto: f.gasto14d ?? null, conversao: f.conversao14d ?? null },
      { key: 'd30', label: '30d', gasto: f.gasto    ?? null, conversao: f.conversao    ?? null },
    ];
  }

  // ── CSV Export ────────────────────────────────────────────────────────

  const CSV_HEADERS = [
    'Data',
    'Hora',
    'Conta',
    'Nicho',
    'Produto',
    'URL anúncio',
    'Visualizações',
    'VSL',
    'Famoso',
    'Domínio anúncio',
    'URL anúncio completa',
    'Domínio final',
    'URL final completa',
    'Checkout',
    'Split',
    'Obs',
    'Moeda',
    'Gasto 7d',
    'Conversão 7d',
    'Gasto 14d',
    'Conversão 14d',
    'Gasto 30d',
    'Conversão 30d',
  ];

  function csvCell(val) {
    return '"' + String(val ?? '').replace(/"/g, '""') + '"';
  }

  function exportCSV(funnels) {
    if (!funnels.length) return false;

    const rows = funnels.map(f => [
      f.data,
      f.hora ?? '',
      f.conta,
      f.nicho,
      f.produto,
      f.urlAnuncio,
      f.views ?? '',
      f.urlVsl ?? '',
      f.famoso ?? '',
      f.domAnuncio,
      f.urlAnuncioFull ?? f.urlAnuncio,
      f.domFinal,
      f.domFinalFull,
      f.checkout ?? '',
      f.split ? 'sim' : 'não',
      f.obs ?? '',
      f.moeda ?? 'BRL',
      f.gasto7d      ?? '',
      f.conversao7d  ?? '',
      f.gasto14d     ?? '',
      f.conversao14d ?? '',
      f.gasto        ?? '',
      f.conversao    ?? '',
    ].map(csvCell).join(','));

    const csv  = [CSV_HEADERS.join(','), ...rows].join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url  = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href     = url;
    link.download = `funil-tracker-${LinkAnuncio.hoje()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    return true;
  }

  // ── CSV Import ────────────────────────────────────────────────────────

  // Parser de linha CSV respeitando campos entre aspas e aspas duplas escapadas
  function parseCSVLine(line) {
    const cells = [];
    let cur  = '';
    let inQ  = false;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') { cur += '"'; i++; }  // "" → "
        else inQ = !inQ;
      } else if (ch === ',' && !inQ) {
        cells.push(cur); cur = '';
      } else {
        cur += ch;
      }
    }
    cells.push(cur);
    return cells;
  }

  // Quebra o texto em registros, sem quebrar nas quebras de linha que estão
  // dentro de aspas (células com uma URL por linha: split, checkout).
  function splitCSVRecords(text) {
    const records = [];
    let cur = '', inQ = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '"') inQ = !inQ;   // "" escapado alterna duas vezes: sem efeito
      if (!inQ && (ch === '\n' || ch === '\r')) {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        records.push(cur); cur = '';
        continue;
      }
      cur += ch;
    }
    records.push(cur);
    return records;
  }

  // Normaliza header para busca robusta: remove acentos e converte para minúsculas
  function normalizeHeader(h) {
    return h.toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')   // strip combining marks
      .trim();
  }

  function importCSV(text) {
    const lines = splitCSVRecords(text.replace(/^\uFEFF/, '')).filter(l => l.trim());
    if (lines.length < 2) return { funnels: [], errors: 0 };

    const rawHeaders  = parseCSVLine(lines[0]);
    const normHeaders = rawHeaders.map(normalizeHeader);

    // Localizar colunas pelo conteúdo normalizado do header
    const col = (test) => normHeaders.findIndex(test);

    const iData      = col(h => h === 'data');
    const iHora      = col(h => h === 'hora');
    const iConta     = col(h => h === 'conta');
    const iNicho     = col(h => h === 'nicho');
    const iProduto   = col(h => h === 'produto');
    const iUrlAn     = col(h => h.includes('url an') && !h.includes('complet'));
    const iViews     = col(h => h.includes('visual'));
    const iVsl       = col(h => h.includes('vsl'));
    const iFamoso    = col(h => h === 'famoso');
    const iDomAn     = col(h => h.includes('dominio') && h.includes('anun'));
    const iUrlAnFull = col(h => h.includes('url an') &&  h.includes('complet'));
    const iDomFin    = col(h => h.includes('dominio') && h.includes('fin'));
    const iUrlFin    = col(h => h.includes('url fin'));
    const iCheckout  = col(h => h === 'checkout');
    const iSplit     = col(h => h === 'split');
    const iObs       = col(h => h === 'obs');
    const iMoeda     = col(h => h === 'moeda');
    // Performance por janela: match exato ('gasto 7d', ...). Para 30d, cai
    // no formato antigo ('Gasto total' / 'Valor conversão') se não achar.
    const iGasto7    = col(h => h === 'gasto 7d');
    const iConv7     = col(h => h === 'conversao 7d');
    const iGasto14   = col(h => h === 'gasto 14d');
    const iConv14    = col(h => h === 'conversao 14d');
    const iGasto30   = col(h => h === 'gasto 30d');
    const iConv30    = col(h => h === 'conversao 30d');
    const iGasto     = iGasto30 >= 0 ? iGasto30 : col(h => h === 'gasto total');
    const iConv      = iConv30  >= 0 ? iConv30  : col(h => h === 'valor conversao');

    const get = (row, i) => (i >= 0 && i < row.length ? row[i].trim() : '');
    const getNum = (row, i) => { const v = get(row, i); return v ? (parseFloat(v) || null) : null; };

    const funnels = [];
    let errors    = 0;

    for (let i = 1; i < lines.length; i++) {
      const row = parseCSVLine(lines[i]);
      if (row.every(c => !c.trim())) continue;  // linha vazia

      try {
        const domAnuncio = get(row, iDomAn);
        const splitVal   = get(row, iSplit).toLowerCase() === 'sim';
        const viewsStr   = get(row, iViews);

        funnels.push({
          id:            genId(),
          data:          get(row, iData),
          hora:          get(row, iHora) || null,
          conta:         get(row, iConta),
          nicho:         get(row, iNicho),
          produto:       normalizeProduto(get(row, iProduto)),
          urlAnuncio:    get(row, iUrlAn),
          urlAnuncioFull: get(row, iUrlAnFull) || get(row, iUrlAn),
          views:         viewsStr ? (parseInt(viewsStr, 10) || null) : null,
          urlVsl:        get(row, iVsl) || null,
          famoso:        get(row, iFamoso) || null,
          domAnuncio,
          domAnuncioFull: domAnuncio ? 'https://' + domAnuncio.toLowerCase() : '',
          domFinal:      get(row, iDomFin),
          domFinalFull:  get(row, iUrlFin),
          checkout:      get(row, iCheckout),
          split:         splitVal,
          obs:           get(row, iObs),
          moeda:         get(row, iMoeda) || 'BRL',
          gasto:         getNum(row, iGasto),
          conversao:     getNum(row, iConv),
          gasto7d:       getNum(row, iGasto7),
          conversao7d:   getNum(row, iConv7),
          gasto14d:      getNum(row, iGasto14),
          conversao14d:  getNum(row, iConv14),
        });
      } catch {
        errors++;
      }
    }

    return { funnels, errors };
  }

  // ── Produto desconhecido ──────────────────────────────────────────────

  function isProdutoDesconhecido(produto) {
    return !produto || produto.trim().toUpperCase() === 'S';
  }

  function normalizeProduto(produto) {
    return isProdutoDesconhecido(produto) ? null : produto.trim().toUpperCase();
  }

  // ── Utilitário HTML ───────────────────────────────────────────────────
  // Centralizado aqui para ser compartilhado por tabela.js e analise.js

  function escHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  return {
    load,
    save,
    genId,
    getDomainCounts,
    isRepeated,
    formatCurrency,
    ROAS_LIMITES,
    calcRoas,
    calcRoi,
    fmtRoas,
    fmtRoi,
    corRoas,
    janelasPerf,
    exportCSV,
    importCSV,
    escHtml,
    isProdutoDesconhecido,
    normalizeProduto,
  };
})();

/* ============================================================
   LinkAnuncio — identidade de um anúncio a partir do link.
   Funis e Criativos se ligam pelo link do anúncio; comparar com ===
   quebra a ligação quando o link difere em www., protocolo, barra
   final, maiúsculas ou parâmetros extras. Use sempre este módulo.
   ============================================================ */

const LinkAnuncio = (() => {

  const _cache = new Map();
  const PARAMS_ID = ['ad_archive_id', 'ad_id', 'adid', 'story_fbid', 'fbid', 'v', 'id'];
  const RE_CAMINHO = /\/(?:ads\/(?:library\/)?|videos\/|reel\/|posts\/)(\d{5,})/i;

  function _calcular(url) {
    let s = String(url).trim();
    if (!s) return '';

    // 1. ID numérico em parâmetros da query, em ordem de prioridade
    const q = s.indexOf('?');
    if (q >= 0) {
      const query = s.slice(q + 1).replace(/#.*$/, '');
      const params = new Map();
      query.split('&').forEach(p => {
        const [k, v] = p.split('=');
        if (!k) return;
        let val = v || '';
        try { val = decodeURIComponent(val); } catch {}
        const key = k.toLowerCase();
        if (!params.has(key)) params.set(key, val.trim());
      });
      for (const p of PARAMS_ID) {
        const val = params.get(p);
        if (val && /^\d{5,}$/.test(val)) return 'id:' + val;
      }
    }

    // 2. ID numérico no caminho
    const semQuery = s.replace(/[?#].*$/, '');
    const m = semQuery.match(RE_CAMINHO);
    if (m) return 'id:' + m[1];

    // 3. Link normalizado
    return s.toLowerCase()
      .replace(/#.*$/, '')
      .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
      .replace(/^(?:www\.|m\.|web\.)/, '')
      .replace(/\/+$/, '');
  }

  function chave(url) {
    if (url == null) return '';
    const s = String(url);
    if (_cache.has(s)) return _cache.get(s);
    const k = _calcular(s);
    if (_cache.size > 5000) _cache.clear();
    _cache.set(s, k);
    return k;
  }

  function iguais(a, b) {
    const ka = chave(a);
    return !!ka && ka === chave(b);
  }

  // f.anuncios, ou um fallback para funis antigos (sem `anuncios`).
  function anunciosDoFunil(f) {
    if (!f) return [];
    if (Array.isArray(f.anuncios) && f.anuncios.length > 0) return f.anuncios;
    if (!f.urlAnuncio && !f.urlAnuncioFull) return [];
    return [{
      url: f.urlAnuncio || f.urlAnuncioFull,
      views: f.views ?? null,
      famoso: f.famoso ?? null,
      viewsHistorico: Array.isArray(f.viewsHistorico) ? f.viewsHistorico : [],
    }];
  }

  // 0 = anúncio principal; 1..n = índice em f.anuncios; -1 = não pertence.
  function indiceNoFunil(f, url) {
    if (!f || !chave(url)) return -1;
    if (iguais(f.urlAnuncio, url) || iguais(f.urlAnuncioFull, url)) return 0;
    if (Array.isArray(f.anuncios)) {
      const i = f.anuncios.findIndex(a => a && iguais(a.url, url));
      if (i >= 0) return i;
    }
    return -1;
  }

  // Funil a que o link pertence, preferindo o anúncio principal e o
  // funil mais recente. → { funil, indice } (funil null se não achar).
  function acharFunil(funnels, url) {
    let melhor = null, melhorIdx = -1;
    if (chave(url)) {
      (funnels || []).forEach(f => {
        const i = indiceNoFunil(f, url);
        if (i < 0) return;
        if (!melhor) { melhor = f; melhorIdx = i; return; }
        const principal = i === 0, melhorPrincipal = melhorIdx === 0;
        if (principal !== melhorPrincipal) {
          if (principal) { melhor = f; melhorIdx = i; }
          return;
        }
        const d  = `${f.data || ''} ${f.hora || ''}`;
        const dm = `${melhor.data || ''} ${melhor.hora || ''}`;
        if (d > dm) { melhor = f; melhorIdx = i; }
      });
    }
    return { funil: melhor, indice: melhorIdx };
  }

  // Une listas de histórico sem duplicatas (data|views), ordenado por data.
  function mesclarHistorico(...listas) {
    const vistos = new Set();
    const out = [];
    listas.forEach(l => {
      (Array.isArray(l) ? l : []).forEach(e => {
        if (!e || !e.data || e.views == null) return;
        const k = `${e.data}|${e.views}`;
        if (vistos.has(k)) return;
        vistos.add(k);
        out.push({ data: e.data, views: e.views });
      });
    });
    return out.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  }

  // Histórico do anúncio i. Para o principal, junta f.viewsHistorico
  // (onde a aba Criativos registrava) com anuncios[0].viewsHistorico.
  function historicoDoAnuncio(f, i = 0) {
    if (!f) return [];
    const anuncios = Array.isArray(f.anuncios) ? f.anuncios : [];
    if (i === 0) return mesclarHistorico(f.viewsHistorico, anuncios[0]?.viewsHistorico);
    return mesclarHistorico(anuncios[i]?.viewsHistorico);
  }

  // Data de hoje no fuso local (YYYY-MM-DD). toISOString usa UTC e no
  // Brasil vira o dia seguinte depois das 21h.
  function hoje() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  // Retorna uma cópia do funil com as views do anúncio i atualizadas
  // (views + histórico, em anuncios[i] e, se i=0, em f.views/f.viewsHistorico).
  // Retorna null se nada mudou.
  function aplicarViews(f, i, viewsNovo, viewsAnterior) {
    if (!f || i < 0 || viewsNovo == null) return null;
    const anuncios = anunciosDoFunil(f).map(a => ({ ...a }));
    if (!anuncios[i]) return null;
    const atual = anuncios[i].views ?? null;
    if (atual === viewsNovo) return null;
    // O valor que o funil tinha é a referência; viewsAnterior só cobre a falta dele.
    const anterior = atual != null ? atual : (viewsAnterior ?? null);

    let historico = historicoDoAnuncio(f, i);
    const dia = hoje();
    if (historico.length === 0 && anterior != null && anterior !== viewsNovo) {
      historico.push({ data: f.data || dia, views: anterior });
    }
    const ultimo = historico[historico.length - 1];
    if (!ultimo || ultimo.views !== viewsNovo) historico.push({ data: dia, views: viewsNovo });
    historico = mesclarHistorico(historico);

    anuncios[i].views = viewsNovo;
    anuncios[i].viewsHistorico = historico;
    const novo = { ...f, anuncios };
    if (i === 0) {
      novo.views = viewsNovo;
      novo.viewsHistorico = historico;
    }
    return novo;
  }

  return { chave, iguais, anunciosDoFunil, indiceNoFunil, acharFunil,
           mesclarHistorico, historicoDoAnuncio, hoje, aplicarViews };
})();

window.LinkAnuncio = LinkAnuncio;

/* ============================================================
   Dominio — chave normalizada de um domínio, a partir de um
   domínio solto ("Site.com") ou de uma URL completa
   ("https://www.site.com/x?y"). Use sempre este módulo para
   comparar domínios (ofertas, biblioteca de anúncios).
   ============================================================ */

const Dominio = (() => {

  const _cache = new Map();

  function _calcular(s) {
    return String(s).trim().toLowerCase()
      .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')   // protocolo
      .replace(/^\/\//, '')                      // //site.com
      .replace(/^(?:www\.|m\.)+/, '')             // www. / m.
      .replace(/[\/?#].*$/, '')                  // caminho, query, âncora
      .replace(/^[^@]*@/, '')                     // usuário:senha@
      .replace(/:\d*$/, '')                       // porta
      .replace(/\.+$/, '');                       // ponto final
  }

  function chave(s) {
    if (s == null) return '';
    const str = String(s);
    if (_cache.has(str)) return _cache.get(str);
    const k = _calcular(str);
    if (_cache.size > 5000) _cache.clear();
    _cache.set(str, k);
    return k;
  }

  return { chave };
})();

window.Dominio = Dominio;

/* ============================================================
   Biblioteca — regras dos registros da Biblioteca de Anúncios
   (domínios e contas): validação dos campos e histórico.
   Usado por supabase.js (ao gravar) e analise.js (cache local),
   para os dois aplicarem exatamente a mesma regra.

   Campos: { adsAtivos: int >= 0, adMaisAntigo: 'YYYY-MM-DD' | null,
             midia: 'video' | 'catalogo' | 'misto' | null }
   Campo ausente = não mexe; null = apaga (só data e mídia).
   Histórico: [{ data, hora, anterior, novo, adMaisAntigo, midia }]
   (entradas antigas sem adMaisAntigo/midia continuam válidas).
   ============================================================ */

const Biblioteca = (() => {

  const MIDIAS = ['video', 'catalogo', 'misto'];
  const MIDIA_LABEL = { video: '🎬 vídeo', catalogo: '🛍 catálogo', misto: '🔀 misto' };

  function agora() {
    return {
      data: LinkAnuncio.hoje(),
      hora: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    };
  }

  function _dataValida(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }

  // → { ok: true, campos } (só os campos presentes, normalizados) | { ok: false, erro }
  function validar(entrada, hoje = LinkAnuncio.hoje()) {
    const v = (typeof entrada === 'object' && entrada !== null) ? entrada : { adsAtivos: entrada };
    const campos = {};

    if ('adsAtivos' in v && v.adsAtivos !== undefined) {
      const raw = typeof v.adsAtivos === 'string' ? v.adsAtivos.trim() : v.adsAtivos;
      const n = Number(raw === '' || raw === null ? 0 : raw);
      if (!Number.isInteger(n) || n < 0) return { ok: false, erro: 'Ads ativos precisa ser um número inteiro maior ou igual a 0.' };
      campos.adsAtivos = n;
    }
    if ('adMaisAntigo' in v && v.adMaisAntigo !== undefined) {
      const s = v.adMaisAntigo == null ? '' : String(v.adMaisAntigo).trim();
      if (!s) campos.adMaisAntigo = null;
      else if (!_dataValida(s)) return { ok: false, erro: 'Data do ad mais antigo inválida (use AAAA-MM-DD).' };
      else if (s > hoje) return { ok: false, erro: 'A data do ad mais antigo não pode estar no futuro.' };
      else campos.adMaisAntigo = s;
    }
    if ('midia' in v && v.midia !== undefined) {
      const s = v.midia == null ? '' : String(v.midia).trim().toLowerCase();
      if (!s) campos.midia = null;
      else if (!MIDIAS.includes(s)) return { ok: false, erro: 'Mídia inválida: use video, catalogo ou misto.' };
      else campos.midia = s;
    }
    if ('nome' in v && v.nome !== undefined) campos.nome = String(v.nome ?? '').trim() || null;
    return { ok: true, campos };
  }

  // Aplica campos já validados a um registro { adsAtivos, adMaisAntigo, midia, historico }.
  // Histórico: se já há entrada de hoje, atualiza essa entrada (mantém o `anterior`);
  // senão cria uma nova com anterior = ads ativos de antes.
  function aplicar(registro, campos, quando = agora()) {
    const atual = {
      adsAtivos:    Number(registro?.adsAtivos) || 0,
      adMaisAntigo: registro?.adMaisAntigo ?? null,
      midia:        registro?.midia ?? null,
      historico:    Array.isArray(registro?.historico) ? registro.historico : [],
    };
    const novo = { ...registro, ...atual };
    ['adsAtivos', 'adMaisAntigo', 'midia', 'nome'].forEach(k => { if (k in campos) novo[k] = campos[k]; });

    const historico = atual.historico.slice();
    const entrada = { data: quando.data, hora: quando.hora, novo: novo.adsAtivos, adMaisAntigo: novo.adMaisAntigo, midia: novo.midia };
    let iHoje = -1;
    historico.forEach((h, i) => { if (h && h.data === quando.data) iHoje = i; });
    if (iHoje >= 0) historico[iHoje] = { ...historico[iHoje], ...entrada, anterior: historico[iHoje].anterior ?? atual.adsAtivos };
    else historico.push({ data: quando.data, hora: quando.hora, anterior: atual.adsAtivos, novo: novo.adsAtivos, adMaisAntigo: novo.adMaisAntigo, midia: novo.midia });
    novo.historico = historico;
    return novo;
  }

  // Dias desde uma data YYYY-MM-DD até hoje (local). null se sem data.
  function diasDesde(data, hoje = LinkAnuncio.hoje()) {
    if (!data || !_dataValida(data)) return null;
    const p = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
    return Math.round((p(hoje) - p(data)) / 86400000);
  }

  // Mídia de um conjunto: tudo vídeo → video; tudo catálogo → catalogo;
  // qualquer mistura ou "misto" → misto; sem dado → null.
  function combinarMidias(lista) {
    const v = [...new Set((lista || []).filter(Boolean))];
    if (!v.length) return null;
    if (v.length === 1) return v[0];
    return 'misto';
  }

  return { MIDIAS, MIDIA_LABEL, agora, validar, aplicar, diasDesde, combinarMidias };
})();

window.Biblioteca = Biblioteca;
