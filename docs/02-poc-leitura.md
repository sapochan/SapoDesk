# POC.1 · Cliente desktop de leitura

O cliente abre boards, catálogos e tópicos no Electron. A interface React tem seleção manual, lista histórica identificada, cartões de tópicos, OP separado, respostas em ordem cronológica, data e número de post, citações clicáveis, anexos múltiplos, miniaturas, expansão e reprodução básica de vídeo. O usuário pode voltar ao catálogo ou atualizar a leitura manualmente. A interface informa carregamento, respostas vazias e falhas de rede, formato ou acesso.

- `src/electron/adapter.ts` descobre boards pela navegação pública, incluindo o iframe da barra lateral, e usa o contrato JSON Vichan em `vichan.ts`. Respostas inesperadas recebem mensagens de erro e a descoberta tem fallback histórico.
- `src/electron/main.ts` usa a partição persistente `persist:1500chan` para a janela oficial isolada, leitura e mídia. A janela oficial permite que o usuário siga o fluxo de verificação do site. As janelas usam sandbox e isolamento de contexto, com Node desabilitado. Apenas o renderer local recebe o preload com quatro operações explícitas. O processo principal valida a origem das chamadas e restringe URLs de leitura e mídia.
- `src/electron/html.ts` usa parse5 para extrair texto e referências estruturadas do HTML remoto. A interface renderiza esses dados como componentes React. A mídia passa por um protocolo interno que valida o caminho e o tipo e encaminha pedidos de intervalo para reprodução quando o servidor os aceita.

## Reuso e dependências

As regras de URLs, os campos Vichan e os dados da lista histórica vêm da investigação do Kuroba, incluindo `Chan1500.java` e `VichanEndpoints.java`. A separação entre leitores e apresentação e a normalização das citações seguem padrões observados no Dollchan e no 4chan X. A implementação foi escrita neste projeto, sem incorporar rotinas ou assets das referências. A procedência dos dados históricos está registrada em `src/electron/historical-boards.ts`. As licenças das referências continuam nos respectivos repositórios e são descritas na [investigação técnica](01-investigacao-tecnica.md).

As dependências são Electron, React, React DOM, parse5, TypeScript, Vite e declarações de tipos. O lockfile registra as versões usadas.

## Validação

- **Local.** Oito testes passaram com fixtures sintéticas. Cobrem descoberta, catálogo, tópico, anexos, citações, remoção de HTML ativo, respostas inválidas, verificação, indisponibilidade e bloqueio de redirecionamento externo. `npm run typecheck` e `npm run build` passaram. A janela Electron de produção abriu e confirmou as quatro operações da ponte, ausência de `window.require` e rejeição de um código de board inválido. `npm run dev` também abriu o Electron.
- **Ao vivo em 09/12/2026.** A página inicial apontou para `/sidebar.html`, e a janela de produção descobriu 40 boards pela navegação pública. Os GETs de `/pc/catalog.json` e `/pc/res/14052.json` retornaram HTTP 200 e produziram 220 tópicos e 158 posts no parser. Um HEAD de miniatura PNG retornou 200 com `image/png`.
- **Originais e sessão.** O HTML público de um tópico confirmou o caminho `/pc/src/{tim}.png`. Dois HEADs de originais e um GET parcial de um deles retornaram 302 para `http://1500chan.org/404.html`. O redirecionamento ficou sem seguimento. A expansão e o vídeo dependem de o servidor entregar o original em HTTPS para a sessão do usuário. Ainda falta validar o acesso a originais, os codecs e o reaproveitamento da sessão após uma verificação legítima no site. A checagem usou apenas leitura pública, sem envio de posts.

## Como executar

Com Node.js 22.12+ na série 22 ou Node.js 24+ e uma sessão gráfica, execute `npm ci` e `npm run dev`. Para testar a compilação de produção, execute `npm run build` e `npm start`. Se o site pedir verificação, use **Abrir site oficial**, conclua o fluxo na janela do site e volte ao cliente para **Atualizar**. As alterações estão disponíveis no workspace para validação manual.
