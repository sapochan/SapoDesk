# SapoDesk — Roadmap consolidado e especificação de desenvolvimento

**Data de consolidação:** 10/12/2026 — revisão 3 FINAL — escopo congelado após as 23 modelagens HTML.  
**Projeto:** `~/projetos/chan-client`  
**Estado:** Fase 04.2 interrompida por limite de uso do Codex; retomada pendente.  
**Precedência:** esta revisão e `decisoes-recentes.md` são normativas; documentos históricos não são requisitos ativos. Referências HTML ilustram o design, não autorizam ampliar escopo.
**Finalidade:** documento de referência para continuidade do desenvolvimento, elaboração de prompts e validação das funcionalidades. Não é um relatório de implementação concluída.

## 1. Visão e critérios de trabalho

O SapoDesk é um cliente desktop não oficial do 1500chan, inicialmente para Linux, com distribuição Windows planejada e uma futura versão pública, que pretende substituir o vanilla no uso diário e acrescentar recursos de produtividade, leitura, mídia e organização. A interface deve continuar sendo reconhecível como um imageboard, não um navegador genérico ou um painel administrativo.

### 1.1. Arquitetura existente e limites

- Electron + React + TypeScript + Vite; preservar a arquitetura e os dados existentes, salvo necessidade técnica demonstrada.
- Desenvolvimento local, sem dependência de infraestrutura em nuvem para as funções básicas.
- Executar localmente com `cd ~/projetos/chan-client && npm run dev`.
- Referências em `references/`: `1500chan-main.js`, Dollchan, 4chan X e Kuroba. Usar como referência de comportamento e respeitar as licenças; não executar o bundle legado dentro do contexto privilegiado do cliente.
- Sessão legítima persistente do site (`persist:1500chan`), com cookies emitidos pelo servidor. Respeitar máscara de ferro, CAPTCHA, limitações do servidor, moderação e permissões. Verificação manual quando necessária; não automatizar sua resolução nem contornar controles de acesso.
- Isolar conteúdo remoto, restringir IPC e acesso ao sistema de arquivos, não habilitar Node em conteúdo remoto, não expor cookies, senhas ou arquivos locais. Abrir URLs externas deliberadamente e validar esquemas/origens.
- Preservar dados e preferências ao atualizar o aplicativo; evitar refatorações e migrações desnecessárias. Não executar operações destrutivas reais durante testes automatizados.

### 1.1.1. Identidade, distribuição e escopo público

- Nome definitivo: **SapoDesk**. Repositório: `https://github.com/sapochan/SapoDesk`, criado privado, com README de apresentação em português. Não confundir README publicado com código enviado ao repositório: o estado do Git local e do remoto precisa ser verificado antes de integrá-los.
- Descrição curta: “Cliente desktop para o 1500chan, com navegação avançada, suíte multimídia integrada e arquivamento local.” Não listar detalhes de privacidade na descrição curta; manter uma seção concisa no README.
- Banner conceitual já escolhido; trocar por captura real da aplicação quando a interface estiver pronta. Antes de distribuir, verificar direitos do mascote, imagens, temas, fontes e código de terceiros; não presumir autorização de redistribuição.
- Linux prioritário; Windows planejado após estabilização. Sem versão mobile, TUI ou CLI como produto. Empacotamento Electron e dependências nativas precisam de teste real em cada plataforma; formatos de pacote e ferramentas de build são decisões técnicas ainda não fechadas.
- Versão pública padrão com filtro local de pornografia nativo, desativado por padrão. Remoção automática de fundo como componente opcional. Agendamento de publicações escritas pelo usuário permanece público. Nenhuma assistência generativa, inclusive na versão pessoal. Não anunciar recursos ainda não validados como concluídos.
- Sem telemetria própria, conta obrigatória ou servidor próprio para funções básicas. Distinguir tráfego normal do chan, pesquisa externa e embeds do processamento local. Não prometer anonimato nem segurança absoluta.
- Referências adicionais: Chance (`moffatman/chan`), Awoochan (`4cuck/4chan`); Lystus/chan foi considerado como referência adicional, sem comprovação de incorporação local. Verificar licenças e procedência antes de publicação; inspiração visual não equivale a reutilização de código.
- Escopo funcional congelado. Não iniciar novas rodadas de brainstorming, nem adicionar funcionalidades não aprovadas. Implementar em blocos grandes coerentes, testar e corrigir problemas reais. Mudanças de escopo somente por pedido explícito do usuário.

### 1.2. Princípio permanente de interface

**Complexidade na implementação, simplicidade na utilização.** O número de funcionalidades não deve produzir um painel cheio de botões, seletores, indicadores e configurações permanentes. O compositor já serve de referência: muitas funções podem coexistir quando são lógicas e fáceis de descobrir.

- Priorizar leitura, navegação e publicação; conteúdo antes de controles.
- Usar interação direta: clicar em uma imagem para expandir, no número do post para quotar, no ID do anão para destacar suas postagens.
- Ações frequentes visíveis; ações secundárias em menus contextuais, popovers ou painéis recolhíveis. Não esconder funções essenciais em cascatas de menus.
- Não criar controles redundantes para ações triviais. Em particular, **não criar botões nem atalhos dedicados a verdetexto (`>`) ou vermelhotexto (`<`)**. A citação automática do texto selecionado permanece desejada.
- Preferências globais em Configurações; usar chaves simples quando só há dois estados.
- Manter a distinção visual de ações principais, posts de largura adequada ao conteúdo, espaçamento compacto, hierarquia tipográfica e responsividade. Não voltar ao aspecto de sala de controle anterior à 04.1.
- Toda adição deve justificar seus novos controles permanentes. Recursos avançados devem aparecer no contexto de uso, não em todas as telas.
- Interface, documentação e relatórios em português; prompts técnicos do Codex em inglês.

### 1.3. Ritmo de desenvolvimento

Projeto de vibe coding pragmático: aproveitar bibliotecas existentes, agrupar funcionalidades relacionadas em prompts grandes, corrigir autonomamente problemas simples, fazer testes essenciais e validação manual. Não repetir auditorias concluídas nem transformar cada detalhe em várias rodadas de aprovação.

Modelo padrão: Luna / Low para tarefas simples e visuais; Luna / Medium para tarefas delimitadas moderadas; Sol / Low ou Medium para integrações e implementação complexa; Astra / Medium somente em casos excepcionais. Aumentar esforço somente se houver necessidade concreta. Informar modelo, effort, complexidade e consumo estimado fora de cada prompt. A complexidade e a cota são estimativas, não garantias. As nomenclaturas de modelo são as adotadas no fluxo do usuário; utilizar as opções efetivamente disponíveis no Codex.

### 1.4. Estados e escopo

- **Aprovado:** requisito que deve ser implementado, salvo mudança expressa posterior.
- **Planejado:** funcionalidade já incorporada ao roadmap, com detalhes de implementação ainda sujeitos à confirmação.
- **Proposta:** sugestão ainda não selecionada explicitamente; não confundir com autorização para implementar.
- **Pendente de verificação:** pode existir parcialmente, depender do site ou estar presente nas alterações interrompidas. Inspecionar antes de implementar.

A paridade com o vanilla é requisito geral: implementar as funções nativas aplicáveis ao cliente, exceto aquelas expressamente descartadas. A auditoria deve identificar lacunas e apresentar descobertas antes de incorporar automaticamente funções novas ou ambíguas.

## 2. Estado atual e roadmap

| Fase | Escopo | Estado |
|---|---|---|
| 01 | Investigação técnica e referências | Concluída conforme relatório anterior |
| 02 | Estrutura Electron, sessão e leitura | Implementada |
| 03 | Catálogo, abas, leitura, citações e atualização | Implementada; problemas reais de mídia persistiram |
| 04 | Compositor, publicação pelo formulário oficial, biblioteca local | Implementada; publicação de resposta real confirmada |
| 04.1 | Refinamento visual | Implementada e observada em uso |
| 04.2 | Correções, paridade e melhorias adicionais | Interrompida; estado exato a inspecionar |
| 05–06 | Arquivamento, persistência e pesquisa de imagens | Próximo pacote após 04.2 |
| 07 | Edição multimídia e galeria | Planejada |
| 08 | Filtros simples, acompanhamento e overboard | Planejada; parte antecipada para 04.2 |
| 09 | Temas e personalização | Planejada |
| 10 | Agendamento de publicações | Planejada |
| 11 | Sistema, backups e controle de uso | Planejada |
| 12 | Dois modelos locais (etapa final, após núcleo convencional) | Planejada |
| 13 | Consolidação, desempenho, segurança e paridade | Planejada |

### 2.1. O que se sabe da implementação atual

Houve uma publicação real de resposta em `/mod/` por meio da janela oficial. O aplicativo detectou sucesso, fechou a janela, atualizou o fio, navegou ao post e mostrou o marcador “Você”. Isso não comprova ainda publicação direta, criação de fio ou exclusão. Testes anteriores com fixtures, typecheck e build foram aprovados, mas não provaram que originais e miniaturas reais funcionavam em todas as situações.

Na 04.2 o Codex iniciou diagnóstico de mídia, identificou redirecionamentos para verificação em parte das requisições e começou as correções. Também houve indicação de investigação da lista em árvore e do efeito RGB nativo. A execução parou por limite de uso. **Não se deve assumir que todos esses itens foram implementados ou testados.** O documento não tem acesso ao working tree atual.

Nas capturas posteriores do usuário, o modo árvore e números RGB aparecem na interface, assim como o botão Publicar. Isso evidencia presença visual, não validação integral. Permanecem observáveis a faixa persistente de ocultação, compositor flutuante vazio, miniatura indisponível e organização antiga da barra lateral/cabeçalho. O usuário relatou que o código já passou pela máscara do 1500chan; isso não foi auditado aqui e não implica acesso irrestrito a mídias. Registrar fatos observados separadamente de requisitos e validar o fluxo legítimo de sessão.

