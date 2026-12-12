# STATUS — estado conhecido e ponto de retomada

**Corte documental:** 11/12/2026 (atualizado após implementação e validação local/Electron do lote **R-042A**: `F-SES` + `S-TRANS`, mantido no working tree sem novo commit conforme orientação).

## Legenda de evidência

- **I** — implementação presente em código anexado ou relatada explicitamente pelo executor. Qualificar a origem; não implica teste funcional.
- **VF** — validada por fixture/teste sintético ou validação local relatada; não prova servidor real.
- **VR** — observação real no servidor relatada pelo executor ou usuário, com escopo restrito ao observado.
- **VU** — validação visual/uso pelo usuário ou Electron relatada; não equivale a testes de todos os fluxos.
- **P** — parcial ou falta requisito específico.
- **N** — não implementada segundo relato explícito.
- **?** — evidência insuficiente; conferir no repo. Ausência de evidência não prova ausência de código.
- **Planejada** — aprovada/consolidada no escopo futuro, mas sem evidência de entrega. **Proposta** — não tratar como obrigação.

## S-GIT — checkpoint e estado da árvore

1. A sessão original da 04.2 foi interrompida por limite de uso. Apesar disso, produziu `04.2-ajustes-funcionais.md` com relatório de implementação e validação. Não havia commits locais quando a conta Free assumiu: `master`, 79 itens untracked. Não era possível reconstruir diffs por fase.
2. Checkpoint criado pela conta Free: **`a2be7b6`**, `chore: baseline SapoDesk before phase 04.2`, 79 arquivos, identidade configurada. Inclui fonte, documentação, testes e referências visuais. `.gitignore` exclui dependências, builds, referências externas, credenciais/chaves/bancos de dados e temporários/sessão. Árvore limpa naquele momento. `git diff --cached --check` detectou espaços finais em três roadmaps; arquivos preservados. Nome do commit não significa que 04.2 estava ausente: ele capturou o estado já parcialmente implementado.
3. Baseline validado: `npm test` 20/20, `npm run typecheck` e `npm run build` aprovados (relato, não reexecução nesta consolidação).
4. **Lote R-042A consolidado (11/12/2026):** transporte manual via `net.request` (`redirect: 'manual'`, `useSessionCookies: true`) + guarda pré-requisição unificada (`webRequest.onBeforeRequest`) eliminando `redirect: 'follow'` e impedindo qualquer requisição a origens externas antes da conexão; coordenador `src/electron/session-access.ts` integrado a `adapter.ts`, `media-origin.ts`, `main.ts`, `preload.ts`, `posting.ts` e renderer (`App`, `Panel`, `Catalog`, `reading`, `Composer`, `state`), com **27/27** testes aprovados, `tsc --noEmit`, `vite build` e validação Electron em perfil isolado (`1250×800` e `690×650`, incluindo bloqueio pré-voo de redirect externo e reinício com sessão persistida). Sessão real do usuário preservada intacta.

## S-SES e S-TRANS — prioridade imediata, evidência cronológica

**Defeito original:** catálogos/fios abriam e muitas miniaturas apareciam, mas outras demoravam/falhavam; originais de algumas imagens/GIFs não expandiam, mesmo abrindo no site normal. Na `/mod/` havia muitas miniaturas indisponíveis. Falsas páginas 404 mascaravam restrição de acesso. O relatório anterior da 04.2 registrou `/pc/res/24678.html`: sufixos `-0/-1/-2` compatíveis JSON/HTML, thumbnail PNG respondeu `206 image/png`; original e thumbnail GIF responderam `302` para `/404.html`. Entrega após verificação ainda não comprovada na época.

Amostras reais registradas (podem já não existir; usar exemplos equivalentes se removidas, não tratar ausência como regressão): `/b/res/16968935.html`, #16985419 PNG (~358,9 KiB), #16985444 GIF (~2,62 MiB), #16985471 dois JPGs do mesmo post com resultados distintos (esquerdo 71,8 KiB falha, direito 135,6 KiB funciona), #16985716 PNG (~267,6 KiB). Não foi demonstrado que todos os quatro originais exatos apareceram nos logs. O caso de comparação mostra que não era incompatibilidade universal de formato ou indisponibilidade geral.

