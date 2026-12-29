# STATUS — estado conhecido e ponto de retomada

**Corte documental de 29/12/2026.** Branch `feat/r-042c-2`, HEAD `a371187` com R-042F e R-042G. R-042H local, sem staging. A fase 04.2 segue em aceite. R-042C.2 aprovado tecnicamente com ressalvas. R-042C.2, R-042D, R-042D.1, R-042D.2, R-042D.3, R-042D.4, R-042D.4.1, R-042E e R-042E.1 consolidados em commits locais, sem push. Revisar o aceite visual e os fluxos externos antes do fechamento da 04.2.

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

**Auditoria R-042E.1 em 29/12/2026.** Os [resultados e limites](../04.2-auditoria-folder.md) atualizam o relato de E. Retorno privado criado com 157 arquivos antes da auditoria. Quatro deltas sobre f0fdebb e um ajuste final da biblioteca autorizados para commit local. O menu permite ordenar por nome natural ou alfabético, tamanho, modificação, tipo, extensão, duração e dimensões, fixar pastas primeiro e salvar ou restaurar o padrão. Digitar localiza na lista, Ctrl+I filtra a pasta e Ctrl+F pesquisa também nas subpastas. Retirados calendários e etiquetas da interface, preservando os metadados legados. A fase 04.2 segue em aceite.

1. A sessão original da 04.2 foi interrompida por limite de uso. Apesar disso, produziu `04.2-ajustes-funcionais.md` com relatório de implementação e validação. Não havia commits locais quando a conta Free assumiu: `master`, 79 itens untracked. Não era possível reconstruir diffs por fase.
2. Checkpoint criado pela conta Free: **`a2be7b6`**, `chore: baseline SapoDesk before phase 04.2`, 79 arquivos, identidade configurada. Inclui fonte, documentação, testes e referências visuais. `.gitignore` exclui dependências, builds, referências externas, credenciais/chaves/bancos de dados e temporários/sessão. Árvore limpa naquele momento. `git diff --cached --check` detectou espaços finais em três roadmaps; arquivos preservados. Nome do commit não significa que 04.2 estava ausente: ele capturou o estado já parcialmente implementado.
3. Baseline validado: `npm test` 20/20, `npm run typecheck` e `npm run build` aprovados (relato, não reexecução nesta consolidação).
4. **Checkpoint R-042A commitado (`05102ae`, 11/12/2026):** `feat(session): consolidate R-042A media transport and centralized verification` — transporte manual via `net.request` (`redirect: 'manual'`, `useSessionCookies: true`) + guarda pré-requisição unificada (`webRequest.onBeforeRequest`) eliminando `redirect: 'follow'` e bloqueando origens externas antes da conexão; coordenador `src/electron/session-access.ts` integrado e validado (**27/27** testes + E2E Electron isolado).
5. **R-042B revisado e incorporado em `9d78ac5`.** A árvore recebida já continha a interface de três áreas, as mudanças do compositor e da biblioteca e a integração de página de board do parser ao preload. A retomada corrigiu o redimensionamento lateral, a restauração da rolagem em grade, a reconsulta de catálogo após verificação, a leitura dos índices nativos e o destino de **Abrir no site** para o catálogo. O relatório da [fase 04.2](../04.2-ajustes-funcionais.md) documenta as evidências e os limites da validação.

6. **Revisão da navegação, salvamento e R-042C.1 incorporados em `9d78ac5`.** A [referência 24](../referencias-visuais/24-navbar-boards.html) substitui a rail de todas as boards pela seleção inicial pequena e pelo seletor flutuante da grade. `PORT=5176 npm run dev` foi validado com Vite, Electron e IPC de sessão na mesma porta. O [relatório 04.2](../04.2-ajustes-funcionais.md) detalha as evidências.


7. **Retomada R-042C.2.** Árvore inicialmente limpa em `f0fdebb` com os checkpoints anteriores, sem dependências instaladas. `npm ci` e baseline de 40 testes confirmados.

8. **R-042D.** Os 29 arquivos locais do lote anterior foram preservados. Dependências presentes, 58 testes inicialmente. A leitura foi refinada após comparação com os estilos públicos, incluindo o adendo de vídeo nativo em um clique. Resultado atual em S-NEXT.

