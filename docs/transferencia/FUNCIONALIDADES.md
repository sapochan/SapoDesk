# FUNCIONALIDADES — inventário normativo

Revisão de transferência v1 · 11/12/2026. Os IDs abaixo são estáveis (não renumerar ao acrescentar itens). Cada seção descreve o **comportamento alvo**, não um relatório de entrega. Salvo indicação expressa de proposta, candidato ou futuro, os comportamentos pertencem ao escopo aprovado/consolidado; detalhes ainda não ratificados são discriminados em [DECISOES.md](DECISOES.md). A coluna de implementação e as evidências estão em [STATUS.md](STATUS.md), por ID; a sequência de entrega está em [ROADMAP.md](ROADMAP.md). As referências `3.x` etc. usadas em documentos anteriores correspondem à revisão 3 do roadmap, e não aos IDs novos.

## F-SES — Sessão e verificação legítima (adição posterior à rev. 3)

- Uma única sessão persistente `persist:1500chan` para descoberta, catálogos, fios, miniaturas, originais, formulários e janela oficial. A raiz pode permitir navegação limitada sem sessão liberada; o acesso direto a uma board pode apresentar a máscara. **Sucesso de leitura ou HTTP 200 não comprova acesso pleno a mídias.** Distinguir arquivo válido de HTML de verificação mesmo com 200; separar 404 genuíno, falha de rede e restrição.
- O usuário quer que o app cuide do ciclo de sessão desde a inicialização e durante a navegação, inclusive instalação limpa, cookies apagados e expiração. Reutilizar a sessão válida, detectar restrição e apresentar automaticamente uma única janela oficial quando necessário. O usuário conclui as etapas que o site exigir; não automatizar suas respostas, não contornar controles, não importar/injetar cookies nem simular conclusão. Não exigir que o usuário descubra o fluxo clicando em uma imagem quebrada.
- Reconhecer liberação legítima pela mudança observável de acesso e revalidar os recursos bloqueados; recuperar miniaturas e originais automaticamente, sem perder estado de leitura ou rascunhos. Cookie alterado é um sinal, não prova suficiente isoladamente. Evitar janelas duplicadas, loops, retries em massa e reabertura imediata se o usuário cancelar; permitir retomada deliberada.
- Sessão ainda válida: acesso direto, inclusive após reinício. Máscara desativada pelo site: nenhuma verificação artificial. Se voltar a ser exigida, apresentar o fluxo oficial novamente. Não repetir o desafio a cada inicialização sem necessidade. Manter fallback de verificação manual e preservar isolamento de rede e segurança.
- Máscara específica do 1500chan: falsa página `Not Found` com formulário de verificação, questão aritmética e campo de texto; não confundir com CAPTCHA de imagem genérico. Usar a página oficial, sem reconstruir ou resolver o desafio. S-SES em STATUS registra a implementação centralizada. Segundo o usuário, a equação pode aparecer sem exigir resolução. Confirmar a liberação observável da mídia.

## F-NAV — Navegação, catálogo e identidade das boards

Descobrir boards pela navegação oficial e identificar a lista histórica quando usada. A rail mostra os códigos das boards fixadas e os nomes completos no tooltip. **Explorar boards**, representado pela grade abaixo do sapo, abre o seletor flutuante com busca, ações contextuais e grupos de fixadas e demais. O catálogo lateral oferece a mesma busca para sua seleção independente. A seleção inicial é `/b/`, `/pc/` e `/c/` quando disponíveis. Abrir uma board preserva a fixação. Preservar favoritos legados, pins salvos, ordem e exclusões da rail, além das ocultações. Um código ausente pode ser adicionado depois da validação do índice na sessão oficial. O registro manual persiste entre reinícios e atualizações da descoberta e pode ser removido preservando preferências, histórico e rascunhos. Ocultos permite restaurar boards. Ver [referência visual](../referencias-visuais/24-navbar-boards.html).

Catálogo: busca por título e texto, ordenação por atividade/respostas/mídia/criação, grade/lista com tamanho ajustável, pin local de fio, destaque de novos fios e contagem de não lidos, hover de prévia, expansão/recolhimento de comentário truncado inline, Shift+clique para ocultar, ocultação opcional de fios trancados. Manter clique normal e botão do meio para segundo plano, preferências persistentes e organização por alturas dos cards sem buracos desnecessários. Overboard de boards selecionadas e paleta Ctrl+K em F-OVR.

Abas internas de board/fio: abrir, fechar, fixar, reordenar, reabrir fechada, restaurar sessão, persistir scroll e leitura, detectar fio já aberto por identidade chan/board/fio e focá-lo; menu fechar outras/à direita/lidas/não fixadas, preservar fixadas salvo ação explícita. Split view de dois fios, favoritos de boards/fios/posts, histórico de visita e atalhos configuráveis permanecem no escopo. A abertura de outra board no catálogo lateral não deve substituir o fio principal. Ver F-UI e F-OVR.

Na revisão do R-042B, a rail e **Explorar boards** abrem a board no leitor principal. O seletor contextual **Board / Catálogo** alterna entre a página tradicional, com OPs completos, respostas recentes e paginação nativa, e o catálogo principal em grade ou lista. Cada board mantém a visualização e a posição de leitura por página ou catálogo. O catálogo lateral tem seleção, apresentação e rolagem próprias, com requisições e cache de catálogo compartilhados por board.


Na Board, o OP oferece [Responder]. A área de omitidas permite expandir, recolher, alternar Últimos 50 e Todas e abrir o fio em aba. Cada fio mantém seu recorte. Uma referência visível salta localmente. As demais levam ao leitor na posição indicada. O recorte não consome pendências do leitor.

Em D.4, “Ver fio completo” é o acesso único abaixo do OP. Oferecer Últimos 50 apenas se houver mais de 50 respostas ou se o total for incerto. A expansão e o recorte aproveitam as miniaturas proporcionais do leitor até 255 px e texto ao lado quando couber. A apresentação compacta e as prévias mantêm seus limites.

## F-PUB — Publicação direta e histórico próprio

**Resultado esperado:** botão primário “Publicar” no cliente. Um clique autoriza uma submissão específica pelo mecanismo oficial suportado, utilizando o formulário e os campos válidos da board, inclusive tokens dinâmicos quando exigidos. Mostrar progresso e estado do envio. Se uma verificação manual ou outro passo oficial for necessário, abrir a página oficial e permitir sua conclusão pelo usuário.

- Manter a revisão oficial existente como fallback caso a publicação direta legítima não seja viável. Não prometer sucesso se o servidor não confirmar.
- Evitar envios duplicados; bloquear ações concorrentes da mesma submissão e não repetir automaticamente um resultado incerto.
- Limpar o rascunho apenas após confirmação inequívoca, registrar o post próprio, atualizar o fio e navegar à publicação. Em falhas, preservar texto, opções e anexos.
- Exceção da Board em R-042D.3. Resposta confirmada atualiza a leitura sem abrir o fio ou trocar a aba atual. Na falta do fio na página, indicar a ausência e preservar o rascunho sem inferir exclusão.
- Preservar criação de fios e respostas, com regras e limites específicos de cada board. Não fixar universalmente números ou formatos de anexos; consultar as capacidades do formulário oficial.

Histórico pessoal: registrar somente publicações confirmadas (criação/resposta, IDs distintos de fio e post, data e trecho), marcador “Você”, destacar quotes próprios, busca e navegação ao post. Histórico de texto pessoal separado do histórico de visitas; falha/incerteza não vira sucesso. Exibir erros reais do servidor e progresso quando disponível.


## F-DEL — Exclusão de posts, fios e anexos próprios

Adicionar ao menu contextual de posts próprios as ações “Excluir post”, “Excluir somente anexos” e, no OP próprio, “Excluir fio”, quando o servidor oferecer essas operações e o usuário tiver autorização.

Confirmar explicitamente a ação destrutiva e explicar a diferença entre excluir o OP/fio, excluir uma resposta e remover anexos. Usar senha de exclusão legítima, armazenada com proteção quando o usuário permitir, solicitando-a quando necessário. Nunca confundir exclusão no servidor com ocultação local. Atualizar o conteúdo após confirmação; tratar erros e resultados incertos sem declarar sucesso prematuramente.


## F-CMP — Compositor fixo e flutuante

Centralizar o compositor fixo na área de conteúdo, com largura máxima confortável (760–850 px como ponto de partida, não exigência rígida), moldura discreta e superfície visualmente separada dos posts. Preservar responsividade.

