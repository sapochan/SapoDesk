# STATUS — estado conhecido e ponto de retomada

**Corte documental:** 13/12/2026. O R-042A está no checkpoint `05102ae`. O R-042B, a revisão da navegação e o R-042C.1 estão na árvore de trabalho para revisão.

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
4. **Checkpoint R-042A commitado (`05102ae`, 11/12/2026):** `feat(session): consolidate R-042A media transport and centralized verification` — transporte manual via `net.request` (`redirect: 'manual'`, `useSessionCookies: true`) + guarda pré-requisição unificada (`webRequest.onBeforeRequest`) eliminando `redirect: 'follow'` e bloqueando origens externas antes da conexão; coordenador `src/electron/session-access.ts` integrado e validado (**27/27** testes + E2E Electron isolado).
5. **R-042B revisado em `master` sobre `05102ae`, sem commit.** A árvore recebida já continha a interface de três áreas, as mudanças do compositor e da biblioteca e a integração de página de board do parser ao preload. A retomada corrigiu o redimensionamento lateral, a restauração da rolagem em grade, a reconsulta de catálogo após verificação, a leitura dos índices nativos e o destino de **Abrir no site** para o catálogo. O relatório da [fase 04.2](../04.2-ajustes-funcionais.md) documenta as evidências e os limites da validação.

6. **Revisão da navegação, salvamento e R-042C.1 em `master` sobre `05102ae`, sem commit.** A [referência 24](../referencias-visuais/24-navbar-boards.html) substitui a rail de todas as boards pela seleção inicial pequena e pelo seletor flutuante da grade. `PORT=5176 npm run dev` foi validado com Vite, Electron e IPC de sessão na mesma porta. O [relatório 04.2](../04.2-ajustes-funcionais.md) detalha as evidências.


## S-SES e S-TRANS — prioridade imediata, evidência cronológica

**Defeito original:** catálogos/fios abriam e muitas miniaturas apareciam, mas outras demoravam/falhavam; originais de algumas imagens/GIFs não expandiam, mesmo abrindo no site normal. Na `/mod/` havia muitas miniaturas indisponíveis. Falsas páginas 404 mascaravam restrição de acesso. O relatório anterior da 04.2 registrou `/pc/res/24678.html`: sufixos `-0/-1/-2` compatíveis JSON/HTML, thumbnail PNG respondeu `206 image/png`; original e thumbnail GIF responderam `302` para `/404.html`. Entrega após verificação ainda não comprovada na época.

Amostras reais registradas (podem já não existir; usar exemplos equivalentes se removidas, não tratar ausência como regressão): `/b/res/16968935.html`, #16985419 PNG (~358,9 KiB), #16985444 GIF (~2,62 MiB), #16985471 dois JPGs do mesmo post com resultados distintos (esquerdo 71,8 KiB falha, direito 135,6 KiB funciona), #16985716 PNG (~267,6 KiB). Não foi demonstrado que todos os quatro originais exatos apareceram nos logs. O caso de comparação mostra que não era incompatibilidade universal de formato ou indisponibilidade geral.

- Conta Free/Luna repetiu duas inspeções estáticas sem modificar código; 20 testes, tipos e build novamente aprovados. Não houve reprodução Electron inicial. Dev bloqueado no sandbox ao bindar `127.0.0.1:5173`, depois porta ocupada pelo próprio `node scripts/dev.mjs` (PID histórico 29321, não reutilizar). Usuário encerrou o processo correto após identificar e liberou a porta. Diagnóstico foi iniciado com Vite/Electron e permissão apropriada.
- **S-TRANS (I + VF + VU Electron isolado + VR restrita anterior):** `main.ts` (`createManualSessionFetch` via `net.request` com `redirect: 'manual'` + `useSessionCookies: true` e `webRequest.onBeforeRequest`), `media-origin.ts` e `adapter.ts` inspecionam cada salto de redirecionamento antes de emitir qualquer requisição seguinte (sem `redirect: 'follow'`), bloqueiam pré-voo destinos fora de `(www.)1500chan.org`, cancelam streams/corpos descartados, reconhecem redirecionamentos para `/404.html` (inclusive HTTP) e HTML `200` de verificação com ou sem aspas, e bloqueiam rajadas concorrentes de miniaturas com `428` enquanto a verificação está pendente.
- **S-SES (I + VF + VU Electron isolado; VR ao vivo do ciclo automático pendente de observação normal com usuário):** `session-access.ts` centraliza a detecção de restrição em descoberta, catálogo, fio, opções de formulário e mídia na partição `persist:1500chan`; apresenta automaticamente uma única janela oficial (`/404.html`) sem automatizar respostas; evita loops se o usuário fechar a janela sem concluir o desafio (mantendo botão manual **Abrir verificação**); confirma restauração exclusivamente via probe parcial real de mídia (`Range: bytes=0-2047` com MIME válido e conteúdo não-HTML, rejeitando falso positivo por mero cookie ou catálogo `200`); fecha a janela oficial ao confirmar e recarrega automaticamente miniaturas (catálogo e fio), originais expandidos, painéis com erro e descoberta em fallback, preservando rolagem e rascunhos. Reuso de sessão válida entre reinícios confirmado em duas execuções consecutivas do Electron em perfil isolado.

