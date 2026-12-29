# IMPORTACAO — como outra IA assume o SapoDesk

**Atualização de 29/12/2026.** Começar por [S-NEXT e checklist](STATUS.md) e pelo [relatório 04.2](../04.2-ajustes-funcionais.md). R-042A a C.1 constam do histórico. Preservar o trabalho local de C.2 e D. O prompt de dezembro abaixo é somente um registro histórico.

## O que transferir

Este ZIP contém exatamente oito documentos Markdown consolidados; não é backup do repositório, da conta, dos cookies, de rascunhos pessoais ou das dependências. Preserve separadamente a árvore Git real, incluindo o diff não commitado, e o pacote visual original `SapoDesk-referencias-final.zip`. O pacote visual está relatado como extraído e versionado em `docs/referencias-visuais/` no baseline; confirmar. As referências externas ignoradas pelo Git e HTML/JS de investigação podem precisar de transferência separada, sem segredos ou dados de sessão. Não apagar sessão válida para migrar conta do Codex (conta da IA e sessão do 1500chan são coisas distintas).

Sugestão de destino no repo, **sem sobrescrever README/AGENTS da raiz**:

```bash
cd ~/projetos/chan-client
mkdir -p docs/transferencia
unzip -n ~/Downloads/SapoDesk-Transferencia-v1.zip -d docs/transferencia
ls docs/transferencia
```

Ajustar caminho do ZIP se estiver em outra pasta. `-n` evita sobrescrita acidental. Em atualização posterior comparar versões, não manter silenciosamente uma antiga. Não mover automaticamente estes arquivos para a raiz. Se a outra IA não tiver acesso ao repositório, fornecer este ZIP, relatório atualizado de Git e referências visuais em separado.

## Ordem de leitura e autoridade

1. `README.md`: visão e índice.
2. `STATUS.md`: estado real conhecido, S-GIT, S-SES/S-TRANS e S-NEXT; comparar com repo. Estado novo comprovado prevalece sobre relatos antigos, mas não modifica requisitos.
3. `DECISOES.md` e `AGENTS.md`: precedência e restrições permanentes.
4. `ROADMAP.md`: lote atual; `FUNCIONALIDADES.md`: ler os IDs pertinentes (não apenas resumos).
5. `CONTEXTO.md`: arquitetura, contratos, arquivos e referências. Consultar SVG/HTML correspondente e código real.

As decisões posteriores à rev.3 foram incorporadas nestes documentos; as referências originais continuam indispensáveis à fidelidade visual, mas não têm precedência sobre D-NAV/D-SES ou exclusões finais. Roadmaps históricos, README antigo e protótipos são evidência de evolução, não backlog ativo. Evidência de implementação posterior pode contradizer STATUS e deve atualizá-lo com prova. Não inferir aprovação de um comportamento só porque existe no código; não inferir entrega de uma funcionalidade só porque está no roadmap.

## Inspeção inicial mínima (somente leitura)

```bash
cd ~/projetos/chan-client
git status --short
git log -5 --oneline
git diff --stat
git diff --cached --stat
```

Conferir o Git e as evidências em STATUS. A referência anterior a `a2be7b6` e 20/22 testes é histórica. Não descartar alterações para obter árvore limpa. Se houver novos commits, ler diffs/relatórios estritamente relevantes. Conferir `docs/referencias-visuais/` e relatório `04.2-ajustes-funcionais.md` no lugar real. Se faltar arquivo histórico, usar o contrato funcional desta transferência; não inventar campos ou comportamento. Conferir identidade Git e remote somente se precisar de commit/push; histórico remoto privado pode divergir do local.

## Histórico do prompt inicial de R-042A (superado, não executar)

**Recomendação fora do prompt:** Sol Medium (integração de sessão e transporte), se disponível; complexidade moderada a alta; cota estimada moderada, não garantia. Sol Low para correções simples. Não repetir os prompts diagnósticos já executados com Luna. A instrução é um ponto de partida para continuidade futura, não uma autorização presente de implementar neste trabalho de documentação.

```text
Resume SapoDesk from the current working tree, not from a fresh scaffold.
Read docs/transferencia/README.md, STATUS.md (S-GIT, S-SES, S-TRANS and S-NEXT),
DECISOES.md, AGENTS.md and the relevant F-SES/F-MEDIA sections of FUNCIONALIDADES.md.
Use ROADMAP.md to identify R-042A. Confirm actual file paths and current Git state.

The reported baseline is a2be7b6 (20 tests). A later uncommitted media transport
fix and two regression tests were reported (22 tests, typecheck/build passed).
Preserve that work and inspect the focused diff. A user manually completed the
official verification and confirmed that media loads normally afterwards.
Centralized verification detection and automatic media recovery were NOT implemented.
The root and catalog may succeed while media returns HTTP 200 HTML with an official
verification form. A successful catalog or cookie event alone is not proof of full access.

Complete the missing session lifecycle in the existing legitimate persistent
Electron session: detect restricted access during startup/browsing, present a single
official verification window when required, recognize restored access after the user
completes the official challenge, refresh affected media, reuse valid sessions across
restarts, and handle fresh/cleared/expired sessions without loops or duplicate requests.
Do not automate challenge answers, fabricate cookies, bypass restrictions, or clear the
user's live session. Preserve isolation, draft/scroll state and the transport fix.
Use the official page rather than recreating its form. Focus on the real modules,
not a broad search of huge bundles. Keep the existing manual recovery fallback.

Implement, add targeted regression tests, validate with fixtures and Electron if
possible. Coordinate any required manual verification with the user. Do not claim
live validation that was not observed. Do not publish/delete real content. Remove
sanitized temporary diagnostics, update the phase 04.2 report, run tests/typecheck/build.
Do not commit or push unless explicitly requested. Report concisely in Portuguese,
including the diff, evidence, remaining blockers and next validation steps.
Do not restart earlier phases or add unapproved features.
```

Para retomar, usar o estado real do Git e as pendências de S-NEXT. A passagem para a fase 05 continua fora desta revisão.

## Atualização incremental da transferência

Ao concluir cada lote, atualizar STATUS com data, commit ou diff, IDs afetados, estados I/VF/VR/VU, passos reais de validação e pendências. Atualizar FUNCIONALIDADES/DECISOES só por decisão expressa de escopo; não remover IDs, marcar substituições e motivo. ROADMAP deve refletir sequência e estado, sem copiar detalhes de todos os requisitos. Manter AGENTS conciso; alterações metodológicas explícitas prevalecem sobre sugestões antigas. Fazer novo ZIP versionado para uma futura transferência, preservando o anterior e sem incluir dados privados.