O compositor flutuante (Resposta rápida) é contextual, não um painel sempre aberto. **Não abrir automaticamente uma janela vazia** ao navegar ou rolar. A ação explícita Responder pode abrir um compositor vazio para começar a escrever; quotar, digitar ou anexar são interações que justificam a resposta rápida. Quando o formulário principal estiver visível, ocultar o flutuante; ao sair da região, restaurá-lo apenas se houver conteúdo no rascunho e ele não tiver sido minimizado/fechado deliberadamente. Ocultar após publicação confirmada ou esvaziamento; fechar/minimizar não apaga o rascunho. As duas apresentações compartilham exatamente o mesmo estado.

Na Board, usar o mesmo rascunho do leitor por board e fio. Manter separados texto, anexos e opções de outras respostas e da criação. Cada editor acompanha somente o seu destino.

Em painel estreito, reservar a parte inferior para a resposta e manter as setas de navegação livres. Ao ampliar, recuperar a geometria flutuante escolhida. Com dois anexos, aproveitar o espaço disponível quando a altura ainda for automática. Cada ação deliberada de citação insere sua própria referência.

Memorizar posição **e largura/altura** escolhidas ao arrastar/redimensionar, inclusive entre fios, boards e reinícios. Não restaurar dimensões padrão em cada abertura. Ajustar apenas quando a área disponível mudar e a janela ficaria inacessível (monitor, escala, painéis, janela estreita). Aproximadamente 340 × 320 px foi a referência inicial da captura redimensionada pelo usuário, não uma imposição sobre sua preferência persistida.

Preservar rascunhos independentes por fio e por criação de fio, opções de publicação, anexos, nomes de arquivos, histórico de textos próprios, snippets/copypastas, atalhos customizáveis, inserção na posição do cursor, seleção de arquivos, arrastar/soltar, colagem e verificação ortográfica opcional.

Preservar criação de fio recolhível no topo do catálogo e resposta embutida no topo do fio, conforme fase 04; adaptar ao layout aprovado sem duplicar estado. Título opcional sobre a barra de formatação, conforme o controle de assunto da board. Rascunhos persistentes com autosave, inclusive texto, assunto, quotes, opções, anexos e nomes entre abas e reinícios. Biblioteca pesquisável de copypastas (criar/editar/excluir/inserir), snippets, expansão de abreviações. Contador de caracteres pertence ao pacote 04; confirmar implementação. Em R-042H.1 os ajustes do post incluem a senha de exclusão. URL direta integra a barra de anexos.


## F-OPT — Sage, spoiler e Estadobolas

Três controles compactos de ativação direta no compositor, em uma mesma região, sem dropdown para Sage. Estado ativo e inativo claramente distinguíveis. Sincronizar os controles nas duas apresentações do compositor e esconder opções que a board não suporta.

- **Sage:** alternar com um clique, sem alterar acidentalmente a opção padrão. Preservar `nonoko` onde disponível, em ação secundária se necessário; respeitar exclusões mútuas nativas.
- **Spoiler:** utilizar o campo e o comportamento nativos do servidor, não simular apenas ocultação local. Na leitura, mostrar o placeholder oficial de spoiler até ação deliberada do usuário. Evitar exposição pelo hover, galeria ou carregamento visual automático. O autor pode inspecionar intencionalmente seus anexos de spoiler antes de enviar.
- **Estadobolas:** espelhar a semântica real da checkbox oficial, inclusive o campo `no_country` quando aplicável. Não inventar semântica nem falsificar localização.


## F-FMT — Formatação e prévia

Corrigir a prévia para renderizar de maneira perceptível o texto formatado, mantendo-a no mesmo espaço do editor. Mostrar claramente edição versus prévia. Interpretar as regras nativas de forma segura; não executar HTML ou scripts recebidos. A prévia local pode ser aproximada quando o resultado depende do servidor; explicitar limitações.

Incluir as regras nativas identificadas nos materiais de referência: spoiler, itálico, negrito, sublinhado, código, riscado, título, RGB, roxotexto, RGB com fundo preto, combinações de roxo e fundo, azul com fundo, combinação de itálico/spoiler, laranjatexto e amarelo com fundo colorido. Alguns rótulos na captura estavam truncados: conferir delimitadores, cores, comportamento multilinha e atalhos no código/vanilla, sem inventá-los. Incluir outras regras nativas confirmadas pela auditoria.

Aplicar consistentemente no editor, realce de sintaxe, prévia e renderização de posts recebidos. Preservar regras e atalhos personalizáveis. Exibir somente as formatações principais; agrupar as incomuns em menu compacto. **Não criar atalho ou botão para `>` ou `<`**.

Regras de formatação personalizadas incluem prefixo, sufixo, comportamento multilinha, atalho e restauração dos padrões; possibilidade de escolher ações visíveis na toolbar. Corretor ortográfico convencional pt-BR opcional, sem IA generativa.


## F-QUO — Citação e greentext (interação nativa)

Extensão de leitura em R-042D.4.1. Uma âncora HTTP(S) externa legítima abre no navegador padrão somente por gesto explícito. Manter rótulo, destino consultável e seleção. Citações internas continuam na aplicação. Não inferir links de sequências numéricas.

Clicar no número do post deve inserir a citação no compositor, sem botão extra. Se houver seleção de texto pertencente ao post clicado, acrescentar o trecho como greentext, com um `>` por linha.

No HTML recebido, preservar texto sem âncora, inclusive `>>123` verde. A árvore, os backlinks, as prévias e os avisos usam o destino do link oficial. A apresentação parcial ou a ocultação de um post não desfazem a relação. A prévia de escrita pode interpretar as marcações digitadas.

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


## F-ID — ID do anão e número do post — funções distintas

**ID do autor (`poster_id`):** reproduzir a cápsula oficial com a cor de fundo dos pares hexadecimais e o contraste nativo. Clicar alterna o destaque dos posts daquele ID no fio sem alterar a cor da cápsula. Vários IDs podem ficar destacados e respostas novas herdam o destaque. Durante hover, exibir a contagem em parênteses logo depois da cápsula, incluindo OP e respostas do mesmo fio. Exibir a cápsula nas páginas tradicionais, na leitura do fio e nas prévias de citação.

**Número do post (`post_no`):** quando terminar em dois ou mais algarismos iguais consecutivos (ex.: `7342988`, `7432277777`, `8777777777`), reproduzir o efeito RGB animado no número do post, não no ID do anão. Qualquer dígito e qualquer comprimento de repetição. Conferir visual, escopo exato e animação no vanilla; investigação anterior indicou ciclo de cerca de dois segundos, ainda sujeito à confirmação no código. Preservar a interação de quotar, aplicar a posts novos e já carregados, e oferecer opção de desativar o efeito/respeitar preferência de movimento reduzido.


## F-TREE — Lista em árvore

Alternar entre ordem cronológica e árvore de respostas por **um único checkbox visível “Modo árvore”** na barra do fio, conforme SVG aprovado. Remover controles duplicados e ícones ambíguos para essa mesma ação. Usar citações reais e a implementação nativa como referência. Agrupar respostas, preservar números, citações, backlinks e ações de mídia, recolher/expandir cadeias com contador, permitir isolar uma discussão e retornar ao fio completo. Exibir “Recolher ramos · Expandir” discretamente à direita da linha de estatísticas, conforme referência visual, somente no modo árvore. Não são controles adicionais de alternância do modo.

Tratar referências múltiplas, alvos ausentes ou excluídos e possíveis ciclos. Evitar duplicação indevida de posts; definir comportamento coerente com o vanilla e preservar referências secundárias. Limitar recuo horizontal, especialmente em janelas estreitas. Inserir posts novos incrementalmente, preservar posição de leitura, não lidos, marcação de posts próprios e preferência de modo.

Contrato observado no relatório 04.2 e teste de fixture: maior referência anterior válida como pai, demais citações e backlinks preservados; não redefinir sem evidência de incompatibilidade.


## F-MEDIA — Mídias reais e miniaturas (prioridade crítica)

Em R-042D.4.1, a caixa da miniatura na leitura acompanha o botão até 255 px. No fluxo lateral, deixar de 12 a 16 px até o comentário. Com largura insuficiente, posicionar o texto abaixo. Preservar legenda, menu e download.

Problemas observados anteriormente (ver S-TRANS e S-SES em STATUS): miniaturas ausentes em posts e catálogos; originais não expandem; mensagem “Original indisponível”. Investigar causa real, não apenas trocar a mensagem.

