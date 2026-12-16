
AGENTS.md — Mural Compartilhado
1. Visão geral

Aplicativo web progressivo (PWA) para organizar informações práticas compartilhadas entre pessoas, começando pelo uso de um casal, mas com suporte a múltiplos espaços compartilhados independentes desde a primeira versão.

O aplicativo substitui grupos de WhatsApp usados como mural de recados, mas não é um mensageiro. Toda interação acontece dentro dos cartões, principalmente por meio de comentários.

Sua experiência central é um mural digital de cartões, inspirado em murais físicos e no Google Keep.

O aplicativo deverá funcionar no Zen Browser (base Firefox) e no Google Chrome no Fedora, e no Google Chrome no Android, com interface responsiva, funcionamento offline e sincronização entre participantes.
2. Princípios do produto

    Simplicidade e facilidade de uso.
    Interface acolhedora, leve e responsiva.
    Funcionamento offline desde a primeira versão.
    Sincronização entre participantes e dispositivos.
    Criação rápida de cartões, sem preenchimento obrigatório excessivo.
    Personalização opcional.
    Evitar complexidade desnecessária de gerenciadores de projetos.
    Permitir vários espaços independentes, com criação e alternância simples, sem organizações ou hierarquias complexas.
    Não duplicar funcionalidades de serviços especializados quando uma integração simples resolver o problema.
    O Mural organiza informações e facilita o acesso a recursos externos; não precisa armazenar todos os documentos e compromissos diretamente.

3. Tecnologias

Tecnologias escolhidas:

    React para a interface.
    TypeScript para a linguagem.
    Vite para desenvolvimento e build.
    ESLint para análise estática.
    Supabase para autenticação e banco de dados central (PostgreSQL).
    PowerSync como serviço de sincronização offline-first (PowerSync Cloud no ambiente de desenvolvimento aprovado).
    SQLite local, por meio do SDK do PowerSync.
    PWA para instalação e experiência de aplicativo.
    Sem Supabase Storage no MVP: não há armazenamento próprio de documentos ou imagens.

Estado atual da implementação (13/12/2026):

    @powersync/web está instalado e há uma POC local OPFS validada em Chrome Android.
    Existe uma POC separada de revogação com backend simulado, usada para testar a lógica do cliente.
    A POC integrada real foi executada em Supabase Cloud + PowerSync Cloud, no projeto descartável Mural-teste e instância Mural-POC / Development.
    A POC real valida, no escopo de três tabelas (spaces, space_members, cards), JWT real do Supabase Auth, Sync Streams por associação, isolamento entre espaços e remoção dos dados replicados após revogação sincronizada.
    A autenticação Supabase foi implementada no cliente React: singleton, sessão persistida pelo SDK, cadastro, login, logout, proteção de rotas e tratamento de confirmação de e-mail. O relatório da tarefa registra typecheck, lint, 64 testes e build aprovados; login/sessões reais foram exercitados na validação manual de 13/12/2026, mas cadastro/confirmação de e-mail e troca de conta em situações de sincronização ainda aguardam validação completa.
    A integração do cliente PowerSync com a sessão Supabase foi implementada em modo download-only: schema local das três tabelas da POC, Authenticator baseado no JWT do Supabase, banco OPFS isolado por UUID de usuário, serviço singleton serializado, Provider React e indicador de sincronização. O relatório da Tarefa 2 registra typecheck, lint, 100 testes e build aprovados; essas validações automatizadas são mockadas/locais — o download real pelo PowerSync Cloud foi posteriormente validado em 13/12/2026 (Tarefa 4, abaixo).
    A variável VITE_POWERSYNC_URL foi configurada no .env.local com a Instance URL correta da instância Mural-POC / Development. O primeiro teste real no PWA estabeleceu conexão e o indicador passou a exibir “Sincronizado”. Client Auth usa Supabase/JWKS com audience authenticated, conforme configuração apresentada no painel.
    Logout e troca de conta implementam desconexão e limpeza do banco local anterior, mas a coordenação multi-abas e a limpeza em navegador/dispositivo real ainda aguardam validação completa em situações de sincronização. Não há escrita nem fila de mutações nesta etapa. (Registro histórico da etapa download-only de 12/12/2026; a fila de mutações e o uploader foram integrados depois, nas Tarefas 7.9.8–7.10.)
    O schema definitivo ainda não foi implementado, nem as Sync Streams completas ou o endpoint de escrita do aplicativo. O contrato relacional v1.0 (docs/ESPECIFICACAO_TECNICA_CONSOLIDADA.md, versão 1.1.0) detalha as 14 tabelas conceituais funcionais e as auxiliares aprovadas `mutation_receipts` e `sync_tombstones`, já com as decisões da Tarefa 7.7 (retenções, limites, HMAC de convites, RPCs de exclusão, arquivado×lixeira) — tipos, nulabilidade, PKs/FKs/UNIQUEs/CHECKs, índices, exclusão/retenção, autorização/RLS, RPCs, upload/idempotência e Sync Streams por tabela — sem que isso constitua implementação: fora a POC, nada foi migrado. Contagem conceitual: as 12 tabelas do modelo anterior, acrescidas de 2 tabelas conceituais aprovadas para a Entrada (`card_activity` e `user_activity_state`), totalizam 14; as contagens reais de tabelas implementadas no Supabase e publicadas nas Sync Streams permanecem as 3 tabelas da POC.
    A Tarefa 4 foi concluída e validada: consulta reativa de espaços implementada com `getAll` e `watchWithCallback` do `@powersync/web` 2.7.2; `SpacesProvider` e estado global do espaço selecionado implementados; `SpaceSwitcher` funcional; `MuralPage` identifica o espaço atual; diagnóstico local disponível apenas em desenvolvimento. Testes automatizados: 118 testes em 17 arquivos aprovados, além de typecheck, lint e build aprovados.
    Validação manual real em 13/12/2026 — usuário A (UUID `46622739-7849-4ac8-938b-42292acbd320`): contagens no SQLite OPFS de `spaces: 2`, `space_members: 2` e `cards: 2`; espaços recebidos `POC - Compartilhado` e `POC - Privado A`; PowerSync em estado `synced`, `hasSynced = true`, os dois espaços apareceram no seletor e a alternância entre eles funcionou.
    Validação manual real em 13/12/2026 — usuário B (UUID `4e24eff8-cd81-446a-af06-ed481865783f`): inicialmente B não era membro de nenhum espaço. Uma associação de teste ao espaço `POC - Compartilhado`, papel `member`, foi adicionada diretamente no Supabase `Mural-teste` por operação administrativa, sem implementar fluxo de convites; essa operação não é funcionalidade do aplicativo nem RPC de convite. Após a sincronização, contagens no SQLite OPFS de `spaces: 1`, `space_members: 2` e `cards: 1`; PowerSync em estado `synced` e `hasSynced = true`; B recebeu somente `POC - Compartilhado`, `POC - Privado A` não apareceu, o seletor atualizou automaticamente sem recarregar a página e o usuário A continuou com acesso aos dois espaços. Conclusão: isolamento por usuário e filtragem de espaços autorizados foram validados no PWA real.
    Persistência local na validação de 13/12/2026: o navegador concedeu `navigator.storage.persist()`; OPFS estava ativo e acessível, com Web Worker disponível. A persistência após fechar e reabrir completamente o navegador ainda não foi declarada validada e continua pendente.
    Pendências de validação que permaneciam à época (13/12/2026): fechar e reabrir o navegador e confirmar os dados; testar revogação de participação no PWA real; testar logout e troca de conta em situações de sincronização; testar comportamento com operações offline pendentes; testar criação e edição de dados com upload. (Desde então: persistência ao fechar/reabrir foi validada na 7.9.5 em Chrome desktop; criação/edição com upload foram validadas para a fatia `cards` nas Tarefas 7.9.8–7.10; revogação no PWA real e logout/troca em situações de sincronização seguem pendentes.) A POC de revogação no Sync Test não deve ser confundida com a validação completa desses fluxos no aplicativo.
    Decisão aprovada (Tarefa 6): a Entrada será uma seção pessoal que apresenta acontecimentos dos espaços compartilhados — novos cartões, cartões editados e cartões com novos comentários — destacando ações de outros participantes, não as do próprio usuário. O modelo é `card_activity` (histórico compartilhado de acontecimentos) + `user_activity_state` (acompanhamento individual, sincronizado entre dispositivos do mesmo usuário). A proposta anterior `card_views` foi substituída por esse modelo e não permanece como alternativa vigente. As duas tabelas da Entrada estão aprovadas conceitualmente e detalhadas no contrato relacional v1.0, mas não implementadas nem migradas; permanecem pendentes a política de dispensa e os períodos de retenção; a idempotência via `mutation_receipts` e a proteção anti-ressurreição via `sync_tombstones` estão aprovadas (v1.0.2/v1.0.3), pendentes de integração/validação real no upload.
    O relatório e os limites da POC real estão em docs/RELATORIO_POC_REVOGACAO_POWERSYNC.md; o estado operacional está em docs/STATUS_IMPLEMENTACAO.md.

Integrações externas planejadas:

    Google Calendar: criação e atualização de eventos em uma agenda compartilhada por espaço.
    Google Drive: utilização de links de compartilhamento como cartões do tipo Link, sem integração direta com a API do Drive no MVP.

Antes de adicionar dependências ou alterar a arquitetura, explique a necessidade e aguarde aprovação quando a decisão for significativa.
4. Funcionamento offline

O funcionamento offline é um requisito essencial, não uma melhoria futura.

O aplicativo deverá permitir:

    Consultar cartões disponíveis no dispositivo.
    Criar cartões sem conexão.
    Editar cartões sem conexão.
    Registrar comentários e alterações offline.
    Criar e editar eventos offline.
    Manter alterações pendentes em uma fila persistente.
    Sincronizar alterações quando a conexão retornar.
    Respeitar a associação do usuário aos espaços, mantendo disponíveis apenas os dados dos espaços aos quais ele pertence.

A arquitetura deverá considerar:

    Persistência local.
    Fila de alterações pendentes.
    Sincronização entre dispositivos.
    Tratamento de conflitos.
    Indicadores visíveis de estado da sincronização.
    Persistência dos dados após fechar e reabrir o aplicativo.
    Permissões e sincronização avaliadas por espaço.
    Isolamento dos dados entre espaços.

Não implementar sincronização própria improvisada se a solução PowerSync puder resolver o problema.
Limites do funcionamento offline

    Os dados dos cartões devem permanecer disponíveis localmente.
    Links externos podem ser visualizados no cartão, mas abrir o conteúdo externo depende da conexão e das permissões do serviço de destino.
    Depois que a integração existir, a comunicação com o Google Calendar será executada quando houver conexão.
    Eventos criados offline devem permanecer salvos no Mural; após a integração existir, aguardarão o envio ao Calendar.
    O armazenamento e a sincronização offline de arquivos binários não fazem parte do escopo atual.

Enquanto a integração com Google Calendar não estiver implementada, os cartões Evento funcionam apenas no Mural; não há envio externo pendente.

A instalação do PWA não comprova, por si só, que os dados estejam disponíveis offline. Compatibilidade do navegador, instalação, casca offline, persistência local e sincronização são requisitos distintos e devem ser testados separadamente.
5. Espaços e participantes

O aplicativo deverá permitir múltiplos espaços compartilhados independentes desde a primeira versão. Não limitar a primeira versão a um único espaço do casal.

Requisitos:

    O usuário poderá participar de vários espaços.
    O usuário poderá criar novos espaços.
    O usuário poderá alternar entre os espaços dos quais participa.
    Cada espaço terá seus próprios cartões, etiquetas, participantes, configurações, arquivo e lixeira.
    Os dados de um espaço não poderão aparecer em outro sem autorização.
    Permissões e sincronização offline deverão ser verificadas por espaço.
    A configuração da integração com Google Calendar será vinculada ao espaço.