- Conta Free/Luna repetiu duas inspeções estáticas sem modificar código; 20 testes, tipos e build novamente aprovados. Não houve reprodução Electron inicial. Dev bloqueado no sandbox ao bindar `127.0.0.1:5173`, depois porta ocupada pelo próprio `node scripts/dev.mjs` (PID histórico 29321, não reutilizar). Usuário encerrou o processo correto após identificar e liberou a porta. Diagnóstico foi iniciado com Vite/Electron e permissão apropriada.
- **S-TRANS (I + VF + VU Electron isolado + VR restrita anterior):** `main.ts` (`createManualSessionFetch` via `net.request` com `redirect: 'manual'` + `useSessionCookies: true` e `webRequest.onBeforeRequest`), `media-origin.ts` e `adapter.ts` inspecionam cada salto de redirecionamento antes de emitir qualquer requisição seguinte (sem `redirect: 'follow'`), bloqueiam pré-voo destinos fora de `(www.)1500chan.org`, cancelam streams/corpos descartados, reconhecem redirecionamentos para `/404.html` (inclusive HTTP) e HTML `200` de verificação com ou sem aspas, e bloqueiam rajadas concorrentes de miniaturas com `428` enquanto a verificação está pendente.
- **S-SES (I + VF + VU Electron isolado; VR ao vivo do ciclo automático pendente de observação normal com usuário):** `session-access.ts` centraliza a detecção de restrição em descoberta, catálogo, fio, opções de formulário e mídia na partição `persist:1500chan`; apresenta automaticamente uma única janela oficial (`/404.html`) sem automatizar respostas; evita loops se o usuário fechar a janela sem concluir o desafio (mantendo botão manual **Abrir verificação**); confirma restauração exclusivamente via probe parcial real de mídia (`Range: bytes=0-2047` com MIME válido e conteúdo não-HTML, rejeitando falso positivo por mero cookie ou catálogo `200`); fecha a janela oficial ao confirmar e recarrega automaticamente miniaturas (catálogo e fio), originais expandidos, painéis com erro e descoberta em fallback, preservando rolagem e rascunhos. Reuso de sessão válida entre reinícios confirmado em duas execuções consecutivas do Electron em perfil isolado.

## S-MAP — matriz de implementação versus requisitos

Cada linha usa os IDs de [FUNCIONALIDADES.md](FUNCIONALIDADES.md). As evidências de arquivo referem-se apenas aos anexos de código enviados na contextualização (`Pasted text(4).txt` main, `Pasted text (2)(1).txt` App, `Pasted text (3)(1).txt` testes). Relatórios históricos do executor e capturas são evidência complementar. Para item P/? conferir o código existente antes de implementar.