## S-MAP — matriz de implementação versus requisitos

Cada linha usa os IDs de [FUNCIONALIDADES.md](FUNCIONALIDADES.md). Os itens revisados na retomada do R-042B refletem a árvore atual. Os demais conservam a evidência de anexos, relatórios e capturas anteriores. Para item P/? conferir o código existente antes de implementar.

| ID funcional | Estado conhecido | Evidência / lacuna |
|---|---|---|
| F-SES | I, VF, VU Electron isolado; VR manual anterior (VR automática ao vivo pendente) | Ciclo centralizado implementado em `session-access.ts` + `main.ts` + renderer; 27/27 testes e E2E Electron isolado (perfil limpo + reinício) aprovados. |
| F-NAV | I, VF, VU Electron | Rail de fixadas, seletor por grade com busca, registro manual validado pela sessão oficial, persistência, remoção, rolagem e catálogos independentes. A fixture cobre registro, recarga, descoberta, fixação, ocultação, restauração e remoção. |
| F-PUB | I, VF; VR somente fluxo anterior | Fase 04.1: usuário publicou “Teste.” em `/mod/`, fio 52224, post #56555, via revisão oficial/segundo clique; cliente fechou janela, atualizou, navegou e marcou Você. Fase 04.2 relata envio direto sintético, preservação de rascunho e confirmação; `chan:publish`, postingEvents e histórico no App. **Publicação direta real e criação real de fio ainda não confirmadas.** |
| F-DEL | I, VF | `createDeletion`, `DeleteDialog`, histórico atualizado após resultado; fixtures de exclusão de anexos, fio desaparecido e senha inválida. Exclusão real não testada; confirmar post próprio, confirmação, prova de sucesso e proteção de senha. |
| F-CMP | I, VF/VU Electron (`1250×800` e `690×650`) | Compositor embutido centralizado (800 px padrão) e resposta rápida flutuante compartilhando rascunho sem duplicar controles; persistência de posição e dimensões; auto-ocultação quando vazio, respeito a fechamento manual sem perder rascunho, contador e snippets. |
| F-OPT | I, VF, VU Electron | Sage, Spoiler, Nonoko e seleção de bandeira condicionados ao formulário. Checkbox `no_country` suprime a bandeira automática e foi conferida no código oficial vichan e por fixture. Disponibilidade ao vivo em cada board segue pendente. |
| F-FMT | I, VF | Sete padrões confirmados no JavaScript capturado do 1500chan. Prévia e realce de sintaxe testados. Ctrl+G e Greentext padrão removidos. Delimitadores personalizados de cores continuam sem confirmação. |
| F-QUO | I, VF, VU Electron | Número do post insere a referência no cursor e inclui seleção do post como greentext. Fixture cobre a interação e teste cobre seleção multilinha e preservação do texto adjacente. |
| F-ID | I, VF, VU Electron, VR para amostras | Cores de fundo e texto conferidas em 62 IDs únicos de `/pc/0.json` usando a rotina oficial capturada. Contagem `(n)` no hover inclui OP e respostas do fio, atualiza quando chegam respostas e preserva cores e RGB do número. Múltiplos destaques verificados no Electron. |
| F-TREE | I, VF/VU Electron | Checkbox único rotulado **Modo árvore** no cabeçalho do fio; `Recolher ramos · Expandir` alinhado à direita da linha de estatísticas somente quando ativo; isolamento de cadeia e preservação de âncora de leitura. |
| F-MEDIA | I/P, VF/VU Electron isolado, VR manual anterior | S-TRANS endurecido + recarga automática de miniaturas (catálogo/fio) e originais expandidos após confirmação por probe real de mídia; falta observar GIF/vídeo/seek ao vivo pós-recuperação automática. |
| F-ATT / F-INSP | I/P, VF/VU | Múltiplos sufixos/remoção/metadata parser testados; main tem copiar URL/nome, abrir, download/reuso, App oculta/restaura; relatada inspeção de cópia de saída e local. Conferir cada metadado, multi, spoiler, reordenação, formatos e casos de erro. |
| F-LIB | I, VF/VU Electron | Seletor nativo do sistema por padrão (`attach-source = native`); `/b/ folder` opt-in em Configurações → Anexos e mídias com atalhos na rail, compositor e anexos exibidos somente quando há pasta configurada, botões `−`/`+` de miniatura e desativação sem apagar originais. Extensões avançadas na Fase 07 (`F-LIB2`). |
| F-EMB | I, VF, VU Electron | Modos Arquivo e Embutir exclusivos no envio com preservação do rascunho inativo. A fixture cobre submissão, URLs e isolamento do player. Reprodução de áudio/vídeo com os provedores ao vivo segue pendente. |
| F-STATS | I, VF, VU Electron | Estatísticas neutras, restauração de ocultações e preferência global de imagens em Configurações. Fixture cobre ocultação global e comportamento de spoiler na prévia. |
| F-UPD | I/P, VF | Cache ETag/304 e Retry-After testados; App `Panel` interval, refresh, unread/snapshots. Falta confirmar polling de catálogos, toggle/contagem regressiva independentes, segundo plano e dedup com watch/arquivo. |
| F-TOAST | I, VU Electron | Aviso transitório no canto inferior direito, pausa em hover e foco, X, desfazer ocultação e expiração em cerca de cinco segundos. A notificação de verificação continua visível quando exige ação. |
| F-NOT | P | App detecta quotes próprios nos snapshots, guarda chaves e notice. Não comprova central, sino/board, histórico detalhado e acompanhamento de fio fechado. |
| F-XMAS | ? | Dicionário e decisão disponíveis; implementação não demonstrada. |
| F-UI | I, VU Electron (`1250×800` e `690×650`) | Três áreas conforme `referencia-original.svg`: rail recolhível, catálogo lateral redimensionável e leitor principal. Botão global **Abrir no site**, retorno compacto **‹ /board/**, checkbox **Modo árvore**, rodapé rolável no fluxo e botões `28×28` topo/fim. |
| F-PREV | I, VF, VU Electron | Prévia recursiva com formatação, anexos, metadados, rolagem, limite de profundidade e prevenção de ciclos. Electron verifica entrada pelo ponteiro e encadeamento. Abas deduplicadas e ações em lote preservadas. |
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

1. **R-042A consolidado e commitado em `05102ae`:** transporte manual com bloqueio pré-requisição de redirects externos e ciclo centralizado `F-SES` validados (**27/27** testes + Electron isolado).
2. **R-042B na árvore de trabalho, aguardando revisão do usuário.** Passaram 35 testes, a checagem de tipos, o build e a validação Electron isolada em `1250×800` e `690×650`. O escopo das verificações consta no [relatório da fase 04.2](../04.2-ajustes-funcionais.md).
3. **R-042C.1 e correção de salvamento concluídos na árvore para revisão.** Passaram 40 testes, tipos, build e checagem do diff. No Electron isolado em `690×650` e `1250×800`, foram conferidos seletor, registro manual, contagem de IDs em hover, cores, resposta nova destacada, citação, prévia recursiva, gravação real em arquivo temporário, cancelamento silencioso, destino existente, envio confirmado e exclusão. O diálogo nativo, os provedores externos e o servidor de postagem/exclusão foram simulados. Nenhum post real foi alterado.
4. **Pendências.** A verificação de formas de publicação/configurações por board e a reprodução dos provedores ao vivo continuam sem validação. A página pública usada para conferir o formulário redirecionou para a verificação. R-042C.2 e etapas posteriores permanecem pendentes, incluindo F-UPD, F-NOT, F-XMAS e o gerenciador de downloads da Fase 11.


## Checklist de aceite da fase 04.2 (a executar conforme lacunas)

- [ ] Transport/session fresh/valid/restart/cleared/verification/sem máscara, thumbs/originais/GIF/vídeo/Range e fallback; sem duplicidade, sem bypass.
- [ ] Publicar resposta diretamente ou fallback justificado; criar fio; exclusão post/anexos/fio próprios e erro de senha/incerteza. Teste real apenas com ação deliberada do usuário.
- [ ] Composer e resposta rápida: rascunhos entre abas/reinício, posição/altura/largura, vazio/fechamento manual, citação no cursor com seleção, formatos/syntax/preview, Sage/nonoko/spoiler/Estadobolas, anexos e nomes.
- [ ] Embeds nativos: reprodução e modo Arquivo/Embutir exclusivo, sem autoplay e respeitando capacidade da board.
- [ ] Catálogo e leitor: Explorar boards/registro manual/fixar/desafixar/ocultar/ordenar/restaurar, catálogo independente do fio, pin/ordenação/busca/Shift+clique/trancados/expansão de texto, ID destaque e contagem, RGB, árvore, ramos, quote recursiva, scroll, abas/foco/lote.
- [ ] Atualização manual/automática de catálogos/fios, intervalos independentes, contador, sem polling duplicado, não lidos e estados de erro. Estatísticas compactas reais.
- [x] Toast expira, pode ser dispensado e permite desfazer a ocultação sem deslocar conteúdo.
- [ ] Notificações de quotes mesmo com aba fechada, sino opcional, contexto, deduplicação e leitura.
- [ ] Filtro natalino: toggle off/on sem modificar publicação ou armazenado, dicionário e limitações.
- [ ] Layout fiel ao SVG e D-NAV; dois painéis recolhíveis, resize, narrow/wide, único checkbox, Catálogo, Abrir no site global, footer no fluxo, topo/fim sem cobrir controles.
- [ ] Seletor nativo default e /b/ folder opt-in; inspeção sem anexar, atalho condicional, dados e arquivos de origem preservados.
- [ ] Relatório de paridade dirigido, testes/tipos/build e validação real/fixture separadas; reportar lacunas restantes.
