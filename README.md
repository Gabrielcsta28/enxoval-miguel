# Enxoval do Miguel 🎣

Lista pública do enxoval, com progresso por quantidade e diário público da gestação.
O tema usa peixes e varinhas de pesca. A aplicação usa HTML, CSS, JavaScript e o mesmo
projeto Supabase da versão anterior.

Depois de entrar com uma das duas contas autorizadas, a família pode:

- Atualizar quantidades, adicionar e editar itens, categorias, detalhes e metas.
- Remover um item da lista sem apagar o histórico de quantidades.
- Publicar atualizações da gestação e fotos.
- Manter registros privados de medicamentos da mamãe e do bebê.
- Organizar consultas e exames em um calendário privado.

As abas privadas não são consultadas antes da autorização. As permissões também são
aplicadas no banco com RLS: visitantes e outras contas não têm acesso aos registros
privados nem permissão para editar o enxoval. E-mails e senhas dos pais não ficam
no código do site. A renovação normal da sessão preserva formulários em andamento.

## Publicação

O GitHub Pages publica o conteúdo da branch main, pasta raiz.
O arquivo .nojekyll mantém a publicação estática, sem etapa de compilação.
Os arquivos da prévia e dados fictícios não fazem parte desta versão.

## Banco existente

1. Aplicar supabase/20261206_pescaria.sql uma vez no projeto existente.
2. Autorizar as duas contas existentes na tabela site_editors usando o SQL privado
   guardado fora deste repositório. A tabela aceita somente alteração administrativa.
3. Executar supabase/verify-policies.sql para conferir os dois editores e a negação
   de acesso a visitantes e outras contas. Os testes são revertidos na mesma transação.

A migração acrescenta tabelas, funções e a coluna quantity. Não apaga marcações,
atualizações nem fotos. Nomes e categorias podem mudar sem alterar o item_id existente.
Marcações antigas completas contam como a meta inteira, até a família ajustar a quantidade.
Uma quantidade extra de um item não compensa outro item ainda pendente na porcentagem.

supabase/setup.sql é o esquema histórico da versão inicial. Não o execute novamente
em produção: as permissões atuais são definidas na migração nova.
O bucket de ultrassons continua público, assim como a aba Gestação.
Somente medicamentos e compromissos são privados.

## Desenvolvimento

- node --test: valida identificadores antigos, quantidades, metas e datas.
- node scripts/serve.js: abre um servidor local em http://127.0.0.1:4173.
- node scripts/build-migration.js: gera a migração a partir do catálogo original.

js/config.js contém a URL, a chave pública publishable e o bucket. Não substitua
essa chave por service_role ou por uma chave secret. O navegador só tem os acessos
permitidos pelas políticas do Supabase.

Esta versão é uma validação familiar. Não contém cobrança, checkout ou integração
de pagamentos.