## 3. Próximo prompt — retomar e concluir a Fase 04.2

Primeiro inspecionar `git status`, diffs e código existente. Identificar cada requisito já implementado, incompleto ou ainda ausente. Preservar trabalho existente, dados locais, sessão, rascunhos, abas, histórico e preferências. Não reiniciar a fase. Incorporar todos os complementos aprovados após a interrupção.

### 3.1. Publicação direta pelo cliente

**Problema:** a publicação atualmente validada exige clicar em “Revisar” no cliente e novamente no formulário oficial.

**Resultado esperado:** botão primário “Publicar” no cliente. Um clique autoriza uma submissão específica pelo mecanismo oficial suportado, utilizando o formulário e os campos válidos da board, inclusive tokens dinâmicos quando exigidos. Mostrar progresso e estado do envio. Se uma verificação manual ou outro passo oficial for necessário, abrir a página oficial e permitir sua conclusão pelo usuário.

- Manter a revisão oficial existente como fallback caso a publicação direta legítima não seja viável. Não prometer sucesso se o servidor não confirmar.
- Evitar envios duplicados; bloquear ações concorrentes da mesma submissão e não repetir automaticamente um resultado incerto.
- Limpar o rascunho apenas após confirmação inequívoca, registrar o post próprio, atualizar o fio e navegar à publicação. Em falhas, preservar texto, opções e anexos.
- Preservar criação de fios e respostas, com regras e limites específicos de cada board. Não fixar universalmente números ou formatos de anexos; consultar as capacidades do formulário oficial.

### 3.2. Exclusão de posts, fios e anexos próprios

Adicionar ao menu contextual de posts próprios as ações “Excluir post”, “Excluir somente anexos” e, no OP próprio, “Excluir fio”, quando o servidor oferecer essas operações e o usuário tiver autorização.

Confirmar explicitamente a ação destrutiva e explicar a diferença entre excluir o OP/fio, excluir uma resposta e remover anexos. Usar senha de exclusão legítima, armazenada com proteção quando o usuário permitir, solicitando-a quando necessário. Nunca confundir exclusão no servidor com ocultação local. Atualizar o conteúdo após confirmação; tratar erros e resultados incertos sem declarar sucesso prematuramente.

### 3.3. Compositor fixo e flutuante

Centralizar o compositor fixo na área de conteúdo, com largura máxima confortável (760–850 px como ponto de partida, não exigência rígida), moldura discreta e superfície visualmente separada dos posts. Preservar responsividade.

O compositor flutuante (Resposta rápida) é contextual, não um painel sempre aberto. **Não abrir automaticamente uma janela vazia** ao navegar ou rolar. A ação explícita Responder pode abrir um compositor vazio para começar a escrever; quotar, digitar ou anexar são interações que justificam a resposta rápida. Quando o formulário principal estiver visível, ocultar o flutuante; ao sair da região, restaurá-lo apenas se houver conteúdo no rascunho e ele não tiver sido minimizado/fechado deliberadamente. Ocultar após publicação confirmada ou esvaziamento; fechar/minimizar não apaga o rascunho. As duas apresentações compartilham exatamente o mesmo estado.

Memorizar posição **e largura/altura** escolhidas ao arrastar/redimensionar, inclusive entre fios, boards e reinícios. Não restaurar dimensões padrão em cada abertura. Ajustar apenas quando a área disponível mudar e a janela ficaria inacessível (monitor, escala, painéis, janela estreita). Aproximadamente 340 × 320 px foi a referência inicial da captura redimensionada pelo usuário, não uma imposição sobre sua preferência persistida.

Preservar rascunhos independentes por fio e por criação de fio, opções de publicação, anexos, nomes de arquivos, histórico de textos próprios, snippets/copypastas, atalhos customizáveis, inserção na posição do cursor, seleção de arquivos, arrastar/soltar, colagem e verificação ortográfica opcional.

### 3.4. Sage, spoiler e Estadobolas

Três controles compactos de ativação direta no compositor, em uma mesma região, sem dropdown para Sage. Estado ativo e inativo claramente distinguíveis. Sincronizar os controles nas duas apresentações do compositor e esconder opções que a board não suporta.

- **Sage:** alternar com um clique, sem alterar acidentalmente a opção padrão. Preservar `nonoko` onde disponível, em ação secundária se necessário; respeitar exclusões mútuas nativas.
- **Spoiler:** utilizar o campo e o comportamento nativos do servidor, não simular apenas ocultação local. Na leitura, mostrar o placeholder oficial de spoiler até ação deliberada do usuário. Evitar exposição pelo hover, galeria ou carregamento visual automático. O autor pode inspecionar intencionalmente seus anexos de spoiler antes de enviar.
- **Estadobolas:** espelhar a semântica real da checkbox oficial, inclusive o campo `no_country` quando aplicável. Não inventar semântica nem falsificar localização.

### 3.5. Formatação e prévia

Corrigir a prévia para renderizar de maneira perceptível o texto formatado, mantendo-a no mesmo espaço do editor. Mostrar claramente edição versus prévia. Interpretar as regras nativas de forma segura; não executar HTML ou scripts recebidos. A prévia local pode ser aproximada quando o resultado depende do servidor; explicitar limitações.

Incluir as regras nativas identificadas nos materiais de referência: spoiler, itálico, negrito, sublinhado, código, riscado, título, RGB, roxotexto, RGB com fundo preto, combinações de roxo e fundo, azul com fundo, combinação de itálico/spoiler, laranjatexto e amarelo com fundo colorido. Alguns rótulos na captura estavam truncados: conferir delimitadores, cores, comportamento multilinha e atalhos no código/vanilla, sem inventá-los. Incluir outras regras nativas confirmadas pela auditoria.

Aplicar consistentemente no editor, realce de sintaxe, prévia e renderização de posts recebidos. Preservar regras e atalhos personalizáveis. Exibir somente as formatações principais; agrupar as incomuns em menu compacto. **Não criar atalho ou botão para `>` ou `<`**.

### 3.6. Citação e greentext (interação nativa)

Clicar no número do post deve inserir a citação no compositor, sem botão extra. Se houver seleção de texto pertencente ao post clicado, acrescentar o trecho como greentext, com um `>` por linha.

Sem seleção:

```text
>>8729842398
```

Com seleção:

```text
>>8729842398
>Primeira linha selecionada
>Segunda linha selecionada
```

Preservar texto existente, inserir na posição do cursor, deixar o cursor pronto para responder na linha seguinte, permitir múltiplas citações e abrir a resposta rápida quando apropriado. Funcionar em lista cronológica, lista em árvore e ambas as apresentações do compositor. Não usar uma seleção de outro post inadvertidamente. Manter funcional a navegação pelas citações no corpo dos posts.

### 3.7. ID do anão e número do post — funções distintas

**ID do autor (`poster_id`):** clicar destaca todos os posts do mesmo ID naquele fio; clicar novamente desfaz o destaque. Pode destacar vários IDs, sem esconder os demais posts. Novos posts do ID recebem o destaque enquanto ativo. Hover mostra a quantidade de posts do ID no fio. Somente quando a board disponibilizar IDs; não inferir identidade de um usuário anônimo. O vanilla também possui opção de cores por ID, que é distinta do RGB dos números dos posts e deve ser avaliada como paridade nativa.

**Número do post (`post_no`):** quando terminar em dois ou mais algarismos iguais consecutivos (ex.: `7342988`, `7432277777`, `8777777777`), reproduzir o efeito RGB animado no número do post, não no ID do anão. Qualquer dígito e qualquer comprimento de repetição. Conferir visual, escopo exato e animação no vanilla; investigação anterior indicou ciclo de cerca de dois segundos, ainda sujeito à confirmação no código. Preservar a interação de quotar, aplicar a posts novos e já carregados, e oferecer opção de desativar o efeito/respeitar preferência de movimento reduzido.

### 3.8. Lista em árvore

Alternar entre ordem cronológica e árvore de respostas por **um único checkbox visível “Modo árvore”** na barra do fio, conforme SVG aprovado. Remover controles duplicados e ícones ambíguos para essa mesma ação. Usar citações reais e a implementação nativa como referência. Agrupar respostas, preservar números, citações, backlinks e ações de mídia, recolher/expandir cadeias com contador, permitir isolar uma discussão e retornar ao fio completo. Exibir “Recolher ramos · Expandir” discretamente à direita da linha de estatísticas, conforme referência visual, somente no modo árvore. Não são controles adicionais de alternância do modo.

Tratar referências múltiplas, alvos ausentes ou excluídos e possíveis ciclos. Evitar duplicação indevida de posts; definir comportamento coerente com o vanilla e preservar referências secundárias. Limitar recuo horizontal, especialmente em janelas estreitas. Inserir posts novos incrementalmente, preservar posição de leitura, não lidos, marcação de posts próprios e preferência de modo.

### 3.9. Mídias reais e miniaturas (prioridade crítica)

Problemas observados: miniaturas ausentes em posts e catálogos; originais não expandem; mensagem “Original indisponível”. Investigar causa real, não apenas trocar a mensagem.