Estrutura conceitual:

    spaces: espaços compartilhados, com identificação do criador.
    space_members: participantes de cada espaço.
    space_invites: convites por e-mail associados a um espaço.
    space_settings: configurações compartilhadas do espaço.
    profiles: dados de exibição dos usuários.

As informações do espaço são compartilhadas apenas entre seus participantes.

Em cada espaço, os participantes poderão visualizar e gerenciar cartões, etiquetas, prioridades, comentários, arquivamento e lixeira, observadas as regras de permissão.

Qualquer membro do espaço pode alterar as configurações compartilhadas do espaço.

Comentários são imutáveis após a publicação (não podem ser editados); somente o autor pode excluir o próprio comentário, sem gerar atividade nem alterar a última atividade do cartão.

A arquitetura não deve pressupor um número fixo de participantes nem um único espaço.

Não implementar organizações, times hierárquicos ou permissões complexas sem necessidade. O objetivo é permitir espaços independentes com uma experiência simples.
Convites de participantes

Os convites serão feitos por e-mail e associados a um espaço específico.

Requisitos:

    A funcionalidade de convite por e-mail deverá existir, informando o endereço da pessoa convidada.
    O convite deverá identificar os estados pendente, aceito e expirado.
    O convite terá validade de 7 dias a partir da emissão.
    Convites expirados não concedem acesso; será necessário emitir um novo convite.
    O convite não deverá conceder acesso antes de ser aceito.
    O acesso deverá ser concedido somente à conta autenticada correspondente ao e-mail convidado.
    Não implementar convites por link público nesta versão.

Administração de participantes

    Qualquer membro do espaço pode convidar novos participantes.
    Somente o criador do espaço pode remover participantes.
    Outros membros não podem remover o criador do espaço.
    O criador não pode sair do espaço enquanto continuar sendo seu proprietário. Antes de sair, deverá transferir a propriedade para outro membro ou excluir o espaço.

6. Navegação principal

Quatro destinos:

    Mural
    Prioridades
    Arquivo
    Ajustes

O espaço atual é um contexto global do aplicativo. O cabeçalho deve permitir identificar e alternar entre os espaços dos quais o usuário participa, sem misturar dados.
Mural

    Grade masonry automática.
    Duas colunas no celular.
    Três ou quatro colunas no desktop, conforme a largura.
    Cartões de alturas variáveis.
    Todos os cartões ativos do espaço atual aparecem no Mural, mesmo sem etiquetas.
    Faixa horizontal de filtros por etiquetas do espaço atual.
    Busca no cabeçalho, restrita ao espaço atual.
    Botão flutuante para criar cartões.
    Ordenação por fixação e última atividade.

Prioridades

    Reúne cartões ativos do espaço atual marcados como prioritários.
    Prioridade é uma propriedade opcional do cartão.
    Não representa necessariamente urgência.
    Não possui níveis de prioridade.
    Não terá faixa própria de etiquetas.
    Cartões prioritários continuam aparecendo normalmente no Mural.

Arquivo — tela de cartões arquivados

A tela Arquivo continua fazendo parte da navegação.

Ela não representa um tipo de cartão.

Sua função é reunir cartões do espaço atual que foram arquivados pelos participantes.

Características:

    Lista de uma coluna.
    Cartões compactos e horizontalizados.
    Exibição de título, prévia do conteúdo, tipo, etiquetas e data de arquivamento.
    Ordenação pelo arquivamento mais recente.
    Possibilidade de abrir o cartão completo e consultar seus comentários.

A Lixeira fica dentro dessa tela, como uma seção separada, e também é independente por espaço.
Ajustes

Estrutura:

    Etiquetas.
    Aparência.
    Conta e compartilhamento.
    Arquivo e lixeira.
    Sobre.

Configurações compartilhadas pelo espaço:

    Etiquetas.
    Prazo de permanência na Lixeira.
    Fuso horário do espaço.
    Participantes e convites.
    Dados do espaço.
    Integração com Google Calendar.

As configurações compartilhadas podem ser alteradas por qualquer membro do espaço.

Configurações individuais:

    Tema.
    Densidade da interface.
    Preferências pessoais.
    Sessão e conta.
    Escolha do espaço atual, sem alterar as configurações compartilhadas dos espaços.

Não haverá notificações push ou por e-mail no MVP. A interface poderá exibir indicadores visuais de alterações feitas por outros participantes e avisos internos para convites, erros de sincronização e ações importantes. Atualizações devem aparecer automaticamente enquanto houver conexão. Não criar uma central de notificações ou preferências complexas no MVP. A Entrada (Seção 10) é a seção pessoal dessas alterações de outros participantes — histórico compartilhado com acompanhamento individual —, sem alterar a regra de ausência de push/e-mail.
7. Tipos de cartão

Existem quatro tipos de cartão:
1. Texto / Anotação

    Título.
    Conteúdo livre.

Utilizado para recados, informações, anotações e lembretes.
2. Lista

    Título.
    Itens marcáveis.
    Itens reorganizáveis.

Utilizado para compras, providências e listas práticas.
3. Link

    URL.
    Título.
    Descrição opcional.
    Provedor identificado automaticamente pela URL, quando possível.
    No MVP, exibir identificação do provedor, título e URL, com fallback quando o provedor não for reconhecido.
    Prévia visual e metadados avançados ficam para etapa posterior.

O tipo Link é universal. Não criar tipos separados para YouTube, Instagram, Pinterest, Spotify, Google Drive ou mapas.

Deve reconhecer, quando possível:

    YouTube.
    Instagram.
    Pinterest.
    Spotify.
    Sites comuns.
    Google Maps e localizações.
    Google Docs.
    Google Sheets.
    Google Slides.
    PDFs e outros arquivos compartilhados por links.

Google Drive

Documentos e arquivos armazenados no Google Drive serão representados por cartões do tipo Link.

Fluxo:

    O usuário copia o link de compartilhamento do Drive.
    Cria um cartão Link no Mural.
    Cola o endereço.
    O aplicativo tenta reconhecer o serviço e o tipo de documento.
    O cartão apresenta identificação visual e opção de abrir o documento.

Não implementar integração direta com a API do Google Drive no MVP.

Não implementar upload ou armazenamento próprio de documentos.

O cartão guarda somente os dados necessários para apresentar e abrir o link.

O acesso ao documento continua dependendo das permissões configuradas no Google Drive. Compartilhar um cartão no Mural não concede automaticamente acesso ao documento.
Identificação de links

No MVP, o provedor é reconhecido a partir da URL.

O cartão exibe identificação do provedor, título e URL.

Quando o provedor não for reconhecido, o cartão deve continuar funcionando com um fallback de título e URL.

Metadados avançados, OpenGraph e oEmbed não fazem parte do MVP e ficam para etapa posterior.

Não baixar automaticamente conteúdo protegido.

Respeitar as condições de uso dos serviços externos.
4. Evento

Cartão destinado a compromissos e acontecimentos com data e horário.

Exemplos:

    Consultas médicas.
    Jantares.
    Festas.
    Casamentos.
    Reuniões.
    Compromissos familiares.

Campos:

    Título.
    Data e horário, ou período de dia inteiro.
    Horário de término opcional para eventos com horário.
    Localização opcional.
    Descrição ou observações.
    Identificador do evento correspondente no Google Calendar, quando sincronizado.
    Estado da integração com o Calendar.

Datas, horários e fuso horário

    Cada espaço possui um fuso horário compartilhado, configurável em Ajustes.
    Armazenar o fuso como identificador IANA em spaces.timezone; na criação do espaço, usar como padrão o fuso de quem o criou.
    A exibição dos horários dos eventos usa o fuso do espaço, igualmente para todos os participantes.
    Eventos com horário usam starts_at e ends_at como instantes (timestamptz); ends_at é opcional.
    Eventos de dia inteiro usam start_date e end_date (date), sem horários. A data final é inclusiva.
    Um evento é de horário ou de dia inteiro; não misturar os dois formatos no mesmo evento.
    Alterar o fuso do espaço muda a forma de exibir instantes, mas não altera os instantes já armazenados. Datas de eventos de dia inteiro não mudam com a alteração do fuso.
    Exemplo de identificador IANA: America/Cuiaba.

O cartão Evento também poderá receber etiquetas, cor e prioridade, como os demais cartões.
Integração com Google Calendar

A integração será configurada por espaço. Cada espaço poderá ter sua própria agenda compartilhada no Google Calendar, com participantes e permissões definidos no próprio Google.

A agenda é compartilhada entre os participantes do espaço conforme as permissões configuradas no Google. A forma de autorização usada pelo aplicativo permanece como decisão técnica pendente.

A integração será unidirecional:

Mural → Google Calendar.

Comportamento planejado:

    Criar um cartão Evento no Mural cria um evento na agenda compartilhada do espaço.
    Editar o cartão atualiza o evento correspondente.
    Arquivar o cartão não altera nem exclui o evento no Calendar.
    Enviar o cartão para a Lixeira não altera nem exclui o evento no Calendar.
    Restaurar o cartão da Lixeira não cria um segundo evento no Calendar.
    Esvaziar a Lixeira manualmente não altera nem exclui eventos no Calendar.
    Excluir manualmente e definitivamente um cartão individual deve perguntar se o usuário também deseja excluir o evento correspondente no Calendar.
    A exclusão manual deve oferecer as opções de excluir somente o cartão ou excluir o cartão e o evento do Calendar.
    Se a integração estiver indisponível, a exclusão externa deve ficar pendente ou ser registrada como erro, sem apresentar a operação como sincronizada.
    A limpeza automática da Lixeira não deve excluir o evento do Calendar, não deve abrir pergunta e não deve executar exclusão externa silenciosa. O cartão é removido do Mural; o compromisso permanece no Calendar.
    O aplicativo deverá guardar o identificador remoto do evento e usar operações idempotentes para evitar duplicações ou exclusões incorretas.
    Eventos criados offline ficam pendentes até haver conexão.
    O cartão continua salvo no Mural se a integração falhar.
    O estado da integração deve ser visível ao usuário.

Não implementar inicialmente:

    Sincronização bidirecional.
    Atualização automática no Mural de eventos alterados diretamente no Calendar.
    Eventos recorrentes.
    Convites externos.
    Criação de eventos nas agendas pessoais de cada participante separadamente.
    Exclusão automática de eventos externos na limpeza da Lixeira.

A integração com Google Calendar será desenvolvida em uma etapa posterior, depois da implementação e validação do Mural e de sua sincronização offline.

A autenticação e as credenciais da integração devem ser tratadas com segurança, sem expor segredos no código cliente.

Decisão pendente: definir a forma de autorização do aplicativo com o Google (OAuth de uma conta designada ou service account).
8. Propriedades comuns dos cartões

Todos os cartões devem ter:

    Identificador único.
    Identificador do espaço compartilhado.
    Título.
    Conteúdo específico do tipo.
    Tipo.
    Zero ou mais etiquetas.
    Cor opcional.
    Data de criação.
    Data de atualização.
    Data de arquivamento, quando aplicável.
    Data de entrada na Lixeira, quando aplicável.
    Estado anterior, para restauração do estado de arquivamento ou da Lixeira.
    Autor.
    Estado.
    Comentários.
    Indicador de prioridade.
    Indicador de fixação.
    Data da última atividade.

A criação deve ser rápida, sem obrigar preenchimento excessivo.

O editor deve adaptar seus campos ao tipo do cartão, evitando experiências completamente independentes.
9. Etiquetas e cores

    Um cartão pode ter várias etiquetas.
    Etiquetas são opcionais.
    Etiquetas funcionam como classificações e filtros, não como seções.
    Excluir uma etiqueta não exclui os cartões associados.
    A cor do cartão é independente das cores das etiquetas.
    Cartões sem etiquetas aparecem normalmente no Mural.
    Se o usuário criar um cartão enquanto filtra uma etiqueta, sugerir essa etiqueta automaticamente.

