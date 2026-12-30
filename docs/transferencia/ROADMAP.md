# ROADMAP — plano consolidado e atualizado

30/12/2026 · Escopo congelado. Os IDs em [FUNCIONALIDADES.md](FUNCIONALIDADES.md) são a especificação; os estados comprováveis estão em [STATUS.md](STATUS.md). Esta sequência atualiza a revisão 3 sem reiniciar ou ampliar o projeto. A ordem de lotes pode ser ajustada por dependências reais; não alterar fases nem renumerar requisitos para ocultar pendências. Não há prazo de conclusão garantido.

| Fase | Entrega | Situação / IDs |
|---|---|---|
| 01 | Pesquisa técnica e referências | Relatório concluído; comportamento atual do servidor não certificado. CONTEXTO. |
| 02 | POC Electron, sessão persistente, descoberta/leitura | Implementado segundo relatório e código baseline; mídia real teve restrições. F-SES, F-NAV, F-MEDIA. |
| 03 | Catálogo, abas, leitura, citações, favoritos, atualização | Núcleo implementado; complemento de UX e validação em 04.2/08. F-NAV, F-QUO, F-UPD, F-PREV. |
| 04 | Compositor, rascunhos, postagem oficial, biblioteca, nomes de saída, histórico próprio | Núcleo implementado; envio real por fluxo antigo confirmado posteriormente; paridade e evolução na 04.2. F-PUB, F-CMP, F-FMT, F-OPT, F-ATT, F-INSP, F-NAME, F-LIB. |
| 04.1 | Refinamento visual inicial | Implementado e visto em uso, não corresponde ao SVG final. F-UI. |
| **04.2** | **Sessão, mídia, interface e paridade funcional** | A a C.1 consolidados. C.2, D, D.1, D.2, D.3, D.4, D.4.1, E e [auditoria E.1](../04.2-auditoria-folder.md) implementados localmente. Aceite visual e verificação real dos fluxos externos pendentes. |
| 05–06 | Arquivamento/persistência offline e pesquisa de imagens/GIFs | Salvos e pesquisa antecipados em R-042F e R-042H. Restam extensões de arquivamento. |
| 07 | Suíte multimídia, galeria, anexos e biblioteca local avançada | F-EDIT, F-IMG, F-VID e F-GIF antecipados em R-042I e refinados em R-042I.1. Restam extensões de F-NAME, F-GAL, F-LIB2 e F-INSP. Não implementar modelos ainda. |
| 08 | Filtros simples, Watchlist, organização e notificações completas (Overboard antecipada em R-042G) | Planejado/parcial: F-FILT, F-WATCH, F-OVR, F-NOT, F-NAV, F-SET (organização). NSFW movido para 12. |
| 09 | Temas e personalização, configurações e onboarding | Parcial. Temas clássicos e ajustes rápidos antecipados em R-042J. Editor de temas e demais itens de F-SET pendentes. |
| 10 | Agendamento de publicações | Planejado: F-SCHED. IA generativa retirada. |
| 11 | Sistema, downloads, dados/backup, controle de uso | Planejado/parcial: F-DOWN, F-SYS. |
| 12 | Dois modelos locais, último bloco funcional | Planejado: F-NSFW, F-AI; classificador nativo off e remoção de fundo opcional. Sem OCR/transcrição/outros modelos. |
| 13 | Consolidação, eficiência, segurança, licenças, paridade, Linux/Windows e distribuição | Planejada; verificações de segurança e regressão também incrementais. |
| Futuro | 27chan | F-27, adaptador independente após 1500chan estável. Não comprometer entrega atual. |

## Lotes de retomada da 04.2

Os lotes abaixo registram a sequência histórica. Retomar pelo aceite da 04.2 em [STATUS](STATUS.md).