- Conferir JSON/HTML e anexos principais/`extra_files`, URLs oficiais, sufixos de arquivos múltiplos, extensões, codificação, formatos, spoilers, embeds, arquivos removidos e consistência de cache.
- Examinar status HTTP, tipo de conteúdo, redirecionamento a verificação e integração com protocolo de mídia Electron. Utilizar a mesma sessão legítima e permitir que o usuário conclua verificações oficiais quando exigidas. Não contornar restrições.
- Comparar uma amostra pequena de mídias do vanilla acessíveis normalmente com o resultado do cliente. Não tratar toda miniatura ausente como bug: fios só de texto, arquivos realmente apagados e embeds têm estados próprios.
- Diferenciar carregando, verificação necessária, indisponibilidade temporária, arquivo ausente confirmado, formato incompatível e sucesso. Preservar a miniatura válida se o original falhar. Repetir somente requisições apropriadas e limitadas.
- Clicar na miniatura expande inline; clicar na imagem expandida recolhe. Permitir várias imagens expandidas simultaneamente, sem perder posição de leitura, respeitando proporção e largura disponível. Carregar originais sob demanda; não exigir botão de expansão separado quando há miniatura.
- Corrigir miniaturas do catálogo, preservar ordenação, filtros, tamanhos e navegação. Ajustar espaços vazios sem alterar a ordem do usuário.

### 3.10. Informações e ações dos anexos

Mostrar, quando disponíveis, nome original completo, nome armazenado no servidor, tamanho, dimensões originais, extensão/formato, duração de áudio/vídeo, hash disponível e spoiler. Não inventar metadados. Nome, tamanho e dimensões ficam diretamente acessíveis; dados secundários podem ficar em detalhes contextuais.

Ações por anexo: copiar nome e URL, abrir original, salvar com nome original, salvar na `/b/ folder` quando configurada (senão seletor nativo de destino), reutilizar no compositor, ocultar/restaurar individualmente, ocultar todos os anexos do post, pesquisa reversa nativa quando disponível. Não transmitir mídia a terceiros automaticamente. Anexos múltiplos devem permanecer organizados e individualmente identificáveis.

### 3.11. Inspecionar os próprios anexos

Clique na miniatura do anexo do rascunho para expandir e recolher, com possibilidade de inspeção em tamanho maior, GIF, vídeo e áudio conforme suporte. Escape fecha a visualização quando apropriado. Mostrar metadados, preservar ordem, nomes e estado do editor.

A prévia deve mostrar **a cópia efetivamente destinada à publicação**, incluindo alterações/conversões futuras, não simplesmente o arquivo original. Não modificar o arquivo de origem. Manter o nome original por padrão; renomeação automática/manual é independente e deve admitir override por anexo.

### 3.12. Pasta de mídia (`/b/ folder`)

**Decisão mais recente: seletor nativo por padrão; `/b/ folder` opcional.** Não transformar a seção em um explorador universal. Em Configurações → Anexos e mídias, permitir escolher “Explorador nativo do sistema” ou “/b/ folder integrada”; no segundo caso, selecionar um diretório existente. Separar pasta configurada da preferência de abertura, de modo que o usuário possa manter a pasta e preferir o seletor nativo. O botão Anexar usa o modo escolhido. Com a pasta integrada, oferecer acesso alternativo ao seletor nativo no menu contextual. Sem pasta configurada, ocultar seu atalho na navbar e ações específicas sem destino válido; anexar/salvar por diálogos nativos continua disponível. Não criar automaticamente `/b/ folder`, nem cadastrar Downloads, Imagens, Vídeos, Documentos, Área de trabalho ou pasta pessoal. Não mover arquivos para uma biblioteca obrigatória. Não indexar todos os diretórios do usuário.

**Galeria da pasta configurada:** botões discretos `−` e `+` para miniaturas, pesquisa, ordenação e filtros convencionais de explorador (tipo/formato, nome, tamanho, datas; resolução quando disponível). Preservar o tamanho escolhido, ordem, filtros/modo de visualização e pasta aberta. Navegação por subpastas e seleção múltipla; prévia com Espaço é complemento de usabilidade proposto e compatível com o escopo, não condição para anexar. Evitar grades de controles permanentes. As funcionalidades anteriormente aprovadas de tags, uso recente/frequência e similaridade continuam limitadas à pasta configurada. Coleções virtuais, múltiplas raízes indexadas e clonagem de um gerenciador de arquivos não entram automaticamente.

Ajustar o seletor e a visibilidade da navbar na 04.2; completar ferramentas avançadas da galeria na 07.

Permitir clicar nas miniaturas locais para visualizar imagem inteira, GIF ou vídeo, com zoom, ajuste à janela, navegação por setas, Escape, nome completo e metadados. Inspeção não deve anexar involuntariamente o arquivo: ação explícita de anexar ou selecionar em lote. Preservar diretório, seleção e scroll ao fechar o visualizador. Reutilizar componentes de mídia quando possível.

Preservar as funções já existentes de navegação em subdiretórios, busca, tags, frequência de uso, salvar mídias do chan e detectar duplicatas. Não seguir symlinks indevidamente, sobrescrever arquivos ou alterar originais sem ação explícita.

### 3.13. Embeds nativos — novo requisito

No compositor, usar o seletor simples **Arquivo / Embutir**. No modo Embutir, apresentar somente um campo para colar o link. Sem ícones de YouTube/Vocaroo, seletor de provedor ou painel adicional. Reconhecer automaticamente os formatos aceitos pelo site, incluindo YouTube e Vocaroo, e consultar outros provedores apenas se confirmados.

**Exclusão mútua:** no modo Arquivo, enviar somente anexos; no modo Embutir, enviar um único link pelo campo nativo, sem anexos. Alternar modos deve preservar temporariamente os arquivos e o link no rascunho, mas o envio inclui somente o modo ativo. Respeitar restrições e limites específicos das boards.

Renderizar embeds existentes, permitir reprodução inline, expansão/recolhimento, volume e pausa quando suportados. Sem autoplay. Prévia simples se viável, sem introduzir complexidade. Fallback com link quando a incorporação falhar. Isolar players externos; não executar HTML/arbitrary scripts no contexto privilegiado. Preservar referências de embeds em arquivos offline, sem prometer funcionamento offline dos serviços externos.

### 3.14. Catálogo, boards e estatísticas do fio

- Ocultar boards reversivelmente na barra lateral e demais listagens relevantes. Gerenciar na seção de Ocultos, restaurar individualmente/em lote e permitir desfazer. Não apagar rascunhos, favoritos, históricos ou arquivos. Não alterar silenciosamente acompanhamento.
- Preservar Shift+clique para ocultar fios, restauração, filtro de fios trancados, expansão inline de comentários truncados, ordenação, tamanhos, grade/lista, busca e preferências persistentes. Busca por assunto e comentário como no vanilla. Verificar o que já existe.
- Incluir modo global de ocultar imagens, equivalente nativo, sem confundir com spoilers ou ocultação individual. Preferência em Configurações e/ou ação contextual discreta.
- Estatísticas do fio: **reproduzir a linha do SVG aprovado**, por exemplo `84 respostas · 21 mídias · 16 IDs`, pequena, neutra, abaixo do cabeçalho, sem cartões, cores de destaque ou rótulo “IDs únicos” ampliado. Contar IDs distintos realmente fornecidos no fio; omitir em boards sem IDs. Definir de forma consistente a contagem de mídias (anexos ou posts com mídia, conforme semântica nativa validada). Atualizar com o conteúdo. Não chamar IDs de pessoas. Página do fio e estados fixado/trancado continuam como informações nativas úteis, mas não acrescentar à linha aprovada sem decisão visual; manter em detalhe contextual se necessário. Ações de árvore ficam à direita apenas quando ativas.

### 3.15. Atualização automática de catálogos e fios

Controle visível e compacto na barra correspondente, com ativação/desativação em um clique, atualização manual preservada e contador regressivo discreto. Intervalos independentes e persistentes para catálogos e fios; estabelecer mínimos conservadores conforme servidor, sem polling agressivo.

Catálogos: atualizar entradas, contagens de respostas/anexos, ordem de bump conforme modo de ordenação, destacar novos fios. Fios: inserir posts incrementalmente, atualizar contadores e árvore sem refresh completo. Em abas de fundo, indicar novidades e respeitar política conservadora de atualização. Preservar scroll, rascunhos, mídias expandidas, filtros, abas e leitura.

Centralizar as requisições de atualização para evitar concorrência duplicada com Watchlist/notificações/arquivamento. Respeitar `Retry-After`, backoff e falhas transitórias; não deduzir exclusão de uma requisição incompleta ou malsucedida.

### 3.16. Toasts temporários e correção da mensagem de ocultação

**Bug observado:** “Fio ocultado. Desfazer ocultação” não pode ser fechado e ocupa espaço na parte superior do catálogo.

Substituir por toast discreto no canto inferior direito, sem deslocar conteúdo, com “Desfazer” e X para fechar. Desaparecer automaticamente em aproximadamente cinco segundos, pausar o contador durante hover/foco, permitir restauração posterior pela página Ocultos. Aplicar o padrão a confirmações temporárias semelhantes, sem transformar erros persistentes ou verificação necessária em avisos que desaparecem antes de serem resolvidos.

**Não registrar ocultações na central de Notificações.** Publicação, exclusão e outras confirmações comuns também ficam apenas como feedback contextual/toast.

### 3.17. Central de Notificações

Página própria na barra lateral, com indicador discreto de não lidas. Objetivo: interações e novidades relevantes, não log de todas as ações do aplicativo.

Tipos:

1. **Quotes aos posts próprios — automático, comportamento fixo.** Não depende de favoritar, ativar sino ou acompanhar manualmente. Identificar posts próprios confirmados pelo histórico do cliente; acompanhar seus fios em segundo plano mesmo após fechar a aba. Citações reconhecíveis em outros fios também podem ser detectadas se esses fios forem efetivamente recebidos pelo cliente, sem prometer busca global.
2. **Novos posts em fio acompanhado — opcional por fio.** Sino simples na barra do fio/Watchlist. Ativar o sino pode adicionar o fio à Watchlist automaticamente. Desligá-lo silencia notificações de atividade geral, mas não os quotes aos próprios posts.
3. **Novos fios em board acompanhada — opcional por board**, integrado ao acompanhamento das boards.