| ID funcional | Estado conhecido | Evidência / lacuna |
|---|---|---|
| F-SES | I, VF, VU Electron isolado; VR manual anterior (VR automática ao vivo pendente) | Ciclo centralizado implementado em `session-access.ts` + `main.ts` + renderer; 27/27 testes e E2E Electron isolado (perfil limpo + reinício) aprovados. |
| F-NAV | I/P, VF/VU | App: discovery, busca/código, lista histórica, esconder/restaurar board, abas fixáveis, reordenação, foco de chave existente, reabrir fechada, scroll, contagens e favoritos; `Catalog` recebe sort/layout/size/pins/hidden. Testes de descoberta e catálogo. Nova rail com Todas e pin/unpin de board ainda não presente na cópia; conferir hover, texto truncado, Shift+clique, filtro de trancados e lote, split, Ctrl+K. |
| F-PUB | I, VF; VR somente fluxo anterior | Fase 04.1: usuário publicou “Teste.” em `/mod/`, fio 52224, post #56555, via revisão oficial/segundo clique; cliente fechou janela, atualizou, navegou e marcou Você. Fase 04.2 relata envio direto sintético, preservação de rascunho e confirmação; `chan:publish`, postingEvents e histórico no App. **Publicação direta real e criação real de fio ainda não confirmadas.** |
| F-DEL | I, VF | `createDeletion`, `DeleteDialog`, histórico atualizado após resultado; fixtures de exclusão de anexos, fio desaparecido e senha inválida. Exclusão real não testada; confirmar post próprio, confirmação, prova de sucesso e proteção de senha. |
| F-CMP | I/P, VF/VU | 04: rascunhos por destino, composer compartilhado e prévia; 04.2 centralizado, padrão 820px, testado em 690×650 e 1250×800 com fixtures. Verificar hide automático vazio, fechamento manual, sincronização e geometria persistida entre reinícios; contador, snippets e detalhes de usabilidade. |
| F-OPT | I relatada, VF parcial | 04.2 Sage/spoiler diretos; Estadobolas opções da board e reativação da última; verificar `no_country`, nonoko, disponibilidade e exclusões mútuas em formulário real. |
| F-FMT | I/P, VF | Prévia negrito/itálico/sublinhado/riscado/spoiler/código/título/greentext/quotes/links; sete delimitadores confirmados pelo relatório; regras de cores não localizadas na configuração padrão; import JSON customizado relatado, render seguro de cores recebidas. Não presumir todas as variantes nativas validadas. |
| F-QUO | I relatada, P | App encaminha post e seleção ao composer; relatório 04 confirma quote no cursor, não comprova todos os casos de seleção/multilinha/árvore. |
| F-ID | I parcial/VF | RGB final repetido (2+ dígitos, ciclo 2 s, reduced motion) relatado e função `repeatedNumber` testada; ID highlight/múltiplos/hover/IDs novos requer conferir `reading.tsx`. Captura RGB não prova demais requisitos. |
| F-TREE | I, VF/VU | `replyTree`/`visibleReplies`, pai maior referência anterior, recolher/isolar, não duplicar testados; modo árvore visto. Checkbox único e layout novo pendentes; testar atualizações/scroll. |
| F-MEDIA | I/P, VF/VU Electron isolado, VR manual anterior | S-TRANS endurecido + recarga automática de miniaturas (catálogo/fio) e originais expandidos após confirmação por probe real de mídia; falta observar GIF/vídeo/seek ao vivo pós-recuperação automática. |
| F-ATT / F-INSP | I/P, VF/VU | Múltiplos sufixos/remoção/metadata parser testados; main tem copiar URL/nome, abrir, download/reuso, App oculta/restaura; relatada inspeção de cópia de saída e local. Conferir cada metadado, multi, spoiler, reordenação, formatos e casos de erro. |
| F-LIB | I/P, VF/VU | Fase 04 biblioteca existente, selecionar raiz, tags, duplicatas, uso e renomear; Electron confirmou rascunho/restauração, duplicata e symlink recusado. App mostra atalho de pasta mesmo sem pasta; nova preferência de seletor nativo e visibilidade condicional não confirmadas. Import URL na 04 limitada ao próprio chan. |
| F-EMB | ? / P | Embed identificado na UI em captura, não prova reprodução nem envio exclusivo. Conferir composer e renderer, YouTube/Vocaroo e campo nativo, preservação de modos. |
| F-STATS | I/P | Ocultar/restaurar board presente em App, trancados em preferências; novo contador de respostas/mídias/IDs e ocultação global de imagens não comprovados. |
| F-UPD | I/P, VF | Cache ETag/304 e Retry-After testados; App `Panel` interval, refresh, unread/snapshots. Falta confirmar polling de catálogos, toggle/contagem regressiva independentes, segundo plano e dedup com watch/arquivo. |
| F-TOAST | P | App exibe `feedback activity` persistente e desfazer; toast temporário com X/timeout sem deslocar layout não implementado nessa cópia. |
| F-NOT | P | App detecta quotes próprios nos snapshots, guarda chaves e notice. Não comprova central, sino/board, histórico detalhado e acompanhamento de fio fechado. |
| F-XMAS | ? | Dicionário e decisão disponíveis; implementação não demonstrada. |
| F-UI | P | 04.1 layout carvão/âmbar observado; App ainda uma sidebar antiga, duplicação Abrir página oficial/voltar, modo árvore por ícone. Usuário mostrou layout antigo. Redesenho três áreas e contratos posteriores pendentes. |
| F-PREV | I/P | `open()` dedup por tabKey, cache prévias e lookup; conferir ações em lote, todos anexos/hover recursivo, viewport, scroll e leitura. |
| F-ARC / F-RET / F-SAVE | Planejadas/? | Nenhum arquivo/validação de arquivamento integral fornecido. Não confundir snapshot em memória ou favoritos com cópia offline durável. |
| F-SEARCH | Planejada/P | Importação do próprio chan existe; múltiplos provedores e interface completa não comprovados. |
| F-EDIT / F-IMG / F-VID / F-GIF | Planejadas/? | Referências HTML, não código real. Não há validação de edição/exportação, pipeline/codec/licença; IA somente na fase 12. |
| F-NAME | I/P, VF | Fase 04 nomes individuais/lote e preview, teste de formato real, aleatório/sequencial e sanitização; conferir todos métodos e overrides. |
| F-GAL | P | Inline existente; galeria avançada, comparação, PiP/player externo e lote não comprovados. |
| F-LIB2 | P | Núcleo local relatado; salvar clipboard/frame e extensões de galeria não demonstrados. |
| F-FILT | P/? | Ocultação manual básica presente; duas listas simplificadas e ocultação por ID inteiro no fio não comprovadas. Não implementar engine descartada. |
| F-NSFW / F-AI | Planejadas | Última fase funcional, nenhum modelo validado. |
| F-WATCH / F-OVR | Planejadas/P | Favoritos e tabs presentes, quote notice parcial; acompanhamento persistente board/fio, rename local, overboard, split e paleta não comprovados. |
| F-THEME / F-SET | P | Tema escuro/ajustes básicos em App; temas clássicos, editor, busca global, configurações reorganizadas e onboarding pendentes de inspeção. |
| F-SCHED | Planejada | Sem evidência de implementação. |
| F-DOWN | P | `chan:download-media` no baseline abre diálogo Salvar mídia; gestão de pasta padrão/lotes/gerenciador pendente de confirmação. |
| F-SYS | Planejada/? | Sem evidência de backup rotativo, restore integral, privacidade/controle de uso validados. |
| F-27 | Futuro | Não iniciado conforme roadmap; engine/segunda restrição ainda por investigar legitimamente. |

