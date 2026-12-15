// Função serverless (Vercel): GET /api/resolve?url=<link do Google Maps>
// Converte o link de compartilhar do Maps no link de avaliação direta.
// Retorna { reviewUrl, placeId, name } ou { error }.
//
// Aceita maps.app.goo.gl/…, share.google/… e URLs completas do Maps.
//
// ATENÇÃO: método NÃO oficial (lê a página do Maps). Pode quebrar se o Google
// mudar o HTML — por isso o app sempre oferece o fallback manual.

const MAX_REDIRECTS = 6;
const TIMEOUT_MS = 9000;

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

// Só seguimos links para domínios do Google (evita usar a função como proxy aberto).
function isGoogleHost(hostname) {
  const h = hostname.toLowerCase();
  return (
    h === "goo.gl" ||
    h.endsWith(".goo.gl") ||
    h === "g.co" ||
    h === "g.page" ||
    h === "share.google" ||
    /(^|\.)google\.[a-z.]{2,6}$/.test(h)
  );
}

function parseUrl(raw) {
  try {
    const u = new URL(String(raw).trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u : null;
  } catch {
    return null;
  }
}

// Segue redirecionamentos manualmente, validando o domínio a cada salto.
async function fetchFollowing(startUrl, signal, trace) {
  let url = startUrl;
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    if (!isGoogleHost(url.hostname)) {
      throw new UserError("O link redirecionou para fora do Google. Use o fallback manual.");
    }
    const res = await fetch(url, {
      redirect: "manual",
      signal,
      headers: {
        "User-Agent": UA,
        "Accept-Language": "pt-BR,pt;q=0.9",
        Accept: "text/html,application/xhtml+xml",
        // Tenta pular a página de consentimento de cookies
        Cookie: "CONSENT=YES+cb; SOCS=CAI",
      },
    });
    trace.push(`${res.status} ${url.hostname}${url.pathname}`);
    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) {
      url = new URL(loc, url);
      continue;
    }
    const html = res.ok ? await res.text() : "";
    return { finalUrl: url, status: res.status, html };
  }
  throw new UserError("Redirecionamentos demais. Use o fallback manual.");
}

class UserError extends Error {}

const PLACE_ID_RE = /ChIJ[A-Za-z0-9_-]{10,}/;
const FTID_RE = /(0x[0-9a-f]{6,16}):(0x[0-9a-f]{6,16})/i;