Os usuários podem criar, renomear, reordenar, colorir e excluir etiquetas no espaço atual.

    Os nomes das etiquetas devem ser únicos dentro do espaço, ignorando diferenças entre maiúsculas/minúsculas e acentos.
    Excluir uma etiqueta remove seus vínculos com cartões, mas não exclui nem altera os cartões.
    As associações de etiquetas permanecem com o cartão durante arquivamento, envio à Lixeira e restauração.
    A busca poderá filtrar cartões por etiqueta; o nome da etiqueta não entra na busca textual.

Etiquetas são compartilhadas apenas dentro do espaço ao qual pertencem. Cada espaço possui seu próprio conjunto de etiquetas; etiquetas não são compartilhadas entre espaços.
10. Comentários e atividade

    Comentários pertencem a cartões.
    Cartões e comentários pertencem ao espaço do cartão.
    Não existem salas de conversa ou mensagens independentes.
    Exibir autor e data/hora.
    Ordenação cronológica: mais antigos primeiro.
    Comentários não podem ser editados; somente o autor pode excluir os próprios.
    Comentários formam uma sequência única, sem respostas encadeadas ou threads.
    Comentários acompanham o cartão ao arquivar, enviar à Lixeira e restaurar.
    A exclusão definitiva do cartão remove seus comentários.
    Qualquer membro pode comentar; comentários são imutáveis e somente o autor pode excluir o próprio.

Distinguir:

    updated_at: última alteração no conteúdo ou propriedades.
    last_activity_at: última atividade, incluindo comentários.

Comentários atualizam last_activity_at, mas não updated_at.

A implementação deve considerar comentários criados offline e preservar sua identificação e autoria durante a sincronização.
Entrada e atividades dos cartões (decisão aprovada, modelo conceitual)

A Entrada é uma seção pessoal que apresenta acontecimentos dos espaços compartilhados do usuário, permitindo identificar novos cartões, cartões editados e cartões que receberam novos comentários. Ela destaca acontecimentos de outros participantes, não ações do próprio usuário, e o histórico permanece disponível mesmo depois de visualizado.

Modelo conceitual aprovado (2 tabelas novas; ainda não implementadas nem migradas):

    `card_activity`: registra acontecimentos compartilhados dos cartões. Campos conceituais: `id`, `space_id`, `card_id`, `actor_id`, `activity_type`, `comment_id` (opcional) e `created_at`. Tipos iniciais: `created`, `updated`, `commented`.
    `user_activity_state`: registra o acompanhamento individual de cada acontecimento. Campos conceituais: `user_id`, `activity_id`, `seen_at` e `dismissed_at` (previsto, caso seja mantida a possibilidade de dispensar uma atividade). PK composta `(user_id, activity_id)`; ausência de registro significa acontecimento ainda não visualizado por aquele usuário. O estado é individual e sincronizado entre os dispositivos do mesmo usuário.

Regras aprovadas:

    Cada acontecimento é registrado independentemente.
    O autor da ação não recebe a própria ação como novidade na Entrada.
    Visualizar um acontecimento não marca automaticamente outros acontecimentos do mesmo cartão.
    A Entrada conserva acontecimentos visualizados; visualização e dispensa são conceitos diferentes.
    O histórico é compartilhado; o estado de leitura é individual.
    A criação de atividades deve ser confiável e vinculada à operação que originou o acontecimento, sem depender de inserções arbitrárias do cliente.

A proposta anterior `card_views` foi substituída por `card_activity` + `user_activity_state` e não permanece como modelo concorrente em avaliação. Contagem: 12 tabelas do modelo anterior + 2 novas = 14 tabelas no modelo conceitual ampliado; as contagens reais implementadas no Supabase e publicadas nas Sync Streams não mudam (seguem 3 tabelas da POC).

Detalhamento no contrato relacional v1.0 (índices/constraints, FKs/cascatas, RLS, Sync Streams/filtros por usuário, criação transacional e paginação). Pendentes antes das migrations, sem inventar decisões: política de dispensa ("dismissed_at" reservado), períodos de retenção (histórico, após exclusão de cartões/comentários, recibos) e os tombstones já especificados (§2.16 da especificação); a idempotência anti-duplicidade está aprovada via `mutation_receipts` (v1.0.2) e a anti-ressurreição via `sync_tombstones` (v1.0.3), pendentes de integração real.

11. Fixação, prioridade e ordenação

Essas regras são aplicadas dentro de cada espaço, sem misturar cartões de espaços diferentes.

    Cartões fixados aparecem primeiro.
    Dentro dos fixados, ordenar por last_activity_at, mais recente primeiro.
    Depois, exibir os não fixados, também por atividade recente.
    Cartões prioritários continuam aparecendo no Mural.
    A tela Prioridades reúne cartões ativos marcados como prioritários.
    Comentar um cartão atualiza sua posição conforme a atividade.
    Cartões prioritários terão indicação visual discreta.

12. Arquivamento e Lixeira

Estados:

    active
    archived
    trash

Cada cartão pertence a um espaço. Arquivo e Lixeira são independentes por espaço.

Fluxo:

    Arquivar remove o cartão do Mural e das Prioridades do espaço e registra a data de arquivamento. O evento correspondente, se houver, permanece no Google Calendar.
    Excluir envia o cartão à Lixeira e registra a data de entrada. O evento correspondente, se houver, permanece no Google Calendar.
    Restaurar recupera o estado anterior (active ou archived) e preserva conteúdo, etiquetas, cor, prioridade, fixação e comentários.
    O prazo padrão de retenção é de 30 dias; é configurável por espaço.
    Ao expirar o prazo, o cartão e seus dados complementares são excluídos definitivamente pelo backend.
    A exclusão definitiva remove os dados dependentes do cartão, incluindo itens de lista, dados de link/evento, associações de etiquetas e comentários.
    A exclusão definitiva deve impedir que operações offline antigas recriem o cartão ou seus dados dependentes.
    Restaurar um Evento da Lixeira não cria um segundo evento no Google Calendar.
    A Lixeira é compartilhada entre os participantes do espaço.

Prazo padrão de permanência na Lixeira: 30 dias.

O prazo é configurável nos Ajustes e compartilhado pelo espaço.

Deve ser possível:

    Restaurar cartões.
    Excluir definitivamente um cartão.
    Esvaziar a Lixeira.
    Receber aviso antes de reduzir o prazo quando isso puder causar exclusões definitivas.

Exclusão definitiva de Eventos

    Antes de excluir manualmente e definitivamente um Evento, perguntar se o usuário também deseja excluir o evento correspondente do Google Calendar.
    Oferecer as opções de excluir somente o cartão ou excluir o cartão e o evento do Calendar.
    Se a integração estiver indisponível, informar que a exclusão externa está pendente ou não pôde ser concluída, sem apresentar falsamente a operação como sincronizada.
    Usar o identificador remoto do evento e operações idempotentes para evitar duplicações ou exclusões incorretas.
    Se o cartão for removido antes de a exclusão externa ser concluída, manter apenas os registros técnicos mínimos necessários para concluir ou reportar a falha, sem conservar indefinidamente dados pessoais desnecessários.

Esvaziamento manual da Lixeira

    Esvaziar a Lixeira manualmente remove os cartões do Mural, mas não exclui eventos do Google Calendar.
    A interface deve deixar explícito que os eventos correspondentes permanecem no Calendar, sem exclusão externa silenciosa.
    A exclusão manual e definitiva de um Evento individual continua oferecendo a pergunta sobre excluir também o evento do Calendar.

Limpeza automática da Lixeira

A limpeza automática da Lixeira não deve excluir o evento do Google Calendar.

    Após o prazo de retenção, o cartão será removido definitivamente do Mural.
    O compromisso continuará no Google Calendar.
    A limpeza automática não deverá abrir uma pergunta, pois ocorre sem interação do usuário.
    Não executar exclusão externa silenciosa.
    Se necessário, manter registros técnicos mínimos para evitar inconsistências, sem conservar indefinidamente dados pessoais desnecessários.

Essa regra é intencional: somente a exclusão manual e explícita de um Evento individual poderá solicitar a exclusão do evento externo.

A limpeza automática deverá ser executada de forma segura no backend. Cartões arquivados não expiram por essa regra; a retenção se aplica aos cartões na Lixeira.
13. Busca

A busca é restrita ao espaço atual e considera os cartões ativos no contexto do Mural e das Prioridades. Cartões arquivados e na Lixeira aparecem apenas nas respectivas telas de Arquivo e Lixeira, não nos resultados normais do Mural.

Campos pesquisáveis:

    Texto / Anotação: título e conteúdo.
    Lista: título e texto dos itens.
    Link: título, descrição e URL.
    Evento: título, descrição/observações e localização.

Requisitos:

    Ignorar diferenças entre maiúsculas/minúsculas e acentos.
    Funcionar com os dados disponíveis localmente, inclusive offline.
    Respeitar o espaço atual e as permissões do usuário.
    Permitir combinar filtros por tipo de cartão, etiqueta e estado, nos contextos em que esses estados são exibidos.
    Etiquetas funcionam como filtro, não como conteúdo da busca textual.
    Comentários não fazem parte da busca textual no MVP.

14. Interface e experiência

    Mobile-first e responsiva.
    Mural com aparência de mural físico e simplicidade de navegação.
    Cartões com cantos discretos e cores suaves.
    Cor neutra por padrão.
    Cabeçalho compacto.
    Seletor de espaço no cabeçalho, com indicação clara do espaço atual.
    Barra inferior persistente nas telas principais.
    Botão flutuante de criação.
    Detalhes de cartão em tela própria no celular.
    Grade masonry automática.
    Não usar posicionamento manual de cartões.
    Tema claro, escuro ou automático.
    Densidade confortável ou compacta.
    A interface deve deixar claro em qual espaço o usuário está e não misturar dados entre espaços.

O cartão Evento deverá ter uma apresentação visual própria, destacando data e horário.

O cartão Link deverá apresentar identificação do provedor reconhecido pela URL, título e URL, com fallback quando o provedor não for reconhecido. Prévias visuais e metadados avançados ficam para etapa posterior.
15. Navegadores, PWA e funcionamento offline

Ambientes de destino:

    Zen Browser no Fedora (base Firefox):
        O aplicativo deverá funcionar normalmente.
        A leitura e a escrita local deverão funcionar.
        A persistência dos dados deverá ser testada.
        O funcionamento offline deverá ser testado.
        Não é obrigatório instalar o PWA pelo Zen Browser.

    Google Chrome no Fedora:
        O aplicativo deverá funcionar normalmente.
        A instalação como PWA deverá ser suportada.
        A abertura em janela própria deverá ser testada.
        O funcionamento offline e a persistência local deverão ser testados.

    Google Chrome no Android:
        O aplicativo deverá funcionar normalmente.
        A instalação como PWA deverá ser suportada.
        O funcionamento offline e a persistência local deverão ser testados em dispositivo real.

Não exigir instalação pelo Firefox ou Zen Browser no Linux.

Diferenciar claramente:

    compatibilidade do aplicativo no navegador;
    instalação como PWA;
    disponibilidade da interface offline;
    persistência real dos dados locais;
    sincronização quando a conexão retornar.

A instalação do PWA, por si só, não comprova que os dados estão disponíveis offline.

A aplicação deverá:

    Abrir em janela própria quando instalada no Google Chrome.
    Disponibilizar a casca da aplicação offline.
    Manter dados locais persistentes, respeitando os limites do navegador.
    Implementar estratégia de atualização segura.
    Exibir estado de conexão e sincronização.
    Respeitar a associação do usuário aos espaços.

O funcionamento offline dos dados depende do banco local e do mecanismo de sincronização, não apenas do service worker.

Testar especialmente:

    Zen Browser no Fedora.
    Google Chrome no Fedora.
    Google Chrome no Android em dispositivo real.
    Persistência local após fechar e reabrir o aplicativo.
    Funcionamento em modo avião.
    Retorno da conexão e sincronização.
    Isolamento de dados entre múltiplos espaços.
    Comportamento em navegação privada, documentando as limitações de persistência.