- Conferir JSON/HTML e anexos principais/`extra_files`, URLs oficiais, sufixos de arquivos múltiplos, extensões, codificação, formatos, spoilers, embeds, arquivos removidos e consistência de cache.
- Examinar status HTTP, tipo de conteúdo, redirecionamento a verificação e integração com protocolo de mídia Electron. Utilizar a mesma sessão legítima e permitir que o usuário conclua verificações oficiais quando exigidas. Não contornar restrições.
- Comparar uma amostra pequena de mídias do vanilla acessíveis normalmente com o resultado do cliente. Não tratar toda miniatura ausente como bug: fios só de texto, arquivos realmente apagados e embeds têm estados próprios.
- Diferenciar carregando, verificação necessária, indisponibilidade temporária, arquivo ausente confirmado, formato incompatível e sucesso. Preservar a miniatura válida se o original falhar. Repetir somente requisições apropriadas e limitadas.
- Clicar na miniatura expande inline; clicar na imagem expandida recolhe. Permitir várias imagens expandidas simultaneamente, sem perder posição de leitura, respeitando proporção e largura disponível. Carregar originais sob demanda; não exigir botão de expansão separado quando há miniatura.
- Corrigir miniaturas do catálogo, preservar ordenação, filtros, tamanhos e navegação. Ajustar espaços vazios sem alterar a ordem do usuário.

Complementos de R-042D. A chave de animação de GIFs preserva a reprodução manual. Um clique na miniatura do vídeo nativo deve expandir e iniciar a reprodução, inclusive MP4 e WebM. Manter volume, silêncio, pausa, busca temporal, tela cheia e controles nativos. Recolher interrompe vídeo e áudio. Se o início for recusado, permitir reprodução manual. Leitura, rolagem, hover, atualização ou retorno de acesso não disparam reprodução. O player já aberto conserva posição e estado durante atualizações do fio. Respeitar mídia ocultada e manter F-EMB separado. Suportar seeking e Range em vídeos quando servidor oferece, não manter vários players ativos sem necessidade. Consultar F-SES antes de modificar transporte.


## F-ATT — Informações e ações dos anexos

Mostrar, quando disponíveis, nome original completo, nome armazenado no servidor, tamanho, dimensões originais, extensão/formato, duração de áudio/vídeo, hash disponível e spoiler. Não inventar metadados. Nome, tamanho e dimensões ficam diretamente acessíveis; dados secundários podem ficar em detalhes contextuais.

Em D.1, mostrar Arquivo, esconder, nome no servidor e metadados com nome original quando distinto. Usar a largura do post para um anexo, manter acesso ao nome completo e separar o clique de download no nome da expansão na miniatura. As reticências mantêm Salvar como e as demais ações.

Ações por anexo: copiar nome e URL, abrir original, salvar com nome original, salvar na `/b/ folder` quando configurada (ações comuns de download seguem F-DOWN), reutilizar no compositor, ocultar/restaurar individualmente, ocultar todos os anexos do post, pesquisa reversa nativa quando disponível. Não transmitir mídia a terceiros automaticamente. Anexos múltiplos devem permanecer organizados e individualmente identificáveis.

Em R-042H.1 as reticências do anexo ficam após o nome de saída. Duplo clique renomeia e a dica exibe o nome completo. Dados abaixo do nome, seleção e renomeação em lote, arraste entre arquivos para formulários compatíveis e editor em aba própria.

Anexos de saída: múltiplos até o limite da board, seletor nativo, arrastar/soltar, colar imagem, importar URL, reutilizar, reordenar, excluir individualmente, validar formatos/tamanhos; áudio/documentos quando permitidos. Mostrar formatos suportados e limites reais do formulário.


## F-INSP — Inspecionar os próprios anexos

Clique na miniatura do anexo do rascunho para expandir e recolher, com possibilidade de inspeção em tamanho maior, GIF, vídeo e áudio conforme suporte. Escape fecha a visualização quando apropriado. Mostrar metadados, preservar ordem, nomes e estado do editor.

A prévia deve mostrar **a cópia efetivamente destinada à publicação**, incluindo alterações/conversões futuras, não simplesmente o arquivo original. Não modificar o arquivo de origem. Manter o nome original por padrão; renomeação automática/manual é independente e deve admitir override por anexo.


## F-LIB — Pasta de mídia (`/b/ folder`)

Atualização R-042E.1 em [04.2-auditoria-folder](../04.2-auditoria-folder.md). No gerenciador, a seleção do painel ativo governa os comandos. Arquivos externos só entram por cópia. Um resultado incerto pede conferência antes de repetir. O diário só reconcilia referências na raiz identificada. A recuperação não repete mutações de disco.

**Decisão mais recente: seletor nativo por padrão; `/b/ folder` opcional.** Não transformar a seção em um explorador universal. Em Configurações → Anexos e mídias, permitir escolher “Explorador nativo do sistema” ou “/b/ folder integrada”; no segundo caso, selecionar um diretório existente. Separar pasta configurada da preferência de abertura, de modo que o usuário possa manter a pasta e preferir o seletor nativo. O botão Anexar usa o modo escolhido. Em R-042H.1, a ação adjacente oferece a outra origem. O seletor compacto lembra a subpasta, filtra por nome e permite seleção múltipla, edição e abertura do gerenciador. Sem pasta, o seletor oferece configurar uma raiz. O atalho da navbar permanece oculto até a configuração, e anexar/salvar por diálogos nativos continua disponível. Não criar automaticamente `/b/ folder`, nem cadastrar Downloads, Imagens, Vídeos, Documentos, Área de trabalho ou pasta pessoal. Não mover arquivos para uma biblioteca obrigatória. Não indexar todos os diretórios do usuário.

**Galeria da pasta configurada:** botões discretos `−` e `+` para miniaturas, pesquisa, ordenação e filtros convencionais de explorador (tipo/formato, nome, tamanho, datas; resolução quando disponível). Preservar o tamanho escolhido, ordem, filtros/modo de visualização e pasta aberta. Navegação por subpastas e seleção múltipla; prévia com Espaço é complemento de usabilidade proposto e compatível com o escopo, não condição para anexar. Evitar grades de controles permanentes. As funcionalidades anteriormente aprovadas de tags, uso recente/frequência e similaridade continuam limitadas à pasta configurada. Coleções virtuais, múltiplas raízes indexadas e clonagem de um gerenciador de arquivos não entram automaticamente.

**R-042E na 04.2.** O usuário autorizou um gerenciador clássico dentro da única raiz escolhida. Incluir árvore, dois painéis quando couberem, modos de miniaturas e detalhes, seleção múltipla, busca recursiva sob demanda, operações em lote com conflitos, cancelamento e histórico reversível. Delete depende da lixeira do sistema. Importar por cópia a partir do seletor ou gesto nativo e anexar uma cópia ao rascunho identificado. Preservar a organização e os originais em caso de dúvida. A [matriz da entrega](../04.2-folder.md) delimita as comprovações e os complementos que permanecem na 07.

Permitir clicar nas miniaturas locais para visualizar imagem inteira, GIF ou vídeo, com zoom, ajuste à janela, navegação por setas, Escape, nome completo e metadados. Inspeção não deve anexar involuntariamente o arquivo: ação explícita de anexar ou selecionar em lote. Preservar diretório, seleção e scroll ao fechar o visualizador. Reutilizar componentes de mídia quando possível.

Preservar as funções já existentes de navegação em subdiretórios, busca, tags, frequência de uso, salvar mídias do chan e detectar duplicatas. Não seguir symlinks indevidamente, sobrescrever arquivos ou alterar originais sem ação explícita.

A biblioteca é totalmente opcional; explicar no primeiro uso/configurações que arquivos ficam no diretório original e a gestão não os envia a servidores. Ações de publicação/compartilhamento continuam explícitas. Desativar sem perder dados ou apagar originais. Lazy loading em diretórios grandes; ordenação por nome/tamanho/modificação/uso, tags separadas, abrir pasta no gerenciador do SO. Complementos em F-LIB2.


## F-EMB — Embeds nativos — novo requisito

Em R-042D.4.1, carregar automaticamente a capa de vídeo YouTube reconhecido perto da área visível nas superfícies de leitura, catálogos e contextos com miniatura. Respeitar ocultação, spoiler e desativação salva. Na ausência da chave, habilitar. A capa não carrega o player. Ver [evidências e privacidade](../04.2-capas-d41.md).