| Lote | Conteúdo e aceite |
|---|---|
| R-042A | Sessão e transporte consolidados em `05102ae`. |
| R-042B | Layout, navegação, seletor, catálogo independente e compositor revisados em `9d78ac5`. |
| R-042C.1 | Formatação, embeds, opções, IDs, citações, prévias recursivas e salvamento incorporados em `9d78ac5`. |
| R-042C.2 | F-UPD, núcleo F-NOT e F-XMAS implementados e testados em 29/12. Adendo F-MEDIA com capas dos embeds e transporte. [Evidências e limites](../04.2-ajustes-funcionais.md). |
| R-042D | Leitura próxima ao vanilla antecipada por aprovação do usuário, miniaturas, fluxo do texto, vídeo nativo em um clique e revisão C.2. Implementação local e validações no [relatório](../04.2-ajustes-funcionais.md). |
| R-042D.1 | Linha de retomada fixa, lista compacta, arquivo e download direto, sino global e rail. 70 testes e quatro integrações Electron aprovados. [Revisão visual e aceite externo pendentes](../04.2-ajustes-funcionais.md). |
| R-042D.2 | Desempenho de catálogo, leitor e mídias. [Benchmark local e validação a 165 Hz](../04.2-desempenho.md). Melhora de fluidez confirmada pelo usuário após reiniciar. |
| R-042D.3 | [Resposta na Board, expansão, citações e mascote](../04.2-paridade-d3.md). Em aceite visual, fluxos oficiais pendentes. |
| R-042D.4 | [Revisão de leitura](../04.2-leitura-d4.md). Aceite visual e real pendente. Abertura de URLs externas e custo da expansão longa permanecem em avaliação separada. Gerenciador /b/ folder em lote próprio. |
| R-042D.4.1 | [Capas automáticas, anexos e links externos](../04.2-capas-d41.md). Em aceite. Revisar [riscos e caminhos](../04.2-checkpoint-d41.md), abertura pelo sistema, montagem longa e fluxos oficiais. |
| R-042E | [Gerenciador local, integridade de rascunhos e ocultação](../04.2-folder.md). Em aceite. Validar integração com o desktop e apresentação física. |
| R-042F e R-042G | [Salvos, leitura offline e Overboard](../04.2-ajustes-funcionais.md). Checkpoint local `a371187`, em aceite. |
| R-042H | [Busca e importação de imagens](../04.2-ajustes-funcionais.md#r-042h). Checkpoint local `6ebe876`, em aceite. |
| R-042I | [Editor de imagens, vídeo e GIF em abas](../04.2-ajustes-funcionais.md#r-042i). Uso inicial aprovado. |
| R-042I.1 | [Refinamento dos editores](../04.2-ajustes-funcionais.md#r-042i1). Checkpoint local `a03325b` com R-042I e o adendo das abas. Em aceite. |
| R-042H.1 | [Compositor, busca integrada e seletor da pasta](../04.2-ajustes-funcionais.md#r-042h1). Integrado. Fase 04.2 em aceite. |
| R-042J | [Paletas e ajustes rápidos](../04.2-ajustes-funcionais.md#r-042j). Recursos gráficos de terceiros pendentes de autorização. |
| 30/12/2026 | Respostas apagadas preservadas em fios abertos e estimativa de vídeo alinhada à exportação. Fase 04.2 em aceite. |

O adiamento de F-SES era uma proposta anterior a `05102ae`. Falta observar o ciclo oficial ao vivo. Preenchimento assistido segue adiado. Watchlist e acompanhamento ampliado ficam na fase 08. Editor de temas e personalização avançada permanecem na 09.

Melhorias futuras sem fase atribuída

- Revisão completa da UX da `/b/ folder`.
- Captura de fios inteiros como imagem.

## Dependências e agrupamentos das fases seguintes

- **05–06:** um pacote de arquivamento consistente, distinguir cache temporário/cópia capturada/salvamento permanente/favorito. Snapshots íntegros, versões, exclusão detectada, export/import seguro; compartilhar polling/cache com leitura, não monitorar a board inteira. Não começar editores completos aqui.
  - Para F-ARC/F-RET/F-SAVE, a revisão D.3 reforça salvar post ou fio com texto e anexos, acrescentar novas respostas preservando capturas anteriores, inclusive após exclusão, e resolver referências locais na aba de salvos. Reusar busca, filtros, deduplicação e gestão de espaço da biblioteca planejada.
  - F-SEARCH foi antecipada em R-042H. R-042H.1 inclui grade local condicional para o Bing e navegação isolada no compositor para os três mecanismos. R-042I reutiliza os anexos validados e os arquivos da pasta.
- **07:** primeiro infraestrutura compartilhada de mídia, preview/export/validação e identidade de origem/destino; depois editor de imagens, vídeo/GIF, galeria/biblioteca/pesquisa. Agrupar quando viável; edição em cópia, receita não destrutiva, progresso/cancelamento; testar arquivos sintéticos e casos reais autorizados. Comparar com referências sem introduzir funcionalidades rejeitadas.
- **08:** reutilizar o serviço de polling para Watchlist/quotes/boards/arquivos, estados de leitura reais e notificações agrupadas; filtros somente duas listas e ocultações manuais; rename local; organização e overboard. UI compartilhada. Não instalar classificador antes de 12.
- **09:** ampliar a base de R-042J com editor de temas, busca e preferências, reusar HTMLs de referência sem copiar implementação. Não decidir defaults ou dependências a partir de dados fictícios.
- **10:** agendamento local do conteúdo escrito pelo usuário; editar/cancelar/estado, só enquanto app rodando, verificação oficial quando necessária; proteção de duplicidade.
- **11:** downloads com destino definido, backups rotativos e manuais, restore validado, dados/cache/segredos, privado e limites de uso. Fechar política de retenção/defaults na fase pertinente, não presumir números da demo.
- **12:** somente os dois recursos locais definidos em F-AI; medir recursos, precisão e licenças, instalar/desinstalar remoção de fundo conforme ação explícita. Classificador de miniaturas off default incluído na versão pública padrão. Nenhuma outra IA.
- **13:** avaliar ícone oficial do executável, sistema, bandeja e distribuição, incluindo licenças do mascote. Estabilizar e validar todos os fluxos, especialmente grandes fios, múltiplos monitores, falhas de rede e disco, sessão, upload/exclusão, backups, recursos, isolamento e licenças. Testar build Linux e Windows real, inclusive binários nativos, paths, diálogos, credenciais, instalação/desinstalação. Formatos AppImage/deb, instalador/portátil, electron-builder/CI Windows são sugestões, não escolhas fechadas. Atualizar README público com dados reais, sem publicar automaticamente. Open source/reprodutibilidade de build, checksum e verificação do binário são direções para reduzir desconfiança, não promessas de segurança absoluta; Windows sem assinatura pode ter SmartScreen.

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
