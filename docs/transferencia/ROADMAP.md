# ROADMAP — plano consolidado e atualizado

11/12/2026 · Escopo congelado. Os IDs em [FUNCIONALIDADES.md](FUNCIONALIDADES.md) são a especificação; os estados comprováveis estão em [STATUS.md](STATUS.md). Esta sequência atualiza a revisão 3 sem reiniciar ou ampliar o projeto. A ordem de lotes pode ser ajustada por dependências reais; não alterar fases nem renumerar requisitos para ocultar pendências. Não há prazo de conclusão garantido.

| Fase | Entrega | Situação / IDs |
|---|---|---|
| 01 | Pesquisa técnica e referências | Relatório concluído; comportamento atual do servidor não certificado. CONTEXTO. |
| 02 | POC Electron, sessão persistente, descoberta/leitura | Implementado segundo relatório e código baseline; mídia real teve restrições. F-SES, F-NAV, F-MEDIA. |
| 03 | Catálogo, abas, leitura, citações, favoritos, atualização | Núcleo implementado; complemento de UX e validação em 04.2/08. F-NAV, F-QUO, F-UPD, F-PREV. |
| 04 | Compositor, rascunhos, postagem oficial, biblioteca, nomes de saída, histórico próprio | Núcleo implementado; envio real por fluxo antigo confirmado posteriormente; paridade e evolução na 04.2. F-PUB, F-CMP, F-FMT, F-OPT, F-ATT, F-INSP, F-NAME, F-LIB. |
| 04.1 | Refinamento visual inicial | Implementado e visto em uso, não corresponde ao SVG final. F-UI. |
| **04.2** | **Retomada: sessão, mídia, interface e paridade funcional** | **Parcial.** S-TRANS corrigido segundo relato, sem commit; F-SES pendente; F-UI/F-NAV e outros requisitos ainda pendentes. Ver lotes abaixo. |
| 05–06 | Arquivamento/persistência offline e pesquisa de imagens/GIFs | Planejado: F-ARC, F-RET, F-SAVE, F-SEARCH. Infra compartilhada de cache/rede/persistência antes de depender dela. |
| 07 | Suíte multimídia, galeria, anexos e biblioteca local avançada | Planejado com núcleo de anexos já presente: F-EDIT, F-IMG, F-VID, F-GIF, F-NAME, F-GAL, F-LIB2 e F-INSP. Não implementar modelos ainda. |
| 08 | Filtros simples, Watchlist, overboard, organização e notificações completas | Planejado/parcial: F-FILT, F-WATCH, F-OVR, F-NOT, F-NAV, F-SET (organização). NSFW movido para 12. |
| 09 | Temas e personalização, configurações e onboarding | Planejado/parcial: F-THEME, F-SET, atalhos/menus/formatação já existentes. |
| 10 | Agendamento de publicações | Planejado: F-SCHED. IA generativa retirada. |
| 11 | Sistema, downloads, dados/backup, controle de uso | Planejado/parcial: F-DOWN, F-SYS. |
| 12 | Dois modelos locais, último bloco funcional | Planejado: F-NSFW, F-AI; classificador nativo off e remoção de fundo opcional. Sem OCR/transcrição/outros modelos. |
| 13 | Consolidação, eficiência, segurança, licenças, paridade, Linux/Windows e distribuição | Planejada; verificações de segurança e regressão também incrementais. |
| Futuro | 27chan | F-27, adaptador independente após 1500chan estável. Não comprometer entrega atual. |

## Lotes de retomada da 04.2

A numeração abaixo é uma organização desta transferência, não novos compromissos de funcionalidade. **Começar em R-042A**, a menos que o repo revele avanço posterior. Usar a matriz STATUS para evitar repetir trabalho.

| Lote | Conteúdo e aceite |
|---|---|
| R-042A | S-GIT/S-TRANS: conferir baseline `a2be7b6`, patch não commitado e limpeza de logs. Preservar trabalho existente. F-SES: implementar gestão automática da sessão e recuperação após verificação oficial, validar casos S-NEXT. Fechar pendências de transporte realmente observadas; não fazer outra investigação estática completa. Consolidar checkpoint quando validado. |
| R-042B | F-UI, F-NAV, F-PREV, F-CMP e F-STATS: reproduzir interface aprovada, catálogo independente, Todas boards default, rail, cabeçalho, stats, topo/fim, resposta rápida contextual. Conferir tab dedup/lote e nativo default /b opt-in. Teste visual em janela estreita/ampla. |
| R-042C | Restantes concretos da 04.2: F-PUB/F-DEL/F-OPT/F-FMT/F-QUO/F-ID/F-TREE/F-ATT/F-INSP/F-LIB/F-EMB/F-UPD/F-TOAST/F-NOT/F-XMAS/F-STATS/F-PREV conforme matriz. Corrigir só o que falta; entregar base de notificações e acompanhamento automático de quotes, sem antecipar suíte completa da 08. |
| R-042D | Validação final do checklist STATUS, relatório de paridade nativa dirigido e correções de regressão. Registrar limitações externas (se houver) sem declarar entrega total indevidamente. Prosseguir com lotes independentes quando bloqueio real não impedir trabalho útil. |

