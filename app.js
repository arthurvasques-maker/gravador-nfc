"use strict";

const HISTORY_KEY = "nfc-historico-v1";
const WRITE_TIMEOUT_MS = 30000;
const RESOLVE_TIMEOUT_MS = 15000;

const $ = (id) => document.getElementById(id);

// Link atualmente selecionado: { url, name }
let current = null;
// Operação NFC em andamento (para poder cancelar)
let pendingAbort = null;

function isReviewUrl(url) {
  return /^https:\/\/search\.google\.com\/local\/writereview\?/i.test(url);
}

function selectLink({ url, name }) {
  current = { url, name: name || "" };
  $("place-name").value = current.name;
  $("review-url").textContent = url;
  $("btn-open").href = url;
  $("place-card").hidden = false;
  $("nfc-card").hidden = false;
  setStatus("nfc-status", "", "");
  $("place-card").scrollIntoView({ behavior: "smooth", block: "start" });
}

$("place-name").addEventListener("input", (ev) => {
  if (current) current.name = ev.target.value.trim();
});

// ---------- Conversão: link de compartilhar → link de avaliação ----------

$("btn-paste").addEventListener("click", async () => {
  try {
    $("maps-url").value = (await navigator.clipboard.readText()).trim();
  } catch {
    toast("Não deu para ler a área de transferência — cole no campo");
    $("maps-url").focus();
  }
});

$("resolve-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const raw = $("maps-url").value.trim();
  if (!raw) return;

  // Já é o link de avaliação? Usa direto.
  if (isReviewUrl(raw)) {
    setStatus("resolve-status", "", "");
    return selectLink({ url: raw, name: "" });
  }

  if (!navigator.onLine) {
    return setStatus("resolve-status", "Sem internet — a conversão precisa de conexão.", "err");
  }

  const btn = $("btn-resolve");
  btn.disabled = true;
  setStatus("resolve-status", "Convertendo…", "wait");
  try {
    const res = await fetch(`/api/resolve?url=${encodeURIComponent(raw)}`, {
      signal: AbortSignal.timeout(RESOLVE_TIMEOUT_MS),
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* resposta não-JSON (ex.: função fora do ar) */
    }
    if (!res.ok || !data?.reviewUrl) {
      throw new Error(data?.error || `Falha na conversão (HTTP ${res.status}).`);
    }
    setStatus("resolve-status", "", "");
    selectLink({ url: data.reviewUrl, name: data.name || "" });
    if (!data.name) $("place-name").focus();
  } catch (err) {
    console.error(err);
    const msg = err.name === "TimeoutError"
      ? "A conversão demorou demais. Tente de novo ou use o link manual abaixo."
      : err.message + " Você pode usar o link manual abaixo.";
    setStatus("resolve-status", msg, "err");
    $("manual-details").open = true;
  } finally {
    btn.disabled = false;
  }
});

$("manual-form").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const url = $("manual-input").value.trim();
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return toast("Link inválido");
  }
  if (parsed.protocol !== "https:") return toast("O link precisa começar com https://");
  if (!isReviewUrl(url) && !confirm("Esse link não parece um link de avaliação do Google. Usar mesmo assim?")) return;
  setStatus("resolve-status", "", "");
  selectLink({ url, name: "" });
  $("place-name").focus();
});

// ---------- Copiar ----------

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast("Link copiado");
  } catch {
    prompt("Copie o link:", text);
  }
}
$("btn-copy").addEventListener("click", () => current && copyText(current.url));

// ---------- Web NFC (só gravação — o app nunca trava a tag) ----------

const hasNFC = "NDEFReader" in window;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function checkNfcSupport() {
  const w = $("nfc-warning");
  if (!window.isSecureContext) {
    w.textContent = "Web NFC exige HTTPS. Abra o app pelo endereço https:// do deploy.";
  } else if (isIOS) {
    w.textContent = "iPhone/iPad não suporta Web NFC. Use um celular Android com o Chrome para gravar.";
  } else if (!hasNFC) {
    w.textContent = "Este navegador não suporta Web NFC. Use o Chrome no Android (com NFC ligado).";
  } else {
    return;
  }
  w.hidden = false;
  ["btn-write", "btn-read"].forEach((id) => ($(id).disabled = true));
}

function setStatus(id, text, kind) {
  const el = $(id);
  el.textContent = text;
  el.className = "status " + (kind || "");
}

function setBusy(busy) {
  ["btn-write", "btn-read"].forEach((id) => ($(id).disabled = busy || !hasNFC));
  $("btn-cancel").hidden = !busy;
}

// Roda uma operação NFC com timeout + botão cancelar.
async function withNfc(waitText, fn) {
  if (!hasNFC) return;
  const ctrl = new AbortController();
  pendingAbort = ctrl;
  const timer = setTimeout(() => ctrl.abort(new DOMException("timeout", "TimeoutError")), WRITE_TIMEOUT_MS);
  setBusy(true);
  setStatus("nfc-status", waitText, "wait");
  try {
    return await fn(new NDEFReader(), ctrl.signal);
  } finally {
    clearTimeout(timer);
    pendingAbort = null;
    setBusy(false);
  }
}

