# CONTEXTO — identidade e arquitetura

## Produto

**SapoDesk** é um cliente desktop não oficial do 1500chan, inicialmente pessoal, voltado a substituir o vanilla no uso diário e reunir leitura, publicação, organização, arquivamento e edição multimídia. Linux primeiro; distribuição Windows planejada após estabilização. Não é um navegador genérico, painel administrativo, serviço hospedado, mobile, TUI ou CLI. Deve funcionar bem com mouse/teclado, janelas lado a lado, diferentes escalas e múltiplos monitores.

Princípio: **Complexidade na implementação, simplicidade na utilização.** Conteúdo antes de controles. O produto pode ter muitos recursos sem transformar a interface em uma sala de controle. Sem dependência de conta ou servidor próprio para funções básicas, sem telemetria própria. A intenção de reduzir o uso disperso do chan também explica a Watchlist, filtros, notificações e controle de uso; não prometer que a facilidade de acesso necessariamente reduzirá o tempo de navegação.

- Na retomada de 29/12/2026, a branch local é `feat/r-042c-2`, sobre `f0fdebb`. O caminho anterior e `a2be7b6` são históricos. Conferir sempre o Git local.
- Repositório `https://github.com/sapochan/SapoDesk` consolidado como público até `f0fdebb` conforme o usuário. A retomada não alterou o remoto.
- Descrição pública curta: “Cliente desktop não oficial para o 1500chan, com navegação avançada, suíte multimídia integrada e arquivamento local.” README público enxuto, em português, banner conceitual (sapo/Apu de traje, taça, fundo verde/ciano na identidade escolhida) até ter captura real; listar funcionalidades como planejadas quando ainda não entregues. Direitos do mascote e demais assets precisam de conferência antes da publicação.

## Stack e fronteiras

Electron + React + TypeScript + Vite + Node.js; parser HTML `parse5` referido nos relatórios. Preservar estrutura existente. O relatório da fase 01 comparou Electron com Tauri, extensão WebExtensions e app web local: Electron foi escolhido pela independência do navegador, Chromium consistente, compartilhamento de sessão e facilidade de reutilizar conhecimentos JS/DOM. Tauri teria menor pacote potencial, mas maior incerteza de webviews/transportes/codecs; extensão dependeria do navegador; web local complicaria CORS e separação de sessão. Não reabrir essa escolha sem razão técnica e autorização.

Mapa observado nas cópias de `main.ts`, `App.tsx` e `adapter.test.cjs` fornecidas durante a retomada, complementado por relatórios (não inventário completo do repositório):

| Camada | Responsabilidade observada |
|---|---|
| Electron main | `main.ts`: BrowserWindow local com preload; janelas oficiais isoladas; protocolos `chan-media` e `chan-file`; handlers IPC validados; sessão de site; media transport, biblioteca, postagem, exclusão. |
| Sessão/rede | `persist:1500chan` via `session.fromPartition`, fetch compartilhado com adapter/mídia/postagem. A janela oficial usa a mesma partição. `media-origin.ts` classifica falhas e estado de verificação. Ver S-SES/S-TRANS. Desde R-042C.2, `media-transport.ts` concentra o GET manual e o protocolo. Capas do YouTube usam partição separada em memória e são automáticas com a chave ausente. A preferência salva é preservada. `YoutubeCover.tsx` compartilha o JPEG entre painéis. `comment-links.ts` autoriza os destinos externos de comentários no processo principal. `shared/updates.ts` agenda leituras e `shared/notifications.ts` consolida interações no renderer. |
| Adapter | `adapter.ts`, `vichan.ts`, `html.ts`: descoberta, leitura, normalização de JSON/HTML, validação de destino, cache/ETag e backoff; não tratar HTML de verificação como dado válido. |
| Domain/shared | `domain`, `site`, `composer`, `thread-tree`: Board, Thread, Post, Attachment, Quote, Result e identidade/validação de URLs; rascunho/opções e árvore. Conferir extensões e caminhos efetivos. |
| Escrita | `posting.ts`, `deletion.ts`: fluxo/formulários oficiais, confirmar resultado, histórico próprio, senha guardada de modo protegido. Ações reais só por autorização explícita. |
| Mídia local | `library.ts`, `file-format.ts`: cópias de rascunho, biblioteca autorizada, formato/nomes, leitura por protocolo local. Originais não modificados por renomeação de saída. |
| Renderer | `App.tsx`, `Panel`, `Catalog`, `reading.tsx`, `Composer`, `MediaLibrary`, `DeleteDialog`, `ui`, `state`: React, estado local persistente, tabs, snapshots, prévias, histórico, rascunhos e preferências. `useLocal` e localStorage (chaves `chan.v2.*` observadas) já existem; não supor banco definitivo para arquivo/cache. |
| Testes | `tests/adapter.test.cjs` e `tests/fixtures`: testes Node com respostas sintéticas, incluindo parsers, transporte, árvore, postagem/exclusão simuladas. R-042C.2 acrescentou `tests/updates.test.cjs` e roteiros Electron isolados. R-042D adicionou `tests/electron-reading.cjs` para a comparação de leitura e ampliou `electron-media.cjs` com vídeo nativo após clique. D.1 cobre retomada, layout, sino e gravação via `tests/electron-desk.cjs` e `tests/downloads.test.cjs`. A pasta padrão e a gravação exclusiva são controladas por `src/electron/downloads.ts`. Ver relatório 04.2. |