16. Segurança

    Nunca expor chaves secretas no código cliente.
    Não utilizar chave service_role no navegador.
    Utilizar políticas RLS no Supabase.
    Garantir que cada participante acesse somente os espaços aos quais pertence, em todas as tabelas e consultas.
    Aplicar RLS e Sync Streams por espaço, sem consultas globais que misturem espaços.
    Não conceder acesso por convite antes do aceite da conta autenticada correspondente ao e-mail convidado.
    Logout ou troca de conta deve limpar os dados locais associados à conta antes de abrir outra conta.
    Ao detectar revogação de acesso a um espaço, remover os dados locais daquele espaço e descartar as operações pendentes daquele espaço que já não podem ser autorizadas; os demais espaços permanecem disponíveis.
    Se o dispositivo estiver offline, a revogação só poderá ser conhecida quando houver reconexão. Não prometer remoção remota imediata de dados que ainda não receberam a atualização.
    Se a sessão expirar enquanto o dispositivo estiver offline, manter os dados locais e permitir operações locais; suspender o envio/sincronização até a autenticação ser renovada.
    Alinhar permissões do banco e regras de sincronização PowerSync.
    Proteger credenciais OAuth do Google.
    Não desativar regras de segurança para facilitar testes.
    Validar permissões com pelo menos dois usuários distintos e mais de um espaço.

17. Regras para agentes de IA

    Leia este arquivo antes de implementar funcionalidades.
    Preserve as decisões de produto registradas.
    Não invente funcionalidades sem consultar o usuário.
    Não altere dependências ou arquitetura sem explicar o motivo.
    Prefira implementações pequenas e incrementais.
    Explique mudanças importantes em linguagem acessível.
    Não esconda erros com soluções improvisadas.
    Não introduza dados fictícios na aplicação final.
    Mantenha componentes e responsabilidades organizados.
    Considere acessibilidade e responsividade.
    Nunca exponha chaves secretas ou credenciais.
    Escreva ou atualize testes para comportamentos importantes.
    Execute verificações pertinentes após as alterações.
    Antes de grandes mudanças, apresente um plano e aguarde aprovação.

18. Método de trabalho

O desenvolvimento será incremental.

Para cada tarefa:

    Examinar a estrutura existente.
    Explicar o objetivo e o plano.
    Identificar arquivos que serão alterados.
    Implementar apenas o escopo aprovado.
    Executar verificações e testes.
    Resumir o que foi feito e explicar os conceitos novos.

O usuário está aprendendo programação durante o desenvolvimento. Priorize explicações claras e evite decisões técnicas opacas ou desnecessariamente complexas.
19. Prioridades de desenvolvimento
MVP — núcleo do aplicativo

    Mural masonry.
    Cartões Texto, Lista e Link.
    Cartões Evento em sua estrutura local, sem integração inicial com Google Calendar.
    Criação e edição de cartões.
    Etiquetas e múltiplas classificações.
    Cartões sem etiquetas.
    Filtros e busca por título e conteúdo, incluindo itens de listas, descrição e localização de Eventos, e título e descrição de Links.
    Identificação do provedor de Links pela URL, com título, URL e fallback.
    Comentários.
    Cores independentes das etiquetas.
    Fixação.
    Prioridades.
    Arquivamento e restauração.
    Lixeira com prazo configurável.
    Múltiplos espaços independentes desde a primeira versão: criação, alternância, participantes, etiquetas, cartões, arquivo, lixeira e configurações por espaço.
    Convites por e-mail associados a um espaço, com validade de 7 dias.
    Administração de participantes conforme as regras da Seção 5.
    Isolamento de dados entre espaços e permissões verificadas por espaço.
    Sincronização multiusuário.
    Indicadores visuais de alterações de outros participantes e avisos internos importantes, sem push ou e-mail.
    Entrada pessoal de acontecimentos dos cartões (`card_activity` + `user_activity_state`): modelo conceitual aprovado, ainda não implementado nem migrado; detalhamento técnico pendente antes das migrations.
    Funcionamento offline.
    Interface responsiva.
    PWA instalável no Google Chrome no Fedora e no Android; funcionamento no Zen Browser no Fedora, sem exigir instalação.

Etapas posteriores

    Integração com Google Calendar por espaço.
    Criação e atualização de eventos na agenda compartilhada do espaço.
    Tratamento de eventos pendentes e falhas de sincronização.
    Prévias avançadas de links, incluindo OpenGraph, oEmbed e metadados.
    Recebimento de links pelo menu de compartilhamento do Android.
    Melhorias na busca.
    Notificações push ou por e-mail e central de notificações.
    Histórico de alterações.
    Gerenciamento aprimorado de eventos.

Fora do escopo atual

    Armazenamento próprio de documentos e imagens.
    Cartões do tipo Arquivo.
    Upload de documentos para o Mural.
    Integração direta com a API do Google Drive.
    Sincronização bidirecional com Google Calendar.
    Exclusão externa de eventos do Google Calendar ao esvaziar a Lixeira ou na limpeza automática.
    Convites por link público.
    Organizações, times hierárquicos ou permissões complexas.
    Mensagens independentes ou salas de conversa.
    Gerenciamento complexo de projetos, subtarefas ou responsáveis.
    Eventos recorrentes e convites externos no primeiro estágio da integração com Calendar.

19.1 Regras obrigatórias de execução com OpenCode

Antes de solicitar qualquer tarefa ao OpenCode:

    Atualizar este AGENTS.md com o estado, decisões, restrições e critérios de aceite relevantes para a tarefa.
    Conferir a consistência com os documentos em docs/, especialmente CONTEXTO_MESTRE_MURAL_COMPARTILHADO.md, STATUS_IMPLEMENTACAO.md, RELATORIO_POC_REVOGACAO_POWERSYNC.md e ESPECIFICACAO_TECNICA_CONSOLIDADA.md.
    Se houver divergência, resolvê-la explicitamente antes de delegar; não escolher silenciosamente uma versão antiga.
    Preparar um prompt delimitado, com objetivo, arquivos/áreas permitidos, proibições, testes e resultado esperado.
    Pedir ao OpenCode para não alterar serviços externos, infraestrutura, secrets ou produção, salvo autorização específica.
    Revisar o diff e executar os testes apropriados antes de considerar a tarefa concluída.

Tomar decisões técnicas convencionais, seguras e reversíveis sem interromper o usuário. Perguntar apenas quando houver impacto sensível em segurança, privacidade, custos, infraestrutura, perda de dados ou mudança substancial de produto. Não pedir aprovação para detalhes rotineiros de implementação.

19.2 Ambientes autorizados

    Desenvolvimento Supabase autorizado: projeto `Mural-teste`, reutilizado como ambiente ativo de desenvolvimento (a POC realizada permanece preservada como histórico — relatórios, migrations, evidências e decisões).
    Desenvolvimento PowerSync autorizado: Mural-POC / Development (instância existente, continua em uso).
    Esta autorização não inclui produção, criação/contratação de serviços, alteração de plano, mudança de segredos, exclusão destrutiva de dados nem operações fora desses dois ambientes. O projeto Supabase `Nós` permanece absolutamente fora do escopo.
    Estratégia de ambientes vigente (decisão aprovada em 15/12/2026, substituindo a da Tarefa 7.6): **não** será criado um projeto `Mural-Desenvolvimento`; as próximas implementações de schema, migrations, RLS, RPCs, Sync Streams e uploader serão feitas incrementalmente no próprio `Mural-teste`, mediante autorizações específicas para alterações externas. A meta de custo permanece **R$ 0/mês**, priorizando exclusivamente os planos gratuitos e respeitando seus limites e termos — sem contratar serviços, alterar planos ou assumir custos. `Mural-Produção` será um projeto independente, criado somente após a validação do desenvolvimento e autorização específica; produção recebe as migrations versionadas e validadas em desenvolvimento, nunca cópia manual do banco experimental. Desenvolvimento e produção terão credenciais, configurações e dados independentes.
    Development Tokens foram usados temporariamente na POC; não habilitar como mecanismo de autenticação do aplicativo. Desabilitar antes de produção.
    Nunca expor service_role, senha do banco, JWT secret, token de convite ou chave privada no cliente, em logs, commits ou documentação compartilhada.

20. Decisões técnicas ainda pendentes

As decisões de produto registradas nas demais seções são consideradas aprovadas. Esta lista contém somente questões que ainda exigem validação técnica ou escolha antes da etapa correspondente.

    Forma de autorização da integração futura com Google Calendar: OAuth de uma conta designada ou service account.
    Hospedagem do PowerSync Service: PowerSync Cloud está escolhida para desenvolvimento (Mural-POC / Development). Antes de produção, revisar limites, disponibilidade, região e custos; auto-hospedagem permanece alternativa futura, não bloqueia o desenvolvimento.
    Interface definitiva de criação e edição de cartões: o contrato de upload foi validado por HTTP nas Tarefas 7.9.6–7.9.9 (migration `20261214210000` aplicada, Edge Function `upload-crud` v1 ativa no `Mural-teste`, matriz T01–T12 aprovada) e a integração ponta a ponta no PWA real foi validada na Tarefa 7.10 para a fatia `cards` (E01–E06 aprovados: criação/edição, offline→reconexão, quarentena multi-espaço, rejeição permanente, download por outro usuário e duas abas sem duplicação; ressalvas no relatório final da 7.10). A interface definitiva de cartões de texto foi implementada na Tarefa 8.2 (criar/editar/excluir pela API local do PowerSync, com a escrita também exercitada pelo mecanismo temporário DEV, que permanece para diagnóstico); demais tipos de cartão seguem pendentes das tabelas filhas. A escrita valida JWT, associação, autoria e invariantes no servidor; nunca usar service_role no cliente.
    Implementação e validação real da expansão das Sync Streams além das três tabelas da POC (estratégia por tabela especificada no contrato relacional v1.0, incluindo `card_activity` por espaço e `user_activity_state` filtrado pelo usuário), com validação da remoção de dados e operações pendentes no cliente real. A POC de três tabelas já validou o princípio de autorização e revogação após sincronização; as contagens reais implementadas/publicadas seguem 3 até as expansões serem efetivamente implantadas.
    Expansão dos tombstones às demais entidades: a estratégia está implementada e validada para `cards` na fatia do uploader (tombstone na exclusão definitiva + bloqueio de ressurreição, Tarefas 7.9.8–7.10); restam os demais tipos (`spaces`, `card_list_items`, `labels`, `comments`) e a proteção contra operações offline antigas nesses fluxos.
    Política de confirmação de e-mail e recuperação de conta no ambiente Supabase; a autenticação inicial por e-mail e senha já está implementada no cliente.
    Detalhes de aceitação de convites, visibilidade dos convites e normalização de e-mails.
    Estratégia técnica de normalização de busca sem acentos, consistente entre cliente, SQLite e Postgres.
    Estratégia de ordenação de itens de lista e etiquetas; a reordenação concorrente de uma lista deverá aplicar a última ordem completa processada pelo servidor.
    Estratégia de PWA, cache e atualização segura da casca offline.
    Migrações do schema local do PowerSync e comportamento em atualizações do aplicativo.
    Envio de e-mails de convite em produção (SMTP próprio ou serviço externo).
    Agendamento e execução segura da limpeza automática da Lixeira no backend.
    Estratégia de testes de sincronização em navegadores/dispositivos reais, já que jsdom não implementa OPFS.
    Manutenção do prefixo /mural/ ou uso da raiz do domínio na Vercel.
    Pendências restantes do contrato relacional v1.0: expandir para as demais entidades os mecanismos já integrados e validados no upload real da fatia `cards` (`mutation_receipts`, `sync_tombstones` e identidade global da operação no PowerSync, gates 7.9.6–7.9.9); o algoritmo de equivalência da normalização (etiquetas/e-mails, experimento 7.8) continua sem algoritmo aprovado; e a expansão do modelo e a validação das demais tabelas (incl. rejeição seletiva e sincronização completas) continuam pendentes. Já decididos na 7.7: dispensa adiada pós-MVP (`dismissed_at` reservado), retenções (atividades=com cartão, convites terminais 30d, recibos/tombstones indefinidos), Lixeira 1–365d, cores hex, HMAC de convites, visibilidade a membros sem hash, limites textuais, assinaturas das RPCs de exclusão e arquivado≈ativo × lixeira só-restaura (detalhes em `docs/RELATORIO_DECISOES_TAREFA_7_7.md`). Índices, FKs/cascatas, RLS, streams/filtros, criação transacional e paginação da Entrada já estão detalhados no contrato v1.0; `card_views` foi substituída e não é alternativa vigente.