Notificação de quote detalhada: board, fio (título ou trecho do OP), horário, número e trecho do post próprio, número e trecho do post que o quotou, miniaturas quando disponíveis (respeitando spoilers e filtros), ação para abrir exatamente a resposta. Se a origem não estiver mais disponível, oferecer cópia capturada quando houver e indicar a indisponibilidade.

Atividade de fio/board: resumo agrupado de novos posts/fios, trechos úteis, contagem e acesso ao primeiro conteúdo não lido. Agrupar eventos para evitar spam; um mesmo post que gera atividade e quote não deve inundar o histórico. Diferenciar lidas/não lidas, filtros Todos/Quotes/Acompanhados, marcar uma/todas como lidas, limpar notificações e persistir o histórico. Notificação nativa Linux opcional; não necessária para a central interna.

Não contabilizar ocultação, publicação bem-sucedida, exclusão bem-sucedida ou ações banais na central. Erros e exigências de verificação permanecem feedback operacional, não conteúdo de interação. O acompanhamento funciona enquanto o aplicativo estiver em execução; não há garantia de capturar conteúdo criado e removido durante desligamento ou entre consultas.

Na 04.2, entregar a estrutura básica, quotes e controles mínimos de acompanhamento necessários. A Watchlist completa e expansão de boards entram na Fase 08. Usar um só serviço de acompanhamento, com dados e eventos compartilhados, evitando sistemas concorrentes.

### 3.18. Filtros natalinos — uma única chave

**Configurações → Leitura → Remover filtros natalinos.** Desativada por padrão. Quando ligada, reverter automaticamente, na apresentação dos posts e catálogos, as substituições natalinas que o servidor já efetuou no backend. Quando desligada, voltar imediatamente ao texto recebido.

Não criar conversor manual, interface de dois textos, botão no post, barra adicional, seletor no compositor nem modo para burlar filtros de publicação. Não modificar texto enviado ao servidor, payloads, HTML estrutural, IDs, URLs, nomes de anexos ou dados de arquivamento. Converter apenas trechos textuais apropriados da representação visual, preservando formatação e links. Persistir a chave, aplicar a novos posts e a conteúdo já carregado.

A reversão é aproximada: o servidor envia o resultado da substituição, não o texto anterior. Termos ambíguos e ocorrências legítimas de palavras natalinas podem gerar falsos positivos. Usar dicionário histórico do Anexo A, privilegiar expressões completas e correspondências Unicode por palavra, sem cascata de substituições. Não presumir que os filtros de 2026 são idênticos aos de anos anteriores. O dicionário pode ser atualizado internamente quando houver evidência, sem adicionar editor de dicionário à interface nesta fase.

### 3.18.1. Redesenho visual aprovado — referência normativa para 04.2

O arquivo `docs/assets/sapodesk-interface-referencia.svg` contém o mockup aprovado pelo usuário. É referência visual, não captura do aplicativo existente nem código da interface. Reproduzir proporções, densidade, paleta, hierarquia, alinhamento e estilo com fidelidade, adaptando responsivamente às dimensões da janela. **Uma única alteração expressa ao mockup: o footer não é fixo.** Não deixar o Codex reinventar a interface, adicionar indicadores permanentes ou trocar a identidade visual por um dashboard. Conteúdo de exemplo do SVG não deve ser hardcoded.

- Três áreas: rail vertical compacta de aproximadamente 64 px; catálogo lateral de aproximadamente 246 px na referência de 1000 px; leitor principal ocupando o restante. Rail e catálogo recolhíveis independentemente; catálogo redimensionável, com preferências e scroll persistidos. Chance é referência de organização, não de cópia integral.
- Rail: apenas boards fixadas no topo, código curto `/b/`, imagens/ícones opcionais e indicadores discretos; board ativa evidente, arrastar para ordenar, menu fixar/desfixar, acesso às demais boards pelo seletor do catálogo. Ferramentas no rodapé da rail (favoritos, notificações, acompanhamento, arquivo, mídias quando configuradas, histórico e configurações conforme necessidade), sem duplicar a barra de ações do leitor. O footer não fixo referido pelo usuário é o **do fio**, não a rail.
- Catálogo lateral: seletor pesquisável de boards, busca, ordenação e atualização, cards ou lista compacta com miniatura e texto, fio ativo destacado, clique normal e botão do meio conforme convenção de abas, Shift+clique oculta. Selecionar outra board no catálogo não fecha nem substitui o fio atual. Compartilhar dados e requisições entre catálogo/abas.
- Barra superior: abas internas com título/identificação, seleção, não lidos, fechamento, fixação e reordenação. Um único botão global **Abrir no site**, no canto direito, com destino derivado da página ativa (catálogo, board, fio; arquivo usa URL original se conhecida). Indisponível nas telas sem equivalente remoto. Remover duplicações de “Abrir página oficial” nas barras de páginas; ações específicas de abrir um anexo ou link externo são diferentes e permanecem.
- Cabeçalho do fio: retorno visível “‹ Catálogo”, separador, título/número; um checkbox rotulado Modo árvore, favorito, atualizar e ação primária Responder. Sem esconder retorno em menu de três pontos; remover o menu se vazio. Ícones convencionais com tooltips. Controles de acompanhamento/autoatualização já aprovados devem permanecer discretos e coerentes, sem duplicar ações.
- Linha de estatísticas e ações de ramos conforme 3.14. Posts com superfície de fundo discreta, largura guiada pelo conteúdo, espaçamento uniforme, ID colorido quando disponível, conectores/recuos sutis na árvore, menus contextuais compactos. Usar âmbar com moderação para links, seleção e ação principal. Nenhuma reformulação arbitrária do design aprovado.
- Footer do fio no fluxo rolável, após o último post, sem reservar altura constante na janela. “Você está em dia” somente quando aplicável no fim. Contagem regressiva da atualização discreta junto à ação de atualizar no cabeçalho, não em barra inferior fixa.
- Dois controles de rolagem lado a lado, discretos, aproximadamente 28 × 28 px, no canto inferior direito da área de leitura/catálogo: ir ao topo e ir ao final. Fixos durante a rolagem, sem caixa grande, sem rótulo permanente, ícones intuitivos com tooltip, realce no hover e estado indisponível quando já no limite. Atuar sobre o painel pertinente; evitar cobrir compositor, toast ou mídia. `Ctrl+Home` / `Ctrl+End` foram sugeridos como atalhos, sem interferir nos campos de texto.
- Resposta rápida e toast seguem 3.3 e 3.16. Testar layout com rail/catálogo abertos e fechados, janelas lado a lado, monitores e escalas diferentes.

### 3.18.2. Complementos aprovados de abas e prévias

- Detectar fio já aberto pela identidade do chan/board/fio e focar aba existente em vez de duplicar. Preservar abertura explícita de novas abas quando não houver duplicata. Ações de abas em menu contextual: fechar outras, à direita, lidas, não fixadas; preservar fixadas salvo comando explicitamente direcionado.
- Hover de citações: prévia do post completo com texto formatado, informações básicas e todos os anexos acessíveis, inclusive citações recursivas; posicionar dentro da viewport, permitir mover o ponteiro para a prévia, atraso curto e rolagem quando necessário. Respeitar spoilers, filtros e mídia indisponível. Não baixar originais automaticamente para cada hover.
- Manter acesso direto às funções de catálogo/leitura existentes: pin local, destaque de novos fios e contagem de não lidos, ordenação por atividade/respostas/mídia/criação, busca no fio, próximo não lido, separador antigo/novo, destaque de quotes aos próprios posts, retomada de scroll, filtros, histórico, abas restauráveis. Não reimplementar o que já funciona.


### 3.19. Auditoria de paridade nativa

Investigar o JS, HTML e CSS disponíveis, menu Opções, menus de posts, formulários, particularidades de boards, controles nativos, atalhos e comportamentos. Comparar com o cliente e classificar cada função: implementada, parcial, ausente, não aplicável ou inconclusiva. Identificar onde foi encontrada (arquivo/seletor/trecho) e o impacto. Se CSS ou resposta do servidor não estiver disponível, informar a lacuna; não alegar auditoria integral.

Priorizar implementar os comportamentos explicitamente aprovados acima; apresentar descobertas adicionais antes de adicionar indiscriminadamente novos controles. Não fazer auditoria arquitetural extensa ou repetir validações sem razão.

### 3.20. Aceite da 04.2

- Validar tipos, build e testes essenciais; inspecionar Electron em janela estreita e ampla.
- Testar compositor fixo/flutuante, rascunhos, formatações, citação com/sem seleção, Sage/spoiler/Estadobolas, anexos e exclusão mútua de embeds.
- Validar mídia real e fixtures separadamente, IDs, RGB dos números, árvore, atualização, catálogo, boards ocultas, pasta local, toast fechável, central de notificações e chave natalina.
- Simular publicação/exclusão nos testes; o usuário realiza as ações reais deliberadamente durante a validação manual. Testar resultados incertos, falhas, ausência de permissão e prevenção de duplicidade.
- Relatar em português o que já existia, o que foi implementado, causas de mídia observadas, limitações externas, validações reais versus fixtures e pendências. Não declarar a fase integralmente concluída com falhas importantes ocultas.

## 4. Fases 05–06 — Arquivamento e pesquisa integrada de imagens

Implementar após estabilizar a 04.2. A proposta é um único pacote grande, sem misturar com editores completos da fase seguinte.

### 4.1. Persistência de posts excluídos

Manter cópias locais dos posts efetivamente recebidos e comparar atualizações completas e válidas do fio. Se um post anteriormente conhecido deixar de aparecer de forma confirmada, exibir sua versão local na posição original com indicação discreta “Excluído” e horário em que a ausência foi detectada. Isso não significa saber quem excluiu, por que ou a hora exata. Em lista em árvore, preservar referências e cadeias; posts indisponíveis não devem parecer conteúdo ainda publicado.