function decodeAll(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

// O Place ID "ChIJ…" é um protobuf em base64url com os dois números do FTID
// (0xAAAA:0xBBBB): 0a 12 | 09 <AAAA em 8 bytes LE> | 11 <BBBB em 8 bytes LE>.
function ftidToPlaceId(hi, lo) {
  const buf = Buffer.alloc(20);
  buf[0] = 0x0a;
  buf[1] = 0x12;
  buf[2] = 0x09;
  buf.writeBigUInt64LE(BigInt(hi), 3);
  buf[11] = 0x11;
  buf.writeBigUInt64LE(BigInt(lo), 12);
  return buf.toString("base64url");
}

function findPlaceId(text) {
  const chij = text.match(PLACE_ID_RE);
  if (chij) return chij[0];
  const ftid = text.match(FTID_RE);
  if (ftid) return ftidToPlaceId(ftid[1], ftid[2]);
  return null;
}

// Todos os lugares citados num texto, com a posição de cada citação.
function allPlaceIds(text) {
  const found = [];
  for (const m of text.matchAll(new RegExp(PLACE_ID_RE.source, "g"))) found.push({ id: m[0], at: m.index });
  for (const m of text.matchAll(new RegExp(FTID_RE.source, "gi"))) found.push({ id: ftidToPlaceId(m[1], m[2]), at: m.index });
  return found;
}

// Links share.google caem numa página do Google Search (que exige JavaScript),
// mas a URL traz o nome (q) e o id do Knowledge Graph (kgmid). Buscamos esse
// nome no endpoint de busca do Maps, que responde JSON com os lugares.
async function lookupByQuery(q, kgmid, signal, trace) {
  const url = new URL("https://www.google.com/search");
  const params = { tbm: "map", hl: "pt-BR", gl: "br", q };
  // Com kgmid o Google fixa o lugar exato — e só assim responde a servidores (ex.: Vercel).
  if (kgmid) params.kgmid = kgmid;
  url.search = new URLSearchParams(params).toString();
  const res = await fetch(url, {
    signal,
    headers: { "User-Agent": UA, "Accept-Language": "pt-BR,pt;q=0.9", Cookie: "CONSENT=YES+cb; SOCS=CAI" },
  });
  trace.push(`lookup ${res.status} ${res.url.split("?")[0]}`);
  if (!res.ok) return null;
  const text = await res.text();
  const found = allPlaceIds(text);
  trace.push(`lookup found=${found.length} kgmid=${kgmid ? text.includes(kgmid) : "-"}`);
  if (!found.length) return null;

  // Com kgmid: o lugar certo é o citado mais perto dele na resposta.
  const kgAt = kgmid ? text.indexOf(kgmid) : -1;
  if (kgAt >= 0) {
    found.sort((a, b) => Math.abs(a.at - kgAt) - Math.abs(b.at - kgAt));
    return found[0].id;
  }
  // Sem kgmid: só aceitamos se a busca devolveu um único lugar.
  const distinct = new Set(found.map((f) => f.id));
  if (distinct.size === 1) return found[0].id;
  throw new UserError("A busca achou mais de um lugar com esse nome. Use o link de compartilhar do Google Maps ou o fallback manual.");
}

// Nome do lugar a partir da URL: /maps/place/<Nome+do+Lugar>/@...
function extractName(urlStr) {
  const m = urlStr.match(/\/maps\/place\/([^/@?]+)/);
  if (!m) return "";
  return decodeAll(m[1].replace(/\+/g, " ")).trim();
}

async function resolve(rawUrl, trace = []) {
  const start = parseUrl(rawUrl);
  if (!start) throw new UserError("Link inválido. Cole o link de compartilhar do Google Maps.");
  if (!isGoogleHost(start.hostname)) {
    throw new UserError("Esse link não é do Google Maps (esperado maps.app.goo.gl/…, share.google/… ou google.com/maps/…).");
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await resolveWithin(start, ctrl.signal, trace);
  } catch (err) {
    if (err instanceof UserError) throw err;
    if (err.name === "AbortError") throw new UserError("O Google demorou demais para responder. Tente de novo.");
    console.error("resolve:", err);
    throw new UserError("Não foi possível abrir o link. Confira se está completo.");
  } finally {
    clearTimeout(timer);
  }
}

async function resolveWithin(start, signal, trace) {
  const page = await fetchFollowing(start, signal, trace);

  const finalStr = decodeAll(page.finalUrl.toString());
  // Página de consentimento: o link original costuma vir no parâmetro "continue"
  const continueStr = decodeAll(page.finalUrl.searchParams.get("continue") || "");
  // Ordem importa: a URL identifica o lugar com certeza; o HTML pode citar outros lugares.
  const haystacks = [finalStr, continueStr, page.html];

  for (const text of haystacks) {
    const placeId = findPlaceId(text);
    if (placeId) return result(placeId, extractName(finalStr) || extractName(continueStr));
  }

  // Caiu no Google Search (links share.google) ou numa busca do Maps: usa o nome.
  // Se o Google mostrou a página anti-robô (/sorry/), a busca original está em "continue".
  const searchUrl = page.finalUrl.pathname.startsWith("/sorry") && continueStr
    ? parseUrl(continueStr) || page.finalUrl
    : page.finalUrl;
  const q = searchUrl.searchParams.get("q");
  if (q) {
    const kgmid = searchUrl.searchParams.get("kgmid");
    const placeId = await lookupByQuery(q, kgmid, signal, trace);
    if (placeId) return result(placeId, q);
  }

  if (page.finalUrl.hostname.startsWith("consent.")) {
    throw new UserError("O Google mostrou a página de consentimento de cookies. Use o fallback manual.");
  }
  if (page.status >= 400) {
    throw new UserError(`O Google respondeu com erro ${page.status}. Confira o link.`);
  }
  throw new UserError("Não encontrei um estabelecimento nesse link. Use o link do botão Compartilhar do lugar.");
}

function result(placeId, name) {
  return {
    placeId,
    name,
    reviewUrl: `https://search.google.com/local/writereview?placeid=${placeId}`,
  };
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.statusCode = 405;
    return res.end(JSON.stringify({ error: "Use GET." }));
  }
  const params = new URL(req.url, "http://localhost").searchParams;
  let status = 200;
  let body;
  const trace = [];
  try {
    body = await resolve(params.get("url") || "", trace);
  } catch (err) {
    status = err instanceof UserError ? 422 : 500;
    if (!(err instanceof UserError)) console.error(err);
    body = { error: err instanceof UserError ? err.message : "Erro interno ao converter o link." };
  }
  // ?debug=1 mostra o caminho percorrido (útil quando o Google muda algo)
  if (params.get("debug") === "1") body.trace = trace;
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
};

module.exports.resolve = resolve;