## S-NEXT — retomada concreta sem repetir diagnóstico

1. **R-042A consolidado:** `S-TRANS` com bloqueio pré-requisição de redirects externos e `F-SES` centralizado, com **27/27** testes Node, checagem de tipos, build de produção e validação integrada Electron em perfil isolado (`1250×800` e `690×650`, incluindo perfil limpo, cancelamento sem loop, bloqueio pré-voo de redirect externo, prova real de mídia com recarga automática preservando scroll/rascunhos e reinício reutilizando sessão válida). Nenhum log diagnóstico temporário foi deixado no repositório e a sessão real do usuário permanece intacta.
2. **Validação ao vivo coordenada (quando o usuário desejar):** abrir o cliente na sessão real (confirmando reuso transparente sem janela desnecessária) ou em perfil isolado `--user-data-dir` contra `1500chan.org` ao vivo caso a máscara seja apresentada, observando também GIF/vídeo/seeking (`Range`).
3. **Ponto exato de continuação — Lote R-042B:** implementar o redesenho aprovado de três áreas (`F-UI` segundo `docs/referencias-visuais/referencia-original.svg`), navegação com todas as boards não ocultas fixadas por padrão + entrada permanente **Todas** (`F-NAV` / `D-NAV`), cabeçalho/estatísticas neutras do fio (`F-STATS`), controles discretos de topo/fim, auto-ocultação do compositor flutuante vazio (`F-CMP`), ações em lote/prévias de abas (`F-PREV`) e seletor nativo por padrão com `/b/ folder` opcional oculta quando não configurada (`F-LIB`). Em seguida, avançar para **R-042C** (restantes funcionais da 04.2, incluindo remoção do atalho `Greentext` em `composer-tools.ts`, `F-EMB`, `F-ID`, `F-UPD`, `F-TOAST`, `F-NOT`, `F-XMAS`) e **R-042D**.

## Checklist de aceite da fase 04.2 (a executar conforme lacunas)

- [ ] Transport/session fresh/valid/restart/cleared/verification/sem máscara, thumbs/originais/GIF/vídeo/Range e fallback; sem duplicidade, sem bypass.
- [ ] Publicar resposta diretamente ou fallback justificado; criar fio; exclusão post/anexos/fio próprios e erro de senha/incerteza. Teste real apenas com ação deliberada do usuário.
- [ ] Composer e resposta rápida: rascunhos entre abas/reinício, posição/altura/largura, vazio/fechamento manual, citação no cursor com seleção, formatos/syntax/preview, Sage/nonoko/spoiler/Estadobolas, anexos e nomes.
- [ ] Embeds nativos: reprodução e modo Arquivo/Embutir exclusivo, sem autoplay e respeitando capacidade da board.
- [ ] Catálogo e leitor: boards Todas/fixar/desafixar/ocultar/ordenar/restaurar, catálogo independente do fio, pin/ordenação/busca/Shift+clique/trancados/expansão de texto, ID destaque e contagem, RGB, árvore, ramos, quote recursiva, scroll, abas/foco/lote.
- [ ] Atualização manual/automática de catálogos/fios, intervalos independentes, contador, sem polling duplicado, não lidos e estados de erro. Estatísticas compactas reais.
- [ ] Toast expira/dispensa/undo sem deslocar conteúdo; notificações quotes mesmo aba fechada, sino opcional, contexto/dedup/lidas, sem avisos banais.
- [ ] Filtro natalino: toggle off/on sem modificar publicação ou armazenado, dicionário e limitações.
- [ ] Layout fiel ao SVG e D-NAV; dois painéis recolhíveis, resize, narrow/wide, único checkbox, Catálogo, Abrir no site global, footer no fluxo, topo/fim sem cobrir controles.
- [ ] Seletor nativo default e /b/ folder opt-in; inspeção sem anexar, atalho condicional, dados e arquivos de origem preservados.
- [ ] Relatório de paridade dirigido, testes/tipos/build e validação real/fixture separadas; reportar lacunas restantes.