No compositor, usar o seletor simples **Arquivo / Embutir**. No modo Embutir, apresentar somente um campo para colar o link. Sem ícones de YouTube/Vocaroo, seletor de provedor ou painel adicional. Reconhecer automaticamente os formatos aceitos pelo site, incluindo YouTube e Vocaroo, e consultar outros provedores apenas se confirmados.

**Exclusão mútua:** no modo Arquivo, enviar somente anexos; no modo Embutir, enviar um único link pelo campo nativo, sem anexos. Alternar modos deve preservar temporariamente os arquivos e o link no rascunho, mas o envio inclui somente o modo ativo. Respeitar restrições e limites específicos das boards.

Renderizar embeds existentes, permitir reprodução inline, expansão/recolhimento, volume e pausa quando suportados. Sem autoplay. Prévia simples se viável, sem introduzir complexidade. Fallback com link quando a incorporação falhar. Isolar players externos; não executar HTML/arbitrary scripts no contexto privilegiado. Preservar referências de embeds em arquivos offline, sem prometer funcionamento offline dos serviços externos.


## F-STATS — Ocultação, preferências e estatísticas do fio

- Ocultar boards reversivelmente na barra lateral e demais listagens relevantes. Gerenciar na seção de Ocultos, restaurar individualmente/em lote e permitir desfazer. Não apagar rascunhos, favoritos, históricos ou arquivos. Não alterar silenciosamente acompanhamento.
- Preservar Shift+clique para ocultar fios, restauração, filtro de fios trancados, expansão inline de comentários truncados, ordenação, tamanhos, grade/lista, busca e preferências persistentes. Busca por assunto e comentário como no vanilla. Verificar o que já existe.
- Incluir modo global de ocultar imagens, equivalente nativo, sem confundir com spoilers ou ocultação individual. Preferência em Configurações e/ou ação contextual discreta.
- Estatísticas do fio: **reproduzir a linha do SVG aprovado**, por exemplo `84 respostas · 21 mídias · 16 IDs`, pequena, neutra, abaixo do cabeçalho, sem cartões, cores de destaque ou rótulo “IDs únicos” ampliado. Contar IDs distintos realmente fornecidos no fio; omitir em boards sem IDs. Definir de forma consistente a contagem de mídias (anexos ou posts com mídia, conforme semântica nativa validada). Atualizar com o conteúdo. Não chamar IDs de pessoas. Página do fio e estados fixado/trancado continuam como informações nativas úteis, mas não acrescentar à linha aprovada sem decisão visual; manter em detalhe contextual se necessário. Ações de árvore ficam à direita apenas quando ativas.


## F-UPD — Atualização automática de catálogos e fios

Controle visível e compacto na barra correspondente, com ativação/desativação em um clique, atualização manual preservada e contador regressivo discreto. Intervalos independentes e persistentes para catálogos e fios; estabelecer mínimos conservadores conforme servidor, sem polling agressivo.

Catálogos: atualizar entradas, contagens de respostas/anexos, ordem de bump conforme modo de ordenação, destacar novos fios. Fios: inserir posts incrementalmente, atualizar contadores e árvore sem refresh completo. Em abas de fundo, indicar novidades e respeitar política conservadora de atualização. Preservar scroll, rascunhos, mídias expandidas, filtros, abas e leitura.

Em D.1, fixar a retomada no ID da primeira resposta pendente antes de atualizar a visibilidade. Sinalizar com uma linha acessível de 1 px na cor do contador, no espaço acima da resposta. O contador e o salto continuam avançando. Na primeira visita, só criar a referência após colocar o fio em dia e receber novidade. Retirar ao zerar ou marcar o fio como lido. Recalcular ao reabrir. Não mover a linha para um vizinho quando o destino desaparece nem expor posts ocultos ou ramos recolhidos. Evitar divisórias em árvores que misturem as duas partes da cronologia.

Centralizar as requisições de atualização para evitar concorrência duplicada com Watchlist/notificações/arquivamento. Respeitar `Retry-After`, backoff e falhas transitórias; não deduzir exclusão de uma requisição incompleta ou malsucedida.


## F-TOAST — Toasts temporários e correção da mensagem de ocultação

**Bug observado no baseline:** “Fio ocultado. Desfazer ocultação” não pode ser fechado e ocupa espaço na parte superior do catálogo.

Substituir por toast discreto no canto inferior direito, sem deslocar conteúdo, com “Desfazer” e X para fechar. Desaparecer automaticamente em aproximadamente cinco segundos, pausar o contador durante hover/foco, permitir restauração posterior pela página Ocultos. Aplicar o padrão a confirmações temporárias semelhantes, sem transformar erros persistentes ou verificação necessária em avisos que desaparecem antes de serem resolvidos.

**Não registrar ocultações na central de Notificações.** Publicação, exclusão e outras confirmações comuns também ficam apenas como feedback contextual/toast.


## F-NOT — Central de Notificações

R-042D.1 substitui o atalho da rail e os sinos locais por um único sino global na barra de abas. Mostrar contagem de não lidas e painel ancorado de eventos recentes com Todas, Não lidas, Marcar todas como lidas e Ver todas. Abrir preserva pendências. Clicar em evento abre o post exato. Tab permite navegar e Esc fecha com retorno de foco. Fechar também por clique fora. A central completa mantém filtros, detalhes, contexto e ações.

Uma única opção marcada ou desmarcada no rodapé do painel controla os avisos sobre a board ou o fio da aba principal ativa, independentemente do catálogo lateral. Ocultar nas telas sem destino válido.

Tipos:

1. **Quotes aos posts próprios — automático, comportamento fixo.** Não depende de favoritar, ativar sino ou acompanhar manualmente. Identificar posts próprios confirmados pelo histórico do cliente; acompanhar seus fios em segundo plano mesmo após fechar a aba. Citações reconhecíveis em outros fios também podem ser detectadas se esses fios forem efetivamente recebidos pelo cliente, sem prometer busca global.
2. **Novos posts em fio acompanhado — opcional por fio.** Usar o rodapé do sino global na 04.2. A integração com a Watchlist fica para a fase 08. Desligá-lo silencia notificações de atividade geral, mas não os quotes aos próprios posts.
3. **Novos fios em board acompanhada — opcional por board**, integrado ao acompanhamento das boards.

Notificação de quote detalhada: board, fio (título ou trecho do OP), horário, número e trecho do post próprio, número e trecho do post que o quotou, miniaturas quando disponíveis (respeitando spoilers e filtros), ação para abrir exatamente a resposta. Se a origem não estiver mais disponível, oferecer cópia capturada quando houver e indicar a indisponibilidade.

Atividade de fio/board: resumo agrupado de novos posts/fios, trechos úteis, contagem e acesso ao primeiro conteúdo não lido. Agrupar eventos para evitar spam; um mesmo post que gera atividade e quote não deve inundar o histórico. Diferenciar lidas/não lidas, filtros Todos/Quotes/Acompanhados, marcar uma/todas como lidas, limpar notificações e persistir o histórico. Notificação nativa Linux opcional; não necessária para a central interna.

Não contabilizar ocultação, publicação bem-sucedida, exclusão bem-sucedida ou ações banais na central. Erros e exigências de verificação permanecem feedback operacional, não conteúdo de interação. O acompanhamento funciona enquanto o aplicativo estiver em execução; não há garantia de capturar conteúdo criado e removido durante desligamento ou entre consultas.

Na 04.2, entregar a estrutura básica, quotes e controles mínimos de acompanhamento necessários. A Watchlist completa e expansão de boards entram na Fase 08. Usar um só serviço de acompanhamento, com dados e eventos compartilhados, evitando sistemas concorrentes.


## F-XMAS — Filtros natalinos — uma única chave

**Configurações → Leitura → Remover filtros natalinos.** Desativada por padrão. Quando ligada, reverter automaticamente, na apresentação dos posts e catálogos, as substituições natalinas que o servidor já efetuou no backend. Quando desligada, voltar imediatamente ao texto recebido.

Não criar conversor manual, interface de dois textos, botão no post, barra adicional, seletor no compositor nem modo para burlar filtros de publicação. Não modificar texto enviado ao servidor, payloads, HTML estrutural, IDs, URLs, nomes de anexos ou dados de arquivamento. Converter apenas trechos textuais apropriados da representação visual, preservando formatação e links. Persistir a chave, aplicar a novos posts e a conteúdo já carregado.

