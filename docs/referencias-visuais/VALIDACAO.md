# Validação das referências HTML

- 24 HTMLs (índice + 23 interfaces) renderizados no Chromium headless, via conteúdo HTML carregado em página isolada. A política do ambiente bloqueou navegação `file://`, portanto a abertura local direta não foi testada aqui.
- Links relativos: destinos existentes conferidos estaticamente.
- Nenhum erro JavaScript de carregamento detectado na última rodada.
- Testes de interação: adicionar filtro e ocultar ID no exemplo; pesquisa de configurações e opções condicionais da /b/ folder; ferramenta de cor e receita no editor; alternar GIFs e abrir diálogo de download na galeria; selecionar e formatar texto e alternar rascunhos no compositor; alternar Imagens/GIFs na pesquisa.
- Inspeção visual de capturas de interface principal e editor de imagens. Não se trata de teste exaustivo de todos os controles, tamanhos de janela ou Electron.
- Dados, mídias e operações de rede/sistema são fictícios. Alguns controles são apenas representações e mostram um aviso demonstrativo; não existe publicação, download do chan, edição real de mídia ou persistência real do aplicativo.

## Revisão final (10/12/2026)

- 24 HTMLs conferidos: sintaxe JavaScript (`node --check`) e links relativos existentes; nenhum erro detectado.
- Roadmaps históricos e SVG aprovado comparados byte a byte e preservados. Dicionário natalino preservado na revisão final.
- OCR retirado do editor; instalação opcional do removedor de fundo simulada; notas de configuração e filtros atualizadas.
- A validação Chromium anterior acima refere-se à versão anterior. Esta revisão não foi novamente submetida a teste visual/funcional completo no Chromium ou Electron. Nenhuma alteração no repositório local foi realizada.