Execute `npm run dev` na raiz do repositório. Dependências: `npm ci` se necessário e autorizado. Validações: `npm test`, `npm run typecheck`, `npm run build`; produção local `npm start` após build. Dev usa `http://127.0.0.1:5174/` por padrão. `PORT=5176 npm run dev` configura Vite, a janela Electron e a origem do IPC na mesma porta. A versão de cada dependência deve ser conferida no lockfile, não adivinhada.

Segurança existente observada: `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, renderer local com preload separado; janela oficial sem IPC privilegiado, validação de origem e frame em handlers, restrições de navegação e permissões, protocolo de arquivos com caminhos autorizados, tipos de mídia validados. Essas evidências não constituem certificação de segurança. Não expor credenciais, cookies, dados de sessão, diretórios privados ou conteúdo arbitrário ao renderer remoto; sanitizar comentários e links, validar caminho, origem/esquema, MIME, conteúdo e limites. O suporte a novos protocolos e provedores exige manter essa fronteira.

Em R-042D.3, BoardView mantém o recorte de cada fio e Panel controla bloqueios da página. O compositor usa a mesma chave de destino, com assinaturas por rascunho e persistência adiada. O asset local é `src/renderer/assets/pepe.jpeg`. O teste `tests/electron-board.cjs` usa o parser compilado, o preload real e IPC simulado. Consulte [a matriz da Board](../04.2-paridade-d3.md).

## Contrato do imageboard

- Site `https://1500chan.org/`, engine de família Vichan; descobrir boards pelo site (lista histórica rotulada como fallback), preservar caixa e codificar segmentos (`UFC`, `$`, `clô` são exemplos históricos). Não depender de lista fixa como única fonte.
- Catálogo `/{board}/catalog.json` com páginas e `threads`; fio `/{board}/res/{id}.json` com `posts`. `no` identifica post, `resto=0` OP e `resto>0` identifica fio; `com`, `time` em segundos Unix, assunto, flags, contadores; `extra_files` além do principal.
- Página tradicional em `/{board}/{n}.json`, com índice a partir de zero e `threads[].posts` contendo o OP e as respostas recentes. `/{board}/threads.json` lista os índices nativos de paginação. Se os metadados estiverem indisponíveis, o adaptador consulta a próxima página. Em 13/12/2026, `/pc/0.json` e `/pc/threads.json` responderam com JSON em consultas públicas isoladas. O contrato de indexação está descrito na [documentação da API Vichan](https://github.com/vichan-devel/vichan-API).
- Mídia `/{board}/src/{tim}.{ext}` e `/{board}/thumb/...`; preservar sufixos de múltiplos arquivos (`-0`, `-1`, `-2`) e extensão real, convenções de thumb de vídeo/GIF a verificar. Metadados só quando fornecidos/observados. Status/MIME/redirect precisam ser interpretados em conjunto. Fio, board e post têm identidades diferentes; IDs de autor válidos apenas no próprio fio.
- Formulários oficiais variam por board e versão. Ler capacidades e campos dinâmicos; não fixar tokens, senhas, limites ou autenticação. Ver F-PUB/F-DEL/F-OPT/F-EMB. A máscara de ferro pode apresentar questão aritmética e campo textual em uma página oficial disfarçada de erro 404. Em 29/12 o usuário relatou liberação sem resolver a equação. A navegação pela raiz pode oferecer acesso limitado e o acesso direto à board pode exigir a verificação. Não equivale a arquivo ausente. Não automatizar a resolução do desafio; usar fluxo oficial com o usuário, sem fabricar sessão. F-SES define a recuperação automática legítima.
- Extensibilidade futura: 27chan, engine diferente conforme rodapé `jschan 1.7.4 + jsbazukachan 2.0.3`, somente depois do 1500chan estável. Isolar cookies/cache/IDs/rascunhos/histórico por chan. Evidência e limitações em F-27.

## Referências técnicas e licenças

Investigação estática original (`Pasted text.txt` e `Pasted text(3).txt`, duplicados byte a byte) analisou Kuroba (`63a67e6`), Dollchan (`6c4c62e`) e 4chan X (`fcb330a`). Referências locais esperadas `references/kuroba`, `references/dollchan`, `references/4chan-x`, `references/1500chan-main.js`; conferir presença, pois referências externas ficaram fora do baseline Git. Há capturas HTML de máscara, catálogo `/b/`, fio `/b/`, board `/c/`, fio `/c/`; não presumir que são fixtures versionadas ou atuais. Usar apenas para leitura/compatibilidade permitida, não executar bundle remoto em contexto privilegiado.

| Referência | Aplicação útil e limites |
|---|---|
| Kuroba | `Chan1500.java`, `VichanEndpoints.java`, `VichanApi.kt`, `VichanReaderExtensions.kt`: modelo histórico, URLs, anexos e casos de borda. Código Java/Kotlin Android não é stack do app; mecanismos históricos de sessão não são autorização para reproduzir bypass. GPLv3 segundo investigação; conferir avisos e obrigações se houver código derivado. |
| Dollchan | `BoardDetector.js`, `BoardDefaults.js`, `Ajax.js`, `PostBuilders.js`, `Threads.js`, `ThreadUpdater.js`, `FormSubmit.js`, `RefMap.js`, `PostPreviews.js`, `PostImages.js`, `Hotkeys.js`, `Storage.js`: seletores Vichan, normalização, atualização, formulários, quotes, mídia, preferências; não importar globais/userscript inteiro. MIT conforme relatório; preservar licença e créditos. |
| 4chan X | `site/SW.tinyboard.coffee`, `classes/{Board,Thread,Post}.coffee`, `Monitoring/ThreadUpdater.coffee`, `Quotelinks/`, `Posting/QR*`, `Images/`, `Filtering/`, `General/Index.coffee`: padrões de UX e algoritmo, não reativar filtros descartados. MIT conforme relatório; respeitar avisos de terceiros. |
| Chance | `moffatman/chan` (Flutter/Dart), referência da organização em rail/painel/leitor. Inspiração visual não prova port de código. |
| Awoochan e Lystus/chan | `4cuck/4chan` como referência; Lystus considerado, inclusão local não comprovada. Verificar licença e origem. |

Antes da distribuição, auditar procedência do código e dependências, confirmar licenças efetivas, atribuições e direitos de imagens, mascote, CSS e fontes. Não presumir que nenhuma rotina foi copiada nem que GPL se aplica automaticamente a mera inspiração. Não escolher licença pública antes da análise.

## Referências visuais

O pacote original `SapoDesk-referencias-final.zip` contém `index.html`, `referencia-original.svg`, 23 HTMLs autônomos, `README.md`, `VALIDACAO.md`, decisões e roadmaps históricos. O SVG principal foi aprovado; as 23 páginas são reconstruções demonstrativas das modelagens, com dados fictícios e alguns controles simulados. Não são capturas nem implementação React. O pacote está relatado como extraído no repo em `docs/referencias-visuais/` e incluído no baseline. O documento VALIDACAO distingue verificação Chromium anterior da rev.3 (apenas sintaxe JS e links na última revisão); não atribuir teste Electron à demo.

Identidade visual carvão/âmbar, rail 56–72 px, catálogo independente, abas e leitor content-first. Ver F-UI e D-NAV para as mudanças posteriores ao SVG (footer rolável e boards todas por padrão). Preferir reuso de componentes e menus contextuais; conteúdo da demo não é dado real nem default obrigatório.