| Situação | Regra de captura |
|---|---|
| Fio aberto na aba atual | Registrar os posts recebidos em carregamentos/atualizações válidas |
| Fio aberto em segundo plano | Capturar quando a política de atualização automática estiver ativa |
| Fio fechado, acompanhado | Capturar durante o acompanhamento em execução |
| Fio arquivado com acompanhamento ativo | Capturar durante as atualizações do arquivo |
| Fio previamente visitado e fechado, sem acompanhamento | Preservar o que já recebeu; não buscar novos posts até reabrir |
| Fio nunca recebido | Não há cópia local |
| Cliente fechado | Não há captura nova |
| Modo privado | Não criar captura persistente nova |

**O fio não precisa estar aberto quando o post é excluído.** Basta ter sido capturado anteriormente. Ao reabrir, a ausência pode ser detectada. Não é possível recuperar posts nunca recebidos, incluindo os criados e removidos entre atualizações. Uma atualização parcial, resposta inválida, CAPTCHA, falha de rede ou erro transitório não comprova exclusão. Se o fio inteiro desaparecer de forma confirmada, manter a cópia local que estiver dentro da retenção.

Preservar texto, formatação, números, data original, IDs fornecidos, citações, metadados e mídias previamente armazenadas conforme configuração. Registrar versões anteriores quando alterações forem detectadas. Arquivos nunca baixados não podem ser recuperados após exclusão. Não tentar acessar conteúdo removido por meios não autorizados.

A interface possui somente Fios arquivados e Posts salvos. Não criar aba de posts excluídos. O rótulo Excluído aparece discretamente no cabeçalho do post em sua posição original, sem fundo ou borda especial. Horário de detecção fica como metadado, não horário de exclusão comprovado.

### 4.2. Política de armazenamento e retenção

Configurações previstas: desativado, somente texto, texto e miniaturas, ou texto e mídias completas; retenção de 24h, 7, 30, 90 dias ou indefinida; exibir/ocultar posts excluídos. **Default proposto na discussão:** texto dos fios visitados por 30 dias, mídias já armazenadas no cache quando disponíveis, exibição de excluídos ligada. Confirmar implementação desse default na rodada de arquivamento. Arquivos explicitamente preservados têm retenção independente.

Evitar downloads massivos automáticos e monitoramento de toda a board só para recuperar exclusões. Originais completos somente conforme opção ou ação explícita. Cache no SSD com limite/limpeza, não RAM. Excluir os próprios posts intencionalmente também da cópia local por padrão foi a proposta anterior; oferecer preservação deliberada quando desejada, sem impedir controle de apagamento local. Disponibilizar exclusão/limpeza de arquivos e histórico, inclusive para conteúdo sensível; respeitar remoções legalmente exigidas.

### 4.3. Biblioteca de arquivos

Arquivar fio inteiro, post individual, somente texto ou texto e mídias. Atualizar seletivamente arquivos acompanhados. Visualizar offline, organizar pastas/tags, pesquisar no texto e nos metadados, manter versões anteriores, gerar captura de post, exportar HTML offline seguro e importar arquivos previamente exportados. Deduplicar mídias por hash quando apropriado, gerenciar tamanho, cache e retenção. Separar arquivamento permanente de cache temporário e de favoritos. **Post salvo deliberadamente permanece até exclusão pelo usuário**, independentemente da retenção automática e da existência do fio no servidor. Deve ser legível offline como post formatado, não depender de screenshot. Não executar scripts recebidos em HTML exportado/importado. Preservar referências de embeds mesmo quando externos não reproduzem offline.

### 4.4. Pesquisa integrada de imagens e GIFs

Pesquisa por texto, seleção de provedores, alternância Imagens/GIFs, histórico, prévia, importação por URL, busca reversa deliberada, seleção múltipla, tamanho de miniaturas, editor e reutilização de mídia de outros posts. Anexar ao rascunho de origem; salvar na /b/ folder quando configurada ou em destino escolhido. **Sem filtros avançados nem ordenação customizada**. Verificar compatibilidade no momento de anexar; oferecer ajuste no editor. Mostrar origem e falhas. Provedores do HTML são ilustrativos: verificar limites, autenticação, custos e uso autorizado. Validar URLs, restringir acesso local involuntário e downloads/tamanhos, nunca enviar arquivos a terceiros sem ação explícita. Carregar originais sob demanda.

## 5. Fase 07 — Suíte multimídia e galeria

Abrir editores pelo menu do anexo, biblioteca ou resultado de busca. Não deixar ferramentas de edição permanentemente abertas na leitura/compositor. Aproveitar bibliotecas e binários consolidados, verificar licenças e formatos suportados. Editar cópias, nunca sobrescrever originais por padrão. Prévia da versão final destinada ao upload; processos demorados com progresso e cancelamento.

### 5.0. Fluxo compartilhado dos editores

Aba interna padrão; destacar em janela independente mantendo estado e opção de preferência. Atalho global abre editor vazio. Tesoura no compositor: nenhum anexo abre editor vazio; um abre diretamente; vários abrem popover com miniaturas, nomes, dimensões e tamanho, mais Editar uma nova mídia. Aplicar ao anexo substitui só a cópia de trabalho, mantém ordem e retorna ao rascunho/fio correto preservando texto e demais anexos. Cancelar não altera originais. Se alvo removido, oferecer salvar ou selecionar destino explicitamente; não anexar a outro fio silenciosamente. Editor global salva como, com /b/ folder somente se configurada. Receita não destrutiva, prévia leve e renderização final ao aplicar/exportar. Ferramentas e visual em HTML 02–04; OCR removido do escopo.

### 5.1. Imagens e GIFs

- Recorte, rotação, espelhamento, redimensionamento, pixelização, desfoque e colagem.
- Brilho, contraste, saturação, remoção de fundo opcional na fase 12, não implementar o modelo nesta fase, texto sobre imagem quando pertinente.
- Inspecionar/remover EXIF, extrair quadros de GIF, editar GIF animado.
- Comparar original e editado, undo/redo, presets e compressão para limites da board.

### 5.2. Vídeos e áudio

Corte temporal, recorte espacial, resolução, rotação/espelhamento, FPS, velocidade, conversão de formatos, remoção/extração de áudio, extração de quadros, vídeo para GIF, metadados técnicos, prévia, compressão para o limite da board, presets, texto sobreposto e remoção de metadados. Processamento local e limitado; não reter vídeos completos em RAM quando streaming/arquivos temporários são adequados.

### 5.3. Nomes, anexos e lote

Nome original como padrão. Renomear manualmente por anexo ou aplicar métodos automáticos configuráveis (numérico/alfanumérico aleatório com comprimento configurável, timestamp, sequencial, prefixos/sufixos, lote). Permitir override e preservação do nome original mesmo quando há regra automática. Exibir tamanho, formato, resolução e incompatibilidades; oferecer conversão e compressão, sem transformar silenciosamente os arquivos. Processar múltiplos anexos e preservar cópias de origem.

### 5.4. Galeria e visualizador

Galerias por fio/board, alternância com expansão inline (inline é o padrão no clique direto), hover zoom, zoom/pan, tela cheia, comparação de duas imagens, downloads seletivos/em lote, loop de vídeo, PiP quando suportado, volume persistente, teclado, player externo MPV/VLC opcional e retorno à mesma posição de leitura. Respeitar mídia ocultada, spoilers e filtro NSFW. Não depender de múltiplas instâncias de player ativas para cada aba.

### 5.5. Biblioteca local — complementos planejados

Aplicar somente à `/b/ folder` opcional configurada (ver 3.12). Escolher diretório existente, subdiretórios, busca por nome, miniaturas ajustáveis, filtros e ordenação, anexar por ação explícita, salvar diretamente da leitura, criar pastas, renomear com confirmação, duplicatas, tags sem modificar originais, usados recentemente, frequência, comparação convencional de duplicatas e similaridade não semântica quando viável, sem modelos adicionais. **Aprovados adicionalmente:** salvar imagem da área de transferência na pasta configurada e salvar o quadro atual de um vídeo como imagem. Se não houver pasta configurada, oferecer seletor nativo de destino em ações de salvamento aplicáveis. Coleções virtuais sem duplicação foram sugeridas, não selecionadas; não criar explorador universal.

### 5.6. GIFs, metadados e ferramentas candidatas

Criador de GIFs a partir de trecho de vídeo ou sequência de imagens, com adição/remoção/reordenação de quadros, duração, velocidade, FPS, resolução, loop, texto, compressão e prévia. Abrir pelo contexto de mídia, salvar ou anexar a cópia resultante. Inspeção de metadados sob demanda em anexos próprios, mídias recebidas e arquivos da pasta: EXIF/XMP/IPTC, dimensões, duração, codecs, bitrate e hash quando disponíveis. Remover seletivamente ou por completo da cópia própria, preservar originais. Remoção automática de metadados pessoais é proposta de configuração, não default aprovado.

Candidatos técnicos, não dependências obrigatórias: Sharp, Fabric.js, FFmpeg/FFprobe, ExifTool; remoção de fundo e classificador NSFW ficam na fase 12, com biblioteca/modelo local a selecionar e verificar licença/recursos. Não instalar todas as alternativas indiscriminadamente.

## 6. Fase 08 — Filtros, Watchlist e Overboard

### 6.1. Filtros simples — decisão final

