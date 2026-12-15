# Iteração desktop do 1500chan

- **Mídia.** Clique na miniatura para expandir o original sob demanda e na imagem expandida para recolher. Cada anexo pode ficar expandido individualmente. GIF e vídeo usam os decodificadores do Chromium. Se o original falhar, o app mantém a miniatura e oferece nova tentativa.
- **Catálogo e abas.** Cartões clicáveis com busca, quatro ordenações, grade ou lista, tamanho ajustável, indicação de novos fios, fixação e ocultação. O clique do meio abre em segundo plano. Abas aceitam fixação e reordenação e guardam posição, estado aberto e histórico recente.
- **Leitura e organização.** Atualização incremental por ID com intervalo configurável, ETag quando oferecido pelo servidor e recuo em falhas. Contagem e salto de não lidos, separador, horários relativos, formatação por lista de permissões e citações com prévias e backlinks. Favoritos e ocultações de fios e posts ficam salvos localmente e têm telas próprias. A ocultação pode ser desfeita.
- **Postagem.** Os botões de criar e responder abrem a board ou o fio no site oficial, na mesma partição persistente. A página oficial controla preenchimento, verificação e envio. A janela remota usa sandbox e isolamento de contexto, com Node desabilitado e sem a ponte do cliente.

A iteração usa o contrato Vichan observado no Kuroba, o Dollchan como referência para mídias e formulários e o padrão de reconciliação, polling e backlinks do 4chan X. Foi escrita com as dependências já instaladas. A procedência e as licenças das referências estão na [investigação técnica](01-investigacao-tecnica.md).

## Validação e pendências

Os 13 testes, a checagem de tipos e o build passaram. Um teste Electron com fixtures exercitou abas em segundo plano, reabertura e restauração, GIFs simultâneos, reprodução WebM, preservação da miniatura em falha, favoritos, ocultação e desfazer, atualização e posição de leitura.

O GET público do PNG original publicado no fio `/pc/res/27093.html` retornou `302` para a página de 404, inclusive com o Referer da página. A expansão funcionou com as fixtures. A disponibilidade dos originais e do vídeo no 1500chan ainda depende do que o servidor entrega à sessão legítima. O envio real pelo formulário ficou sem teste e nenhum post foi enviado.

Para rodar, use `npm run dev`. Para executar o build, use `npm run build` seguido de `npm start`.
