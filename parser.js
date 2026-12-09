/* ============================================================
   parser.js — extração de dados do bloco de texto colado
   ============================================================ */

const Parser = (() => {

  // REGRA 0 — caracteres invisíveis a remover
  const INVISIBLE_RE = /[\u200B\u200C\u200D\u200E\u200F\u202A\u202B\u202C\u202D\u202E\uFEFF\u2060\u2061\u2062\u2063\u2064\u00AD]/g;

  function stripInvisible(str) {
    return str.replace(INVISIBLE_RE, '');
  }

  // ── Views parsing ──────────────────────────────────────────────────────
  // "4,4K" → 4400 | "1K" → 1000 | "1.2M" → 1200000 | "458000" → 458000
  function parseViews(str) {
    if (!str) return null;
    str = str.trim().toUpperCase().replace(/\s/g, '');

    let mult = 1;
    if      (str.endsWith('M')) { mult = 1_000_000; str = str.slice(0, -1); }
    else if (str.endsWith('K')) { mult = 1_000;     str = str.slice(0, -1); }

    const num = parseFloat(str.replace(',', '.'));
    return isNaN(num) ? null : Math.round(num * mult);
  }

  // ── Views formatting ───────────────────────────────────────────────────
  // 4400 → "4.4k" | 1200000 → "1.2M" | 500 → "500"
  function formatViews(n) {
    if (n == null || n === '') return '';
    n = parseInt(n, 10);
    if (isNaN(n)) return '';

    if (n >= 1_000_000) {
      const v = n / 1_000_000;
      return (Number.isInteger(v) ? v : parseFloat(v.toFixed(1))) + 'M';
    }
    if (n >= 1_000) {
      const v = n / 1_000;
      return (Number.isInteger(v) ? v : parseFloat(v.toFixed(1))) + 'k';
    }
    return String(n);
  }

  function domainFromUrl(url) {
    try {
      return new URL(url.trim()).hostname.replace(/^www\./i, '').toUpperCase();
    } catch {
      return url.trim().toUpperCase();
    }
  }

  // Detecta se uma linha contém URL (com ou sem underscores)
  function isUrlLine(line) {
    return /__https?:\/\//i.test(line) || /^\s*https?:\/\//i.test(line);
  }

  // URL do poster do vídeo (CDN do Facebook/Instagram), colada abaixo da URL do anúncio
  function isPosterLine(line) {
    if (!isUrlLine(line)) return false;
    const url = extractUrl(line);
    if (!url) return false;
    try {
      const host = new URL(url).hostname.toLowerCase();
      return host.endsWith('fbcdn.net') || host.endsWith('cdninstagram.com');
    } catch { return false; }
  }

  function isFacebookLine(line) {
    if (isPosterLine(line)) return false;
    return isUrlLine(line) && /facebook\.com/i.test(line);
  }

  function isInstagramLine(line) {
    if (isPosterLine(line)) return false;
    return isUrlLine(line) && /instagram\.com/i.test(line);
  }

  // URL nativa visível (l.facebook.com/l.php) — classificada ANTES de qualquer regra
  // do formato antigo: os `__` de `__cft__[0]=`, `__tn__=` ou de dentro do `u=`
  // nunca devem ser lidos como marcadores __URL__.
  function isNativaLine(line) {
    return /^https?:\/\/l\.facebook\.com\/l\.php/i.test(String(line).trim());
  }

  // URL do anúncio: facebook.com (exceto l./lm.facebook.com) nos padrões
  // {id|slug}/posts/{id}, {id|slug}/videos/{id} ou reel/{id}
  function isAdUrlPattern(url) {
    try {
      const u = new URL(url);
      const host = u.hostname.toLowerCase();
      if (!/(^|\.)facebook\.com$/.test(host) || /^(l|lm)\.facebook\.com$/.test(host)) return false;
      return /^\/(?:[^\/]+\/(?:posts|videos)\/[^\/]+|reel\/\d+)\/?$/i.test(u.pathname);
    } catch { return false; }
  }

  function extractUrl(line) {
    // Markdown: [texto](url)
    const md = line.match(/\[.*?\]\((https?:\/\/[^)]+)\)/);
    if (md) return md[1].trim();

    // Com underscores: __https://...__ ou __https://...
    const m1 = line.match(/__+(https?:\/\/.+?)__+\s*$/i) ||
                line.match(/__+(https?:\/\/.+?)__*/i);
    if (m1) return m1[1].replace(/_+$/, '').trim();

    // Sem underscores (mammoth): linha começa com https://
    const m2 = line.match(/^\s*(https?:\/\/[^\s]+)/i);
    if (m2) return m2[1].replace(/_+$/, '').trim();

    return null;
  }

  // Formato B — domínio no anúncio extraído do parâmetro `u` da URL nativa
  function extrairDominioDaNativa(urlNativa) {
    try {
      const u = new URL(urlNativa.trim()).searchParams.get('u');
      if (u) return new URL(u).hostname.toUpperCase();
    } catch (e) {}
    const m = urlNativa.match(/[?&]u=https?%3A%2F%2F([^%&\/]+)/i);
    return m ? decodeURIComponent(m[1]).toUpperCase() : '';
  }

  // ── Main parser ────────────────────────────────────────────────────────
  function parse(raw, linkMap = {}) {
    // REGRA 0 — pré-processamento
    const rawLines = raw
      .split('\n')
      .map(l => stripInvisible(l).trim())
      .filter(l => l.length > 0);

    // Normalizar linhas quebradas pelo mammoth: se uma linha começa com "- " ou "| ",
    // pertence à linha anterior e deve ser juntada a ela.
    const lines = [];
    for (const linha of rawLines) {
      const ultimo = lines[lines.length - 1];
      if (ultimo && (linha.startsWith('- ') || linha.startsWith('| '))) {
        lines[lines.length - 1] = ultimo + ' ' + linha;
      } else {
        lines.push(linha);
      }
    }

    // URL nativa visível (linha começando com https://l.facebook.com/l.php).
    // Retirada das linhas ANTES das demais regras, para nunca virar URL do anúncio,
    // domFinal nem segundo domínio de split.
    //  - FORMATO B: sem linha de domínio visível → domAnuncio vem do parâmetro `u`.
    //  - VARIAÇÃO DO FORMATO 2: com domínio em texto simples → domAnuncio é esse
    //    domínio e a linha nativa vai inteira para domAnuncioFull (prioridade
    //    sobre o linkMap e sobre o fallback https:// + domínio).
    let urlNativaB = null, urlNativaVisivel = null;
    const temDominioVisivel = lines.slice(1).some(l =>
      !isNativaLine(l) && !isUrlLine(l) && /^[A-Z0-9][A-Z0-9\-]*\.[A-Z]{2,}/i.test(l.split(/\s+/)[0])
    );
    const idxNativa = lines.findIndex((l, i) => i > 0 && isNativaLine(l));
    if (idxNativa > 0) {
      const nativa = lines[idxNativa].trim();
      for (let i = lines.length - 1; i > 0; i--) if (isNativaLine(lines[i])) lines.splice(i, 1);
      if (temDominioVisivel) urlNativaVisivel = nativa;
      else                   urlNativaB        = nativa;
    }

    let adId = null, data = LinkAnuncio.hoje();
    let conta = null, nicho = null, produto = null;
    let urlAnuncio = null, urlAnuncioFull = null;
    let views = null, famoso = null;
    let domAnuncio = null, domAnuncioFull = null;
    let domFinal = null, domFinalFull = null, split = false;
    let obs = '', gasto = null, conversao = null, moeda = 'BRL', urlVsl = null;

    // REGRA 1 — linha 0: adId | conta | nicho | produto
    if (lines.length > 0) {
      const m = lines[0].match(/^([\d]+)\s*-\s*(.+?)\s*\|\s*([A-Z]{2})\s*\|\s*(.+)$/i);
      if (m) {
        adId    = m[1];
        conta   = m[1].trim() + ' - ' + m[2].trim();
        nicho   = m[3].trim().toUpperCase();
        if (nicho === 'LG') nicho = 'PU';   // nicho renomeado LG → PU (docs antigos)
        produto = Storage.normalizeProduto(m[4]);
      }
    }

    // REGRA 3 — domínio no anúncio (primeira linha que bata, exceto linha 0 e URL lines)
    let domNativaVisivel = null;
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (isUrlLine(line)) continue;
      if (!domAnuncio) {
        const token = line.split(/\s+/)[0];
        if (/^[A-Z0-9][A-Z0-9\-]*\.[A-Z]{2,}/i.test(token)) {
          domAnuncio     = token.toUpperCase();
          domAnuncioFull = 'https://' + token.toLowerCase();

          // URL nativa (l.facebook.com/l.php) não é domínio visível: domínio vem do parâmetro `u`
          const limpa = stripInvisible(line).replace(/^_+|_+$/g, '').trim();
          if (/l\.facebook\.com\/l\.php/i.test(limpa)) {
            const href = linkMap[domAnuncio] || linkMap[line.toUpperCase()];
            const nativa = /^https?:\/\//i.test(limpa) ? limpa : 'https://' + limpa;
            domNativaVisivel = (href && extrairDominioDaNativa(href)) || extrairDominioDaNativa(nativa);
          }
        }
      }
    }

    // REGRA 3B — URL nativa do Facebook para domAnuncioFull
    // Prioridade 0: linha nativa visível (variação do formato 2)
    if (urlNativaVisivel) {
      domAnuncioFull = urlNativaVisivel;
    // Prioridade 1: linkMap vindo do .docx (hiperlink embutido no domínio visível)
    } else if (domAnuncio && linkMap[domAnuncio] &&
        /l\.facebook\.com\/l\.php/i.test(linkMap[domAnuncio])) {
      domAnuncioFull = linkMap[domAnuncio];
    } else {
      // Prioridade 2: link nativo presente no texto puro (colagem manual)
      const linkNativo = lines.find(l =>
        /https?:\/\/l\.facebook\.com\/l\.php/i.test(l)
      );
      if (linkNativo) {
        const m = linkNativo.match(/__?(https?:\/\/l\.facebook\.com\/l\.php[^\s_]+)__?/i) ||
                  linkNativo.match(/(https?:\/\/l\.facebook\.com\/l\.php[^\s]+)/i);
        if (m) domAnuncioFull = m[1].replace(/_+$/, '').trim();
      }
    }

    // REGRA 2 — URL do anúncio (Facebook ou Instagram como fallback)
    // Preferência: link nos padrões posts/videos/reel; depois qualquer facebook.com
    // que não seja l.facebook.com (mantém formatos antigos como watch/?v=).
    const adLine = lines.find(l => isFacebookLine(l) && isAdUrlPattern(extractUrl(l))) ||
                   lines.find(l => isFacebookLine(l) && !/^\W*(https?:\/\/)?l\.facebook\.com/i.test(l.replace(/^_+/, ''))) ||
                   lines.find(isFacebookLine) || lines.find(isInstagramLine);
    if (adLine) {
      urlAnuncio = extractUrl(adLine) || '';
      urlAnuncioFull = urlAnuncio;

      // Views e famoso só existem em linhas Facebook — pular se for Instagram
      if (isFacebookLine(adLine)) {
        const after = adLine
          .replace(/__+(https?:\/\/.+?)(__+)?/i, '')
          .replace(/^\s*https?:\/\/[^\s]+/i, '')
          .trim();

        const vm = after.match(/([\d]+[,.][\d]+\s*[KkMm]?|[\d]+\s*[KkMm]+)/i);
        if (vm) views = parseViews(vm[1]);

        const tokens = after.replace(vm ? vm[0] : '', '').trim().split(/\s+/);
        for (const t of tokens) {
          const c = stripInvisible(t).toUpperCase();
          if (c === 'F') { famoso = 'sim'; break; }
          if (c === 'S') { famoso = 'nao'; break; }
        }
      }
    }

    // REGRA 4 — URLs finais (não Facebook, não Instagram, não ig_redirect)
    const finalLines = lines.filter(l =>
      isUrlLine(l) &&
      !isPosterLine(l) &&
      !isFacebookLine(l) &&
      !isInstagramLine(l) &&
      !/ig_redirect/i.test(l) &&
      !/converteai\.net/i.test(l)
    );

    // REGRA 5 — URL(s) da VSL/CDN (linhas contendo converteai.net e .m3u8)
    const vslLines = lines.filter(l =>
      /converteai\.net/i.test(l) && /\.m3u8/i.test(l)
    );
    const vslUrls = vslLines
      .map(l => (l.match(/(https?:\/\/[^\s]+\.m3u8[^\s]*)/i) || [])[1])
      .filter(Boolean)
      .map(u => u.replace(/_+$/, '').trim());
    if (vslUrls.length) urlVsl = vslUrls.join('\n');

    // Links de checkout vão para `checkout` e nunca contam como URL final
    const todasFinais   = finalLines.map(extractUrl).filter(Boolean);
    const checkoutUrls  = [...new Set(todasFinais.filter(Checkout.ehCheckout))];
    const finalUrls     = todasFinais.filter(u => !Checkout.ehCheckout(u));
    const checkout      = checkoutUrls.join('\n');

    if (finalUrls.length === 1) {
      domFinalFull = finalUrls[0];
      domFinal     = domainFromUrl(finalUrls[0]);
      split        = false;
    } else if (finalUrls.length >= 2) {
      const domains = [...new Set(finalUrls.map(domainFromUrl))];
      domFinal     = domains.join('\n');
      domFinalFull = finalUrls.join('\n');
      split        = true;
    }

    // REGRA 3 (cont.) — domAnuncio da URL nativa aceita como domínio visível.
    // Aplicado só aqui para a REGRA 3B continuar usando a chave original no linkMap.
    if (domNativaVisivel !== null) domAnuncio = domNativaVisivel;

    // URL do poster do vídeo — campo TRANSITÓRIO (nunca persistido; main.js apaga antes de salvar)
    const posterLine = lines.find(isPosterLine);
    const urlPoster  = posterLine ? extractUrl(posterLine) : null;

    const result = { adId, data, conta, nicho, produto, urlAnuncio, urlAnuncioFull, views, famoso,
             domAnuncio, domAnuncioFull, domFinal, domFinalFull, checkout, split, obs, gasto, conversao, moeda, urlVsl,
             gasto7d: null, conversao7d: null, gasto14d: null, conversao14d: null, urlPoster };

    // FORMATO B — sobrescreve apenas domAnuncio e domAnuncioFull
    if (urlNativaB !== null) {
      result.domAnuncio     = extrairDominioDaNativa(urlNativaB);
      result.domAnuncioFull = urlNativaB;
    }

    return result;
  }

  // ── Preview dos campos extraídos ───────────────────────────────────────
  const PREVIEW_FIELDS = [
    { key: 'adId',           label: 'Ad ID' },
    { key: 'conta',          label: 'Conta' },
    { key: 'nicho',          label: 'Nicho' },
    { key: 'produto',        label: 'Produto' },
    { key: 'urlAnuncio',     label: 'URL Anúncio',       truncate: 50 },
    { key: 'views',          label: 'Views',             fmt: v => formatViews(v) },
    { key: 'famoso',         label: 'Famoso' },
    { key: 'domAnuncio',     label: 'Dom. Anúncio' },
    { key: 'domAnuncioFull', label: 'URL Dom. Anúncio',  truncate: 50 },
    { key: 'domFinal',       label: 'Dom. Final' },
    { key: 'domFinalFull',   label: 'URL Final',         truncate: 60 },
    { key: 'checkout',       label: 'Checkout',          textarea: 'preview-checkout' },
    { key: 'split',          label: 'Split',             fmt: v => v ? 'Sim' : 'Não' },
    { key: 'urlVsl',         label: 'URL VSL',           truncate: 60 },
  ];

  function buildPreviewHTML(data) {
    return PREVIEW_FIELDS.map(f => {
      const raw     = data[f.key];
      if (f.textarea) {
        return `<div class="preview-field preview-field--wide${raw ? ' found' : ''}">
        <label class="preview-field__label" for="${f.textarea}" style="display:block">${f.label} <span class="field-hint">(uma URL por linha)</span></label>
        <textarea id="${f.textarea}" rows="2" spellcheck="false" style="width:100%;font-family:monospace;font-size:11px"
                  placeholder="(nenhum)">${Storage.escHtml(raw || '')}</textarea>
      </div>`;
      }
      const isEmpty = raw === null || raw === undefined || raw === '' || raw === false;
      let display   = isEmpty
        ? '(não encontrado)'
        : (f.fmt ? f.fmt(raw) : String(raw));

      if (!isEmpty && f.truncate && display.length > f.truncate) {
        display = display.slice(0, f.truncate) + '…';
      }

      const cls = isEmpty ? 'missing' : 'found';
      return `<div class="preview-field ${cls}">
        <div class="preview-field__label">${f.label}</div>
        <div class="preview-field__value">${escHtml(display)}</div>
      </div>`;
    }).join('');
  }

  function escHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  return {
    parse,
    parseViews,
    formatViews,
    stripInvisible,
    buildPreviewHTML,
  };
})();
