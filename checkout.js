/* ============================================================
   checkout.js — reconhecimento de links de checkout
   Um link de checkout nunca é URL/domínio final do funil: vai
   para o campo `checkout` (uma URL por linha).
   ============================================================ */

const Checkout = (() => {

  // Lista editável: o host é igual a um destes domínios ou termina com
  // "." + domínio (ex.: rollonrelf.pay.clickbank.net).
  const PLATAFORMAS_CHECKOUT = [
    'pay.clickbank.net',
    'jvzoo.com',
    'wealthpay.io',
    'pagamerican.app',
    'buygoods.com',
    'digistore24.com',
    'checkout-ds24.com',
    'mycartpanda.com',
  ];

  // Aceita URL completa ou só o domínio (ex.: "BUYGOODS.COM" do domFinal).
  function _parse(url) {
    const s = String(url ?? '').trim().replace(/_+$/, '');
    if (!s) return null;
    try { return new URL(s); } catch {}
    try { return new URL('https://' + s); } catch {}
    return null;
  }

  function ehCheckout(url) {
    const u = _parse(url);
    if (!u) return false;
    const host = u.hostname.toLowerCase().replace(/\.$/, '');
    const hostSemWww = host.replace(/^www\./, '');
    const caminho = (() => { try { return decodeURIComponent(u.pathname); } catch { return u.pathname; } })().toLowerCase();

    // a) "checkout" no host ou no caminho
    if (host.includes('checkout') || caminho.includes('checkout')) return true;
    // b) host começa com pay. ou order.
    if (/^(pay|order)\./.test(hostSemWww)) return true;
    // c) plataforma conhecida
    return PLATAFORMAS_CHECKOUT.some(d => {
      d = d.toLowerCase();
      return hostSemWww === d || hostSemWww.endsWith('.' + d);
    });
  }

  function linhas(s) {
    return String(s ?? '').split('\n').map(l => l.trim()).filter(Boolean);
  }

  // Domínio no formato do domFinal: sem www., em maiúsculas.
  function dominio(url) {
    const u = _parse(url);
    return u ? u.hostname.replace(/^www\./i, '').toUpperCase() : String(url).trim().toUpperCase();
  }

  // Domínios finais do funil, sem checkout (vale também para funis antigos
  // ainda não migrados). Mantém a regra de split das telas.
  function dominiosFinais(f) {
    if (!f || !f.domFinal) return [];
    const doms = (f.split === true || f.split === 'true')
      ? linhas(f.domFinal)
      : [String(f.domFinal).trim()].filter(Boolean);
    return doms.filter(d => !ehCheckout(d));
  }

  function juntarLinhas(...listas) {
    const vistos = new Set();
    const out = [];
    listas.flat().forEach(l => {
      const k = String(l).trim();
      if (!k || vistos.has(k.toLowerCase())) return;
      vistos.add(k.toLowerCase());
      out.push(k);
    });
    return out;
  }

  // Separa as linhas de checkout de domFinalFull/domFinal de um funil.
  // → null se nada muda; senão { depois, checkoutUrls, semFinal }.
  function separar(f) {
    const fullLinhas = linhas(f.domFinalFull);
    const domLinhas  = linhas(f.domFinal);

    const urlsCheckout = fullLinhas.filter(ehCheckout);
    const urlsFinais   = fullLinhas.filter(u => !ehCheckout(u));

    let domsFinais, extras = [];
    if (fullLinhas.length) {
      if (!urlsCheckout.length) return null;
      // Mantém as linhas do domFinal que batem com uma URL final restante;
      // se nenhuma bate (ex.: domínios colados sem quebra de linha em dados
      // antigos), refaz o domFinal a partir das URLs finais.
      const domsRestantes = [...new Set(urlsFinais.map(dominio))];
      domsFinais = domLinhas.filter(d => domsRestantes.includes(d.toUpperCase()));
      if (domsFinais.length !== domsRestantes.length) domsFinais = domsRestantes;
    } else {
      // Sem URL completa: só o domFinal (domínio) indica o checkout
      const domsCheckout = domLinhas.filter(d => ehCheckout(d));
      if (!domsCheckout.length) return null;
      domsFinais = domLinhas.filter(d => !ehCheckout(d));
      extras = domsCheckout.map(d => 'https://' + d.toLowerCase());
    }

    const checkoutUrls = juntarLinhas(urlsCheckout, extras);
    const qtdFinais = fullLinhas.length ? urlsFinais.length : domsFinais.length;

    return {
      checkoutUrls,
      semFinal: qtdFinais === 0,
      depois: {
        domFinal:     domsFinais.join('\n'),
        domFinalFull: urlsFinais.join('\n'),
        split:        qtdFinais >= 2,
        checkout:     juntarLinhas(linhas(f.checkout), checkoutUrls).join('\n'),
      },
    };
  }

  // Corrige funis já salvos. Com aplicar:false só devolve a prévia.
  // → { mudancas, semFinal, funnels } — `funnels` é a lista com as mudanças
  //   aplicadas (mesmos ids, mesma ordem) quando aplicar:true; senão a original.
  function migrarFunis(funnels, { aplicar = false } = {}) {
    const mudancas = [];
    const semFinal = [];
    const porId = new Map();

    (funnels || []).forEach(f => {
      const r = separar(f);
      if (!r) return;
      const item = {
        id:    f.id,
        conta: f.conta || null,
        data:  f.data  || null,
        checkout: r.checkoutUrls,
        antes:  { domFinal: f.domFinal || '', domFinalFull: f.domFinalFull || '', split: f.split === true || f.split === 'true', checkout: f.checkout || '' },
        depois: r.depois,
      };
      if (r.semFinal) { semFinal.push(item); return; }
      mudancas.push(item);
      porId.set(f.id, r.depois);
    });

    const lista = aplicar
      ? (funnels || []).map(f => porId.has(f.id) ? { ...f, ...porId.get(f.id) } : f)
      : funnels;

    return { mudancas, semFinal, funnels: lista };
  }

  return { PLATAFORMAS_CHECKOUT, ehCheckout, dominio, dominiosFinais, migrarFunis };
})();

if (typeof window !== 'undefined') window.Checkout = Checkout;
if (typeof module !== 'undefined' && module.exports) module.exports = Checkout;