A reversão é aproximada: o servidor envia o resultado da substituição, não o texto anterior. Termos ambíguos e ocorrências legítimas de palavras natalinas podem gerar falsos positivos. Usar dicionário histórico ao final deste documento, privilegiar expressões completas e correspondências Unicode por palavra, sem cascata de substituições. Não presumir que os filtros de 2026 são idênticos aos de anos anteriores. O dicionário pode ser atualizado internamente quando houver evidência, sem adicionar editor de dicionário à interface nesta fase.


## F-UI — Redesenho visual aprovado — referência normativa para 04.2

**Leitura antecipada para 04.2 (D-READ-042D).** Aproximar densidade e familiaridade do vanilla preservando o tema escuro, a estrutura e os controles do SapoDesk. Corpo regular próximo de 14/18 px em Arial ou equivalente, posts ajustados ao conteúdo e limitados para leitura, OP reconhecível, bordas discretas. Distinguir Anônimo, nome, tripcode, data e hora completas com tempo relativo secundário, cápsula de ID nativa, número clicável, quotes, cores de linha e backlinks no cabeçalho com expansão compacta.

Em fios, respeitar o tamanho natural da miniatura, com cerca de 255 px no maior eixo. Ajustar a área clicável ao conteúdo. Posicionar nome e detalhes acima, manter ações no menu e o comentário à direita de uma miniatura quando couber, continuando abaixo. Refluir com o tamanho do painel, árvore, vários anexos e expansão. Preservar escalas compactas das demais visualizações. A personalização de temas continua na fase 09.

O arquivo `docs/referencias-visuais/referencia-original.svg` (também conhecido como `sapodesk-interface-referencia.svg`) contém o mockup aprovado pelo usuário. É referência visual, não captura do aplicativo existente nem código da interface. Reproduzir proporções, densidade, paleta, hierarquia, alinhamento e estilo com fidelidade, adaptando responsivamente às dimensões da janela. **O footer do fio não é fixo.** A decisão posterior da navbar em F-NAV também prevalece sobre o mockup. Não deixar o Codex reinventar a interface, adicionar indicadores permanentes ou trocar a identidade visual por um dashboard. Conteúdo de exemplo do SVG não deve ser hardcoded.

- Três áreas: rail vertical compacta de aproximadamente 64 px; catálogo lateral de aproximadamente 246 px na referência de 1000 px; leitor principal ocupando o restante. Rail e catálogo recolhíveis independentemente; catálogo redimensionável, com preferências e scroll persistidos. Chance é referência de organização, não de cópia integral.
- Rail: boards fixadas no topo (seleção inicial conforme D-NAV), código curto `/b/`, imagens/ícones opcionais e indicadores discretos; board ativa evidente, arrastar para ordenar, menu fixar/desafixar/ocultar, grade permanente Explorar boards para acesso a qualquer board não ocultada; seletor do catálogo alternativo. Rolagem independente da lista de boards. Ferramentas com ícones e legendas curtas no rodapé da rail (favoritos, acompanhamento, arquivo, mídias quando configuradas, histórico e configurações conforme necessidade), sem duplicar a barra de ações do leitor. O footer não fixo referido pelo usuário é o **do fio**, não a rail.
- Em D.1, empilhar a lista com alturas naturais e intervalo constante. Restringir o cálculo de linhas à grade. Na grade principal, mostrar o controle de tamanho junto aos modos quando couber e mantê-lo no menu em painéis estreitos. Preservar ordenação legível, número único por cartão e ações distintas para contador e atualização manual.
- Catálogo lateral: seletor pesquisável de boards, busca, ordenação e atualização, cards ou lista compacta com miniatura e texto, fio ativo destacado, clique normal e botão do meio conforme convenção de abas, Shift+clique oculta. Selecionar outra board no catálogo não fecha nem substitui o fio atual. Compartilhar dados e requisições entre catálogo/abas.
- Barra superior: abas internas com título/identificação, seleção, não lidos, fechamento, fixação e reordenação. Um único botão global **Abrir no site**, no canto direito, com destino derivado da página ativa (catálogo, board, fio; arquivo usa URL original se conhecida). Indisponível nas telas sem equivalente remoto. Remover duplicações de “Abrir página oficial” nas barras de páginas; ações específicas de abrir um anexo ou link externo são diferentes e permanecem.
- Cabeçalho do fio: retorno compacto visível “‹ /board/” à visualização escolhida para a board de origem, separador, título/número; um checkbox rotulado Modo árvore, favorito, atualizar e ação primária Responder. Sem esconder retorno em menu de três pontos; remover o menu se vazio. Ícones convencionais com tooltips. Controles de acompanhamento/autoatualização já aprovados devem permanecer discretos e coerentes, sem duplicar ações.
- Linha de estatísticas e ações de ramos conforme F-STATS. Posts com superfície de fundo discreta, largura guiada pelo conteúdo, espaçamento uniforme, ID colorido quando disponível, conectores/recuos sutis na árvore, menus contextuais compactos. Usar âmbar com moderação para links, seleção e ação principal. Nenhuma reformulação arbitrária do design aprovado.
- Footer do fio no fluxo rolável, após o último post, sem reservar altura constante na janela. “Você está em dia” somente quando aplicável no fim. Contagem regressiva da atualização discreta junto à ação de atualizar no cabeçalho, não em barra inferior fixa.
- Dois controles de rolagem lado a lado, discretos, aproximadamente 28 × 28 px, no canto inferior direito da área de leitura/catálogo: ir ao topo e ir ao final. Fixos durante a rolagem, sem caixa grande, sem rótulo permanente, ícones intuitivos com tooltip, realce no hover e estado indisponível quando já no limite. Atuar sobre o painel pertinente; evitar cobrir compositor, toast ou mídia. `Ctrl+Home` / `Ctrl+End` foram sugeridos como atalhos, sem interferir nos campos de texto.
- Resposta rápida e toast seguem F-CMP e F-TOAST. Testar layout com rail/catálogo abertos e fechados, janelas lado a lado, monitores e escalas diferentes.

Paleta de referência: fundo #181b21, rail #12151a, catálogo #1e2229, superfícies #23272f, acento #e9bc77, secundário #929caa. SVG de 1000×610, rail 0–64, catálogo 64–310, barra de abas ~43 px e cabeçalho ~48 px; proporções de referência, não breakpoints fixos. Imagem/ícone de board personalizável conforme modelagem; manter controles mínimos.


O botão SapoDesk da rail usa o JPEG fornecido em 36 × 36 px, com corte proporcional e sem movimento. Recolher a barra também oculta o botão.

## F-PREV — Complementos de abas e prévias recursivas

- Detectar fio já aberto pela identidade do chan/board/fio e focar aba existente em vez de duplicar. Preservar abertura explícita de novas abas quando não houver duplicata. Ações de abas em menu contextual: fechar outras, à direita, lidas, não fixadas; preservar fixadas salvo comando explicitamente direcionado.
- Hover de citações: prévia do post completo com texto formatado, informações básicas e todos os anexos acessíveis, inclusive citações recursivas; posicionar dentro da viewport, permitir mover o ponteiro para a prévia, atraso curto e rolagem quando necessário. Respeitar spoilers, filtros e mídia indisponível. Não baixar originais automaticamente para cada hover.
- Manter acesso direto às funções de catálogo/leitura existentes: pin local, destaque de novos fios e contagem de não lidos, ordenação por atividade/respostas/mídia/criação, busca no fio, próximo não lido, separador antigo/novo, destaque de quotes aos próprios posts, retomada de scroll, filtros, histórico, abas restauráveis. Não reimplementar o que já funciona.


## F-ARC — Persistência de posts excluídos

**30/12/2026 · Implementado na 04.2.** A leitura aberta mantém em memória respostas ausentes, com a marca **Apagado** após confirmação integral, horário de detecção, citações e opção de salvar. A marca desaparece no retorno. A retenção após fechar continua restrita às cópias em Salvos.

### Escopo original e possibilidades futuras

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


## F-RET — Política de armazenamento e retenção

Configurações previstas: desativado, somente texto, texto e miniaturas, ou texto e mídias completas; retenção de 24h, 7, 30, 90 dias ou indefinida; exibir/ocultar posts excluídos. **Default proposto na discussão:** texto dos fios visitados por 30 dias, mídias já armazenadas no cache quando disponíveis, exibição de excluídos ligada. Confirmar implementação desse default na rodada de arquivamento. Arquivos explicitamente preservados têm retenção independente.

