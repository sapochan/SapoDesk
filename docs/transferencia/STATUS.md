# Estado de implementação e aceite da fase 04.2

**30/12/2026 · 04.2 em aceite.** Correções locais de retenção temporária de respostas apagadas e da estimativa de vídeo. Ver [pré-publicação](../04.2-ajustes-funcionais.md#pré-publicação--30122026--042-em-aceite). Mantidos o arquivo permanente por escolha do usuário e o corte direto condicionado à precisão.

Ajustes na montagem, nos efeitos e nas miniaturas de quadros PNG. O envio foi simulado em perfil temporário. [Transparência de PNG](../04.2-ajustes-funcionais.md#transparência-de-png--042-em-aceite).

**01/01/2027 · 04.2 em aceite.** Rejeições por flood aparecem em diálogo nativo e preservam o rascunho. A validação usou respostas simuladas com rede externa bloqueada. [Aviso nativo de flood](../04.2-ajustes-funcionais.md#aviso-nativo-de-flood--042-em-aceite).

## Legenda de evidência

- **I** — implementação presente em código anexado ou relatada explicitamente pelo executor. Qualificar a origem; não implica teste funcional.
- **VF** — validada por fixture/teste sintético ou validação local relatada; não prova servidor real.
- **VR** — observação real no servidor relatada pelo executor ou usuário, com escopo restrito ao observado.
- **VU** — validação visual/uso pelo usuário ou Electron relatada; não equivale a testes de todos os fluxos.
- **P** — parcial ou falta requisito específico.
- **N** — não implementada segundo relato explícito.
- **?** — evidência insuficiente; conferir no repo. Ausência de evidência não prova ausência de código.
- **Planejada** — aprovada/consolidada no escopo futuro, mas sem evidência de entrega. **Proposta** — não tratar como obrigação.

## Transporte e sessão

- **S-TRANS (I + VF + VU Electron isolado + VR restrita anterior):** `main.ts` (`createManualSessionFetch` via `net.request` com `redirect: 'manual'` + `useSessionCookies: true` e `webRequest.onBeforeRequest`), `media-origin.ts` e `adapter.ts` inspecionam cada salto de redirecionamento antes de emitir qualquer requisição seguinte (sem `redirect: 'follow'`), bloqueiam pré-voo destinos fora de `(www.)1500chan.org`, cancelam streams/corpos descartados, reconhecem redirecionamentos para `/404.html` (inclusive HTTP) e HTML `200` de verificação com ou sem aspas, e bloqueiam rajadas concorrentes de miniaturas com `428` enquanto a verificação está pendente.
- **S-SES (I + VF + VU Electron isolado; VR ao vivo do ciclo automático pendente de observação normal com usuário):** `session-access.ts` centraliza a detecção de restrição em descoberta, catálogo, fio, opções de formulário e mídia na partição `persist:1500chan`; apresenta automaticamente uma única janela oficial (`/404.html`) sem automatizar respostas; evita loops se o usuário fechar a janela sem concluir o desafio (mantendo botão manual **Abrir verificação**); confirma restauração exclusivamente via probe parcial real de mídia (`Range: bytes=0-2047` com MIME válido e conteúdo não-HTML, rejeitando falso positivo por mero cookie ou catálogo `200`); fecha a janela oficial ao confirmar e recarrega automaticamente miniaturas (catálogo e fio), originais expandidos, painéis com erro e descoberta em fallback, preservando rolagem e rascunhos. Reuso de sessão válida entre reinícios confirmado em duas execuções consecutivas do Electron em perfil isolado.

## S-MAP — matriz de implementação versus requisitos

Cada linha usa os IDs de [FUNCIONALIDADES.md](FUNCIONALIDADES.md). A revisão dirigida da 04.2 inclui R-042D.4.1. Os demais conservam a evidência de anexos, relatórios e capturas anteriores. Para item P/? conferir o código existente antes de implementar.

| ID funcional | Estado conhecido | Evidência / lacuna |
|---|---|---|
| F-SES | I, VF, VU Electron isolado; VR manual anterior (VR automática ao vivo pendente) | Ciclo centralizado implementado em `session-access.ts` + `main.ts` + renderer; 27/27 testes e E2E Electron isolado (perfil limpo + reinício) aprovados. |
| F-NAV | I, VF, VU Electron | Âncoras externas de comentários passaram em teste com navegador simulado. Rail de fixadas, seletor por grade com busca, registro manual validado pela sessão oficial, persistência, remoção, rolagem e catálogos independentes. A fixture cobre registro, recarga, descoberta, fixação, ocultação, restauração e remoção. |
| F-PUB | I, VF | O fluxo anterior teve validação real. Criação de fios e envio direto atuais aguardam confirmação no servidor. |
| F-DEL | I, VF | `createDeletion`, `DeleteDialog`, histórico atualizado após resultado; fixtures de exclusão de anexos, fio desaparecido e senha inválida. Exclusão real não testada; confirmar post próprio, confirmação, prova de sucesso e proteção de senha. |
| F-CMP | I, VF/VU Electron | [R-042H.1](../04.2-ajustes-funcionais.md#r-042h1). Título condicionado ao formulário e rascunho compartilhado entre compositor e resposta rápida. Criação, leitor, Board e Overboard com retorno da aba do editor. Layout em 690 × 650, 1250 × 800 e 1920 × 1080. |
| F-OPT | I, VF, VU Electron | Sage, Spoiler, Nonoko e seleção de bandeira condicionados ao formulário. Checkbox `no_country` suprime a bandeira automática e foi conferida no código oficial vichan e por fixture. Disponibilidade ao vivo em cada board segue pendente. |
| F-FMT | P, VF, VU Electron | Sete padrões confirmados no JavaScript capturado do 1500chan. Prévia e realce de sintaxe testados. Visibilidade na barra configurável por regra. Prévia de `>` e `<` sem botão ou atalho próprio. Delimitadores personalizados de cores continuam sem confirmação. |
| F-QUO | I, VF, VU Electron | Número do post insere a referência no cursor e inclui seleção do post como greentext. Fixture cobre a interação e teste cobre seleção multilinha e preservação do texto adjacente. |
| F-ID | I, VF, VU Electron, VR para amostras | Cores de fundo e texto conferidas em 62 IDs únicos de `/pc/0.json` usando a rotina oficial capturada. Contagem `(n)` no hover inclui OP e respostas do fio, atualiza quando chegam respostas e preserva cores e RGB do número. Múltiplos destaques verificados no Electron. |
| F-TREE | I, VF/VU Electron | Checkbox único rotulado **Modo árvore** no cabeçalho do fio; `Recolher ramos · Expandir` alinhado à direita da linha de estatísticas somente quando ativo; isolamento de cadeia e preservação de âncora de leitura. |
| F-MEDIA | I/P, VF, VU, VR delimitada | Três capas reais da /b/ validadas anteriormente. Em D.4.1, intervalo em #5190 corrigido e medido no Electron. Originais simultâneos, alternativa JPEG, cancelamento e seek WebM/MP4 testados localmente. R-042D verificou dimensões, fluxo e reprodução por clique, inclusive durante atualização. Pendente recuperação da sessão ao vivo e reprodução dos originais no servidor. |
| F-ATT / F-INSP | I/P, VF/VU | Múltiplos sufixos/remoção/metadata parser testados; main tem copiar URL/nome, abrir, download/reuso, App oculta/restaura; relatada inspeção de cópia de saída e local. R-042H.1 exercitou nomes, menu, reordenação e arraste de resultados com eventos simulados. Conferir no desktop. |
| F-LIB | I, VF/VU Electron | E.1 verificou publicação exclusiva e recuperação em disco, GTK → Electron e seletor em Wayland virtual. Integração com o ambiente físico pendente.  Seletor nativo do sistema por padrão (`attach-source = native`); `/b/ folder` opt-in em Configurações → Anexos e mídias com botões `−`/`+` de miniatura e desativação sem apagar originais. R-042H.1 inclui seletor compacto que também permite configurar a raiz. Filtro, retorno à subpasta, seleção múltipla, editor e importação validados. O [gerenciador em R-042E](../04.2-folder.md) foi exercitado com dados sintéticos. Arraste externo entre processos e lixeira do sistema seguem em aceite. |
| F-EMB | I, VF, VU Electron | D.4.1 habilita capas ao faltar a preferência. A instalação que gravou false precisa ativá-las nos ajustes. JPEG externo confirmado no leitor. Modos Arquivo e Embutir exclusivos no envio com preservação do rascunho inativo. A fixture cobre submissão, URLs e isolamento do player. Reprodução de áudio/vídeo com os provedores ao vivo segue pendente. |
| F-STATS | I, VF, VU Electron | Estatísticas neutras, restauração de ocultações e preferência global de imagens em Configurações. Fixture cobre ocultação global e comportamento de spoiler na prévia. |
| F-UPD | I, VF, VU Electron | Agendamento comum com fila, intervalos e pausa por tipo, contador, manual, ETag, Retry-After, backoff, novidades e leitura por post. Testes com relógio controlado e ciclos reais de 15/30 s em Electron com IPC simulado. |
| F-TOAST | I, VU Electron | Aviso transitório no canto inferior direito, pausa em hover e foco, X, desfazer ocultação e expiração em cerca de cinco segundos. A notificação de verificação continua visível quando exige ação. |
| F-NOT | I na 04.2, VF, VU Electron | Quotes automáticos após fechar a aba, sino global e assinaturas independentes de fio e board, contexto, agrupamento, leitura, filtros, limpeza, persistência e salto. Limite de 300 eventos, links protegidos no trecho, GIF pausado e suspensão de destinos indisponíveis verificados localmente. Watchlist e extensões na fase 08. |
| F-XMAS | I, VF, VU Electron | Chave única em Leitura, desativada por padrão. Dicionário histórico, Unicode, links, citação e preservação de rascunho testados. Reversão aproximada. |
| F-UI | I, VF/VU Electron (690, 970, 1250 e 1920 px) | R-042D antecipou a leitura inspirada no vanilla. D.1 refinou o catálogo, os anexos, a rail e o sino. Aprovação visual final pendente. Três áreas conforme `referencia-original.svg`: rail recolhível, catálogo lateral redimensionável e leitor principal. Botão global **Abrir no site**, retorno compacto **‹ /board/**, checkbox **Modo árvore**, rodapé rolável no fluxo e botões `28×28` topo/fim. |
| F-PREV | I, VF, VU Electron | Prévia recursiva com formatação, anexos, metadados, rolagem, limite de profundidade e prevenção de ciclos. Electron verifica entrada pelo ponteiro e encadeamento. Abas deduplicadas e ações em lote preservadas. |
| F-ARC / F-RET / F-SAVE | I, VF/VU Electron | O leitor preserva respostas apagadas até o fechamento. R-042F entrega Salvos permanentes, mídia compartilhada, atualização e leitor offline. Retenção automática de visitas e exportação ficam fora do lote. |
| F-SEARCH | I, VF/VU Electron, VR parcial | [R-042H.1](../04.2-ajustes-funcionais.md#r-042h1). Bing em grade local com JPEG 4074 × 2508 e GIF 420 × 420. DuckDuckGo em página isolada com GIF 420 × 420. Ambos os GIFs com 18 quadros. Google com HTTP 429 e verificação pendente. Pesquisa avançada mantida. |
| F-EDIT / F-IMG / F-VID / F-GIF | I, VF/VU Electron | R-042I aprovado no uso inicial pelo usuário. [R-042I.1](../04.2-ajustes-funcionais.md#r-042i1) validado com mídia sintética. Aceite do refinamento no desktop e VA-API pendentes. |
| F-NAME | I/P, VF | Fase 04 nomes individuais/lote e preview, teste de formato real, aleatório/sequencial e sanitização; conferir todos métodos e overrides. |
| F-GAL | P | Inline existente; galeria avançada, comparação, PiP/player externo e lote não comprovados. |
| F-LIB2 | I/P, VF | Organização dentro da raiz antecipada em R-042E por autorização do usuário. R-042I.1 valida quadro PNG e mídia colada via editor. Extensões de galeria pendentes. |
| F-FILT | P/? | Ocultação manual básica presente; duas listas simplificadas e ocultação por ID inteiro no fio não comprovadas. Não implementar engine descartada. |
| F-NSFW / F-AI | Planejadas | Última fase funcional, nenhum modelo validado. |
| F-WATCH / F-OVR | I/P, VF/VU Electron | R-042G entrega Overboard configurável em grade, lista e Board. Watchlist completa, renomeação local, split e paleta ficam para fase posterior. |
| F-THEME / F-SET | I/P, VF/VU Electron | [R-042J](../04.2-ajustes-funcionais.md#r-042j) com 33 temas, fundos e texturas, dois escopos, Aparência e ajustes rápidos. Aceite visual de R-042J confirmado pelo usuário. Permissão de redistribuição pendente. Editor de temas, busca e onboarding permanecem na fase 09. |
| F-SCHED | Planejada | Sem evidência de implementação. |
| F-DOWN | I/P, VF, VU Electron | Clique no nome salva o original na pasta configurada, com fallback seguro e colisões sem sobrescrever. Salvar como permanece no menu. Lotes e gerenciador completo são posteriores. |
| F-SYS | Planejada/? | Sem evidência de backup rotativo, restore integral, privacidade/controle de uso validados. |
| F-27 | Futuro | Não iniciado conforme roadmap; engine/segunda restrição ainda por investigar legitimamente. |

## Checklist de aceite da fase 04.2

A evidência local considera também os roteiros já documentados em A, B e C.1. A coluna final delimita o aceite, inclusive quando o servidor ainda precisa ser exercitado.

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
| Exportação de acervos, extensões dos editores, Watchlist completa, filtros adicionais e editor de temas | Fases posteriores | 05–09 conforme ROADMAP. Assistência ao formulário oficial adiada pelo usuário. |
