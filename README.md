# Gravador de Plaquinhas NFC

Um appzinho que eu uso pra configurar aquelas plaquinhas de "avalie a gente no Google".

A ideia é simples: o cliente encosta o celular na plaquinha e já cai direto na tela de
escrever a avaliação do lugar. Sem ficar procurando nada.

👉 **Pra usar:** https://gravador-nfc.vercel.app

---

## O que precisa

- Um celular **Android** com **NFC**
- O navegador **Chrome**
- As plaquinhas NFC (as minhas não têm QR Code, é só NFC mesmo)

> iPhone não dá pra usar pra **gravar** (a Apple não deixa). Mas depois de gravada,
> a plaquinha funciona em qualquer celular, iPhone também.

---

## Como usar

1. **Pega o link do lugar.** Abre o Google Maps, entra no lugar, toca em **Compartilhar**
   e depois em **Copiar link**.
2. **Abre o app** e cola o link (tem um botão **Colar**). Depois toca em **Converter**.
3. **Confere.** Vai aparecer o nome do lugar e o link de avaliação. Se quiser, toca em
   **Testar link** pra ver se abre certinho.
4. **Grava.** Toca em **Gravar na tag** e encosta a plaquinha atrás do celular.
   Espera aparecer "Gravado! ✅".
5. **(Se quiser) confere.** O botão **Ler tag** lê a plaquinha e diz se ficou certo.

**Deu ruim na conversão?** Tem uma opção embaixo: "Se a conversão falhar, cole aqui o link
de avaliação pronto". Se você tiver o link de avaliação de outro jeito, cola ali e grava normal.

---

## Histórico

Tudo que você grava fica salvo numa listinha no próprio celular: nome do lugar, link e data.
Dá pra pesquisar, gravar de novo em outra plaquinha, copiar o link ou apagar.

Só lembra: fica salvo **só naquele celular**. Se limpar os dados do Chrome ou trocar de
celular, a lista some.

---

## Dá pra instalar?

Dá sim. No Chrome, toca nos 3 pontinhos ⋮ e em **Adicionar à tela inicial**.
Aí ele fica com cara de app normal.

---

## Coisas importantes

- **O app não trava a plaquinha.** Ele só grava. Dá pra regravar quantas vezes quiser.
  Se um dia precisar travar, uso o app NFC Tools.
- **Não usa nada pago.** Nem conta no Google Cloud, nem cartão.
- **Pode parar de funcionar um dia.** O app descobre o lugar "lendo" o link do Google, e
  isso não é uma coisa oficial deles. Se o Google mudar algo, a conversão pode quebrar.
  Por isso existe a opção de colar o link pronto.

---

## Problemas comuns

| O que aparece | O que fazer |
|---|---|
| "Este navegador não suporta Web NFC" | Abre no Chrome, num Android, com o NFC ligado |
| "Permissão de NFC negada" | No Chrome: ⋮ → Configurações → Configurações do site → NFC → libera o site |
| "NFC indisponível" | Liga o NFC nas configurações do celular |
| "A tag se afastou" | Segura a plaquinha paradinha até terminar |
| "Esta tag está travada" | Essa plaquinha foi travada antes e não dá mais pra mudar |
| "Não encontrei um estabelecimento" | Pega o link pelo botão **Compartilhar** do Maps, ou cola o link pronto |
| Tá mostrando versão velha do app | Fecha e abre o app de novo |

---

## Como funciona (pra quem é curioso)

Quando você cola o link do Maps, o app manda ele pra um "ajudante" que roda na internet
(no Vercel). Esse ajudante abre o link, descobre qual é o código do lugar no Google e monta o
link que abre direto a tela de avaliação. O link fica assim:

```
https://search.google.com/local/writereview?placeid=CODIGO_DO_LUGAR
```

Depois disso o próprio celular grava esse link na plaquinha.

Funciona com os dois tipos de link de compartilhar: `maps.app.goo.gl/...` e `share.google/...`.

---

## Os arquivos

| Arquivo | Pra que serve |
|---|---|
| `index.html`, `app.js`, `styles.css` | A tela do app |
| `api/resolve.js` | O "ajudante" que converte o link |
| `sw.js`, `manifest.webmanifest`, `icon.svg` | Pra dar pra instalar como app |
| `vercel.json` | Faz o ajudante rodar num servidor em São Paulo |
| `dev-server.js` | Só pra testar no computador |

---

## Testar no computador (opcional)

Precisa ter o [Node.js](https://nodejs.org) instalado. Na pasta do projeto, roda:

```bash
node dev-server.js
```

E abre http://localhost:5173 no navegador. Dá pra testar a conversão e o histórico,
mas gravar na plaquinha só funciona no celular.

Se der erro de certificado, tenta assim:

```bash
node --use-system-ca dev-server.js
```

---

## Colocar no ar

O app tá hospedado de graça no [Vercel](https://vercel.com). Pra subir uma cópia sua:
cria uma conta lá, clica em **Add New → Project**, escolhe este repositório e pronto.
Não precisa configurar nada.

Dica: se mudar alguma coisa no app, troca o número da versão no `sw.js`
(`gravador-nfc-v2` → `v3`), senão o celular pode continuar mostrando a versão antiga.
