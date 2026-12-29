# SapoDesk — transferência de conhecimento v1

**11 de dezembro de 2026 · Documentação interna de continuidade**

Cliente desktop não oficial para o 1500chan, Linux primeiro e Windows planejado. Leitura e publicação, navegação avançada, suíte multimídia, organização, arquivamento local e personalização. **Complexidade na implementação, simplicidade na utilização.** Escopo congelado: implementar, testar e corrigir; não ampliar automaticamente.

Este conjunto reconcilia o roadmap rev.3, decisões mais recentes, referências visuais, investigação técnica, relatórios do Codex e evidências de uso fornecidas na conversa. É uma transferência de conhecimento, não certificação de completude de código. O pacote original foi produzido sem alterações no código. As revisões de implementação posteriores estão registradas em STATUS.

## Índice

| Arquivo | Função |
|---|---|
| [README.md](README.md) | Visão geral, índice, fontes e limites. |
| [CONTEXTO.md](CONTEXTO.md) | Identidade, stack, arquitetura, contrato do chan, referências e licenças. |
| [FUNCIONALIDADES.md](FUNCIONALIDADES.md) | Requisitos consolidados com IDs F-*, comportamentos e dicionário histórico. |
| [DECISOES.md](DECISOES.md) | Decisões D-*, precedência, alternativas rejeitadas e propostas não ratificadas. |
| [ROADMAP.md](ROADMAP.md) | Fases 01–13 e futuro; lotes de retomada, eficiência e critérios de entrega. |
| [STATUS.md](STATUS.md) | Evidências e lacunas, baseline, diagnóstico, estado conhecido e checklist. |
| [AGENTS.md](AGENTS.md) | Instruções permanentes para agentes, metodologia e segurança. |
| [IMPORTACAO.md](IMPORTACAO.md) | Instalação dos documentos, leitura e prompt de retomada para outra IA. |

## Ponto de retomada

**04.2 em aceite.** Em 29/12/2026, o histórico até `f0fdebb` inclui R-042A (`05102ae`), R-042B, revisão de navegação, salvamento e R-042C.1 (`9d78ac5`). R-042C.2, correções de mídia, R-042D, R-042D.1, [R-042D.2](../04.2-desempenho.md), [R-042D.3](../04.2-paridade-d3.md), [R-042D.4](../04.2-leitura-d4.md) e [R-042D.4.1](../04.2-capas-d41.md) estão na árvore local, sem commit. Retomar pela aprovação visual e validações externas de S-NEXT. Consulte [STATUS.md](STATUS.md) e o [relatório da fase 04.2](../04.2-ajustes-funcionais.md) para evidências e pendências.

## Precedência e rastreabilidade

IDs F-* descrevem requisitos e D-* decisões; S-* registra fatos/lacunas. Aprovação não prova implementação; implementação não prova validação; fixture não prova servidor real. Decisão mais recente prevalece sobre especificação antiga, evidência de código/uso posterior prevalece sobre status antigo, nunca sobre escopo aprovado sem autorização. Propostas modeladas permanecem propostas. O registro de fusão favorito/fixação de board tem ressalva explícita em D-NAV.

O pacote original de referências visuais deve permanecer disponível em `docs/referencias-visuais/` (não duplicado neste ZIP). Mapa para localizar a modelagem pertinente:

| Arquivo HTML | IDs principais |
|---|---|
| 01-interface-principal.html | F-UI, F-NAV, F-STATS, F-PREV |
| 02-editor-imagens.html | F-EDIT, F-IMG, F-AI |
| 03-editor-videos.html | F-EDIT, F-VID |
| 04-editor-gifs.html | F-EDIT, F-GIF |
| 05-bfolder.html | F-LIB, F-LIB2 |
| 06-arquivamento.html | F-ARC, F-RET, F-SAVE |
| 07-configuracoes.html | F-SET |
| 08-editor-temas.html | F-THEME, F-SET |
| 09-watchlist.html | F-WATCH, F-NOT |
| 10-favoritos.html | F-OVR, F-SET |
| 11-historico.html | F-SET, F-PUB |
| 12-pesquisa-midias.html | F-SEARCH |
| 13-notificacoes.html | F-NOT |
| 14-agendamentos.html | F-SCHED |
| 15-copypastas.html | F-CMP |
| 16-controle-uso.html | F-SYS |
| 17-downloads.html | F-DOWN |
| 18-armazenamento-backups.html | F-SYS, F-RET |
| 19-personalizacao.html | F-SET, F-FMT |
| 20-conteudo-ocultado.html | F-FILT, F-SET, F-ATT |
| 21-visualizador.html | F-GAL, F-MEDIA |
| 22-compositor.html | F-CMP, F-OPT, F-FMT, F-ATT, F-EMB |
| 23-filtros.html | F-FILT, F-NSFW |
| 24-navbar-boards.html | F-NAV, D-NAV |

O `referencia-original.svg` é normativo para visual principal com as correções posteriores; `index.html` navega pelas 23 demos. Dados de exemplo, ações simuladas, bibliotecas candidatas e sugestões de parâmetros não representam funcionalidade real nem novos requisitos. O dicionário natalino integral está em FUNCIONALIDADES para preservar seu conteúdo mesmo se o pacote visual não estiver montado.

## Fontes examinadas e limitações

- `SapoDesk-referencias-final.zip`: roadmap-final (rev.3), decisoes-recentes, README, VALIDACAO, roadmaps históricos, índice, SVG e 23 interfaces. Os documentos normativos foram lidos, versões antigas comparadas; protótipos usados como referências, não auditados controle a controle. `1500chan-roadmap-detalhado.md` e `SapoDesk-roadmap-consolidado.md` são versões anteriores; requisitos descartados não foram reintroduzidos. O README de apresentação em `SapoDesk-README.zip` contém itens antigos como OCR e filtros avançados que foram substituídos pela decisão final.
- Relatório de investigação (`Pasted text.txt`, `Pasted text(3).txt`, cópias idênticas), prompt e relatório da fase 04 (`Pasted markdown.md`), relatório 04.2 e resultados Git/testes/diagnóstico fornecidos no chat; código anexado `Pasted text(4).txt` (main.ts), `Pasted text (2)(1).txt` (App.tsx), `Pasted text (3)(1).txt` (adapter.test.cjs). Esses últimos são recortes de baseline, não código atualizado integral. HTML/JS originais fornecidos são referências históricas do site, não confirmação da versão atual. Não foi feita nova auditoria de todos os seletores ou mecanismos do site.
- Decisões explícitas e últimas conversas: layout, fluxo de editores, simplificações, navegação Todas, testes de mídia, resolução manual da máscara, tentativa final sem centralização. Onde confirmação inequívoca não foi localizada, mantida classificação de proposta/direção registrada e necessidade de conferência.

Limite: a consolidação cobre as fontes disponíveis, não certifica que todas as mensagens antigas de outras sessões estejam recuperáveis, nem que o repo permaneça no estado reportado. Não reexecutei testes ou consultei o servidor/Git remoto; a matriz registra a origem das evidências e as lacunas. O ZIP não contém HTMLs, SVG, código, logs, cookies, mídias pessoais nem dependências; transferi-los separadamente se necessários. O objetivo é continuidade fiel, sem duplicar a base histórica nem vazar sessão/segredos.