Decisões como criação de espaço somente online, fuso horário por espaço, tipos de data de Evento, regras de comentários, etiquetas, estados da Lixeira e política de conflitos já estão definidas neste documento e não devem voltar à lista de pendências.
21. Estado da implementação e validações
21.1 Prova de conceito de persistência local (concluída)

A prova de conceito isolada em /diagnostico-persistencia cumpriu o objetivo
de validar SQLite local com PowerSync Web sobre OPFS, sem Supabase, PowerSync
Cloud ou autenticação. A tabela test_records é localOnly e não entra na
fila de sincronização.

Validação realizada em Chrome Android real, com HTTPS local via mkcert:

    contexto seguro reconhecido;
    OPFS suportado e acessível;
    Web Worker disponível;
    criação de registro e leitura após atualizar a lista;
    dados preservados após recarregar a página;
    dados preservados após fechar e reabrir a guia;
    dados preservados após fechar completamente e reabrir o Chrome.

Limitações confirmadas:

    navigator.storage.persist() não foi concedido no Android; os dados podem
    ser descartados pelo navegador sob pressão de armazenamento;
    a validação não cobre Supabase, PowerSync Service, autenticação,
    sincronização, multiusuário, múltiplos espaços, múltiplas abas, busca,
    migrações de schema nem casca offline;
    não foi validado o funcionamento offline do aplicativo completo; a prova de
    conceito não possui service worker.

A rota /diagnostico-persistencia, a tela, a tabela test_records e o módulo
src/persistence-poc/ são temporários. Devem ser removidos quando a
persistência real estiver implementada e validada, sem manter dados técnicos
na aplicação final.
21.2 POC integrada Supabase + PowerSync (concluída no escopo mínimo)

Ambientes utilizados:

    Supabase Cloud: projeto descartável Mural-teste.
    PowerSync Cloud: projeto Mural-POC, instância Development.
    Schema limitado às tabelas spaces, space_members e cards.
    Migração: supabase/migrations/20261211190000_revocation_poc_schema.sql.
    Sync Streams: supabase/powersync/revocation_poc_streams.yaml.
    Testes de segurança SQL: supabase/tests/revocation_poc_security.sql.

Validado no escopo da POC:

    autenticação PowerSync com JWT real emitido pelo Supabase Auth/JWKS;
    filtros de Sync Streams derivados de space_members e auth.user_id();
    usuário recebe somente espaços dos quais é membro;
    remoção da associação remove dados replicados após o dispositivo sincronizar;
    outros espaços autorizados do mesmo usuário permanecem disponíveis;
    testes SQL T01–T13 aprovados e publicação limitada às três tabelas da POC.

Limitações: a POC em si não valida a integração no React/PWA, escrita do cliente, operações offline pendentes durante revogação, sessão/renovação/logout/troca de conta, dispositivo offline até reconectar, schema completo nem produção. A validação posterior da Tarefa 4 (Seção 21.3) comprovou download/leitura de espaços no PWA real, sem completar essas outras validações. Development Tokens foram temporariamente habilitados para diagnóstico e não devem ser usados como autenticação do app.

A POC integrada não substitui a POC local OPFS nem a POC de revogação com backend simulado. Preservar as três até a implementação real estar validada.

21.3 Tarefa 4 e validação manual real no PWA (13/12/2026)

Concluído e validado:

    Consulta reativa de espaços, `SpacesProvider`, estado global do espaço selecionado, `SpaceSwitcher` funcional e `MuralPage` identificando o espaço atual.
    Diagnóstico local disponível apenas em desenvolvimento.
    API utilizada: `getAll` e `watchWithCallback` do `@powersync/web` 2.7.2.
    Testes automatizados: 118 testes em 17 arquivos aprovados; typecheck, lint e build aprovados.

Validação manual real — usuário A, UUID `46622739-7849-4ac8-938b-42292acbd320`:

    SQLite OPFS: `spaces: 2`, `space_members: 2`, `cards: 2`.
    Espaços recebidos: `POC - Compartilhado` e `POC - Privado A`.
    PowerSync em estado `synced`, `hasSynced = true`; os dois espaços apareceram no seletor e a alternância funcionou.

Validação manual real — usuário B, UUID `4e24eff8-cd81-446a-af06-ed481865783f`:

    Inicialmente B não era membro de nenhum espaço. Uma associação de teste ao espaço `POC - Compartilhado`, papel `member`, foi adicionada diretamente no Supabase `Mural-teste` por operação administrativa, sem implementar fluxo de convites; não é funcionalidade do aplicativo nem RPC de convite.
    SQLite OPFS após sincronização: `spaces: 1`, `space_members: 2`, `cards: 1`.
    PowerSync em estado `synced`, `hasSynced = true`; B recebeu somente `POC - Compartilhado`, `POC - Privado A` não apareceu, o seletor atualizou automaticamente sem recarregar a página e o usuário A continuou com acesso aos dois espaços.
    Conclusão registrada: isolamento por usuário e filtragem de espaços autorizados foram validados no PWA real, no escopo download-only das três tabelas da POC.

Persistência local nesta validação: o navegador concedeu `navigator.storage.persist()`; OPFS estava ativo e acessível, com Web Worker disponível. Não está validada a persistência após fechar e reabrir completamente o navegador; esse teste continua pendente.

Continuam pendentes: fechar/reabrir o navegador e confirmar os dados; revogação de participação no PWA real; logout e troca de conta em situações de sincronização; comportamento com operações offline pendentes; criação/edição com upload. Os resultados da POC de revogação no Sync Test não substituem essas validações no aplicativo.

21.4 Ambiente de desenvolvimento e produção

    O HTTPS local com mkcert foi usado exclusivamente para testes no Android.
    Certificados e chaves ficam em .cert/, não são versionados e não fazem
    parte do produto final.
    A hospedagem planejada é a Vercel, com HTTPS fornecido pela plataforma. A
    configuração ainda não foi feita.
    Tailscale e OpenToDo não fazem parte do fluxo de desenvolvimento do Mural.

22. Modelo de dados planejado (não implementado)

Esta seção registra o modelo funcional e a arquitetura-alvo; não significa que o schema definitivo esteja implementado. A POC real de três tabelas está implementada e validada no escopo descrito na Seção 21 e no relatório em docs/.
22.1 Relação entre PowerSync, SQLite local e Supabase

    O Supabase PostgreSQL é a fonte da verdade dos dados compartilhados.
    O PowerSync Service distribui as mudanças do Postgres aos dispositivos e aplica as Sync Streams por usuário e espaço.
    O SQLite local em OPFS é a cópia de trabalho do aplicativo. A interface lê e grava sempre no banco local.
    Escritas entram na fila persistente do PowerSync e são enviadas ao backend do aplicativo, que valida o JWT e grava no Supabase.
    O backend de upload não pode confiar em space_id, autoria ou timestamps enviados pelo cliente.
    RLS protege acessos diretos ao Supabase; as Sync Streams protegem o download; o endpoint de upload protege a escrita. As três camadas são necessárias.

22.2 Tabelas planejadas

O modelo conceitual ampliado contém 14 tabelas: as 12 tabelas do modelo anterior acrescidas de 2 tabelas conceituais aprovadas para a Entrada (contrato relacional v1.0, versão 1.1.0; conferir docs/ESPECIFICACAO_TECNICA_CONSOLIDADA.md). As 12 anteriores são a referência histórica aprovada antes da decisão da Entrada; as 2 novas ainda não estão implementadas nem migradas, e as contagens reais implementadas no Supabase/publicadas nas Sync Streams seguem as 3 tabelas da POC:
Tabela	Finalidade	Campos/observações principais
profiles	Dados de exibição dos usuários	id igual a auth.users.id, display_name, avatar_url, created_at
spaces	Espaços compartilhados	id, name, created_by, timezone, created_at
space_members	Participantes de cada espaço	space_id, user_id, role, joined_at; chave primária composta
space_settings	Configurações compartilhadas	Uma linha por espaço; retenção da Lixeira e preferências compartilhadas
space_invites	Convites por e-mail	Token armazenado como hash, validade, criador e estado; backend only, não incluir nas Sync Streams do cliente
cards	Dados comuns dos cartões	id, space_id, type, title, body, state, previous_state, prioridade, fixação, cor, autor e timestamps
card_list_items	Itens dos cartões Lista	id, card_id, space_id, texto, marcação e posição
card_links	Dados dos cartões Link	card_id, space_id, URL, provedor e descrição; o título fica exclusivamente em cards.title
card_events	Dados dos cartões Evento	card_id, space_id, starts_at, ends_at ou start_date, end_date, localização e observações
labels	Etiquetas do espaço	id, space_id, nome, cor e posição; nomes únicos após normalização
card_labels	Vínculo entre cartões e etiquetas	card_id, label_id, space_id; relação N:N dentro do mesmo espaço
comments	Comentários dos cartões	id, card_id, space_id, autor, conteúdo e timestamps
card_activity	(NOVA, conceitual aprovada — Entrada) Acontecimentos compartilhados dos cartões	id, space_id, card_id, actor_id, activity_type (created/updated/commented), comment_id opcional, created_at
user_activity_state	(NOVA, conceitual aprovada — Entrada) Acompanhamento individual dos acontecimentos	user_id, activity_id, space_id (FK composta para card_activity, v1.0.1), seen_at NOT NULL do servidor, dismissed_at previsto/reservado; PK composta (user_id, activity_id); ausência de registro = ainda não visualizado

Dados específicos de Lista, Link e Evento ficam em tabelas próprias, não em colunas genéricas ou JSONB de cards. cards.body armazena o conteúdo do tipo Texto/Anotação. card_links e card_events mantêm os dados específicos de seus tipos. O título de todo cartão, inclusive Link, existe somente em cards.title; card_links não possui título próprio.

Não haverá tabela de arquivos nem uso de Supabase Storage no MVP.
22.3 Invariantes e decisões de modelagem

    IDs UUID gerados no cliente para permitir criação offline.
    space_id repetido nas tabelas filhas para simplificar Sync Streams e RLS.
    Usar chaves estrangeiras compostas quando necessário para impedir vínculos entre registros de espaços diferentes.
    space_id, autoria e identificadores de criação são imutáveis após a criação, salvo operação explícita e autorizada de transferência de propriedade do espaço.
    updated_at e last_activity_at são definidos pelo servidor; comentário atualiza last_activity_at, mas não updated_at do cartão.
    Estados válidos dos cartões: active, archived e trash; previous_state registra o estado recuperável.
    Um cartão possui um tipo; quando o tipo exige dados complementares, deve existir exatamente um registro correspondente em card_list_items (múltiplos itens), card_links (um por cartão) ou card_events (um por cartão), conforme o tipo. A consistência deve ser garantida no banco/transação.
    Eventos com horário usam starts_at/`ends_at` (timestamptz); eventos de dia inteiro usam start_date/`end_date` (date), com data final inclusiva.
    Nomes de etiquetas são únicos por espaço após normalização que ignora caixa e acentos.
    Busca textual normalizada deve permitir ignorar caixa e acentos nos campos definidos na Seção 13.
    Exclusão definitiva deve remover dados dependentes e manter mecanismo técnico (tombstone ou equivalente) para impedir ressurreição por operações antigas.
    Operações enviadas novamente devem ser idempotentes por identificador de operação.
    Timestamps de negócio devem ser determinados pelo servidor, não confiados ao relógio do dispositivo.
    localOnly fica restrito à prova de conceito; tabelas reais serão sincronizadas conforme as regras de autorização.
    A estratégia concreta de triggers, constraints, índices, posições e migrações será definida durante a implementação e validada com testes.
    Entrada: histórico compartilhado em `card_activity` e estado de leitura individual em `user_activity_state` (sincronizado entre dispositivos do mesmo usuário); cada acontecimento é independente, o autor não recebe a própria ação como novidade, visualizar um acontecimento não marca outros do mesmo cartão, o histórico é conservado após visualizado, e visualização e dispensa são conceitos diferentes.
    Entrada: a criação de atividades deve ser confiável e vinculada à operação que originou o acontecimento, sem depender de inserções arbitrárias do cliente.