9. **R-042D.1.** Retomada com 35 arquivos locais e 65 testes. Corrigidos a linha móvel e os spans da grade herdados pela lista. Acrescentados o download direto pelo nome, o sino global com contexto da aba ativa e o acabamento de catálogo e rail. A fase 04.2 segue em aceite.

10. **R-042D.2.** Referência preservada com os lotes locais anteriores. Corrigidos scroll, grade, renderizações do leitor e cache estático. [Auditoria e medições](../04.2-desempenho.md).

11. **R-042D.3.** Retomada com 27 arquivos modificados e 19 novos, sem staging, 70 testes aprovados. [Board, citações, mascote e matriz](../04.2-paridade-d3.md) e [desempenho](../04.2-desempenho-d3.md).
12. **R-042D.4.** Referência local D.3 em `feat/r-042c-2`, HEAD `f0fdebb`, 30 modificados e 24 novos sem staging. Preservados os lotes anteriores. Fase 04.2 em aceite.
13. **R-042D.4.1.** Referência local D.4 com 30 modificados e 29 novos, índice vazio. Mesma branch e base. [Inventário, riscos e checkpoint proposto](../04.2-checkpoint-d41.md).

## S-SES e S-TRANS — evidência cronológica

**Defeito original:** catálogos/fios abriam e muitas miniaturas apareciam, mas outras demoravam/falhavam; originais de algumas imagens/GIFs não expandiam, mesmo abrindo no site normal. Na `/mod/` havia muitas miniaturas indisponíveis. Falsas páginas 404 mascaravam restrição de acesso. O relatório anterior da 04.2 registrou `/pc/res/24678.html`: sufixos `-0/-1/-2` compatíveis JSON/HTML, thumbnail PNG respondeu `206 image/png`; original e thumbnail GIF responderam `302` para `/404.html`. Entrega após verificação ainda não comprovada na época.

Amostras reais registradas (podem já não existir; usar exemplos equivalentes se removidas, não tratar ausência como regressão): `/b/res/16968935.html`, #16985419 PNG (~358,9 KiB), #16985444 GIF (~2,62 MiB), #16985471 dois JPGs do mesmo post com resultados distintos (esquerdo 71,8 KiB falha, direito 135,6 KiB funciona), #16985716 PNG (~267,6 KiB). Não foi demonstrado que todos os quatro originais exatos apareceram nos logs. O caso de comparação mostra que não era incompatibilidade universal de formato ou indisponibilidade geral.

- Conta Free/Luna repetiu duas inspeções estáticas sem modificar código; 20 testes, tipos e build novamente aprovados. Não houve reprodução Electron inicial. Dev bloqueado no sandbox ao bindar `127.0.0.1:5173`, depois porta ocupada pelo próprio `node scripts/dev.mjs` (PID histórico 29321, não reutilizar). Usuário encerrou o processo correto após identificar e liberou a porta. Diagnóstico foi iniciado com Vite/Electron e permissão apropriada.
- **S-TRANS (I + VF + VU Electron isolado + VR restrita anterior):** `main.ts` (`createManualSessionFetch` via `net.request` com `redirect: 'manual'` + `useSessionCookies: true` e `webRequest.onBeforeRequest`), `media-origin.ts` e `adapter.ts` inspecionam cada salto de redirecionamento antes de emitir qualquer requisição seguinte (sem `redirect: 'follow'`), bloqueiam pré-voo destinos fora de `(www.)1500chan.org`, cancelam streams/corpos descartados, reconhecem redirecionamentos para `/404.html` (inclusive HTTP) e HTML `200` de verificação com ou sem aspas, e bloqueiam rajadas concorrentes de miniaturas com `428` enquanto a verificação está pendente.
- **S-SES (I + VF + VU Electron isolado; VR ao vivo do ciclo automático pendente de observação normal com usuário):** `session-access.ts` centraliza a detecção de restrição em descoberta, catálogo, fio, opções de formulário e mídia na partição `persist:1500chan`; apresenta automaticamente uma única janela oficial (`/404.html`) sem automatizar respostas; evita loops se o usuário fechar a janela sem concluir o desafio (mantendo botão manual **Abrir verificação**); confirma restauração exclusivamente via probe parcial real de mídia (`Range: bytes=0-2047` com MIME válido e conteúdo não-HTML, rejeitando falso positivo por mero cookie ou catálogo `200`); fecha a janela oficial ao confirmar e recarrega automaticamente miniaturas (catálogo e fio), originais expandidos, painéis com erro e descoberta em fallback, preservando rolagem e rascunhos. Reuso de sessão válida entre reinícios confirmado em duas execuções consecutivas do Electron em perfil isolado.