Somente duas listas fixas em Configurações → Filtros, sem engine genérica:
- Ocultar fios: palavra ou expressão no título OU texto do OP, global ou por board.
- Ocultar posts: palavra ou expressão no título OU texto do post, global ou por board. Escolher ocultar apenas o post ou todos os posts anteriores e futuros daquele ID exclusivamente naquele fio. Na ausência de ID, ocultar somente o post correspondente.
- Ocultação manual de ID contextual restrita à identidade chan/board/fio/ID; nunca correlacionar autores de fios distintos. Ocultação manual de fios, posts, boards e anexos e gerenciador de ocultados permanecem.

Sem regex, exceções, filtros por nome/tripcode/hash/nome de arquivo, imagens repetidas, regras temporárias, propagação a respostas ou testador. Não preencher regras padrão de spam/propaganda. Remoção de filtros de duplicatas do chan não elimina deduplicação técnica de cache, arquivo ou biblioteca. Filtro de pornografia independente; implementação do modelo adiada para fase 12.

### 6.2. Filtro automático de pornografia (aprovado)

**Configurações → Filtros → Borrar pornografia.** Chave global independente, desativada por padrão, persistente e efeito imediato. Componente nativo da versão padrão, implementado na fase 12 antes da primeira versão pública. Manter UI enxuta; calibração das classes e thresholds técnica, sem exigir seletor de sensibilidade. Incluir conteúdo pornográfico em desenhos/hentai e distinguir de conteúdo apenas sensual; o objetivo é borrar pornografia, não tudo que possa ser sugestivo.

Classificador local (NSFWJS/MobileNet é candidato, não dependência obrigatória; validar desempenho, licença, disponibilidade e precisão). Sem API paga, sem transmitir imagens a terceiros. Avaliar apenas miniaturas, inclusive GIF e vídeo, **não baixar originais ou amostrar vídeos inteiros para classificar**.

| Mídia | Método |
|---|---|
| Imagem estática | Miniatura disponível |
| GIF | Miniatura estática/quadro de miniatura |
| MP4/WebM e vídeos anexados | Somente thumbnail fornecida pelo chan |
| Catálogo | Miniaturas existentes |
| Embeds externos | Fora do escopo; não classificar |

Priorizar itens visíveis, enfileirar tarefas com concorrência limitada, reutilizar uma única instância do modelo e armazenar resultado por hash/identidade confiável e versão do modelo no SSD. Manter oculto/placeholder enquanto classificação relevante estiver pendente para evitar exposição antes do resultado. Quando a miniatura faltar ou a classificação falhar, indicar estado desconhecido e oferecer revelação deliberada; não afirmar que conteúdo desconhecido é seguro. Borrar resultado positivo e revelar por clique deliberado, preservando a semântica de spoilers/ocultações. Permitir corrigir falsos positivos em menu contextual se necessário, sem botão permanente.

Desativar: cancelar fila, remover o efeito do filtro, liberar/descarregar o modelo e seus recursos; preservar cache de resultados, não processar novas imagens. A ativação não deve travar a interface. **Limitação aceita:** vídeos/GIFs podem ter thumbnail inocente e conteúdo explícito em outros quadros; miniaturas pequenas e modelos imperfeitos também podem produzir falsos positivos/negativos. Embeds não classificados não são garantidamente seguros.

### 6.3. Watchlist — acompanhamento, não apenas favoritos

**Favoritar = guardar; acompanhar = monitorar atividade; notificar = receber eventos.** Três estados relacionados, mas independentes. O usuário pode acompanhar sem sino. Ativar o sino pode cadastrar o fio na Watchlist; desativá-lo não remove necessariamente o acompanhamento. Quotes aos posts próprios permanecem automáticos e não dependem do sino.

Proposta de página “Acompanhando”: título, board, miniatura do OP, número de novos posts e mídias, total, última atividade, sino e menu contextual. Abas/filtros discretos Todos, Com novidades, Boards. Abrir no primeiro não lido e consultar novidades sem abrir o fio completo. Mostrar situação ativa, trancada, indisponível/excluída ou arquivada quando confirmada. Não usar um cartão de métricas para cada dado.

Acompanhamento explícito de fios e boards (novos posts ou novos fios). Compartilhar atualizações com a central de Notificações e arquivos. Contagens desde a última leitura real, não desde a última consulta; marcar como lido deve ser ação clara. Persistir estado e preferências. Acompanhamento em segundo plano enquanto aplicativo roda, mesmo com aba fechada, usando polling conservador e sem duplicar requisições. Não confundir encerramento da aba com deixar de acompanhar.

Detalhes propostos para evolução da Watchlist, a confirmar no prompt da fase: fixar fios, agrupar por board/coleções, ordenar por atividade/novidades/última visita, marcar todos como lidos, prévia de últimas respostas, pausar, acompanhar palavras-chave em boards selecionadas, histórico de atividade, arquivamento opcional, limpeza configurável de encerrados e seção recolhível “Fios em que participei”. Esta última aproveita o acompanhamento automático de quotes já obrigatório. Não implementar toda sugestão sem verificar o escopo e manter a interface simples.

**Renomeação local de fio (aprovada):** permitir definir título local, compartilhado entre abas, favoritos e Watchlist, sem modificar o título no servidor. Usar identidade estável do chan/board/fio. Permitir restaurar o título original.

### 6.4. Overboard e navegação avançada

Overboard de boards selecionadas, respeitando boards ocultas, filtros, ordenação e leitura. Complementar funções já planejadas: favoritos de boards e posts, abas internas fixadas, arrastáveis, restauração/reabertura de fechadas, split view de dois fios, histórico de visita e paleta de comandos Ctrl+K. Manter separação entre a barra de abas e páginas de gestão; verificar itens já implementados. A árvore e isolamento de cadeias foram antecipados para 04.2. Notificações avançadas devem reutilizar a central existente.

## 7. Fase 09 — Personalização visual

Temas claro/escuro, editor de tema, CSS personalizado com escopo local seguro, fontes, tamanho, espaçamento de posts, tamanho de miniaturas, posição de imagens, formato de data/hora, painéis redimensionáveis, importação/exportação de temas e menus contextuais personalizáveis. Atalhos configuráveis e regras de formatação já existentes devem continuar compatíveis. Não criar atalhos dedicados para verdetexto/vermelhotexto.

Agrupar configurações por Leitura, Aparência, Compositor, Atualização, Notificações e outras categorias conforme necessidade, sem multiplicar submenus. Preferências independentes por board podem ser avaliadas como evolução da preferência global nativa. Perfis de configuração foram sugeridos, não constituem requisito adicional aprovado automaticamente.

### 7.1. Temas originais e busca nas configurações (aprovados)

Incorporar os estilos clássicos do 1500chan em Aparência, adaptando sua identidade ao DOM React sem executar scripts do vanilla. Preservar o tema padrão escuro do SVG aprovado. O mapa de estilos investigado em `references/1500chan-main.js` contém Yotsuba B (base), mais 31 entradas CSS; o HTML também mostrou estilo sazonal. Arquivos a conferir: `yot.css`, `yotsuba.css`, `caffe3.css`, `cloaca.css`, `dogola.css`, `xchan.css`, `favela.css`, `jungle.css`, `27chan.css`, `magali.css`, `vhs.css`, `vhs_sem_glitch.css`, `realchan_escuro.css`, `patriota.css`, `futaba.css`, `tchan2.css`, `77chan.css`, `55chan.css`, `dragonite.css`, `tropicalchan.css`, `steam_neon.css`, `nigrachan.css`, `confraria.css`, `terminal2.css`, `dark.css`, `dark_roach.css`, `ferus.css`, `gentoochan.css`, `greendark.css`, `photon.css`, `ricechan.css`, `miku.css`, `cafe_natalino.css`. Houve sugestão de baixar para `references/stylesheets/`, sem confirmação de execução. Verificar arquivos disponíveis, licenças e recursos externos antes de uso público. CSS personalizado permanece opção de usuário.

Adicionar busca nas Configurações que encontre preferências por nome/termos relevantes e permita chegar diretamente à seção correspondente, sem criar uma segunda interface de configurações.

## 8. Fase 10 — Publicações agendadas

### 8.1. Assistência generativa — retirada do escopo

Não implementar assistente de escrita, gramática por IA, melhoria de estilo, resumo, tradução, checagem de fatos ou outros recursos generativos, nem versão pessoal separada por IA. O corretor ortográfico convencional permanece.

### 8.2. Agendamento

Agendar criação de fio ou resposta por data/hora/temporizador, com conteúdo previamente escrito e autorizado pelo usuário. Mostrar estado pendente, cancelar/editar, resultado e falhas. O aplicativo deve estar em execução para disparar localmente; informar isso. Se verificação oficial ou outra ação for necessária, solicitar ao usuário no momento adequado. Não contornar CAPTCHA, rate limits ou regras de publicação, não realizar retries automáticos incertos, não gerar ou postar conteúdo autonomamente em nome do usuário. Usar a estrutura de notificações/status existente sem adicionar uma central redundante.

## 9. Fase 11 — Sistema, backup, estatísticas e controle de uso

**Downloads:** Configurações → Anexos e mídias permite pasta padrão escolhida pelo usuário ou perguntar onde salvar via explorador nativo. Lote solicita diretório uma única vez. Independente da /b/ folder. Se pasta padrão estiver válida, salvar diretamente sem diálogo extra; se indisponível, informar e solicitar destino. Abrir pasta no gerenciador após concluir.

- Backup completo/exportação e restauração de preferências e dados locais (definir proteção/exclusão de segredos), validação do formato e prevenção de perda de dados. Limpeza seletiva de cache e dados; gerenciador de downloads. Modo privado sem criar histórico persistente; explicitar que não equivale a anonimato no site. Preparar extensibilidade para outros chans sem implementá-los agora. Backups automáticos rotativos aprovados; periodicidade diária, sete cópias e exclusão padrão de mídias pesadas foram proposta de configuração, a confirmar na fase 11. Backup manual completo continua independente.
- Estatísticas de tempo diário e por board, horários de atividade, limites diários, janelas de acesso permitidas e modo somente leitura. Manter medidas transparentes, sem telemetria remota desnecessária. Separar tempo de uso ativo de tempo com aplicativo aberto no fundo; permitir configurar preferências e visualizar de modo discreto.
- Opções de bandeja do sistema e suspensão de abas foram propostas; avaliar antes de incorporar. Se minimizar mantiver acompanhamento em execução, comunicar claramente a diferença entre minimizar e sair.