A última proposta na conversa foi adiar F-SES se Luna não conseguisse implementá-la, mas não houve encerramento formal. O usuário optou por buscar um modelo mais capaz. Portanto F-SES continua o ponto de retomada recomendado; fallback manual funcionando evita bloqueio absoluto do restante. Não voltar à fase 01 ou recriar a aplicação.

## Dependências e agrupamentos das fases seguintes

- **05–06:** um pacote de arquivamento consistente, distinguir cache temporário/cópia capturada/salvamento permanente/favorito. Snapshots íntegros, versões, exclusão detectada, export/import seguro; compartilhar polling/cache com leitura, não monitorar a board inteira. Pesquisa integrada simplificada no mesmo bloco ou separado se houver dependência externa. Não começar editores completos aqui.
- **07:** primeiro infraestrutura compartilhada de mídia, preview/export/validação e identidade de origem/destino; depois editor de imagens, vídeo/GIF, galeria/biblioteca/pesquisa. Agrupar quando viável; edição em cópia, receita não destrutiva, progresso/cancelamento; testar arquivos sintéticos e casos reais autorizados. Comparar com referências sem introduzir funcionalidades rejeitadas.
- **08:** reutilizar o serviço de polling para Watchlist/quotes/boards/arquivos, estados de leitura reais e notificações agrupadas; filtros somente duas listas e ocultações manuais; rename local; organização e overboard. UI compartilhada. Não instalar classificador antes de 12.
- **09:** adaptar temas clássicos e editor de tema, busca e preferências; reusar HTMLs de referência sem copiar implementação. Não decidir defaults ou dependências a partir de dados fictícios.
- **10:** agendamento local do conteúdo escrito pelo usuário; editar/cancelar/estado, só enquanto app rodando, verificação oficial quando necessária; proteção de duplicidade.
- **11:** downloads com destino definido, backups rotativos e manuais, restore validado, dados/cache/segredos, privado e limites de uso. Fechar política de retenção/defaults na fase pertinente, não presumir números da demo.
- **12:** somente os dois recursos locais definidos em F-AI; medir recursos, precisão e licenças, instalar/desinstalar remoção de fundo conforme ação explícita. Classificador de miniaturas off default incluído na versão pública padrão. Nenhuma outra IA.
- **13:** estabilizar e validar todos os fluxos, especialmente grandes fios, múltiplos monitores, falhas de rede e disco, sessão, upload/exclusão, backups, recursos, isolamento e licenças. Testar build Linux e Windows real, inclusive binários nativos, paths, diálogos, credenciais, instalação/desinstalação. Formatos AppImage/deb, instalador/portátil, electron-builder/CI Windows são sugestões, não escolhas fechadas. Atualizar README público com dados reais, sem publicar automaticamente. Open source/reprodutibilidade de build, checksum e verificação do binário são direções para reduzir desconfiança, não promessas de segurança absoluta; Windows sem assinatura pode ter SmartScreen.

## Critérios permanentes de eficiência e auditoria

Metas de engenharia, **não benchmarks medidos**:

| Cenário | Meta de referência |
|---|---|
| Ocioso | ~300 MB ou menos |
| Navegação comum | 300–600 MB |
| Dez abas | 500–900 MB |
| Filtro NSFW ativo | 500–1.000 MB |
| Muitas mídias expandidas | 800–1.500 MB conforme conteúdo |
| Edição vídeo | Pico temporário variável, liberar ao terminar |

Uso cotidiano almejado abaixo de 1 GB, CPU ociosa próxima de zero. Não interpretar 32 GB de RAM do usuário como permissão para desperdício. Medir processos Electron em build produção no Linux, preferir PSS; distinguir RSS, GPU, compartilhada e cache. Verificar vazamentos após fechar abas, desativar modelo, exportar e cancelar. Originais lazy, cache SSD limitado, liberação de buffers/object URLs/listeners/players, virtualização/incremental quando necessário, polling deduplicado, uma instância de modelo e fila limitada. Evitar downloads massivos, processos duplicados e carregar todo vídeo em RAM.

Auditorias dirigidas: após 04.2, paridade vanilla; após 07, manipulação multimídia e UX comparadas com clientes de referência; após 12, segurança/persistência/desempenho e regressões. Não repetir auditoria exaustiva sem motivo. Medições de instalador/RAM anteriormente sugeridas foram estimativas informais; não são requisitos de lançamento nem medições. Prazos e quantidade de prompts também eram estimativas, não compromissos.
