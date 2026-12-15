# Gravador de Plaquinhas NFC

Aplicativo web (PWA) para configurar **plaquinhas NFC de avaliação do Google** em poucos segundos,
direto do celular, na rua.

Você cola o link de compartilhar do Google Maps de um estabelecimento, o app descobre o
**Place ID** dele, monta o link que abre direto a janela de avaliação e grava esse link na tag NFC.
Quando um cliente encosta o celular na plaquinha, cai direto em "Escrever avaliação" daquele negócio.

**No ar:** https://gravador-nfc.vercel.app

- Sem chave de API, sem Google Cloud, sem cartão de crédito.
- Somente NFC (as plaquinhas não têm QR Code).
- O app **só grava**, nunca trava a tag. Para travar, use um app como o NFC Tools.
- Uso pessoal, um operador. Não tem login nem banco de dados: o histórico fica no próprio celular.

---

## Sumário

1. [Como usar](#como-usar)
2. [Como funciona por dentro](#como-funciona-por-dentro)
3. [A conversão link → Place ID](#a-conversão-link--place-id)
4. [Estrutura dos arquivos](#estrutura-dos-arquivos)
5. [Rodar no PC](#rodar-no-pc)
6. [Deploy no Vercel](#deploy-no-vercel)
7. [Diagnóstico e problemas comuns](#diagnóstico-e-problemas-comuns)
8. [Limitações](#limitações)
9. [Testes de aceite](#testes-de-aceite)
10. [Próximos passos](#próximos-passos)

---

## Como usar

Precisa de um **celular Android com NFC** e o **Chrome**. iPhone não funciona (a Apple não
libera NFC para sites; o app mostra um aviso).

1. **Pegue o link do estabelecimento.** No app Google Maps, abra o lugar → **Compartilhar** →
   **Copiar link**. Vem algo como `https://maps.app.goo.gl/AbC123`. Links `https://share.google/…`
   (compartilhados pela busca do Google) também funcionam.
2. **Abra o app** em https://gravador-nfc.vercel.app, cole o link (botão **Colar**) e toque em
   **Converter**.
3. **Confira.** Aparecem o nome do negócio (pode editar, vira o apelido no histórico) e o link de
   avaliação. Toque em **Testar link** para ver se abre a janela de avaliação certa.
4. **Grave.** Toque em **Gravar na tag** e encoste a plaquinha atrás do celular até aparecer
   "Gravado! ✅".
5. **(Opcional) Confira a tag.** **Ler tag (conferir)** lê a plaquinha e diz se o link gravado é o
   do negócio selecionado.

Se a conversão falhar, abra **"Se a conversão falhar, cole aqui o link de avaliação pronto"** e
cole um link `https://search.google.com/local/writereview?placeid=…` que você já tenha. O app
grava do mesmo jeito.

### Histórico

Toda gravação fica salva no celular (nome, link, data, quantas vezes foi gravada). Dá para buscar,
**Regravar** (carrega o link de novo para gravar outra plaquinha), **Copiar link** e **Excluir**.
O histórico vive no `localStorage` do Chrome: some se você limpar os dados do site ou trocar de
celular.

### Instalar como app

No Chrome do Android: menu ⋮ → **Adicionar à tela inicial**. O app abre em tela cheia e funciona
offline para consultar o histórico (a conversão precisa de internet).

---

## Como funciona por dentro

São duas partes, publicadas juntas no mesmo domínio (por isso não há problema de CORS):

```mermaid
flowchart LR
    A[Celular<br/>Chrome Android] -- "GET /api/resolve?url=…" --> B[Função serverless<br/>api/resolve.js<br/>Vercel, São Paulo]
    B -- segue redirecionamentos<br/>e lê a resposta --> C[(Google<br/>Maps / Search)]
    B -- "{ reviewUrl, placeId, name }" --> A
    A -- "NDEFReader.write()" --> D[Tag NFC]
```

**Front (`index.html`, `app.js`, `styles.css`)** — HTML/CSS/JS puro, sem framework e sem build.
Faz a tela, chama `/api/resolve`, grava na tag com a [Web NFC API](https://developer.mozilla.org/docs/Web/API/Web_NFC_API)
e guarda o histórico.

**Função (`api/resolve.js`)** — recebe o link, descobre o Place ID e devolve o link de avaliação.
Precisa rodar num servidor porque o navegador não consegue seguir os redirecionamentos do Google
nem ler as páginas dele (CORS).

**PWA (`sw.js`, `manifest.webmanifest`, `icon.svg`)** — permite instalar na tela inicial e reabrir
offline. O service worker busca sempre a versão nova quando tem internet (*network-first*) e cai no
cache quando não tem. As chamadas para `/api/` nunca são cacheadas.

### Gravação NFC

```js
const ndef = new NDEFReader();
await ndef.write({ records: [{ recordType: "url", data: reviewUrl }] }, { overwrite: true, signal });
```

- Grava **um único registro do tipo URL** (formato NDEF padrão): qualquer celular, Android ou
  iPhone, abre o link ao encostar.
- Tem **tempo limite de 30 s** e botão **Cancelar**.
- Os erros da Web NFC viram mensagens em português: tag travada, permissão negada, NFC desligado,
  tag afastada no meio da gravação etc.
- Web NFC só funciona em **HTTPS**, no **Chrome do Android** e depois de um **toque do usuário**
  (por isso a gravação sempre começa num botão).

---

## A conversão link → Place ID

O link que abre direto a avaliação é:

```
https://search.google.com/local/writereview?placeid=<PLACE_ID>
```

O `PLACE_ID` é o identificador do Google para o estabelecimento, no formato `ChIJ…`. O link de
compartilhar **não traz** esse ID pronto, então a função faz o seguinte:

### 1. Segue o link

Faz `GET` no link com cara de navegador (User-Agent do Chrome, `Accept-Language: pt-BR`) e segue
os redirecionamentos **um por um**, conferindo a cada passo que o destino é um domínio do Google
(`goo.gl`, `share.google`, `google.*` etc.). Assim a função não pode ser usada como proxy para
abrir qualquer site.

### 2. Procura o ID

Procura, nesta ordem, na URL final, no parâmetro `continue` (páginas de consentimento) e no HTML:

- um Place ID pronto: `ChIJ[A-Za-z0-9_-]+`
- ou um **FTID**: `0x935a33172cd7a46f:0x6cb907ff04a5873c`

Os links `maps.app.goo.gl` redirecionam para uma URL do Maps que quase sempre traz o FTID
(no trecho `!1s0x…:0x…`).

### 3. Converte FTID → Place ID

O Place ID `ChIJ…` **é o próprio FTID codificado**: um pequeno protobuf com os dois números de 64
bits, em base64url. Por isso a conversão é exata e não depende de nenhum serviço do Google:

```
bytes:  0a 12 | 09 <primeiro número, 8 bytes little-endian> | 11 <segundo número, 8 bytes little-endian>
base64url(bytes) → "ChIJ…"
```

```js
function ftidToPlaceId(hi, lo) {
  const buf = Buffer.alloc(20);
  buf[0] = 0x0a; buf[1] = 0x12; buf[2] = 0x09;
  buf.writeBigUInt64LE(BigInt(hi), 3);
  buf[11] = 0x11;
  buf.writeBigUInt64LE(BigInt(lo), 12);
  return buf.toString("base64url");
}
// ftidToPlaceId("0x935a33172cd7a46f", "0x6cb907ff04a5873c") → "ChIJb6TXLBczWpMRPIelBP8HuWw"
```

### 4. Caso especial: links `share.google`

Esses links vão para uma página do **Google Search** que exige JavaScript, então o HTML não tem
ID nenhum. Mas a URL de destino traz o **nome** do lugar (`q`) e o **`kgmid`** (o ID do negócio no
Knowledge Graph, ex.: `/g/11lv8m7lmd`).

A função então consulta o endpoint de busca do Maps (`/search?tbm=map&q=<nome>&kgmid=<kgmid>`),
que responde JSON com os lugares, e escolhe o ID citado **mais perto do `kgmid`** na resposta.
Isso evita confundir negócios com o mesmo nome.

> Mandar o `kgmid` na busca é **obrigatório**: sem ele, o Google responde a busca vazia quando o
> pedido vem de um servidor de datacenter (como o Vercel), mesmo que funcione do seu PC.

### 5. Responde

```json
{
  "placeId": "ChIJb6TXLBczWpMRPIelBP8HuWw",
  "name": "Naturetto Família - Restaurante Bella Pizzaria Napoletana",
  "reviewUrl": "https://search.google.com/local/writereview?placeid=ChIJb6TXLBczWpMRPIelBP8HuWw"
}
```

ou, em caso de erro (HTTP 422), `{ "error": "mensagem em português" }`.

> ⚠️ **Método não oficial.** A função lê páginas do Google, não uma API documentada. Se o Google
> mudar o formato, a conversão pode parar de funcionar. Por isso o app sempre oferece o campo
> manual como rede de segurança.

---

## Estrutura dos arquivos

| Arquivo | O que faz |
|---|---|
| `index.html` | Tela única: link do Maps, link de avaliação, gravação, histórico |
| `app.js` | Lógica do front: conversão, Web NFC, histórico, cópia, avisos |
| `styles.css` | Visual mobile-first, tema verde/âmbar, modo escuro automático |
| `api/resolve.js` | Função serverless: link de compartilhar → link de avaliação |
| `sw.js` | Service worker (cache para abrir offline) |
| `manifest.webmanifest`, `icon.svg` | Dados para instalar como app |
| `vercel.json` | Faz a função rodar em São Paulo (`gru1`) |
| `dev-server.js` | Servidor local para testar no PC (não vai para produção) |

Não há dependências: nada de `npm install`, nada de build.

---

## Rodar no PC

Precisa do [Node.js](https://nodejs.org) 18 ou mais novo.

```bash
node dev-server.js
```

Abra http://localhost:5173. O servidor serve os arquivos e roda `api/resolve.js` igual ao Vercel.
Dá para testar a conversão, o fallback manual e o histórico. O NFC só funciona no celular.

Se a conversão falhar com erro de certificado (comum em redes com antivírus ou proxy que
inspecionam HTTPS), rode assim:

```bash
node --use-system-ca dev-server.js
```

Para testar só a conversão, sem tela:

```bash
node -e "require('./api/resolve.js').resolve('https://maps.app.goo.gl/SEU_LINK').then(console.log)"
```

---

## Deploy no Vercel

Plano gratuito, sem cartão.

1. Em [vercel.com](https://vercel.com) → **Add New → Project** → importe este repositório.
2. Não precisa configurar nada: o Vercel serve os arquivos estáticos e cria a função
   `api/resolve.js` sozinho. O `vercel.json` já coloca a função em São Paulo.
3. A cada `git push` na branch `main`, o Vercel publica de novo.
4. Abra o endereço `https://….vercel.app` no **Chrome do Android**.

**Ao mudar arquivos do app**, aumente o número em `const CACHE = "gravador-nfc-vN"` no `sw.js`.
Sem isso, o celular pode continuar abrindo a versão antiga guardada no cache.

---

## Diagnóstico e problemas comuns

### Ver o caminho de uma conversão

Abra no navegador:

```
https://gravador-nfc.vercel.app/api/resolve?debug=1&url=<link de compartilhar>
```

A resposta inclui um `trace` com cada redirecionamento e o resultado da busca, por exemplo:

```json
"trace": [
  "302 share.google/YJwUhl8L8e08EwFPG",
  "301 www.google.com/share.google",
  "200 www.google.com/search",
  "lookup 200 https://www.google.com/search",
  "lookup found=9 kgmid=true"
]
```

### Mensagens de erro

| Mensagem | O que fazer |
|---|---|
| "Este navegador não suporta Web NFC" | Use o Chrome no Android, com NFC ligado. |
| "Web NFC exige HTTPS" | Abra pelo endereço `https://` do deploy, não por IP ou `http://`. |
| "Permissão de NFC negada" | Chrome → ⋮ → Configurações → Configurações do site → NFC → permita o site. |
| "NFC indisponível" | Ligue o NFC nas configurações do Android. |
| "A tag se afastou durante a operação" | Segure a plaquinha parada atrás do celular até terminar. |
| "Esta tag está travada" | A tag foi travada (somente leitura) e não pode mais ser regravada. |
| "Não encontrei um estabelecimento nesse link" | Use o link do botão **Compartilhar** do lugar no Maps, ou o fallback manual. |
| "A busca achou mais de um lugar com esse nome" | Use o link `maps.app.goo.gl` do Maps, que identifica o lugar exato. |
| Celular mostra versão antiga do app | Feche e reabra o app; se persistir, confira se o `CACHE` do `sw.js` foi aumentado. |

---

## Limitações

- **iPhone não grava.** O Safari não tem Web NFC. Mas as plaquinhas gravadas abrem normalmente
  em iPhone ao encostar.
- **Conversão não oficial.** Depende do formato atual das páginas do Google (veja acima).
- **Histórico só no aparelho.** Não sincroniza entre celulares; limpar os dados do site apaga tudo.
- **Sem trava.** Por decisão do projeto, o app não deixa a tag somente leitura.

---

## Testes de aceite

- [x] Colar um link `maps.app.goo.gl` real → gera o link de avaliação certo.
- [x] Colar um link `share.google` real → gera o mesmo link de avaliação.
- [x] Link que não é do Google → erro claro e o campo manual abre sozinho.
- [ ] Abrir o link de avaliação no celular → cai direto na janela de avaliação do negócio.
- [ ] Gravar numa tag real pelo Chrome Android → outro celular, ao encostar, abre o link certo.
- [ ] Histórico continua lá depois de fechar e reabrir o app.

---

## Próximos passos

- Marcar no histórico "vendido/configurado" e o telefone do cliente (mini-CRM dos negócios
  atendidos).
- Exportar o histórico em CSV.