### 9.1. Suporte futuro ao 27chan

Depois de estabilizar o 1500chan, avaliar adaptador próprio do 27chan, reutilizando interface, leitura, anexos, arquivamento e demais módulos comuns. A captura do usuário mostra `jschan 1.7.4 + jsbazukachan 2.0.3` no rodapé do 27chan, ao contrário das referências Vichan usadas no 1500chan; compatibilidade de API/HTML, anexos, formatação, sessão e endpoints de publicação precisa ser investigada. Isolar cookies, cache, IDs, rascunhos, favoritos e histórico por chan; não presumir equivalência.

O usuário abandonou a ideia de impor deliberadamente uma etapa manual extra apenas ao 27chan e manifestou preferência por acesso automático para ambos. Objetivo de UX: detectar dinamicamente quando não há máscara ou há sessão válida e abrir diretamente; reutilizar sessões legítimas; quando o servidor exigir desafio/verificação ou confirmação de maioridade, apresentar fluxo oficial e aguardar ação do usuário, sem contornar o controle, simular confirmação ou impor desafio quando o servidor não o exige. Não codificar respostas de desafios. A preferência de acesso sem atrito não é confirmação de viabilidade/permite dispensar verificações obrigatórias.

Capturas mostram máscara em falsa página 404 no 1500chan e formulário de entrada, desafio matemático e confirmação de 18+ no 27chan. Usuário relatou bloqueio de copiar/colar na máscara do 27chan e imagens que não carregavam após a entrada. Segunda máscara de mídias é hipótese, não fato confirmado; diagnosticar redirecionamentos, sessão e disponibilidade apenas em fluxo legítimo. Sem implementação do adaptador 27chan na 04.2.

## 10. Fase 12 — Dois recursos de IA local (último bloco funcional)

Somente após estabilizar o núcleo convencional, editores, organização, configurações e backups:
1. Filtro automático de pornografia: nativo na versão padrão, desligado por padrão; apenas miniaturas, processamento local, conforme 6.2. Não carregar modelo enquanto desligado. Deve estar disponível na primeira versão pública.
2. Remoção automática de fundo: opcional. Primeiro uso da ferramenta oferece instalar o modelo, com tamanho real e processamento local informados, cancelar ou instalar. Download explícito com verificação de integridade/licença/compatibilidade, progresso e falhas recuperáveis. Depois funciona localmente; permitir remover o modelo em Configurações → Anexos e mídias. Sem gerenciador genérico de componentes/plugins e sem exigir Python/configuração manual. Liberar recursos após uso. Não fixar tamanho ou biblioteca sem medição/verificação.

Retirados definitivamente: OCR, transcrição, pesquisa semântica, classificação/similaridade semântica de imagens, IA generativa pessoal e demais modelos. Busca textual convencional, deduplicação de arquivos, metadados, busca reversa deliberada e edição não IA permanecem. Busca unificada convencional prevista anteriormente não exige modelo; reaproveitar busca existente sem ampliar escopo. Fase 13 faz validação final e distribuição; segurança e desempenho são também validados incrementalmente antes dos modelos.

## 11. Fase 13 — Consolidação e desempenho

### 11.1. Metas permanentes de eficiência

O usuário possui 32 GB de RAM, mas não quer que um cliente relativamente simples desperdice vários gigabytes em repouso. Almejar **menos de 1 GB de RAM no uso cotidiano**, incluindo o filtro NSFW. São metas iniciais de engenharia, não benchmarks já medidos nem limites rígidos comprovados.

| Cenário | Meta de referência |
|---|---|
| Ocioso | Até aproximadamente 300 MB |
| Navegação comum | 300–600 MB |
| Dez abas abertas | 500–900 MB |
| Navegação com filtro NSFW | 500–1.000 MB |
| Muitas mídias expandidas | 800–1.500 MB, dependendo do conteúdo |
| Edição de vídeo | Pico temporário variável; recuperar após concluir |

Medir o conjunto de processos do aplicativo em Linux; preferir PSS e distinguir RSS/memória compartilhada, GPU e caches. Registrar condições de teste e tamanho dos fios. Medir em build de produção, não somente Vite/devtools. Investigar crescimento sustentado e vazamentos, não apenas números instantâneos.

Estratégias: virtualização ou renderização incremental de fios grandes quando necessário, lazy loading de originais, cache em SSD com limites, liberar buffers, object URLs, listeners, players e tarefas quando não usados, suspender abas inativas sem perder estado e separar acompanhamento de DOM renderizado. Uma instância de classificador para todas as abas, fila limitada, descarregamento quando desativado. Limitar processamento de GIFs/editores e tarefas de rede. Verificar que fechar abas, desligar filtro e terminar edição devolve recursos ao sistema.

### 11.2. Auditorias direcionadas

- Após 04.2: paridade do vanilla e descoberta de lacunas (ver seção 3.19).
- Após 07: comparação com Kuroba/Dollchan/4chan X, eficiência da manipulação de mídia e usabilidade.
- Após 12: consolidação de funções, desempenho, vazamentos, segurança, persistência e recuperação de estado.

Cenários a verificar: fios extensos, posts ausentes, citações entre fios, múltiplas abas, reinício, scroll, lista em árvore, anexos e formatos nativos, limites por board, falhas de upload, exclusões legítimas, verificação, cache, CPU em repouso, memória sob carga, IPC, senhas/cookies, respostas incompletas, conexão perdida, múltiplos monitores e escala. Testar os casos necessários em cada fase, não adiar falhas críticas até a auditoria final.

### 11.3. Publicação e empacotamento

Antes de tornar o repositório público: revisar dependências e suas licenças, fontes e assets, créditos e procedência (incluindo qualquer código adaptado), ausência de segredos, dados locais e sessões no Git; definir licença somente após essa análise. Testar build de produção Linux e posteriormente Windows, caminhos, diálogos nativos, binários multimídia, segurança de credenciais, instalação e remoção. Atualizar README curto com funcionalidades efetivamente presentes, captura real, requisitos e instruções de instalação; documentação detalhada fica separada. Formatos AppImage/deb e instalador/portátil Windows, electron-builder e CI nativa foram sugestões, não compromissos de distribuição. Não publicar nem enviar código ao GitHub automaticamente.

## 12. Banco de ideias ainda não selecionadas explicitamente

Não confundir sugestões desta seção com escopo obrigatório. Verificar também se alguma foi aprovada anteriormente e já consta de outra fase.

- Copiar texto integral do post e link direto em ação contextual; navegação de ida/volta entre citações; recolher textos longos; selecionar vários posts para ocultar, salvar e citar.
- Indicadores de visitado e atividade recente (contagens de não lidos já planejadas), filtros por tempo de inatividade ou ausência de mídia, popularidade em uma janela temporal, busca direta pelo número de fio/post e configurações por board.
- Histórico de navegação voltar/avançar por aba, duplicar/silenciar/suspender abas, modos compacto e somente mídias, progresso individual de upload, bandeja do sistema. Modo de ocultar imagens é nativo e já está na 04.2.
- Gráficos de atividade por fio, área de transferência inteligente, coleções virtuais de imagens, fila avançada de downloads, notificações por palavra-chave e perfis de configuração. Paleta de comandos já consta do escopo. Não implementar similaridade semântica.

### 12.1. Decisões substituídas e propostas de biblioteca não selecionadas

- Descartada a biblioteca universal com locais padrão do SO automaticamente listados, múltiplas raízes e coleções virtuais como estrutura obrigatória. O padrão é o seletor nativo; `/b/ folder` integrada é opcional. Manter a pasta especializada enxuta.
- Operações de explorador completo (copiar/mover/duplicar/excluir em lote, favoritos de pastas, coleções, indexação recursiva global, filtros combináveis avançados, “nunca usadas”, compatibilidade com board como filtro, autoplay de previews) foram ideias; não converter em requisitos por terem sido mencionadas. Preservar funções já aprovadas separadamente, como criação de pasta, renomeação, tags, busca, miniaturas, frequência e deduplicação convencional.
- Não usar footer fixo do leitor, segundo toggle de árvore, retorno ao catálogo escondido, vários botões de abrir página oficial ou janela de resposta rápida vazia automática. Não confundir ações de links/anexos com o botão global de abrir a página.
- Indicador de mídia vista, mosaico de galeria, prévia de link direto de imagem, busca reversa de frame, informações de duração/título de embeds, retries individuais de download e modo de listagem com fios expandidos permanecem ideias não selecionadas.
- README extenso e excessivamente técnico foi rejeitado; a especificação interna permanece detalhada. Não transformar toda sugestão em item do README.

## 13. Validação manual e sequência de retomada

Checklist para quando o Codex voltar a executar:

