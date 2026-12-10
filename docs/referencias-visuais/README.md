# SapoDesk — referências de interface — revisão final (10/12/2026)

Abra `index.html` no navegador. São 23 páginas HTML autônomas, com CSS e JS embutidos, sem rede ou dependências externas. Os controles ilustram o fluxo, não são um aplicativo funcional. Dados e mídias são fictícios; não acesse o chan nem use estes arquivos como código de produção.

## Hierarquia para o Codex

1. `roadmap-final.md` é a especificação ativa integral (rev. 3). `decisoes-recentes.md` reúne as decisões finais e prevalece sobre protótipos/propostas anteriores em caso de divergência. Escopo congelado.
2. `referencia-original.svg` é o SVG aprovado da interface principal. O HTML 01 reconstrói a interface e incorpora as decisões posteriores (footer não fixo e botões topo/fim). Se houver diferença estética, siga a referência aprovada e as mudanças explícitas.
3. `01` a `23`: reconstruções HTML das modelagens do chat, com controles exemplificativos e notas de contrato. Não são exportações literais do componente interativo do ChatGPT. Não interpretar números fictícios, bibliotecas candidatas, provedores ou defaults propostos como aprovação técnica.
4. `roadmap-historico-rev2.md` e `roadmap-historico-inicial.md`: cópias intactas dos documentos anteriores; conservam todos os requisitos e o dicionário natalino. Apenas histórico, não usar como backlog. Não implementar funcionalidades descartadas.

## Uso na implementação

Inspecionar a 04.2 interrompida e o diff existente antes de continuar. Implementar incrementalmente; reaproveitar componentes React, não incorporar HTML inteiro como renderer privilegiado. Aderir ao visual sem inventar mais controles. Validar funcionalidades críticas e dados reais; não confundir demo de browser com teste Electron ou confirmação de comportamento do servidor. Priorizar segurança, arquitetura e simplicidade. IA só no final: pornografia nativa e remoção de fundo opcional. Não desenvolver OCR, assistentes ou outros modelos. Interface em português; prompts técnicos em inglês.

Os arquivos de referência podem ser colocados em `docs/referencias-visuais/` no repositório, preservando a estrutura. Não substitua código existente automaticamente.