function nfcErrorMessage(err) {
  const reason = err?.name === "AbortError" && err?.message === "timeout" ? "TimeoutError" : err?.name;
  switch (reason) {
    case "TimeoutError": return "Tempo esgotado. Toque no botão e aproxime a tag de novo.";
    case "AbortError": return "Operação cancelada.";
    case "NotAllowedError":
      return /read.?only/i.test(err.message || "")
        ? "Esta tag está travada (somente leitura) e não pode ser regravada."
        : "Permissão de NFC negada. Libere o NFC para este site nas configurações do Chrome.";
    case "NotSupportedError": return "NFC indisponível. Verifique se o NFC do celular está ligado.";
    case "NotReadableError": return "Não foi possível acessar o NFC. Feche outros apps que usem NFC e tente de novo.";
    case "NetworkError": return "A tag se afastou durante a operação. Segure parada e tente de novo.";
    case "InvalidStateError": return "Operação já em andamento.";
    default: return "Erro: " + (err?.message || err);
  }
}

$("btn-cancel").addEventListener("click", () => pendingAbort?.abort());

$("btn-write").addEventListener("click", async () => {
  if (!current) return;
  const url = current.url;
  try {
    await withNfc("Aproxime a tag do celular…", (ndef, signal) =>
      ndef.write({ records: [{ recordType: "url", data: url }] }, { overwrite: true, signal })
    );
    setStatus("nfc-status", "Gravado! ✅", "ok");
    addHistory({ url, name: current.name });
  } catch (err) {
    console.error(err);
    setStatus("nfc-status", nfcErrorMessage(err), "err");
  }
});

$("btn-read").addEventListener("click", async () => {
  try {
    const result = await withNfc("Aproxime a tag para ler…", (ndef, signal) =>
      new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason || new DOMException("", "AbortError")), { once: true });
        ndef.addEventListener("readingerror", () => reject(new DOMException("leitura falhou", "NetworkError")), { once: true });
        ndef.addEventListener("reading", (ev) => resolve(ev), { once: true });
        ndef.scan({ signal }).catch(reject);
      })
    );
    const decoder = new TextDecoder();
    const urls = result.message.records
      .filter((r) => r.recordType === "url" || r.recordType === "absolute-url")
      .map((r) => decoder.decode(r.data));
    if (!urls.length) {
      setStatus("nfc-status", "Tag lida, mas sem link gravado.", "err");
    } else if (current && urls.includes(current.url)) {
      setStatus("nfc-status", "Conferido ✅ A tag tem o link deste negócio.", "ok");
    } else {
      const known = loadHistory().find((h) => urls.includes(h.url));
      setStatus("nfc-status",
        known ? `Tag de: ${known.name || known.url}` : "Link na tag: " + urls[0],
        known ? "ok" : "wait");
    }
  } catch (err) {
    console.error(err);
    setStatus("nfc-status", nfcErrorMessage(err), "err");
  }
});

// ---------- Histórico (localStorage) ----------

function loadHistory() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY)) || [];
  } catch {
    return [];
  }
}

function saveHistory(list) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 500)));
  } catch (e) {
    console.error(e);
    toast("Não foi possível salvar o histórico");
  }
}

function addHistory({ url, name }) {
  const list = loadHistory();
  const now = new Date().toISOString();
  const i = list.findIndex((h) => h.url === url);
  const prev = i >= 0 ? list.splice(i, 1)[0] : null;
  // Regravação: move para o topo e soma a contagem
  list.unshift({
    url,
    name: name || prev?.name || "",
    writtenAt: now,
    count: (prev?.count || 0) + 1,
  });
  saveHistory(list);
  renderHistory();
}

function fmtDate(iso) {
  return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function normalize(s) {
  return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function renderHistory() {
  const q = normalize($("history-search").value);
  const all = loadHistory();
  const list = q ? all.filter((h) => normalize(h.name + " " + h.url).includes(q)) : all;
  const ul = $("history-list");
  ul.replaceChildren();

  for (const h of list) {
    const li = document.createElement("li");

    const name = document.createElement("div");
    name.className = "h-name";
    name.textContent = h.name || "(sem nome)";

    const meta = document.createElement("div");
    meta.className = "h-meta";
    meta.textContent = [fmtDate(h.writtenAt), h.count > 1 ? `${h.count} gravações` : ""]
      .filter(Boolean).join(" · ");

    const actions = document.createElement("div");
    actions.className = "h-actions";
    actions.append(
      button("Regravar", () => selectLink(h)),
      button("Copiar link", () => copyText(h.url)),
      button("Excluir", () => {
        if (!confirm(`Remover "${h.name || h.url}" do histórico?`)) return;
        saveHistory(loadHistory().filter((x) => x.url !== h.url));
        renderHistory();
      }, "btn-danger"),
    );

    li.append(name, meta, actions);
    ul.append(li);
  }

  $("history-empty").hidden = list.length > 0;
  $("history-empty").textContent = all.length ? "Nada encontrado." : "Nenhuma gravação ainda.";
}

function button(label, onClick, extra = "") {
  const b = document.createElement("button");
  b.type = "button";
  b.className = `btn btn-ghost btn-small ${extra}`;
  b.textContent = label;
  b.addEventListener("click", onClick);
  return b;
}

$("history-search").addEventListener("input", renderHistory);

// ---------- Toast ----------

let toastTimer;
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2200);
}

// ---------- Boot ----------

checkNfcSupport();
renderHistory();

if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register("sw.js").catch(console.error);
}