- [ ] Inspecionar working tree e retomar a 04.2 sem repetir alterações.
- [ ] Publicar resposta diretamente ou validar fallback oficial justificado.
- [ ] Excluir post próprio e, separadamente, apenas anexos; verificar criação/exclusão de fio próprio quando apropriado.
- [ ] Confirmar miniaturas e originais de mídias reais no catálogo e em fios após verificação legítima, quando requerida.
- [ ] Testar expansão inline, múltiplos anexos, informações completas, spoilers e previews do compositor/pasta local.
- [ ] Testar formatações, Sage, nonoko, spoiler, Estadobolas e rascunhos compartilhados.
- [ ] Testar clique no número com e sem seleção; clique no ID; RGB dos números repetidos.
- [ ] Testar árvore, recolhimento/isolamento, atualização automática e manual, scroll e abas de fundo.
- [ ] Testar embeds (YouTube/Vocaroo), troca Arquivo/Embutir e envio exclusivo do modo ativo.
- [ ] Ocultar/restaurar boards e fios; verificar toast com X, tempo de expiração e desfazer.
- [ ] Validar notificação automática de quote (inclusive aba fechada), atividade opcional, sino, histórico, deduplicação e ausência de eventos de ocultação.
- [ ] Testar chave natalina global, reversão aproximada, texto recebido preservado e ausência de alterações na publicação.
- [ ] Verificar estatísticas nativas, busca, ocultação de imagens e preferências persistentes.
- [ ] Comparar interface real com SVG aprovado: rail, catálogo independente, abas, cabeçalho, estatísticas na forma exata, posts e ramos; validar tamanhos de janela e painéis recolhidos.
- [ ] Confirmar apenas um checkbox de árvore, retorno ao catálogo direto, único botão Abrir no site contextual; footer rolável, controles de topo/final fixos lado a lado sem sobreposição.
- [ ] Confirmar resposta rápida oculta para rascunho vazio sem ação explícita, abertura intencional, sincronização com formulário principal e persistência da posição e das duas dimensões entre reinícios.
- [ ] Testar seletor nativo como default sem pasta, configuração de pasta existente, seletor alternativo, ocultação de atalho sem pasta e preferências de miniaturas/filtros.
- [ ] Validar foco de fio já aberto, ações em lote de abas e prévia recursiva completa.

- [ ] Receber relatório e inventário de paridade; decidir sobre descobertas adicionais.
- [ ] Avançar para 05–06, depois 07, 08, 09, 10, 11, 12 e 13, agrupando entregas quando fizer sentido.

---

## Registro de consolidação — complementos posteriores à primeira versão

| Decisão | Local | Estado |
|---|---|---|
| SapoDesk, GitHub privado, README enxuto e Windows planejado | 1.1.1, 11.3 | Aprovado/planejado; código remoto não verificado |
| Design de três colunas baseado no SVG e Chance | 3.18.1 | Aprovado |
| Footer não fixo; topo/final discretos lado a lado | 3.18.1 | Aprovado |
| Estatísticas exatamente como na referência | 3.14 | Aprovado |
| Único modo árvore rotulado; Catálogo visível; Abrir no site global | 3.8, 3.18.1 | Aprovado |
| Resposta rápida contextual, posição e tamanho persistentes | 3.3 | Aprovado |
| Focar fio já aberto; fechar outras/direita/lidas/não fixadas | 3.18.2 | Aprovado |
| Prévia de quote com post e anexos, recursiva | 3.18.2 | Aprovado |
| Seletor nativo padrão; pasta integrada opcional, sem explorador universal | 3.12 | Aprovado, substitui proposta de biblioteca universal |
| Tamanho de miniaturas e filtros convencionais da pasta | 3.12, 5.5 | Aprovado; detalhes menores a ajustar |
| Salvar clipboard e frame de vídeo | 5.5 | Aprovado |
| Renomear fio localmente | 6.3 | Aprovado |
| Temas originais, CSS e busca nas configurações | 7.1 | Aprovado |
| Somente NSFW nativo e remoção de fundo opcional; nenhuma outra IA | 1.1.1, 6.2, 10 | Decisão final |
| Backup automático rotativo | 9 | Aprovado; retenção/cadência propostas |
| 27chan futuro, sem verificação artificial quando não exigida | 9.1 | Planejado; adaptação e mídias não verificadas |

Inventário recuperado de decisões e roadmap prévios, não de inspeção do código atual. Os anexos históricos e as fases anteriores permanecem válidos salvo substituições explicitadas. Se um detalhe não puder ser recuperado, não inventar aprovação nem reabrir automaticamente brainstorming.

---

## Referências finais da modelagem

As 23 interfaces estão em `docs/referencias-visuais/`, com `index.html`, `referencia-original.svg`, `decisoes-recentes.md` e `README.md`. Ler a interface correspondente antes de cada fase. Preservar a modelagem aprovada; componentes menores podem seguir o sistema visual sem nova rodada de design. HTMLs são reconstruções demonstrativas, não código de produção. Não implementar defaults/propostas não aprovados como requisitos rígidos.

Primeiro uso: uma tela opcional com tema, boards fixadas, seletor nativo ou /b/ folder opt-in, pornografia desligada, quotes próprios automáticos e filtro natalino desligado. Pular/iniciar; sem tutorial obrigatório ou aba de ajuda. Editor de temas dentro de Configurações → Aparência. Organização reutiliza painel lateral/reader; notificações contextuais; preferências com busca global. Detalhes em decisões recentes e referências HTML.

## Anexo A — Dicionário histórico dos filtros natalinos

Lista fornecida pelo usuário, referente aos filtros utilizados em 2017, 2019 e 2020. O sentido original abaixo é **texto anterior → substituição produzida pelo servidor**. O cliente usa o sentido inverso apenas na apresentação. A lista não prova as regras de 2026, e a inversão não recupera com certeza o texto original. Termos ofensivos são mantidos aqui somente como dados do dicionário solicitado.

| Texto anterior | Substituição natalina |
|---|---|
| admin | Papai Noel |
| anão | elfo |
| anões | elfos |
| anônimo | amigo secreto |
| banimento | bate o sino |
| butthurt | sem presentes |
| branco | boneco de neve |
| caralho | HOHOHO |
| chan | presépio |
| churrasco | lareira |
| corno | Klaus |
| cu | saco de presentes |
| descolado | mau menino |
| dormi / dorme | Missa do Galo |
| filtro(s) | enfeite |
| fio | trenó de natal |
| foda | fartura |
| foda-se | fartura-se |
| foder (+ conjugações) | ceiar (+ conjugações) |
| gado | peru de natal |
| gostosa | Mamãe Noel |
| homem | chester |
| hue | Minha nossa, como eu amo presentes. |
| incel | Menino Jesus |
| kek | HOHOHO! |
| marmelo | enfeite |
| mcq | VOCÊS NÃO CONSEGUEM ABRIR SEUS PRESENTES TÃO RÁPIDO QUANTO GOSTARIA |
| merda | castanha |
| merderador | rena |
| mod(s) | rena |
| moderação | oficina de presentes |
| namorada / pitanga | uva-passa |
| novabicha | mau garoto |
| normalfag | mau menino |
| negrei | queimei a rabanada |
| negro / negrice | rabanada queimada |
| negroso | queimador de rabanada |
| oldfag | bom menino |
| porra | espírito de natal |
| puta | guirlanda |
| puta que pariu | guirlanda que enfeitou |
| rateiem | dê presentes |
| sangue | vinho |
| sentimento | presente no meu saco de presentes |
| suicídio | lareira no banheiro |
| thread | árvore de natal |
| underage / criança | menino |
| vadia | pernil |

Ambiguidades explícitas: “enfeite”, “rena”, “mau menino”, “uva-passa”, “rabanada queimada”, “menino” e “Missa do Galo” têm múltiplas origens possíveis. Definir escolha conservadora e documentá-la; não alegar reconstrução perfeita. “HOHOHO!” e “HOHOHO” devem considerar pontuação e contexto; expressões longas como “guirlanda que enfeitou” devem preceder “guirlanda”. Não inventar conjugações do filtro sem evidência. Em todos os casos, manter a mensagem recebida intacta no armazenamento.

---

## Anexo B — Instrução inicial sugerida para o próximo prompt

O documento completo pode ser colocado no repositório em `docs/roadmap-proximas-mudancas.md`, com o SVG em `docs/assets/sapodesk-interface-referencia.svg`. O pacote final inclui `roadmap-final.md` e as referências na mesma pasta; manter esses arquivos juntos. O arquivo ainda não foi gravado no repositório local do usuário; não sobrescrever sem verificar versões anteriores.

```text
Resume the interrupted Phase 04.2. The previous session stopped due to the usage limit.

Inspect the working tree, existing diffs and relevant tests before changing anything. Preserve completed work and identify remaining requirements. Use the consolidated roadmap document as the source of truth for Phase 04.2, including the additions made after the interruption. Use docs/referencias-visuais/README.md and the relevant HTMLs plus referencia-original.svg as visual references; the written requirement for a scrolling, non-fixed thread footer overrides the mockup. Do not implement later phases or unapproved proposals yet.

Prioritize live media diagnosis, legitimate posting and deletion, composer usability, native embeds, quoting, author highlighting, post-number RGB, threaded reading, automatic updates, dismissible toasts, the notifications foundation and the Christmas-filter display toggle. Preserve the content-first UI/UX and resource-efficiency principles. Implement the approved three-column navigation, single labeled tree checkbox, visible catalog return, single global open-site action, compact thread counters, floating side-by-side scroll controls, persistent quick-reply geometry and contextual visibility, native attachment picker by default with optional configured /b/ folder, tab deduplication and batch tab actions. Keep advanced gallery tools in Phase 07.

Inspect native references for compatibility. Report any additional native features discovered instead of adding unrelated controls indiscriminately. Do not bypass site verification or access controls. Do not publish or delete live content during automated tests.

Run essential validations and distinguish real-server observations from fixtures. Provide a concise implementation report in Portuguese with completed changes, pending items and any external limitations.
```

**Modelo sugerido:** Sol / Low ou Medium, conforme diff e complexidade real. **Complexidade:** alta. **Cota estimada:** moderada a alta, dependente do estado real das alterações interrompidas. Se o pacote não couber numa execução, preservar checkpoints e separar somente pendências concretas; não reiniciar a implementação.
