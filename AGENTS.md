AGENTS.md — Mural Compartilhado

> **Documento de produto e de regras de trabalho.** O que existe hoje, o que falta e as divergências em relação a este texto estão em `docs/ESTADO_E_ROTEIRO.md`; o contrato técnico, em `docs/ESPECIFICACAO_TECNICA_CONSOLIDADA.md`; comandos e publicação, em `docs/OPERACAO.md`; decisões e armadilhas das tarefas anteriores, em `docs/REGISTRO_TECNICO.md`. Última revisão: 26/12/2026.
>
> **Atualizações posteriores que prevalecem sobre o texto abaixo** (decisões do usuário):
> - Convites por e-mail **não enviam e-mail** nem usam token: o convidado, com conta de e-mail confirmado igual ao convidado, vê o convite ao entrar e o aceita (validade de 7 dias; só por RPC).
> - Existe **convite por link** de uso único (7 dias, até 5 ativos por espaço, exige conta com e-mail confirmado). A exclusão de "convites por link público" na Seção 19 refere-se a links públicos reutilizáveis, que continuam fora do escopo.
> - O cartão Link guarda **um** endereço por cartão (`cards.url`, `cards.link_description`); para vários links, usar cartão de texto.
> - "Excluir" envia o cartão à Lixeira; a Lixeira é limpa automaticamente após 30 dias (arquivados não expiram).
> - **Não há "Fixar" nem seção Prioridades** (27/12/2026): ver ESTADO_E_ROTEIRO.md.
> - **Cartão não tem cor própria** (27/12/2026): só a etiqueta tem cor. Onde o texto abaixo citar cor de cartão, ignore.
> - Transferência de posse do espaço: adiada, sem prioridade.
> - Ambiente: o `Mural-teste` serve também ao uso real; não há projeto de produção por enquanto.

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

Estado da implementação: ver `docs/ESTADO_E_ROTEIRO.md` (funcionalidades, banco, divergências, roteiro). Evidências e decisões técnicas das validações: `docs/REGISTRO_TECNICO.md`.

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
    Não criar relatórios por tarefa. Ao concluir uma entrega, atualizar apenas docs/ESTADO_E_ROTEIRO.md; decisões duradouras e armadilhas novas vão para docs/REGISTRO_TECNICO.md e mudanças de contrato para a especificação.
    Distinguir sempre decidido, implementado, validado e pendente; não declarar algo validado só por revisão estática.
    Um editor por vez no repositório; fazer git commit antes de aplicar qualquer pacote de alterações.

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

19.1 Regras de execução

    Antes de implementar, conferir o estado real (git, migrations remotas, testes) e as seções relevantes deste arquivo e do ESTADO_E_ROTEIRO.md; em caso de divergência, resolvê-la explicitamente.
    Tomar decisões técnicas convencionais, seguras e reversíveis sem interromper o usuário. Perguntar apenas quando houver impacto sensível em segurança, privacidade, custos, infraestrutura, perda de dados ou mudança substancial de produto.
    Não alterar serviços externos, infraestrutura, segredos ou produção sem autorização específica; migrations só são aplicadas pelo usuário, depois de simuladas (db push --dry-run).
    Entregar com testes e verificações (typecheck, lint, build e, para banco, testes SQL em PostgreSQL descartável) e dizer claramente o que não foi testado.

19.2 Ambientes autorizados

    Desenvolvimento Supabase autorizado: projeto `Mural-teste`, reutilizado como ambiente ativo de desenvolvimento (a POC realizada permanece preservada como histórico — relatórios, migrations, evidências e decisões).
    Desenvolvimento PowerSync autorizado: Mural-POC / Development (instância existente, continua em uso).
    Esta autorização não inclui produção, criação/contratação de serviços, alteração de plano, mudança de segredos, exclusão destrutiva de dados nem operações fora desses dois ambientes. O projeto Supabase `Nós` permanece absolutamente fora do escopo.
    Estratégia de ambientes vigente (decisão aprovada em 15/12/2026, substituindo a da Tarefa 7.6): **não** será criado um projeto `Mural-Desenvolvimento`; as próximas implementações de schema, migrations, RLS, RPCs, Sync Streams e uploader serão feitas incrementalmente no próprio `Mural-teste`, mediante autorizações específicas para alterações externas. A meta de custo permanece **R$ 0/mês**, priorizando exclusivamente os planos gratuitos e respeitando seus limites e termos — sem contratar serviços, alterar planos ou assumir custos. `Mural-Produção` será um projeto independente, criado somente após a validação do desenvolvimento e autorização específica; produção recebe as migrations versionadas e validadas em desenvolvimento, nunca cópia manual do banco experimental. Desenvolvimento e produção terão credenciais, configurações e dados independentes.
    Development Tokens foram usados temporariamente na POC; não habilitar como mecanismo de autenticação do aplicativo. Desabilitar antes de produção.
    Nunca expor service_role, senha do banco, JWT secret, token de convite ou chave privada no cliente, em logs, commits ou documentação compartilhada.

20. Decisões técnicas em aberto

As decisões de produto das demais seções são consideradas aprovadas. Pendências técnicas atuais (detalhes e ordem em docs/ESTADO_E_ROTEIRO.md, seção 5):

    Algoritmo de normalização de nomes de etiquetas no servidor (unaccent + lower + colapso de espaços) e disponibilidade da extensão no Supabase.
    Posição da Entrada na navegação e geração de atividade por mudanças em itens de lista.
    HMAC com segredo do servidor versus SHA-256 simples para o token do convite por link.
    Forma de autorização do Google Calendar (OAuth de conta designada ou service account) — etapa posterior.
    Antes de produção: limites, região e custos do PowerSync Cloud e do Supabase (auto-hospedagem do PowerSync segue como alternativa); desabilitar Development Tokens; ambiente de produção separado.
    Estratégia de testes em navegadores e dispositivos reais (jsdom não implementa OPFS).
    Migrações do schema local do PowerSync em atualizações do app.

Já decidido e que não deve voltar à lista: criação de espaço somente online, fuso por espaço, datas de Evento, regras de comentários e etiquetas, estados da Lixeira, política de conflitos, convites sem envio de e-mail, raiz do domínio na Vercel.

22. Modelo de dados (alvo)

O modelo relacional completo (14 tabelas conceituais e 2 auxiliares) está na especificação consolidada. A seção 22 registra apenas a relação entre as peças e os invariantes de modelagem. Tabelas implementadas: ver docs/ESTADO_E_ROTEIRO.md, seção 3.
22.1 Relação entre PowerSync, SQLite local e Supabase

    O Supabase PostgreSQL é a fonte da verdade dos dados compartilhados.
    O PowerSync Service distribui as mudanças do Postgres aos dispositivos e aplica as Sync Streams por usuário e espaço.
    O SQLite local em OPFS é a cópia de trabalho do aplicativo. A interface lê e grava sempre no banco local.
    Escritas entram na fila persistente do PowerSync e são enviadas ao backend do aplicativo, que valida o JWT e grava no Supabase.
    O backend de upload não pode confiar em space_id, autoria ou timestamps enviados pelo cliente.
    RLS protege acessos diretos ao Supabase; as Sync Streams protegem o download; o endpoint de upload protege a escrita. As três camadas são necessárias.

22.2 Tabelas

Ver docs/ESPECIFICACAO_TECNICA_CONSOLIDADA.md, seção 2.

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