22.4 Entrada e atividades dos cartões (modelo conceitual aprovado; não implementado)

A Entrada é uma seção pessoal que apresenta acontecimentos dos espaços compartilhados, permitindo identificar novos cartões, cartões editados e cartões com novos comentários. Destaca acontecimentos de outros participantes — não as ações do próprio usuário — e o histórico permanece disponível mesmo depois de visualizado. O histórico é compartilhado; o estado de leitura é individual.

Modelagem conceitual aprovada (2 tabelas novas, ainda não implementadas nem migradas):

    `card_activity`: acontecimentos compartilhados dos cartões. Campos conceituais: `id`, `space_id`, `card_id`, `actor_id`, `activity_type`, `comment_id` (opcional) e `created_at`. Tipos iniciais: `created`, `updated`, `commented`.
    `user_activity_state`: acompanhamento individual dos acontecimentos. Campos conceituais: `user_id`, `activity_id`, `seen_at` e `dismissed_at` (previsto, caso seja mantida a possibilidade de dispensar uma atividade). PK composta `(user_id, activity_id)`; ausência de registro significa que o usuário ainda não visualizou o acontecimento. O estado de visualização é individual e sincronizado entre dispositivos do mesmo usuário.

Regras aprovadas: cada acontecimento é registrado independentemente; o autor da ação não recebe a própria ação como novidade na Entrada; visualizar um acontecimento não marca automaticamente outros do mesmo cartão; a Entrada conserva acontecimentos visualizados; visualização e dispensa são conceitos diferentes; a criação de atividades deve ser confiável e vinculada à operação que originou o acontecimento, sem depender de inserções arbitrárias do cliente.

Substituição: a proposta anterior `card_views` foi substituída por `card_activity` + `user_activity_state` e não permanece como alternativa vigente nem como modelo concorrente em avaliação. A pergunta pendente associada à proposta antiga (reset do estado visualizado após edição) não se aplica ao novo modelo, em que cada acontecimento é independente.

Contagem: 12 tabelas do modelo anterior + 2 novas tabelas conceituais da Entrada = 14 tabelas no modelo conceitual ampliado. As contagens de tabelas efetivamente implementadas no Supabase e publicadas nas Sync Streams não mudam (seguem 3, da POC) e não incluem as duas novas tabelas.

O contrato relacional v1.0 detalha índices/constraints, FKs/cascatas, RLS, Sync Streams/filtros, criação transacional e paginação. Permanecem pendentes antes das migrations: os períodos de retenção ainda não decididos (histórico de atividades segue a vida do cartão; convites terminais purgados em 30d e recibos indefinidos inicialmente — decisões 7.7) e a integração/validação real dos mecanismos aprovados. A idempotência via `mutation_receipts` e a anti-ressurreição via `sync_tombstones` estão aprovadas (backend-only, fora das 14 e das streams), pendentes apenas de integração/validação real no upload. Não criar migration, tabela, SQL, RLS, RPC, Sync Stream ou código para a Entrada por esta decisão conceitual.

23. Fases de implementação
Fase 0 — Contratos técnicos e validação

    Validar na documentação oficial atual o contrato de upload, Sync Streams, revogação e migrações do PowerSync.
    Fechar os detalhes técnicos ainda pendentes na Seção 20, preservando as decisões de produto já aprovadas.
    Registrar os contratos de escrita, idempotência, rejeição de operações inválidas e tombstones.
    Conclusão: contratos técnicos documentados e plano de testes definido, sem implementação de serviços.

Fase 1 — Schema no Supabase, RLS e Sync Streams

    Migrações com tabelas, índices, triggers, função de associação, políticas RLS
    e RPCs para criar espaço e aceitar convite.
    Streams filtradas pela associação do usuário, sem aceitar space_id
    arbitrário do cliente.
    Validação com dois usuários e dois espaços.
    Conclusão: isolamento comprovado, sem alterações no aplicativo.

Fase 2 — Schema local e camada de dados no cliente

    Schema PowerSync real, banco local novo e repositórios tipados.
    Todo repositório exige space_id explícito.
    Conclusão: CRUD local no OPFS, sem migrar os dados técnicos da prova de
    conceito.

Fase 3 — Integração PowerSync e leitura sincronizada

    Conectar o cliente PowerSync ao Supabase Auth já implementado, usando o JWT
    atual da sessão e o Authenticator separado quando aplicável
    à versão instalada do SDK. Nesta etapa, iniciar com download-only: schema local
    para as três tabelas validadas, conexão singleton, isolamento do banco local
    por usuário e limpeza segura no logout.
    Espaços reais no seletor e primeiros dados sincronizados.
    Conclusão: dois usuários do mesmo espaço veem os mesmos dados; usuários de
    outros espaços não veem nada; logout/troca de conta não expõe dados locais
    da conta anterior.

Fase 4 — Escrita offline e upload

    Endpoint de upload com validação de JWT, associação e invariantes.
    Cartões Texto e Lista, além de comentários.
    Conclusão: criar e editar offline, reconectar e sincronizar sem duplicar
    operações. (Gate E2E do uploader para a fatia `cards` **concluído** na
    Tarefa 7.10 em 15/12/2026 — ver registro operacional abaixo; a fase como
    um todo segue aberta para as demais funcionalidades.)

Fase 5 — Demais funcionalidades do MVP

    Cartões Link e Evento, busca, prioridades, fixação, arquivo, lixeira,
    retenção, convites e configurações por espaço.
    Conclusão: fluxos do MVP validados com dois usuários e mais de um espaço.

Fase 6 — Offline real e remoção da prova de conceito

    PWA, service worker, casca offline e estratégia de atualização.
    Testes em modo avião, múltiplas abas e perda de acesso a espaço.
    Remoção de /diagnostico-persistencia, src/persistence-poc/ e
    test_records.
    Conclusão: aplicativo opera offline sem depender da prova de conceito.

A integração com Google Calendar permanece para etapa posterior.
24. Riscos técnicos e diretrizes de sincronização
Risco	Gravidade	Mitigação
Aplicativo não abre offline por falta de service worker	Alta	Implementar PWA antes de validar offline de ponta a ponta
Upload com service_role mal validado permitir acesso indevido	Crítica	JWT do usuário, validação no backend, RLS e RPCs; nunca service_role no cliente
Sync Stream mal configurada vazar dados entre espaços	Crítica	Streams baseadas na associação; testes com dois usuários e dois espaços
RLS recursiva ou incompleta em space_members	Alta	Função security definer com search_path fixo e testes negativos
Revogação de acesso não remover dados locais ou operações pendentes	Alta	Ao detectar revogação, limpar apenas o espaço afetado e descartar sua fila não autorizável; validar o comportamento com documentação e testes reais
Operação offline antiga recriar cartão excluído definitivamente	Alta	Tombstone ou mecanismo equivalente e validação no servidor
Reenvio de operação duplicar registros ou efeitos	Alta	Identificador de operação e processamento idempotente
Conflitos causarem perda de alterações	Média-alta	LWW por campo, com exceções explícitas para estado e reordenação de lista
Timestamps do cliente distorcerem a ordenação	Média	now() do servidor; cliente apenas otimista
persist() negado e dados descartados sob pressão	Média	Avisar no produto e não prometer garantia de retenção
Dados locais sem criptografia em dispositivo compartilhado	Média	Limpeza no logout e política de retenção local; avaliar proteção adicional sem prometer criptografia inexistente
Limites ou pausas dos planos gratuitos	Média	Validar antes da produção e prever auto-hospedagem do PowerSync
Mudança de schema local exigir re-sincronização	Média	Versionar o schema e testar migrações cedo
Etiqueta excluída com vínculos offline deixar órfãos	Média	Validar exclusão e associações no servidor, com integridade referencial e tratamento de operações pendentes
Múltiplas abas e bloqueio do OPFS	Baixa-média	Testar enableMultiTabs e documentar limitações
Busca sem acentos divergir entre cliente e Postgres	Baixa-média	Uma regra de normalização compatível e testes cruzados
Desempenho de busca com muitos cartões	Baixa	Índices adequados; avaliar FTS posteriormente
Política de conflitos aprovada

    Aplicar last write wins (LWW) por campo. O vencedor é a última alteração aceita/processada pelo servidor, não o relógio do dispositivo.
    Alterações em campos diferentes do mesmo cartão devem ser preservadas.
    Para o mesmo campo, vence a última alteração processada pelo servidor; não exigir confirmação de conflito no MVP.
    Alterações em itens diferentes de uma Lista devem ser preservadas. Alterações concorrentes no mesmo item/campo seguem LWW.
    Reordenação concorrente de uma Lista é tratada como substituição da ordem completa: vence a última ordem completa processada pelo servidor.
    Criação simultânea de comentários independentes preserva ambos. Comentários são imutáveis (sem edição/LWW); exclusão somente pelo autor, sem atividade nova nem alteração de `last_activity_at`.
    Associações de etiquetas são independentes. Excluir etiqueta remove associações, não cartões.
    Transições de estado (active, archived, trash) não devem usar LWW cego. Operações precisam validar o estado atual e a intenção permitida.
    Uma edição offline atrasada não pode restaurar implicitamente um cartão que foi enviado à Lixeira. Operação incompatível deve ser rejeitada e informada ao cliente.
    Exclusão definitiva deve deixar tombstone ou mecanismo equivalente para impedir que operações antigas recriem o cartão.
    Reenvios devem ser idempotentes por identificador de operação.
    Falhas permanentes devem ser identificadas e permitir recuperação; não podem bloquear indefinidamente a fila nem ser descartadas silenciosamente.
    O servidor valida espaço, associação, autoria, propriedade, permissões e invariantes; nunca confia nesses valores apenas porque vieram do cliente.

Antes de implementar a sincronização, consultar a documentação oficial atual do PowerSync e do Supabase para validar o contrato de upload, Sync Streams, tratamento de operações rejeitadas e integração recomendada. Não implementar sincronização própria improvisada.



## Atualização operacional do AGENTS.md

- 12/12/2026: alinhado ao estado real das POCs local e integrada; registrado o uso autorizado dos ambientes de desenvolvimento Mural-teste e Mural-POC / Development; corrigida a decisão de título único em cards.title; adicionadas regras obrigatórias de atualização deste arquivo antes de delegar tarefas ao OpenCode.
- 12/12/2026: registrada a conclusão reportada da Tarefa 1 de autenticação Supabase no cliente React (64 testes, typecheck, lint e build aprovados segundo o relatório do OpenCode).
- 12/12/2026: registrada a conclusão reportada da Tarefa 2 PowerSync download-only (100 testes, typecheck, lint e build aprovados segundo o relatório do OpenCode). Implementação local concluída; escrita/upload continuam fora do escopo.
- Fonte técnica detalhada: docs/ESPECIFICACAO_TECNICA_CONSOLIDADA.md (contrato relacional v1.0, versão 1.0.3); evidências de execução: docs/RELATORIO_POC_REVOGACAO_POWERSYNC.md e docs/STATUS_IMPLEMENTACAO.md.