Evitar downloads massivos automáticos e monitoramento de toda a board só para recuperar exclusões. Originais completos somente conforme opção ou ação explícita. Cache no SSD com limite/limpeza, não RAM. Excluir os próprios posts intencionalmente também da cópia local por padrão foi a proposta anterior; oferecer preservação deliberada quando desejada, sem impedir controle de apagamento local. Disponibilizar exclusão/limpeza de arquivos e histórico, inclusive para conteúdo sensível; respeitar remoções legalmente exigidas.


## F-SAVE — Biblioteca de arquivos

Arquivar fio inteiro, post individual, somente texto ou texto e mídias. Atualizar seletivamente arquivos acompanhados. Visualizar offline, organizar pastas/tags, pesquisar no texto e nos metadados, manter versões anteriores, gerar captura de post, exportar HTML offline seguro e importar arquivos previamente exportados. Deduplicar mídias por hash quando apropriado, gerenciar tamanho, cache e retenção. Separar arquivamento permanente de cache temporário e de favoritos. **Post salvo deliberadamente permanece até exclusão pelo usuário**, independentemente da retenção automática e da existência do fio no servidor. Deve ser legível offline como post formatado, não depender de screenshot. Não executar scripts recebidos em HTML exportado/importado. Preservar referências de embeds mesmo quando externos não reproduzem offline.


## F-SEARCH — Pesquisa integrada de imagens e GIFs