**Adendo de 29/12.** Em `/b/`, #17075252 e #17075575 são embeds do YouTube. O catálogo não requisitava as capas. Após a correção, as duas capas e a miniatura nativa do controle #17074410 foram decodificadas no Electron. A restrição observada em outra amostra de `/pc/` é independente. Transporte movido para `media-transport.ts`, com correções de cancelamento e de diagnóstico da alternativa JPEG. Ver [relatório](../04.2-ajustes-funcionais.md) para limites e reprodução.

## S-MAP — matriz de implementação versus requisitos

Cada linha usa os IDs de [FUNCIONALIDADES.md](FUNCIONALIDADES.md). A revisão dirigida da 04.2 inclui R-042D.4.1. Os demais conservam a evidência de anexos, relatórios e capturas anteriores. Para item P/? conferir o código existente antes de implementar.

| ID funcional | Estado conhecido | Evidência / lacuna |
|---|---|---|
| F-SES | I, VF, VU Electron isolado; VR manual anterior (VR automática ao vivo pendente) | Ciclo centralizado implementado em `session-access.ts` + `main.ts` + renderer; 27/27 testes e E2E Electron isolado (perfil limpo + reinício) aprovados. |
| F-NAV | I, VF, VU Electron | Âncoras externas de comentários passaram em teste com navegador simulado. Rail de fixadas, seletor por grade com busca, registro manual validado pela sessão oficial, persistência, remoção, rolagem e catálogos independentes. A fixture cobre registro, recarga, descoberta, fixação, ocultação, restauração e remoção. |
| F-PUB | I, VF; VR somente fluxo anterior | Fase 04.1: usuário publicou “Teste.” em `/mod/`, fio 52224, post #56555, via revisão oficial/segundo clique; cliente fechou janela, atualizou, navegou e marcou Você. Fase 04.2 relata envio direto sintético, preservação de rascunho e confirmação; `chan:publish`, postingEvents e histórico no App. **Publicação direta real e criação real de fio ainda não confirmadas.** |
| F-DEL | I, VF | `createDeletion`, `DeleteDialog`, histórico atualizado após resultado; fixtures de exclusão de anexos, fio desaparecido e senha inválida. Exclusão real não testada; confirmar post próprio, confirmação, prova de sucesso e proteção de senha. |
| F-CMP | I, VF/VU Electron (`1250×800` e `690×650`) | Compositor embutido centralizado (800 px padrão) e resposta rápida flutuante compartilhando rascunho sem duplicar controles; persistência de posição e dimensões; auto-ocultação quando vazio, respeito a fechamento manual sem perder rascunho, contador e snippets. |
| F-OPT | I, VF, VU Electron | Sage, Spoiler, Nonoko e seleção de bandeira condicionados ao formulário. Checkbox `no_country` suprime a bandeira automática e foi conferida no código oficial vichan e por fixture. Disponibilidade ao vivo em cada board segue pendente. |
| F-FMT | P, VF, VU Electron | Sete padrões confirmados no JavaScript capturado do 1500chan. Prévia e realce de sintaxe testados. Visibilidade na barra configurável por regra. Prévia de `>` e `<` sem botão ou atalho próprio. Delimitadores personalizados de cores continuam sem confirmação. |
| F-QUO | I, VF, VU Electron | Número do post insere a referência no cursor e inclui seleção do post como greentext. Fixture cobre a interação e teste cobre seleção multilinha e preservação do texto adjacente. |
| F-ID | I, VF, VU Electron, VR para amostras | Cores de fundo e texto conferidas em 62 IDs únicos de `/pc/0.json` usando a rotina oficial capturada. Contagem `(n)` no hover inclui OP e respostas do fio, atualiza quando chegam respostas e preserva cores e RGB do número. Múltiplos destaques verificados no Electron. |
| F-TREE | I, VF/VU Electron | Checkbox único rotulado **Modo árvore** no cabeçalho do fio; `Recolher ramos · Expandir` alinhado à direita da linha de estatísticas somente quando ativo; isolamento de cadeia e preservação de âncora de leitura. |
| F-MEDIA | I/P, VF, VU, VR delimitada | Três capas reais da /b/ validadas anteriormente. Em D.4.1, intervalo em #5190 corrigido e medido no Electron. Originais simultâneos, alternativa JPEG, cancelamento e seek WebM/MP4 testados localmente. R-042D verificou dimensões, fluxo e reprodução por clique, inclusive durante atualização. Pendente recuperação da sessão ao vivo e reprodução dos originais no servidor. |
| F-ATT / F-INSP | I/P, VF/VU | Múltiplos sufixos/remoção/metadata parser testados; main tem copiar URL/nome, abrir, download/reuso, App oculta/restaura; relatada inspeção de cópia de saída e local. Conferir cada metadado, multi, spoiler, reordenação, formatos e casos de erro. |
| F-LIB | I, VF/VU Electron | E.1 verificou publicação exclusiva e recuperação em disco, GTK → Electron e seletor em Wayland virtual. Integração com o ambiente físico pendente.  Seletor nativo do sistema por padrão (`attach-source = native`); `/b/ folder` opt-in em Configurações → Anexos e mídias com atalhos na rail, compositor e anexos exibidos somente quando há pasta configurada, botões `−`/`+` de miniatura e desativação sem apagar originais. O [gerenciador em R-042E](../04.2-folder.md) foi exercitado com dados sintéticos. Arraste externo entre processos e lixeira do sistema seguem em aceite. |
| F-EMB | I, VF, VU Electron | D.4.1 habilita capas ao faltar a preferência. A instalação que gravou false precisa ativá-las nos ajustes. JPEG externo confirmado no leitor. Modos Arquivo e Embutir exclusivos no envio com preservação do rascunho inativo. A fixture cobre submissão, URLs e isolamento do player. Reprodução de áudio/vídeo com os provedores ao vivo segue pendente. |
| F-STATS | I, VF, VU Electron | Estatísticas neutras, restauração de ocultações e preferência global de imagens em Configurações. Fixture cobre ocultação global e comportamento de spoiler na prévia. |
| F-UPD | I, VF, VU Electron | Agendamento comum com fila, intervalos e pausa por tipo, contador, manual, ETag, Retry-After, backoff, novidades e leitura por post. Testes com relógio controlado e ciclos reais de 15/30 s em Electron com IPC simulado. |
| F-TOAST | I, VU Electron | Aviso transitório no canto inferior direito, pausa em hover e foco, X, desfazer ocultação e expiração em cerca de cinco segundos. A notificação de verificação continua visível quando exige ação. |
| F-NOT | I na 04.2, VF, VU Electron | Quotes automáticos após fechar a aba, sino global e assinaturas independentes de fio e board, contexto, agrupamento, leitura, filtros, limpeza, persistência e salto. Limite de 300 eventos, links protegidos no trecho, GIF pausado e suspensão de destinos indisponíveis verificados localmente. Watchlist e extensões na fase 08. |
| F-XMAS | I, VF, VU Electron | Chave única em Leitura, desativada por padrão. Dicionário histórico, Unicode, links, citação e preservação de rascunho testados. Reversão aproximada. |
| F-UI | I, VF/VU Electron (690, 970, 1250 e 1920 px) | R-042D antecipou a leitura inspirada no vanilla. D.1 refinou o catálogo, os anexos, a rail e o sino. Aprovação visual final pendente. Três áreas conforme `referencia-original.svg`: rail recolhível, catálogo lateral redimensionável e leitor principal. Botão global **Abrir no site**, retorno compacto **‹ /board/**, checkbox **Modo árvore**, rodapé rolável no fluxo e botões `28×28` topo/fim. |
| F-PREV | I, VF, VU Electron | Prévia recursiva com formatação, anexos, metadados, rolagem, limite de profundidade e prevenção de ciclos. Electron verifica entrada pelo ponteiro e encadeamento. Abas deduplicadas e ações em lote preservadas. |
| F-ARC / F-RET / F-SAVE | I, VF/VU Electron | R-042F entrega Salvos permanentes, mídia compartilhada, atualização e leitor offline. Retenção automática de visitas e exportação ficam fora do lote. |
| F-SEARCH | I, VF/VU Electron, VR parcial | [R-042H](../04.2-ajustes-funcionais.md#r-042h). Bing e DuckDuckGo exibiram resultados. JPEG de 3456 × 1944 importado pela prévia do DuckDuckGo e conferido byte a byte. Google pediu verificação. |
| F-EDIT / F-IMG / F-VID / F-GIF | Planejadas/? | Referências HTML, não código real. Não há validação de edição/exportação, pipeline/codec/licença; IA somente na fase 12. |
| F-NAME | I/P, VF | Fase 04 nomes individuais/lote e preview, teste de formato real, aleatório/sequencial e sanitização; conferir todos métodos e overrides. |
| F-GAL | P | Inline existente; galeria avançada, comparação, PiP/player externo e lote não comprovados. |
| F-LIB2 | I/P, VF | Organização dentro da raiz antecipada em R-042E por autorização do usuário. salvar clipboard/frame e extensões de galeria não demonstrados. |
| F-FILT | P/? | Ocultação manual básica presente; duas listas simplificadas e ocultação por ID inteiro no fio não comprovadas. Não implementar engine descartada. |
| F-NSFW / F-AI | Planejadas | Última fase funcional, nenhum modelo validado. |
| F-WATCH / F-OVR | I/P, VF/VU Electron | R-042G entrega Overboard configurável em grade, lista e Board. Watchlist completa, renomeação local, split e paleta ficam para fase posterior. |
| F-THEME / F-SET | P | Tema escuro/ajustes básicos em App; temas clássicos, editor, busca global, configurações reorganizadas e onboarding pendentes de inspeção. |
| F-SCHED | Planejada | Sem evidência de implementação. |
| F-DOWN | I/P, VF, VU Electron | Clique no nome salva o original na pasta configurada, com fallback seguro e colisões sem sobrescrever. Salvar como permanece no menu. Lotes e gerenciador completo são posteriores. |
| F-SYS | Planejada/? | Sem evidência de backup rotativo, restore integral, privacidade/controle de uso validados. |
| F-27 | Futuro | Não iniciado conforme roadmap; engine/segunda restrição ainda por investigar legitimamente. |

## S-NEXT — retomada concreta sem repetir diagnóstico

1. **R-042A consolidado e commitado em `05102ae`:** transporte manual com bloqueio pré-requisição de redirects externos e ciclo centralizado `F-SES` validados (**27/27** testes + Electron isolado).
2. **R-042B em `9d78ac5`.** Passaram 35 testes, a checagem de tipos, o build e a validação Electron isolada em `1250×800` e `690×650`. O escopo das verificações consta no [relatório da fase 04.2](../04.2-ajustes-funcionais.md).
3. **R-042C.1 e correção de salvamento em `9d78ac5`.** Passaram 40 testes, tipos, build e checagem do diff. No Electron isolado em `690×650` e `1250×800`, foram conferidos seletor, registro manual, contagem de IDs em hover, cores, resposta nova destacada, citação, prévia recursiva, gravação real em arquivo temporário, cancelamento silencioso, destino existente, envio confirmado e exclusão. O diálogo nativo, os provedores externos e o servidor de postagem/exclusão foram simulados. Nenhum post real foi alterado.
4. **R-042C.2 na árvore local.** 58 testes, tipos, build e diff aprovados. Roteiros isolados de UI e mídia, mais leitura pública dirigida. Consultar o [relatório 04.2](../04.2-ajustes-funcionais.md).
5. **R-042D implementado localmente.** 65/65 testes, tipos, build e diff. Três roteiros de integração Electron. A galeria temporária em `/tmp/SapoDesk-R042D/index.html` usa somente fixtures e pode expirar. Procedimento de reprodução e evidências no [relatório 04.2](../04.2-ajustes-funcionais.md).
6. **R-042D.1 implementado localmente.** 70/70 testes, tipos, build, diff e quatro roteiros Electron aprovados. Nenhum teste bloqueado por timeout. Galeria temporária em `/tmp/SapoDesk-R042D1/index.html` e `/tmp/SapoDesk-R042D1.zip`. O [relatório 04.2](../04.2-ajustes-funcionais.md) registra medidas, reprodução e limites.
7. **R-042D.2 implementado localmente.** 70/70, tipos, build, diff e quatro integrações. VF/VU em Wayland, VR limitada à leitura da /b/ e observação externa. O usuário confirmou engasgos na janela já aberta e melhora ao fechar fios longos. Após reiniciar o aplicativo com R-042D.2, o usuário confirmou melhora significativa de fluidez no uso cotidiano. Relato subjetivo independente das medições. Registrar eventuais picos durante atualização. [Método e roteiro](../04.2-desempenho.md).
8. **R-042D.3 local.** 78/78, tipos, build, diff, cinco integrações Electron e benchmark. VF e VU local para resposta e expansão na Board, semântica das citações e JPEG da rail. Galeria temporária em `/tmp/SapoDesk-R042D3/index.html` e `/tmp/SapoDesk-R042D3.zip`. O GET isolado de /teste/ retornou 302 para a verificação. Sem envio ou exclusão no servidor. Ver [matriz, limites e roteiro](../04.2-paridade-d3.md).
9. **R-042D.4 local.** [Ajustes de leitura](../04.2-leitura-d4.md) e [desempenho](../04.2-desempenho-d4.md). 78/78 e integrações com perfis temporários. Revisar o editor estreito com dois anexos e a fluidez da Board expandida. A verificação real permanece pendente. O gerenciador /b/ folder segue em lote próprio.
10. **R-042D.4.1 local.** 83/83, tipos, build, ambos os diffs e integrações Electron. [Capas e links](../04.2-capas-d41.md), [espaçamento](../04.2-anexos-d41.md) e [medições](../04.2-desempenho-d41.md). Um JPEG público decodificado em perfil isolado. Navegador substituído por coletor de chamadas. Galeria temporária em `/tmp/SapoDesk-R042D41/index.html`.
11. **R-042E local.** [Operações em disco, testes, medições e ponto de retorno](../04.2-folder.md). Aceite central exercitado em Electron headless. Rascunho sob quota e ocultação por identidade corrigidos. A pasta de testes, a sessão e os posts são sintéticos.
12. **R-042F e R-042G locais.** [Salvos e Overboard](../04.2-ajustes-funcionais.md#r-042f-e-r-042g--salvos-e-overboard--29122026). 108 testes rápidos, tipos, build, diff e integrações Electron aprovados com dados sintéticos. Aceite visual do usuário pendente.
13. **R-042H local.** [Busca e importação de imagens](../04.2-ajustes-funcionais.md#r-042h). 117 testes rápidos e cinco de gravação. Busca isolada, GIF, lote, cancelamento, biblioteca e reinício exercitados em perfil temporário. R-042I e fase 05 não iniciados.
14. **Próxima sessão.** Conferir o Git e preservar também os arquivos novos. Recolher parecer visual do responsável e resultados dos testes manuais abaixo. Corrigir discrepâncias reproduzíveis da 04.2. Não executar o antigo prompt de importação, preencher desafios, iniciar a 05 ou declarar validação integral do servidor.

## Checklist de aceite da fase 04.2

A matriz cobre os itens do checklist de transferência. A evidência local considera também os roteiros já documentados em A, B e C.1. A coluna final delimita o aceite, inclusive quando o servidor ainda precisa ser exercitado.

| Área | Classificação | Evidência e próximo controle |
|---|---|---|
| Transporte e sessão, perfil novo, válido, reinício, expiração, ausência de máscara | Implementado, aguardando validação real | Janela única, cancelamento, retorno e persistência testados em isolamento. Observar o ciclo oficial completo sem apagar o perfil pessoal. |
| Miniaturas, originais, GIF, vídeos, Range e alternativa | Implementado e validado localmente | Três capas reais em C.2. Proporção, clique, avanço temporal, recolhimento e recuperação simulados em D. Conferir originais reais após mudança de acesso. |
| Publicação, criação e fallback | Implementado, aguardando validação real | Formulário simulado e prova de sucesso, erro e incerteza. A publicação antiga via revisão oficial não valida o envio direto atual. |
| Exclusão de resposta, anexos e fio, senha incorreta | Implementado, aguardando validação real | Fixtures de confirmação e rejeição. Somente ações deliberadas do usuário sobre conteúdo próprio. |
| Board e identidade visual | Validado localmente, em aceite visual | Expansão simultânea, Últimos 50, recolhimento, pausa do vídeo, destino de envio simulado e mascote. A montagem de mil respostas ainda gera tarefa longa. |
| Compositor, resposta rápida e citações | Implementado e validado localmente | Rascunho compartilhado entre abas e recarga, posição, tamanho, fechamento, seleção no cursor e formatos principais. |
| Sintaxe, prévia e regras incomuns | Implementado parcialmente | Sete padrões, ações configuráveis, importação, cores recebidas e linhas de cor. Delimitadores personalizados de cores ainda sem referência confirmada. |
| Sage, nonoko, spoilers, Estadobolas, anexos e nomes | Implementado, aguardando validação real | Capacidades condicionais do formulário, nomes e extensão, cópias e reordenação. Conferir variações entre boards. |
| Embeds e modo Arquivo/Embutir | Implementado, aguardando validação real | Campos exclusivos e isolamento verificados. Capas opcionais. Conferir reprodução voluntária com cada provedor. |
| Explorar, registrar, fixar, reordenar, ocultar e restaurar boards | Implementado e validado localmente | D-NAV, rail de fixadas e catálogo lateral independente. |
| Catálogo e leitor | Implementado e validado localmente | Pin, ordenação, busca, Shift+clique, ocultação de trancados, expansão de texto, IDs, RGB, árvore, ramos, prévias recursivas, rolagem, abas, foco e lote. Conferir uso cotidiano no aceite visual. |
| F-UPD e estatísticas | Implementado e validado localmente | Manual, automático, controles e intervalos separados, contador, partilha, leitura por ID, retomada fixa sem deslocamento, espera global, falhas e prioridade da aba visível. |
| Toast e desfazer | Implementado e validado localmente | Expiração, pausa, X e restauração sem deslocamento, evidência de B. |
| F-NOT e F-XMAS | Implementado e validado localmente | Quotes após fechar a aba, sino global com filtros e assinaturas contextuais independentes, contexto, limite, leitura e salto. Reversão aproximada na apresentação, Unicode, links e texto original preservado. |
| Estrutura visual e leitor | Implementado e inspecionado | Painéis recolhíveis, resize, janelas estreita/ampla, checkbox único na barra, Catálogo, Abrir no site global, rodapé no fluxo e setas. |
| Lista após a grade | Implementado e validado localmente | 48 cartões e busca com quatro resultados, 6 px entre vizinhos nas três janelas, atualização e recarga. |
| Download direto por nome e Salvar como | Implementado e validado localmente | Bytes reais de fixture no diretório temporário, colisão, cancelamento e falhas. Conferir diálogos e permissões no sistema do usuário. |
| Aprovação da leitura e densidade | Pendente | Parecer do usuário sobre as comparações e o uso em seu monitor. |
| Seletor nativo e /b/ folder | Implementado, aguardando validação real | Padrão nativo, pasta opcional, atalho condicional, inspeção sem anexar e preservação de originais. Diálogo gráfico simulado. |
| Relatório de paridade e verificações | Implementado e validado | Relatório separa servidor, testes, Electron e inspeção visual. |
| Exportação de arquivos, editores, Watchlist completa, filtros adicionais e temas | Fases posteriores | 05–09 conforme ROADMAP. Assistência ao formulário oficial adiada pelo usuário. |
