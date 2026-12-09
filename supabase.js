/* ============================================================
   supabase.js — persistência na nuvem via Supabase
   ============================================================ */

const SupabaseStorage = (() => {

  const SUPABASE_URL = 'https://dworzfcetqllydpnzsbi.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_SSDXOOiqFFL-VvMwJLSK6A_YLHhS6zP';

  const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

  // ── Mapeamento camelCase ↔ snake_case ─────────────────────────────────

  function toRow(f) {
    return {
      id:               f.id,
      data:             f.data             || null,
      ad_id:            f.adId             || null,
      conta:            f.conta            || null,
      nicho:            f.nicho            || null,
      produto:          f.produto          || null,
      url_anuncio:      f.urlAnuncio       || null,
      url_anuncio_full: f.urlAnuncioFull   || null,
      url_vsl:          f.urlVsl           || null,
      views:            f.views   != null  ? parseInt(f.views, 10)    : null,
      famoso:           f.famoso           || null,
      dom_anuncio:      f.domAnuncio       || null,
      dom_anuncio_full: f.domAnuncioFull   || null,
      dom_final:        f.domFinal         || null,
      dom_final_full:   f.domFinalFull     || null,
      checkout:         f.checkout         || null,
      split:            f.split === true || f.split === 'true',
      obs:              f.obs              || null,
      gasto:            f.gasto     != null ? parseFloat(f.gasto)     : null,
      conversao:        f.conversao != null ? parseFloat(f.conversao) : null,
      gasto_7d:         f.gasto7d      != null ? parseFloat(f.gasto7d)      : null,
      conversao_7d:     f.conversao7d  != null ? parseFloat(f.conversao7d)  : null,
      gasto_14d:        f.gasto14d     != null ? parseFloat(f.gasto14d)     : null,
      conversao_14d:    f.conversao14d != null ? parseFloat(f.conversao14d) : null,
      moeda:            f.moeda            || 'BRL',
      hora:             f.hora             || null,
      anuncios:         Array.isArray(f.anuncios) ? f.anuncios : [],
      views_historico:  Array.isArray(f.viewsHistorico) ? f.viewsHistorico : [],
      tag_lateral:      f.tagLateral || '',
      img_criativo:     f.imgCriativo || null,
    };
  }

  function fromRow(r) {
    return {
      id:             r.id,
      data:           r.data,
      adId:           r.ad_id,
      conta:          r.conta,
      nicho:          r.nicho,
      produto:        r.produto,
      urlAnuncio:     r.url_anuncio,
      urlAnuncioFull: r.url_anuncio_full,
      urlVsl:         r.url_vsl,
      views:          r.views,
      famoso:         r.famoso,
      domAnuncio:     r.dom_anuncio,
      domAnuncioFull: r.dom_anuncio_full,
      domFinal:       r.dom_final,
      domFinalFull:   r.dom_final_full,
      checkout:       r.checkout || '',
      split:          r.split,
      obs:            r.obs,
      gasto:          r.gasto,
      conversao:      r.conversao,
      gasto7d:        r.gasto_7d,
      conversao7d:    r.conversao_7d,
      gasto14d:       r.gasto_14d,
      conversao14d:   r.conversao_14d,
      moeda:          r.moeda || 'BRL',
      hora:           r.hora,
      anuncios:       r.anuncios || [],
      viewsHistorico: r.views_historico || [],
      tagLateral:     r.tag_lateral || '',
      imgCriativo:    r.img_criativo || null,
    };
  }

  // ── Leitura ───────────────────────────────────────────────────────────

  // PostgREST limita cada resposta a um número máximo de linhas (padrão do
  // Supabase: 1000) mesmo sem LIMIT explícito no select. Sem paginação por
  // .range(), tabelas com mais de 1000 funis nunca carregam o restante — o
  // contador "Total de funis" ficava travado em ~1000 mesmo com mais
  // registros salvos. Aqui buscamos em páginas até a página vir incompleta.
  const LOAD_PAGE_SIZE = 1000;

  async function loadFunnels() {
    const all = [];
    let from = 0;

    while (true) {
      const { data, error } = await db
        .from('funis')
        .select('*')
        .order('data',       { ascending: false })
        .order('created_at', { ascending: false })
        .order('id',         { ascending: true })
        .range(from, from + LOAD_PAGE_SIZE - 1);

      if (error) { console.error('Supabase load error:', error); return null; }
      if (!data || !data.length) break;

      all.push(...data);
      if (data.length < LOAD_PAGE_SIZE) break;
      from += LOAD_PAGE_SIZE;
    }

    return all.map(fromRow);
  }

  // ── Sincronização ─────────────────────────────────────────────────────
  // newFunnels: array atual completo
  // deletedIds: IDs que existiam antes e foram removidos

  async function syncFunnels(newFunnels, deletedIds = []) {
    const ops = [];

    // Proteção defensiva: nunca enviar dois itens com o mesmo id no mesmo
    // comando de upsert (o Postgres rejeita o batch inteiro nesse caso:
    // "ON CONFLICT DO UPDATE command cannot affect row a second time").
    const porId = new Map();
    newFunnels.forEach(f => porId.set(f.id, f));
    const deduplicados = Array.from(porId.values());

    if (deduplicados.length !== newFunnels.length) {
      console.warn(
        `syncFunnels: ${newFunnels.length - deduplicados.length} id(s) duplicado(s) removido(s) antes do upsert.`,
        newFunnels.length, '→', deduplicados.length
      );
    }

    if (deduplicados.length) {
      ops.push(
        db.from('funis').upsert(deduplicados.map(toRow), { onConflict: 'id' })
      );
    }

    for (const id of deletedIds) {
      ops.push(db.from('funis').delete().eq('id', id));
    }

    const results = await Promise.all(ops);
    const errs    = results.map(r => r.error).filter(Boolean);
    errs.forEach(e => console.error('Supabase sync error:', e));
    return errs.length === 0;
  }

  // ── Migração do localStorage ──────────────────────────────────────────

  const LOCAL_KEY = 'funil-tracker-v1';

  async function migrarLocalStorage() {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (!raw) return 0;

    let local;
    try { local = JSON.parse(raw); } catch { return 0; }
    if (!Array.isArray(local) || !local.length) return 0;

    // Garantir que todos os IDs locais sejam UUIDs válidos
    local.forEach(f => {
      if (!f.id || !/^[0-9a-f]{8}-[0-9a-f]{4}-/.test(f.id)) {
        f.id = Storage.genId();
      }
    });

    const { error } = await db
      .from('funis')
      .upsert(local.map(toRow), { onConflict: 'id' });

    if (error) { console.error('Migration error:', error); return -1; }

    localStorage.removeItem(LOCAL_KEY);
    return local.length;
  }

  // ── Contas monitoradas ────────────────────────────────────────────────

  async function loadMonitoradas() {
    const { data, error } = await db.from('contas_monitoradas').select('conta').order('created_at');
    if (error) { console.error('Error loading monitoradas:', error); return []; }
    return (data || []).map(r => r.conta);
  }

  async function saveMonitorada(conta) {
    const { error } = await db
      .from('contas_monitoradas')
      .upsert({ conta }, { onConflict: 'conta' });
    if (error) console.error('Error saving monitorada:', error);
  }

  async function deleteMonitorada(conta) {
    const { error } = await db.from('contas_monitoradas').delete().eq('conta', conta);
    if (error) console.error('Error deleting monitorada:', error);
  }

  // ── Biblioteca de Anúncios: domínios e contas ────────────────────────
  //
  // INTERFACE PARA O SCRIPT DE AUTOMAÇÃO (e para a tela)
  //
  // Tabela public.dominios_biblioteca — chave `dominio` (texto, como digitado
  // no funil; hoje em MAIÚSCULAS). Colunas:
  //   ads_ativos int · ad_mais_antigo date (null) · midia text (null) ·
  //   historico jsonb · updated_at timestamptz
  // Tabela public.contas_biblioteca — chave `page_id` (ID da página na
  // Biblioteca, só dígitos). Colunas:
  //   nome text · ads_ativos int · ad_mais_antigo date · midia text ·
  //   historico jsonb · atualizado_em timestamptz
  //
  //   midia: 'video' | 'catalogo' | 'misto' | null
  //   historico: [{ data:'YYYY-MM-DD', hora:'HH:MM', anterior:int, novo:int,
  //                 adMaisAntigo:'YYYY-MM-DD'|null, midia:'video'|...|null }]
  //   Regra do histórico: se já existe entrada com data = hoje, ela é
  //   atualizada (o `anterior` fica o do começo do dia); senão entra uma
  //   nova com anterior = ads_ativos antes da gravação. Toda gravação conta
  //   como checagem, mesmo com o número igual.
  //
  // Pelo app (ou num script que carregue storage.js + supabase.js):
  //   SupabaseStorage.salvarAdsAtivos('DOMINIO.COM', 37)                 // formato antigo
  //   SupabaseStorage.salvarAdsAtivos('DOMINIO.COM', { adsAtivos: 37, adMaisAntigo: '2026-11-02', midia: 'video' })
  //   SupabaseStorage.salvarContaBiblioteca('61550000000000000', { nome: 'Fulano', adsAtivos: 12 })
  //   Campo ausente não é sobrescrito; null apaga data/mídia.
  //   Retorno: { ok: true } | { ok: false, erro } (nada é gravado se inválido).
  // Um script que grave direto na tabela deve seguir a mesma regra.

  const LOCAL_CONTAS_KEY = 'funil-tracker-contas-biblioteca';

  function _registroDe(r) {
    return {
      adsAtivos:    r?.ads_ativos || 0,
      adMaisAntigo: r?.ad_mais_antigo || null,
      midia:        r?.midia || null,
      historico:    Array.isArray(r?.historico) ? r.historico : [],
    };
  }

  async function loadDominiosBiblioteca() {
    let { data, error } = await db.from('dominios_biblioteca').select('dominio,ads_ativos,ad_mais_antigo,midia,historico');
    if (error) {
      // Colunas novas ainda não criadas: lê só as antigas
      console.warn('dominios_biblioteca: lendo sem ad_mais_antigo/midia —', error.message);
      ({ data, error } = await db.from('dominios_biblioteca').select('dominio,ads_ativos,historico'));
    }
    if (error) { console.error('Error loading dominios_biblioteca:', error); return {}; }
    const map = {};
    (data || []).forEach(r => { map[r.dominio] = _registroDe(r); });
    return map;
  }

  async function loadContasBiblioteca() {
    const { data, error } = await db.from('contas_biblioteca').select('page_id,nome,ads_ativos,ad_mais_antigo,midia,historico');
    if (error) {
      console.error('Error loading contas_biblioteca:', error);
      try { return JSON.parse(localStorage.getItem(LOCAL_CONTAS_KEY) || '{}'); } catch { return {}; }
    }
    const map = {};
    (data || []).forEach(r => { map[r.page_id] = { nome: r.nome || null, ..._registroDe(r) }; });
    try { localStorage.setItem(LOCAL_CONTAS_KEY, JSON.stringify(map)); } catch {}
    return map;
  }

  // Lê o registro atual, aplica a regra do histórico e grava só as colunas enviadas.
  async function _salvarBiblioteca(tabela, colChave, chave, valor, colAtualizado) {
    chave = String(chave ?? '').trim();
    if (!chave) return { ok: false, erro: 'Chave vazia.' };
    const v = Biblioteca.validar(valor);
    if (!v.ok) return v;

    let { data, error: errLeitura } = await db.from(tabela)
      .select('ads_ativos,ad_mais_antigo,midia,historico').eq(colChave, chave).maybeSingle();
    if (errLeitura && tabela === 'dominios_biblioteca') {
      // Migração da Fase 2 ainda não rodada: gravar só o número continua funcionando
      if ('adMaisAntigo' in v.campos || 'midia' in v.campos) {
        return { ok: false, erro: 'Rode migrations/2026-12-09-fase2-biblioteca.sql para gravar data e mídia.' };
      }
      ({ data, error: errLeitura } = await db.from(tabela).select('ads_ativos,historico').eq(colChave, chave).maybeSingle());
    }
    if (errLeitura) { console.error(`Error reading ${tabela}:`, errLeitura); return { ok: false, erro: errLeitura.message }; }

    const novo = Biblioteca.aplicar(_registroDe(data), v.campos);
    const row = { [colChave]: chave, ads_ativos: novo.adsAtivos, historico: novo.historico, [colAtualizado]: new Date().toISOString() };
    if ('adMaisAntigo' in v.campos) row.ad_mais_antigo = novo.adMaisAntigo;
    if ('midia' in v.campos)        row.midia          = novo.midia;
    if ('nome' in v.campos)         row.nome           = v.campos.nome;

    const { error } = await db.from(tabela).upsert(row, { onConflict: colChave });
    if (error) { console.error(`Error saving ${tabela}:`, error); return { ok: false, erro: error.message }; }
    return { ok: true, registro: novo };
  }

  // valor: número (formato antigo) ou { adsAtivos, adMaisAntigo, midia }
  async function salvarAdsAtivos(dominio, valor) {
    return _salvarBiblioteca('dominios_biblioteca', 'dominio', dominio, valor, 'updated_at');
  }

  async function salvarContaBiblioteca(pageId, campos) {
    const r = await _salvarBiblioteca('contas_biblioteca', 'page_id', pageId, campos || {}, 'atualizado_em');
    // Fallback local: mantém a cópia em localStorage em dia
    try {
      const v = Biblioteca.validar(campos || {});
      if (v.ok) {
        const local = JSON.parse(localStorage.getItem(LOCAL_CONTAS_KEY) || '{}');
        const anterior = local[pageId] || {};
        const reg = r.ok ? r.registro : Biblioteca.aplicar(anterior, v.campos);
        local[pageId] = { ...reg, nome: 'nome' in v.campos ? v.campos.nome : (anterior.nome ?? null) };
        localStorage.setItem(LOCAL_CONTAS_KEY, JSON.stringify(local));
      }
    } catch {}
    return r;
  }

  async function getHistoricoDominio(dominio) {
    const { data, error } = await db.from('dominios_biblioteca').select('historico,ads_ativos').eq('dominio', dominio).maybeSingle();
    if (error || !data) return { historico: [], adsAtivos: 0 };
    return { historico: data.historico || [], adsAtivos: data.ads_ativos || 0 };
  }

  async function getHistoricoConta(pageId) {
    const { data, error } = await db.from('contas_biblioteca').select('historico,ads_ativos').eq('page_id', pageId).maybeSingle();
    if (error || !data) {
      try {
        const local = JSON.parse(localStorage.getItem(LOCAL_CONTAS_KEY) || '{}')[pageId];
        return { historico: local?.historico || [], adsAtivos: local?.adsAtivos || 0 };
      } catch { return { historico: [], adsAtivos: 0 }; }
    }
    return { historico: data.historico || [], adsAtivos: data.ads_ativos || 0 };
  }

  // ── Imagem do criativo (Storage) ──────────────────────────────────────

  async function uploadImagemCriativo(funilId, blob) {
    const { error } = await db.storage
      .from('criativos')
      .upload(`${funilId}.jpg`, blob, { contentType: 'image/jpeg', upsert: true });
    if (error) { console.error('[img] upload falhou', funilId, error); return null; }
    return db.storage.from('criativos').getPublicUrl(`${funilId}.jpg`).data.publicUrl;
  }

  return { loadFunnels, syncFunnels, migrarLocalStorage, loadMonitoradas, saveMonitorada, deleteMonitorada, loadDominiosBiblioteca, salvarAdsAtivos, getHistoricoDominio,
           loadContasBiblioteca, salvarContaBiblioteca, getHistoricoConta, uploadImagemCriativo };
})();