**[R-042H.1](../04.2-ajustes-funcionais.md#r-042h1) · 29/12/2026.** Internet abre no compositor e na resposta rápida. A pesquisa ocorre por Enter ou Buscar. Bing oferece grade local quando possível. As páginas dos mecanismos permanecem acessíveis no navegador isolado. A janela de [R-042H](../04.2-ajustes-funcionais.md#r-042h) é a pesquisa avançada e continua disponível pelas ações da biblioteca. O aplicativo lembra o mecanismo. Consulta e rolagem são temporárias durante a edição em abas. O original é preferido e o uso de miniatura exige confirmação. Os parágrafos seguintes registram o escopo histórico mais amplo.

Pesquisa por texto, seleção de provedores, alternância Imagens/GIFs, histórico, prévia, importação por URL, busca reversa deliberada, seleção múltipla, tamanho de miniaturas, editor e reutilização de mídia de outros posts. Anexar ao rascunho de origem; salvar na /b/ folder quando configurada ou em destino escolhido. **Sem filtros avançados nem ordenação customizada**. Verificar compatibilidade no momento de anexar; oferecer ajuste no editor. Mostrar origem e falhas. Provedores do HTML são ilustrativos: verificar limites, autenticação, custos e uso autorizado. Validar URLs, restringir acesso local involuntário e downloads/tamanhos, nunca enviar arquivos a terceiros sem ação explícita. Carregar originais sob demanda.

Aba interna, possibilidade de destacar em janela, prévia lateral sob demanda, seleção de Imagens/GIFs e provedor, histórico, URL e tamanho de miniaturas. Não confundir com filtros convencionais da biblioteca local. Opções de Google/Bing/DDG/GIPHY/Tenor dos exemplos não são integrações aprovadas/contratadas; preferir alternativas de uso autorizado sem obrigatoriedade de pagamento.


## F-EDIT — Fluxo compartilhado dos editores

**[R-042I.1](../04.2-ajustes-funcionais.md#r-042i1) · 29/12/2026.** F-EDIT mantém as abas independentes aprovadas. Os três editores compartilham comparação, perfis, validação do arquivo e opções de destino. F-IMG acrescenta memes e montagem com camadas. F-VID captura em resolução nativa e converte a seleção diretamente em GIF. F-GIF recebe vídeos, animações ou fotos de tamanhos diferentes, com seleção múltipla, arraste, duplicação e tempos por quadro. A lista histórica abaixo inclui propostas de fases posteriores. O relatório registra o escopo entregue.

**[R-042I](../04.2-ajustes-funcionais.md#r-042i) · 29/12/2026.** F-EDIT, F-IMG, F-VID e F-GIF antecipados na 04.2. Cada edição ocupa uma aba independente da janela principal. A exportação continua em segundo plano e a prévia pausa ao sair da aba. O relatório descreve atalhos, compressão, destinos e limites testados. Os parágrafos seguintes mantêm a modelagem histórica mais ampla.

Aba interna padrão; destacar em janela independente mantendo estado e opção de preferência. Atalho global abre editor vazio. Tesoura no compositor: nenhum anexo abre editor vazio; um abre diretamente; vários abrem popover com miniaturas, nomes, dimensões e tamanho, mais Editar uma nova mídia. Aplicar ao anexo substitui só a cópia de trabalho, mantém ordem e retorna ao rascunho/fio correto preservando texto e demais anexos. Cancelar não altera originais. Se alvo removido, oferecer salvar ou selecionar destino explicitamente; não anexar a outro fio silenciosamente. Editor global salva como, com /b/ folder somente se configurada. Receita não destrutiva, prévia leve e renderização final ao aplicar/exportar. Ferramentas e visual em HTML 02–04; OCR removido do escopo.

Editor vazio: abrir/soltar/colar arquivo e /b/ folder se configurada; escolher imagem/vídeo/GIF por tipo, múltiplos quando colagem/GIF. Menu Editar mídia no contexto de anexo, galeria, busca ou pasta. Quando originado no compositor vazio, ação “Anexar ao rascunho”; quando já ligado a anexo, “Aplicar ao anexo”. Voltar ao fio correto, mesmo se usuário navegou durante a edição. Em outros contextos, salvar ou anexar ao destino escolhido explicitamente. Layout modelado: ferramentas à esquerda, preview central com zoom, propriedades contextuais à direita, nome/undo/redo/comparar/destacar no topo e informações de saída/ação principal embaixo. Carregar módulos sob demanda; sem edição real até confirmar exportação/aplicação; progresso e cancelamento.


## F-IMG — Imagens e GIFs

- Recorte, rotação, espelhamento, redimensionamento, pixelização, desfoque e colagem.
- Brilho, contraste, saturação, remoção de fundo opcional na fase 12, não implementar o modelo nesta fase, texto sobre imagem quando pertinente.
- Inspecionar/remover EXIF, extrair quadros de GIF, editar GIF animado.
- Comparar original e editado, undo/redo, presets e compressão para limites da board.

Conversão de formato explícita, presets, compressão e comparação; controles de cor conforme HTML 02. Remoção de fundo é a única ferramenta IA deste editor e fica para fase 12.


## F-VID — Vídeos e áudio

**30/12/2026 · 04.2.** Estimativa aproximada pelo orçamento de codificação, pela taxa da origem ou pela média proporcional no corte direto. A medida final vem do arquivo exportado. O corte sem recodificação depende de compatibilidade, quadros-chave e validação da duração.

Corte temporal, recorte espacial, resolução, rotação/espelhamento, FPS, velocidade, conversão de formatos, remoção/extração de áudio, extração de quadros, vídeo para GIF, metadados técnicos, prévia, compressão para o limite da board, presets, texto sobreposto e remoção de metadados. Processamento local e limitado; não reter vídeos completos em RAM quando streaming/arquivos temporários são adequados.

Modelagem HTML 03: linha única de filme, miniaturas, handles de início/fim e scrub; resolução com presets/personalizada e trava de proporção, controle de velocidade, volume e remoção de áudio, exportação MP4/WebM/MKV quando suportada, codecs adequados. Faixas numéricas, codecs e formatos específicos da demo são parâmetros exemplificativos, sujeitos à compatibilidade.


## F-NAME — Nomes, anexos e lote

Nome original como padrão. Renomear manualmente por anexo ou aplicar métodos automáticos configuráveis (numérico/alfanumérico aleatório com comprimento configurável, timestamp, sequencial, prefixos/sufixos, lote). Permitir override e preservação do nome original mesmo quando há regra automática. Exibir tamanho, formato, resolução e incompatibilidades; oferecer conversão e compressão, sem transformar silenciosamente os arquivos. Processar múltiplos anexos e preservar cópias de origem.

Regenerar aleatório, restaurar nome original com um clique, lembrar método preferido, mostrar nome de saída real e validar caracteres/caminhos e extensão pelo formato efetivo; misturar anexos renomeados e originais no mesmo rascunho. Não alterar nomes dos arquivos de origem.


## F-GAL — Galeria e visualizador

Galerias por fio/board, alternância com expansão inline (inline é o padrão no clique direto), hover zoom, zoom/pan, tela cheia, comparação de duas imagens, downloads seletivos/em lote, loop de vídeo, PiP quando suportado, volume persistente, teclado, player externo MPV/VLC opcional e retorno à mesma posição de leitura. Respeitar mídia ocultada, spoilers e filtro NSFW. Não depender de múltiplas instâncias de player ativas para cada aba.

Modelagem HTML 21: aba de galeria com filtro por tipo (imagens/GIFs/vídeos), grade/multisseleção, item central e faixa de miniaturas recolhível, informações sob demanda, comparação lado a lado, teclado e retorno preservado. Controles detalhados como sincronizar zoom, velocidade do player e teclas específicas são modelagem, não exigência adicional independente.


## F-LIB2 — Biblioteca local — complementos planejados

Aplicar somente à `/b/ folder` opcional configurada (ver F-LIB). Escolher diretório existente, subdiretórios, busca por nome, miniaturas ajustáveis, filtros e ordenação, anexar por ação explícita, salvar diretamente da leitura, criar pastas, renomear com confirmação, duplicatas, tags sem modificar originais, usados recentemente, frequência, comparação convencional de duplicatas e similaridade não semântica quando viável, sem modelos adicionais. **Aprovados adicionalmente:** salvar imagem da área de transferência na pasta configurada e salvar o quadro atual de um vídeo como imagem. Se não houver pasta configurada, oferecer seletor nativo de destino em ações de salvamento aplicáveis. Coleções virtuais sem duplicação foram sugeridas, não selecionadas; não criar explorador universal.


## F-GIF — Criador de GIFs e metadados

Criador de GIFs a partir de trecho de vídeo ou sequência de imagens, com adição/remoção/reordenação de quadros, duração, velocidade, FPS, resolução, loop, texto, compressão e prévia. Abrir pelo contexto de mídia, salvar ou anexar a cópia resultante. Inspeção de metadados sob demanda em anexos próprios, mídias recebidas e arquivos da pasta: EXIF/XMP/IPTC, dimensões, duração, codecs, bitrate e hash quando disponíveis. Remover seletivamente ou por completo da cópia própria, preservar originais. Remoção automática de metadados pessoais é proposta de configuração, não default aprovado.

Candidatos técnicos, não dependências obrigatórias: Sharp, Fabric.js, FFmpeg/FFprobe, ExifTool; remoção de fundo e classificador NSFW ficam na fase 12, com biblioteca/modelo local a selecionar e verificar licença/recursos. Não instalar todas as alternativas indiscriminadamente.

Modelagem HTML 04: faixa de quadros, reordenar/adicionar/remover, duração por quadro, loop, preview; duplicar quadro e exportar WebP animado/MP4/WebM quando suportados são detalhes da modelagem, confirmar viabilidade sem ampliar escopo. Metadados removidos pelo servidor não são recuperáveis.


## F-FILT — Filtros simples — decisão final

Somente duas listas fixas em Configurações → Filtros, sem engine genérica:
- Ocultar fios: palavra ou expressão no título OU texto do OP, global ou por board.
- Ocultar posts: palavra ou expressão no título OU texto do post, global ou por board. Escolher ocultar apenas o post ou todos os posts anteriores e futuros daquele ID exclusivamente naquele fio. Na ausência de ID, ocultar somente o post correspondente.
- Ocultação manual de ID contextual restrita à identidade chan/board/fio/ID; nunca correlacionar autores de fios distintos. Ocultação manual de fios, posts, boards e anexos e gerenciador de ocultados permanecem.

Sem regex, exceções, filtros por nome/tripcode/hash/nome de arquivo, imagens repetidas, regras temporárias, propagação a respostas ou testador. Não preencher regras padrão de spam/propaganda. Remoção de filtros de duplicatas do chan não elimina deduplicação técnica de cache, arquivo ou biblioteca. Filtro de pornografia independente; implementação do modelo adiada para fase 12.


## F-NSFW — Filtro automático de pornografia (aprovado)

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


## F-WATCH — Watchlist — acompanhamento, não apenas favoritos

**Favoritar fio/post = guardar referência; acompanhar = monitorar atividade; notificar = receber eventos.** Favorito/fixação de board segue D-NAV. Três estados relacionados, mas independentes. O usuário pode acompanhar sem sino. Ativar o sino pode cadastrar o fio na Watchlist; desativá-lo não remove necessariamente o acompanhamento. Quotes aos posts próprios permanecem automáticos e não dependem do sino.

Proposta de página “Acompanhando”: título, board, miniatura do OP, número de novos posts e mídias, total, última atividade, sino e menu contextual. Abas/filtros discretos Todos, Com novidades, Boards. Abrir no primeiro não lido e consultar novidades sem abrir o fio completo. Mostrar situação ativa, trancada, indisponível/excluída ou arquivada quando confirmada. Não usar um cartão de métricas para cada dado.

Acompanhamento explícito de fios e boards (novos posts ou novos fios). Compartilhar atualizações com a central de Notificações e arquivos. Contagens desde a última leitura real, não desde a última consulta; marcar como lido deve ser ação clara. Persistir estado e preferências. Acompanhamento em segundo plano enquanto aplicativo roda, mesmo com aba fechada, usando polling conservador e sem duplicar requisições. Não confundir encerramento da aba com deixar de acompanhar.

Detalhes propostos para evolução da Watchlist, a confirmar no prompt da fase: fixar fios, agrupar por board/coleções, ordenar por atividade/novidades/última visita, marcar todos como lidos, prévia de últimas respostas, pausar, acompanhar palavras-chave em boards selecionadas, histórico de atividade, arquivamento opcional, limpeza configurável de encerrados e seção recolhível “Fios em que participei”. Esta última aproveita o acompanhamento automático de quotes já obrigatório. Não implementar toda sugestão sem verificar o escopo e manter a interface simples.

**Renomeação local de fio (aprovada):** permitir definir título local, compartilhado entre abas, favoritos e Watchlist, sem modificar o título no servidor. Usar identidade estável do chan/board/fio. Permitir restaurar o título original.


## F-OVR — Overboard e navegação avançada

Overboard de boards selecionadas, respeitando boards ocultas, filtros, ordenação e leitura. Complementar funções já planejadas: favoritos de boards e posts, abas internas fixadas, arrastáveis, restauração/reabertura de fechadas, split view de dois fios, histórico de visita e paleta de comandos Ctrl+K. Manter separação entre a barra de abas e páginas de gestão; verificar itens já implementados. A árvore e isolamento de cadeias foram antecipados para 04.2. Notificações avançadas devem reutilizar a central existente.


## F-THEME — Temas originais e busca nas configurações (aprovados)

**[R-042J](../04.2-ajustes-funcionais.md#r-042j) · 29/12/2026.** A engrenagem global oferece tema com prévia, fonte de 12 a 22 px, animação de GIFs, ocultação de imagens e spoilers, capas do YouTube, atualização independente de fios e catálogos e modo compacto. Aparência compartilha os controles visuais e escolhe a abrangência. Os 32 temas alternativos somam-se ao SapoDesk Dark. Os fundos, as texturas e o mascote estão incluídos no build. A permissão de redistribuição continua pendente de confirmação. A lista histórica abaixo registra a investigação anterior.

Incorporar os estilos clássicos do 1500chan em Aparência, adaptando sua identidade ao DOM React sem executar scripts do vanilla. Preservar o tema padrão escuro do SVG aprovado. O mapa de estilos investigado em `references/1500chan-main.js` contém Yotsuba B (base), mais 31 entradas CSS; o HTML também mostrou estilo sazonal. Arquivos a conferir: `yot.css`, `yotsuba.css`, `caffe3.css`, `cloaca.css`, `dogola.css`, `xchan.css`, `favela.css`, `jungle.css`, `27chan.css`, `magali.css`, `vhs.css`, `vhs_sem_glitch.css`, `realchan_escuro.css`, `patriota.css`, `futaba.css`, `tchan2.css`, `77chan.css`, `55chan.css`, `dragonite.css`, `tropicalchan.css`, `steam_neon.css`, `nigrachan.css`, `confraria.css`, `terminal2.css`, `dark.css`, `dark_roach.css`, `ferus.css`, `gentoochan.css`, `greendark.css`, `photon.css`, `ricechan.css`, `miku.css`, `cafe_natalino.css`. Houve sugestão de baixar para `references/stylesheets/`, sem confirmação de execução. Verificar arquivos disponíveis, licenças e recursos externos antes de uso público. CSS personalizado permanece opção de usuário.

Adicionar busca nas Configurações que encontre preferências por nome/termos relevantes e permita chegar diretamente à seção correspondente, sem criar uma segunda interface de configurações.

Temas claro/escuro, editor de tema, CSS personalizado com escopo local seguro, fontes, tamanho, espaçamento de posts, tamanho de miniaturas, posição de imagens, formato de data/hora, painéis redimensionáveis, importação/exportação de temas e menus contextuais personalizáveis. Atalhos configuráveis e regras de formatação já existentes devem continuar compatíveis. Não criar atalhos dedicados para verdetexto/vermelhotexto.

Organizar Configurações conforme F-SET, sem multiplicar submenus. Preferências independentes por board podem ser avaliadas como evolução da preferência global nativa. Perfis de configuração foram sugeridos, não constituem requisito adicional aprovado automaticamente.


## F-SET — Configurações, personalização e primeiro uso

Uma aba de configurações pesquisável, categorias Geral, Aparência, Navegação, Leitura, Publicação, Anexos e mídias, Notificações, Arquivamento, Filtros, Atalhos, Controle de uso, Dados e backup, Avançado. Preferências simples autoaplicadas, persistentes, controles condicionais. Editor de temas exclusivamente dentro de Aparência (sem ícone próprio): preview ao vivo, cores/fundo/texto/acento/links/quotes/greentext/borda, tipografia/raio/espaçamento, CSS personalizado seguro, restaurar/importar/exportar/salvar/aplicar; nomes/controles específicos dos protótipos são referência. Atalhos configuráveis com detecção de conflitos e restauração; personalizar menus contextuais e regras/atalhos de formatação. Não criar atalhos próprios para `>`/`<`.

Primeiro uso opcional: uma tela com Pular/Iniciar, tema, boards já visíveis por padrão (personalização opcional), seletor nativo default ou /b/ folder opt-in, filtro pornografia off, quotes próprios automáticos, filtro natalino off. Sem tutorial compulsório, balões ou aba de ajuda. Reusar preferências reais; não criar instalação paralela de estado. Ver F-SES para verificação legítima, que não se confunde com onboarding.

Organização: Watchlist, Favoritos e Histórico reutilizam painel de catálogo e leitor; favoritos são referências (board segue D-NAV), arquivo é cópia. Organizar/filtrar/buscar e agrupar nas interfaces modeladas, sem promover propostas adicionais a requisitos. Histórico de visitas por data e destino, separado de Meus posts, limpar individual/tudo e não registrar em modo privado. Tela de ocultados com fios, boards, posts e anexos, restaurar individual/lote; ocultação manual separada das regras de F-FILT, manter restauração/undo. Copypastas/agendamentos/downloads/backups/atalhos são interfaces contextuais, não entradas permanentes redundantes na rail. Referências HTML 07–11 e 13–20.


## F-SCHED — Agendamento

Agendar criação de fio ou resposta por data/hora/temporizador, com conteúdo previamente escrito e autorizado pelo usuário. Mostrar estado pendente, cancelar/editar, resultado e falhas. O aplicativo deve estar em execução para disparar localmente; informar isso. Se verificação oficial ou outra ação for necessária, solicitar ao usuário no momento adequado. Não contornar CAPTCHA, rate limits ou regras de publicação, não realizar retries automáticos incertos, não gerar ou postar conteúdo autonomamente em nome do usuário. Usar a estrutura de notificações/status existente sem adicionar uma central redundante.


## F-DOWN — Downloads

Na 04.2, clicar em qualquer nome do anexo baixa o original uma vez, sem diálogo. Usar Downloads do sistema até escolher outra pasta. Preferir o nome original seguro, usar o nome do servidor na falta dele, numerar colisões e informar falhas. Salvar como no menu permite escolher destino e cancelar. O gerenciador e os lotes completos permanecem posteriores.

Configurações → Anexos e mídias: escolher pasta padrão ou perguntar onde salvar via explorador nativo. Lote solicita pasta uma vez; independente da /b/ folder. Destino padrão válido salva diretamente; se inválido, informar e pedir outro. Não abrir diálogo extra por mídia quando já há destino. Gerenciador com estado, progresso, falha, abrir pasta após concluir; ações de pausa/retry/limpar concluídos conforme modelagem e suporte real (não apagar arquivos baixados ao limpar lista). Operações explícitas, validar nome/destino, nunca sobrescrever acidentalmente.

## F-SYS — Backup, dados, modo privado e controle de uso

Backup completo/exportação e restauração de preferências/dados locais, validar formato, preservar integridade e impedir perda; segredos exigem política própria de proteção/exclusão. Backup automático rotativo aprovado; diário, sete cópias e excluir mídia pesada por padrão são propostas, não números obrigatórios. Limpeza seletiva de dados/cache, preservar itens permanentes e arquivos originais da pasta local. Modo privado sem novo histórico persistente nem captura automática durável, não anonimato no site. Não criar conta obrigatória ou telemetria própria. Gerenciar sessão/cookies/cache separadamente, com ações explícitas de limpeza; não apagar rascunhos ou histórico em uma limpeza de cookies por acidente. Relatórios de erro compartilhados somente por iniciativa do usuário.

Estatísticas de uso ativo por dia e board, horários/picos de uso, limite diário, janelas permitidas e modo somente leitura. Não contar polling, janela inativa/fundo como uso ativo. Transparência de métrica e controles discretos. Bandeja e suspensão de abas permanecem propostas de comportamento de produto; liberar recursos de abas inativas é estratégia técnica, sem introduzir controle novo automaticamente.


## F-27 — Futuro: adaptador 27chan (fora da entrega atual)

Depois de estabilizar o 1500chan, avaliar adaptador próprio do 27chan, reutilizando interface, leitura, anexos, arquivamento e demais módulos comuns. A captura do usuário mostra `jschan 1.7.4 + jsbazukachan 2.0.3` no rodapé do 27chan, ao contrário das referências Vichan usadas no 1500chan; compatibilidade de API/HTML, anexos, formatação, sessão e endpoints de publicação precisa ser investigada. Isolar cookies, cache, IDs, rascunhos, favoritos e histórico por chan; não presumir equivalência.

O usuário abandonou a ideia de impor deliberadamente uma etapa manual extra apenas ao 27chan e manifestou preferência por acesso automático para ambos. Objetivo de UX: detectar dinamicamente quando não há máscara ou há sessão válida e abrir diretamente; reutilizar sessões legítimas; quando o servidor exigir desafio/verificação ou confirmação de maioridade, apresentar fluxo oficial e aguardar ação do usuário, sem contornar o controle, simular confirmação ou impor desafio quando o servidor não o exige. Não codificar respostas de desafios. A preferência de acesso sem atrito não é confirmação de viabilidade/permite dispensar verificações obrigatórias.

Capturas mostram máscara em falsa página 404 no 1500chan e formulário de entrada, desafio matemático e confirmação de 18+ no 27chan. Usuário relatou bloqueio de copiar/colar na máscara do 27chan e imagens que não carregavam após a entrada. Segunda máscara de mídias é hipótese, não fato confirmado; diagnosticar redirecionamentos, sessão e disponibilidade apenas em fluxo legítimo. Sem implementação do adaptador 27chan na 04.2.


## F-AI — Dois recursos locais de IA — último bloco funcional

Somente após estabilizar o núcleo convencional, editores, organização, configurações e backups:
1. Filtro automático de pornografia: nativo na versão padrão, desligado por padrão; apenas miniaturas, processamento local, conforme F-NSFW. Não carregar modelo enquanto desligado. Deve estar disponível na primeira versão pública.
2. Remoção automática de fundo: opcional. Primeiro uso da ferramenta oferece instalar o modelo, com tamanho real e processamento local informados, cancelar ou instalar. Download explícito com verificação de integridade/licença/compatibilidade, progresso e falhas recuperáveis. Depois funciona localmente; permitir remover o modelo em Configurações → Anexos e mídias. Sem gerenciador genérico de componentes/plugins e sem exigir Python/configuração manual. Liberar recursos após uso. Não fixar tamanho ou biblioteca sem medição/verificação.

Retirados definitivamente: OCR, transcrição, pesquisa semântica, classificação/similaridade semântica de imagens, IA generativa pessoal e demais modelos. Busca textual convencional, deduplicação de arquivos, metadados, busca reversa deliberada e edição não IA permanecem. Busca unificada convencional prevista anteriormente não exige modelo; reaproveitar busca existente sem ampliar escopo. Fase 13 faz validação final e distribuição; segurança e desempenho são também validados incrementalmente antes dos modelos.


## F-XMAS-REF — Dicionário histórico integral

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