- 12/12/2026: diagnóstico somente-leitura da ausência de espaços concluído. Causa suficiente comprovada: `src/components/spaces/SpaceSwitcher.tsx` é placeholder hardcoded e o app produtivo não possui consultas às tabelas PowerSync; `MuralPage.tsx` também permanece estática. O estado “Sincronizado” corresponde a `hasSynced`, que pode ocorrer com zero linhas; não comprova recebimento de registros. Schema local foi comparado com a migration/stream da POC sem divergências identificadas. A contagem real no SQLite OPFS e o conteúdo efetivamente deployado das Sync Streams continuam desconhecidos. O usuário A autenticado corresponde ao `space_members.user_id` e possui os espaços `POC - Compartilhado` e `POC - Privado A` no Supabase. Próxima tarefa: implementar consulta reativa de espaços e seletor real, incluindo diagnóstico mínimo de contagem/linhas locais para comprovar recebimento. Não alterar SQL, RLS, Sync Streams, publicação ou migrations.
- 13/12/2026: Tarefa 4 concluída e validada e Tarefa 5 documental. O item acima, de 12/12/2026, está superado pela implementação da consulta reativa de espaços (`getAll`/`watchWithCallback`, `@powersync/web` 2.7.2), `SpacesProvider`, estado global do espaço selecionado, `SpaceSwitcher` funcional, `MuralPage` ciente do espaço atual e diagnóstico local apenas em desenvolvimento; 118 testes em 17 arquivos, typecheck, lint e build aprovados. A validação manual real no PWA comprovou download/leitura filtrada por usuário nas três tabelas da POC (A: `spaces: 2`, `space_members: 2`, `cards: 2`; B, após associação administrativa de teste sem fluxo de convites: `spaces: 1`, `space_members: 2`, `cards: 1`), com `synced`/`hasSynced = true`, alternância e atualização automática do seletor. O navegador concedeu `navigator.storage.persist()` e OPFS/Worker estavam disponíveis, mas fechar/reabrir completamente o navegador, revogação no PWA real, logout/troca de conta em situações de sincronização, operações offline pendentes e upload permanecem pendentes. Registrada apenas como proposta em avaliação a visualização individual de cartões (`card_views`), sem aprovação como esquema definitivo, sem implementação e sem alterar a contagem oficial de 12 tabelas; decisão pendente sobre reset após edição, com recomendação preliminar de evento único sem reset automático.
- 13/12/2026 (Tarefa 6): decisão aprovada da Entrada. A proposta `card_views` registrada no item anterior foi substituída por `card_activity` + `user_activity_state` e não permanece como alternativa vigente. Modelo conceitual ampliado: 12 tabelas anteriores + 2 novas da Entrada = 14; as novas não estão implementadas nem migradas, e as contagens reais no Supabase/Sync Streams seguem 3 (POC). Detalhamento técnico da Entrada (índices/constraints, FKs/cascatas, RLS, Sync Streams/filtros por usuário, criação transacional, retenção após exclusão de cartões, dispensa e paginação/retenção) permanece pendente antes das migrations. Especificação técnica atualizada para a versão 0.3.0.
- 13/12/2026 (Tarefa 7): contrato relacional v1.0 consolidado na especificação técnica (versão 1.0.0), sem implementar nada: 14 tabelas detalhadas (tipos PG, nulabilidade, padrões, PKs/FKs compostas, UNIQUEs inclusive proprietário único e um convite pendente por e-mail/espaço, CHECKs, índices, exclusão/retenção, sync por tabela), coerência de tipo via guardas+gatilhos deferidos, máquina de estados da Lixeira, matriz de autorização das 14 tabelas (RLS/privilégios/RPCs, `SECURITY DEFINER` endurecido), RPCs consolidadas, upload/server-side para `card_activity`, streams por espaço com `user_activity_state` só do próprio usuário, e conflitos/idempotência separados em aprovado/recomendado/a testar. Permanecem pendentes e não foram inventados: política de dispensa, períodos de retenção, aprovação de tombstones/idempotência, algoritmos de normalização/hash/cores e assinaturas de exclusão definitiva. Somente a POC de 3 tabelas está implementada; Supabase/Sync Streams reais seguem com 3.
- 13/12/2026 (Tarefa 7.1): revisão técnica do contrato para a versão 1.0.1, sem implementar nada: proteção do proprietário distinguindo remoção isolada de exclusão do espaço sem variável de sessão (gatilho por existência do pai + operação dedicada com bloqueio); FK composta quádrupla de `card_activity` ao comentário (mesmo cartão/espaço/autor); `space_id` com FK composta em `user_activity_state` (alternativa recomendada sobre FK simples) e `seen_at NOT NULL` do servidor; matriz CHECK completa de `archived_at`; contagem explícita de 13 tabelas sincronizadas no desenho (11 por espaço + `profiles` especial + `user_activity_state` por usuário/espaço; `space_invites` fora); resolução server-side obrigatória do fuso em `create_space` quando omitido; no máximo um `updated` por operação lógica aceita; inserções em listas serializadas pela linha do cartão. Pendências preservadas (dispensa, retenções, aprovação de idempotência/tombstones, normalização/hash/cores, visibilidade de convites, assinaturas de exclusão definitiva, edição em arquivado e testes reais) e observações O1–O3 registradas na especificação.
- 13/12/2026 (Tarefa 7.2 — escopo registrado antes da execução): validação experimental dos mecanismos críticos do contrato v1.0.1 (proteção do proprietário/exclusão do espaço, FK composta de `card_activity`, `user_activity_state`, matriz de estados de cartões, concorrência em listas, protótipo descartável de idempotência e observações O1–O3) em PostgreSQL **local e completamente descartável**, com scripts isolados em `tools/validation/postgres-v1.0.1/` e relatório em `docs/RELATORIO_VALIDACAO_POSTGRESQL_TAREFA_7_2.md`. Restrições: nenhuma migration/SQL no Supabase `Mural-teste` ou outro ambiente remoto; nenhuma alteração em PowerSync/Sync Streams/Auth/código em `src/`; nenhuma tabela auxiliar no banco real; dados fictícios; sem commit; resultados experimentais não promovem `[REC-V1]` a aprovado nem resolvem `[PENDENTE]`, e não reescrevem a especificação v1.0.1 (ajustes vão ao relatório para revisão posterior). Autorização de ambientes (§19.2) não é ampliada para remotos: o único ambiente novo autorizado por esta tarefa é o container/banco local descartável.
- 13/12/2026 (Tarefa 7.2 concluída): validação experimental executada em PostgreSQL 16.16 (Podman local, container já removido; scripts em `tools/validation/postgres-v1.0.1/`, relatório em `docs/RELATORIO_VALIDACAO_POSTGRESQL_TAREFA_7_2.md`): 50 PASS, 1 FAIL demonstrado (O1 ingênuo) e O2 inconclusivo, com sessões concorrentes independentes em A–F e O1/O3. Achado principal para revisão futura do contrato: o CHECK de estados exige codificação null-safe (`IS NOT DISTINCT FROM`) — a matriz semântica da v1.0.1 está correta, a expressão ingênua aceitava `previous_state` nulo na Lixeira. Nada foi implementado no banco real: Supabase, PowerSync, migrations e `src/` intactos, sem commit; especificação v1.0.1 não reescrita à época.
- 13/12/2026 (Tarefa 7.3): contrato atualizado para a **versão 1.0.2** incorporando a validação 7.2 e decisões aprovadas: `mutation_receipts` aprovada backend-only (§2.15 da especificação; fora das 14 conceituais e das 13 sincronizadas; validada em protótipo descartável, ainda não integrada ao upload); serialização de `labels.position` pela linha do espaço (O1); proteção combinada de `seen_at` (O3); CHECK de estados null-safe com `IS NOT DISTINCT FROM` (D-205); **comentários imutáveis** — sem edição nem `updated_at`, exclusão só do autor sem atividade/`last_activity_at` e com cascata da atividade `commented` (O2 resolvida por produto). `sync_tombstones` seguia proposta pendente, distinta dos recibos. Nada implementado; Supabase/PowerSync/código intactos.
- 13/12/2026 (Tarefa 7.5): contrato atualizado para a **versão 1.0.3** — `sync_tombstones` **aprovada** como auxiliar backend-only (§2.16 da especificação; 5 tipos com marca própria, PK `(entity_type, entity_id)`, sem FKs e sem `deleted_by`, retenção indefinida), com matriz de locks refinada por nível (`FOR KEY SHARE` espaço/cartão, `FOR UPDATE` no alvo, advisory por entidade; ordem global anti-deadlock, §3.6), fluxo de recibos seguro após revogação com resposta mínima (§7.1) e precisão de `deleted_at` como timestamp da transação. Contagens: 14 funcionais + 2 auxiliares aprovadas (`mutation_receipts`, `sync_tombstones`), 13 sincronizadas no desenho, 3 reais (POC). Desenho especificado, não implementado nem integrado ao upload real; demais pendências preservadas.
- 13/12/2026 (Tarefa 7.6): revisão das pendências do contrato v1.0.3 em `docs/RELATORIO_REVISAO_PENDENCIAS_TAREFA_7_6.md` — inventário dos 18 itens do encargo (+ exclusão de conta) classificado produto/técnica/experimental, com recomendação, decisão necessária e fase para cada um, sem aprovar nada por conta própria. Registrada a estratégia de ambientes (`Mural-teste` manter; `Mural-Desenvolvimento` criar futuramente; `Mural-Produção` só após validação; credenciais/dados independentes). Correções editoriais de coerência (D6, §2.15, retenções) sem bump de versão (segue 1.0.3). Nada implementado/criado/executado; recomendação: Tarefa 7.7 só de decisões, antes dos experimentos 7.8/7.9.
- 13/12/2026 (Tarefa 7.7): decisões aprovadas pelo usuário e incorporadas ao contrato **v1.1.0** (ver `docs/RELATORIO_DECISOES_TAREFA_7_7.md`): dispensa adiada pós-MVP, `card_activity` retida com o cartão, convites terminais purgados em 30d, recibos indefinidos inicialmente, Lixeira 1–365d, `email`+`normalized_email` mantidos, cores hex, limites textuais da 7.6, HMAC-SHA-256 de servidor p/ convites (substitui “hash com salt”), convites visíveis a membros sem hash, rejeição permanente 2xx+dead-letter de servidor, RPCs `delete_card_permanently`/`empty_trash`/`delete_space` com assinaturas aprovadas, arquivado≈ativo × lixeira só-restaura, exclusão de conta adiada pós-MVP. Bloqueados até experimentos 7.8/7.9: identidade da operação, equivalência de normalização, locks no upload real e unicidade do `updated`. Nada implementado.
- 13/12/2026 (Tarefa 7.8): experimentos em PostgreSQL 16.16 descartável local (scripts/logs em `tools/validation/postgres-v1.1.0/`, relatório `docs/RELATORIO_EXPERIMENTOS_POSTGRESQL_TAREFA_7_8.md`, container removido): matriz de locks §3.6 **11/11 PASS** sem deadlock — paralelismo `KEY SHARE`, serialização por cartão, criação×exclusão e exclusão-de-espaço×criação nas duas ordens, ordens inversas de A4/A5, dupla exclusão e rollback. Normalização PG×SQLite×JS: candidato com `unaccent` diverge do NFD-strip em expansões (ß/æ/œ/fullwidth) e o `lower()` do SQLite é ASCII-only — recomendação registrada (servidor autoridade), **algoritmo não aprovado** e especificação 1.1.0 não alterada. Nada remoto tocado; gate seguinte é a integração 7.9.
- 15/12/2026 (Tarefas 7.9.1–7.9.9 consolidadas): identidade determinística, contrato do cliente, formatos reais do SDK, roteamento por `space_id`, persistência OPFS e contrato de upload fechados; **implantado e validado por HTTP real** no `Mural-teste`/`Mural-POC / Development` (migration `20261214210000` aplicada, Edge Function `upload-crud` v1 ativa, matriz T01–T12 aprovada com recibos/atividades/tombstone conferidos). **Não validado:** o fluxo completo no PWA autenticado (loop real, download entre usuários, offline→reconexão, duas abas no loop) — próxima tarefa recomendada antes de expandir o schema de 3 tabelas. Consolidação em `docs/RELATORIO_CONSOLIDACAO_FINAL_TAREFA_7_9_9.md`.
- 15/12/2026 (Tarefa 7.10 concluída): validação ponta a ponta do uploader no PWA real (Chrome, perfis descartáveis por conta) — diagnóstico da integração, mecanismo temporário DEV de escrita local (presente só em `import.meta.env.DEV`, ausente do build de produção) e cenários E01–E06 aprovados: criar/editar pelo app com recibo+atividade no PostgreSQL, offline→reconexão sem duplicação, quarentena multi-espaço preservada sem envio, rejeição permanente de B registrada localmente, download dos cartões de A por B (sem o espaço PRIVADO) e duas abas com efeito remoto único. A interface definitiva de criação/edição de cartões continua ausente (a escrita foi exercitada pelo mecanismo DEV) e o escopo segue as 3 tabelas da POC; próxima etapa recomendada é o planejamento da expansão do modelo antes de novas migrations. Regressão: 291/291 testes, typecheck/lint/build aprovados. Consolidação em `docs/RELATORIO_CONSOLIDACAO_FINAL_TAREFA_7_10.md`.
- 15/12/2026 (Revisão da estratégia de ambientes): decisão aprovada de reutilizar o projeto Supabase `Mural-teste` como ambiente ativo de desenvolvimento, em vez de criar um novo projeto `Mural-Desenvolvimento` (estratégia da Tarefa 7.6, aqui substituída; o registro histórico da 7.6 foi preservado com nota de substituição). A POC já realizada permanece preservada como histórico; as próximas implementações (schema, migrations, RLS, RPCs, Sync Streams e uploader) serão incrementais nesse ambiente, mediante autorizações específicas para alterações externas, mantendo a instância PowerSync `Mural-POC / Development`. Meta de custo R$ 0/mês apenas em planos gratuitos, sem contratar serviços nem alterar planos. `Mural-Produção` será independente, criado somente após validação do desenvolvimento e autorização específica, recebendo as migrations versionadas (nunca cópia manual do banco experimental); o projeto `Nós` permanece fora do escopo. Atualizados AGENTS.md (§19.2), `docs/CONTEXTO_MESTRE_MURAL_COMPARTILHADO.md`, `docs/STATUS_IMPLEMENTACAO.md` e nota no relatório da Tarefa 7.6; a especificação técnica não foi alterada.
- 15/12/2026 (Tarefa 8.3, fase inicial + Fatia A local): plano de expansão em `docs/PLANO_EXPANSAO_CARTOES_TAREFA_8_3.md` (auditoria sem implementar); Fatia A implementada **somente local** — migration versionada `20261215120000_cards_completion_timezone.sql` preparada (completar `cards` §2.6 + `spaces.timezone` §2.2 + `create_space(p_name, p_timezone)`), schema local ampliado, CRUD atual preservado; validação em PostgreSQL descartável local (backfill/CHECKs/idempotência) e suíte 299/299. **Migration NÃO aplicada remotamente**; nenhuma alteração de infraestrutura; nenhum commit. Relatório em `docs/RELATORIO_IMPLEMENTACAO_TAREFA_8_3_FATIA_A.md`. Aplicação remota e Fatia B aguardam autorização/revisão explícitas. Ponto de revisão: default de implantação de `spaces.timezone` (`America/Cuiaba` no backfill e em `create_space`) segue pendente de definição formal na spec.
- 15/12/2026 (Tarefa 8.3, Fatia A — correções pós-revisão): padrão de fuso aprovado `America/Sao_Paulo` (backfill; coluna `spaces.timezone` TEXT NOT NULL **sem DEFAULT**); `create_space(p_name, p_timezone)` exige timezone explícito validado contra `pg_timezone_names` (rejeita nulo/vazio); CHECK body/type autossuficiente com `IS NOT DISTINCT FROM` (forma literal com `IS` é sintaxe inválida no PG); testes SQL da POC atualizados (T11f2/T11f3 novos); comentário do schema local corrigido. Validação local: PG descartável (dependências da função antiga = 0, dupla aplicação idempotente, coluna sem DEFAULT, asserções), suíte SQL da POC com 61 PASSOU incluindo toda a seção T11 (T12g = artefato de `now()` constante na transação do harness, sem relação com a Fatia A), suíte do cliente 299/299 + typecheck/lint/build. **Migration continua NÃO aplicada remotamente; sem commit.** Requisito futuro registrado: a UI de criação de espaços apresentará o fuso explicitamente, iniciado em `America/Sao_Paulo`, enviado explicitamente ao servidor. Detalhes em `docs/RELATORIO_IMPLEMENTACAO_TAREFA_8_3_FATIA_A.md` §10.
- 15/12/2026 (Tarefa 8.3, Fatia A — pendência T12g encerrada): causa raiz era do harness, não da produção — `now()` constante na transação única da suíte igualava o `joined_at` semeado (DEFAULT), e o trigger corretamente não disparava numa atribuição sem mudança. Correção somente na semente de `space_members` dos testes da POC (`joined_at` explícito no passado); T12g, asserções e trigger intocados. Suíte SQL completa executada em PostgreSQL descartável local: **82 PASSOU, 0 FALHOU, 0 não executadas**, incluindo T12g e todas as verificações posteriores (T13, T11m–T11o, T07). Nenhuma operação remota; migration continua não aplicada; sem commit. Detalhes em `docs/RELATORIO_IMPLEMENTACAO_TAREFA_8_3_FATIA_A.md` §11.
- 16/12/2026 (Tarefa 8.3 — encerramento documental da Fatia A): a migration `20261215120000_cards_completion_timezone.sql` foi **aplicada com autorização explícita** no Supabase `Mural-teste` (ref `pkqhhrguvmvuszwkyakh`); as três migrations locais/remotas estão alinhadas (`20261211234814`, `20261214210000`, `20261215120000`). Estado remoto confirmado após a aplicação: RPC `create_space(p_name text, p_timezone text) → uuid`, oito novas colunas em `cards`, quatro espaços com `timezone = 'America/Sao_Paulo'` e oito cartões preservados. `Nós` e `Mural-Produção` não foram acessados nem alterados; nenhum commit/push foi realizado. Os registros anteriores de 15/12/2026 que diziam “migration NÃO aplicada remotamente” ficam **superados pelo novo registro**, sem apagar o histórico. Relatório de encerramento da Fatia A e auditoria técnica da Fatia B (`card_list_items`, sem implementação) em `docs/RELATORIO_ENCERRAMENTO_FATIA_A_PREPARACAO_FATIA_B.md`.
- 16/12/2026 (Tarefa 8.3, Fatia B — Entrega 2 local): **escopo da Entrega 2** — integrar `card_list_items` de ponta a ponta apenas localmente: (A) ampliar `upload_crud_transaction`/uploader/Edge Function para `card_list_items` (whitelist explícita de tabelas/colunas, ator/membership/espaço/pai `list`, identidade/recibo, imutabilidade `id/card_id/space_id/created_at`, `position` do cliente ignorada, `updated_at` do servidor), criação atômica de cartão `list` + itens iniciais como uma única operação lógica (mesmo `operation_id`/recibo; falha em item desfaz cartão+itens+recibo; replay idempotente), reordenação detectada localmente chamando `public.reorder_list_items` uma única vez por operação lógica com `operation_id` estável coerente e convertendo rejeições permanentes em contrato 2xx + rejeição persistida/quarentena T1–T4 sem bloquear a fila, exclusão individual DELETE físico + tombstone próprio `card_list_items` na mesma transação lógica sob locks espaço → cartão → advisory (helper privado centralizado) sem alterar exclusão de cartões de texto, e endurecimento da RPC de reordenação para não ser contornável por chamada direta do cliente (executável apenas pelo mecanismo backend autorizado, sem credenciais privilegiadas no cliente; testar chamada direta); (B) publicação PostgreSQL explícita + Sync Stream própria filtrada por espaços autorizados e schema local `card_list_items` (8 colunas, índice `(card_id, position)`, `trackPrevious` de `space_id`, migração local sem perda) preparados só localmente; (C) interface funcional de Lista na `MuralPage` via APIs locais PowerSync (título/itens ordenados, criar com 0+ itens, adicionar/editar/marcar/desmarcar/reordenar/excluir item, editar título/excluir cartão, offline, feedback honesto local×pendente×sincronizado×rejeitado, acessibilidade/teclado/responsividade, sem regressão de cartões texto); (D) testes PostgreSQL descartáveis, uploader, cliente/interface/offline e regressões (`npm test`, typecheck, lint, build). **Decisões vigentes:** D2 (reordenação por `public.reorder_list_items` chamada pelo backend/uploader, nunca direto pela interface), D3 (`card_activity`/`user_activity_state`/Entrada fora desta entrega), D4 (exclusão de item via fila com tombstone próprio; tombstone do cartão continua cobrindo filhos). **Restrições absolutas:** escopo estritamente local; nenhum acesso/alteração a Supabase `Mural-teste`, `Nós` ou `Mural-Produção`, PowerSync Cloud, publicação real, streams implantadas, Edge Functions remotas ou deploy; nenhuma credencial privilegiada no cliente; não ler/expor segredos; não alterar `docs/ESPECIFICACAO_TECNICA_CONSOLIDADA.md` v1.1.0; não implementar `card_activity`/Entrada; não remover diagnósticos/POCs sem validação/autorização; não criar commit nem push; não apagar dados existentes. **Critérios de aceite:** criação atômica/idempotente; CRUD de itens via uploader/fila; reordenação via RPC backend sem interface direta; exclusão individual com tombstone próprio/anti-ressurreição; exclusão do cartão removendo itens; publicação/stream explicitamente delimitadas; schema local atualizado sem perda; interface online/offline com feedback correto; testes novos/regressão passando; nenhum recurso remoto acessado/alterado; relatório da Entrega 2 em `docs/RELATORIO_IMPLEMENTACAO_TAREFA_8_3_FATIA_B_ENTREGA_2.md` e atualização cronológica de `AGENTS.md`, `docs/STATUS_IMPLEMENTACAO.md` e `docs/CONTEXTO_MESTRE_MURAL_COMPARTILHADO.md`.
- 16/12/2026 (Tarefa 8.3, Fatia B — Entrega 1 local): implementada **somente local** a base SQL de `card_list_items` na migration `supabase/migrations/20261216120000_card_list_items.sql` (581 linhas, SHA-256 `d04e938cddc2f0e9ed265b6129edf6814455b92616b6b6f4ed5f53c2ee71cae5`): tabela §2.7 com PK UUID sem default, FK composta `(card_id, space_id) → cards(id, space_id) ON DELETE CASCADE`, `UNIQUE (card_id, position) DEFERRABLE INITIALLY DEFERRED`, CHECKs de texto/posição, triggers de imutabilidade/`updated_at`/pai `list`/posição inicial do servidor sob lock, RLS somente SELECT para membros, privilégios mínimos e RPC `public.reorder_list_items(p_card_id, p_ordered_item_ids, p_operation_id)` atômica/idempotente com locks na ordem global (espaço → cartão → advisory) e recibo em `mutation_receipts`. Decisões **D2/D3/D4 formalizadas** e contrato SQL de **criação de lista + itens iniciais como única unidade lógica de upload** documentado para a Entrega 2 (sem caminho paralelo de escrita). Validação em PostgreSQL 16.16 descartável local (`wal_level=logical`, container removido): **65 asserções sequenciais PASS** (T01–T20, atomicidade T18a/T18b), **C1–C6 concorrentes PASS** sem deadlock, **82 PASS** na suíte existente `revocation_poc_security.sql`, cenários S1–S9 do uploader `cards` OK e **299/299** testes TypeScript. **Nenhum recurso remoto acessado/alterado** (`Mural-teste`, `Nós`, `Mural-Produção`, PowerSync Cloud, publicação, streams, Edge Functions); migration **não aplicada remotamente**; nenhum commit/push; especificação v1.1.0 intacta. Relatório em `docs/RELATORIO_IMPLEMENTACAO_TAREFA_8_3_FATIA_B_ENTREGA_1.md`; os registros anteriores que diziam “Fatia B não implementada” ficam superados por este, sem apagar o histórico.
