# AGENTS.md — Mural Compartilhado

## 1. Visão geral

Aplicativo web progressivo (PWA) para organizar informações práticas compartilhadas entre pessoas, começando pelo uso de um casal, mas com suporte a múltiplos espaços compartilhados independentes desde a primeira versão.

O aplicativo substitui grupos de WhatsApp usados como mural de recados, mas não é um mensageiro. Toda interação acontece dentro dos cartões, principalmente por meio de comentários.

Sua experiência central é um mural digital de cartões, inspirado em murais físicos e no Google Keep.

O aplicativo deverá funcionar no Zen Browser (base Firefox) e no Google Chrome no Fedora, e no Google Chrome no Android, com interface responsiva, funcionamento offline e sincronização entre participantes.

## 2. Princípios do produto

- Simplicidade e facilidade de uso.
- Interface acolhedora, leve e responsiva.
- Funcionamento offline desde a primeira versão.
- Sincronização entre participantes e dispositivos.
- Criação rápida de cartões, sem preenchimento obrigatório excessivo.
- Personalização opcional.
- Evitar complexidade desnecessária de gerenciadores de projetos.
- Permitir vários espaços independentes, com criação e alternância simples, sem organizações ou hierarquias complexas.
- Não duplicar funcionalidades de serviços especializados quando uma integração simples resolver o problema.
- O Mural organiza informações e facilita o acesso a recursos externos; não precisa armazenar todos os documentos e compromissos diretamente.

## 3. Tecnologias

Tecnologias escolhidas:

- React para a interface.
- TypeScript para a linguagem.
- Vite para desenvolvimento e build.
- ESLint para análise estática.
- Supabase para autenticação e banco de dados central (PostgreSQL).
- PowerSync como solução planejada para sincronização offline-first.
- SQLite local, por meio do SDK do PowerSync.
- PWA para instalação e experiência de aplicativo.
- Sem Supabase Storage no MVP: não há armazenamento próprio de documentos ou imagens.

Integrações externas planejadas:

- Google Calendar: criação e atualização de eventos em uma agenda compartilhada por espaço.
- Google Drive: utilização de links de compartilhamento como cartões do tipo Link, sem integração direta com a API do Drive no MVP.

Antes de adicionar dependências ou alterar a arquitetura, explique a necessidade e aguarde aprovação quando a decisão for significativa.

## 4. Funcionamento offline

O funcionamento offline é um requisito essencial, não uma melhoria futura.

O aplicativo deverá permitir:

- Consultar cartões disponíveis no dispositivo.
- Criar cartões sem conexão.
- Editar cartões sem conexão.
- Registrar comentários e alterações offline.
- Criar e editar eventos offline.
- Manter alterações pendentes em uma fila persistente.
- Sincronizar alterações quando a conexão retornar.
- Respeitar a associação do usuário aos espaços, mantendo disponíveis apenas os dados dos espaços aos quais ele pertence.

A arquitetura deverá considerar:

- Persistência local.
- Fila de alterações pendentes.
- Sincronização entre dispositivos.
- Tratamento de conflitos.
- Indicadores visíveis de estado da sincronização.
- Persistência dos dados após fechar e reabrir o aplicativo.
- Permissões e sincronização avaliadas por espaço.
- Isolamento dos dados entre espaços.

Não implementar sincronização própria improvisada se a solução PowerSync puder resolver o problema.

### Limites do funcionamento offline

- Os dados dos cartões devem permanecer disponíveis localmente.
- Links externos podem ser visualizados no cartão, mas abrir o conteúdo externo depende da conexão e das permissões do serviço de destino.
- Depois que a integração existir, a comunicação com o Google Calendar será executada quando houver conexão.
- Eventos criados offline devem permanecer salvos no Mural; após a integração existir, aguardarão o envio ao Calendar.
- O armazenamento e a sincronização offline de arquivos binários não fazem parte do escopo atual.

Enquanto a integração com Google Calendar não estiver implementada, os cartões Evento funcionam apenas no Mural; não há envio externo pendente.

A instalação do PWA não comprova, por si só, que os dados estejam disponíveis offline. Compatibilidade do navegador, instalação, casca offline, persistência local e sincronização são requisitos distintos e devem ser testados separadamente.

## 5. Espaços e participantes

O aplicativo deverá permitir múltiplos espaços compartilhados independentes desde a primeira versão. Não limitar a primeira versão a um único espaço do casal.

Requisitos:

- O usuário poderá participar de vários espaços.
- O usuário poderá criar novos espaços.
- O usuário poderá alternar entre os espaços dos quais participa.
- Cada espaço terá seus próprios cartões, etiquetas, participantes, configurações, arquivo e lixeira.
- Os dados de um espaço não poderão aparecer em outro sem autorização.
- Permissões e sincronização offline deverão ser verificadas por espaço.
- A configuração da integração com Google Calendar será vinculada ao espaço.

Estrutura conceitual:

- `spaces`: espaços compartilhados, com identificação do criador.
- `space_members`: participantes de cada espaço.
- `space_invites`: convites por e-mail associados a um espaço.
- `space_settings`: configurações compartilhadas do espaço.
- `profiles`: dados de exibição dos usuários.

As informações do espaço são compartilhadas apenas entre seus participantes.

Em cada espaço, os participantes poderão visualizar e gerenciar cartões, etiquetas, prioridades, comentários, arquivamento e lixeira, observadas as regras de permissão.

Qualquer membro do espaço pode alterar as configurações compartilhadas do espaço.

Comentários só poderão ser editados ou excluídos pelo próprio autor.

A arquitetura não deve pressupor um número fixo de participantes nem um único espaço.

Não implementar organizações, times hierárquicos ou permissões complexas sem necessidade. O objetivo é permitir espaços independentes com uma experiência simples.

### Convites de participantes

Os convites serão feitos por e-mail e associados a um espaço específico.

Requisitos:

- A funcionalidade de convite por e-mail deverá existir, informando o endereço da pessoa convidada.
- O convite deverá identificar os estados pendente, aceito e expirado.
- O convite terá validade de 7 dias a partir da emissão.
- Convites expirados não concedem acesso; será necessário emitir um novo convite.
- O convite não deverá conceder acesso antes de ser aceito.
- O acesso deverá ser concedido somente à conta autenticada correspondente ao e-mail convidado.
- Não implementar convites por link público nesta versão.

### Administração de participantes

- Qualquer membro do espaço pode convidar novos participantes.
- Somente o criador do espaço pode remover participantes.
- Outros membros não podem remover o criador do espaço.
- O comportamento quando o próprio criador quiser sair do espaço permanece como decisão pendente.

## 6. Navegação principal

Quatro destinos:

1. Mural
2. Prioridades
3. Arquivo
4. Ajustes

O espaço atual é um contexto global do aplicativo. O cabeçalho deve permitir identificar e alternar entre os espaços dos quais o usuário participa, sem misturar dados.

### Mural

- Grade masonry automática.
- Duas colunas no celular.
- Três ou quatro colunas no desktop, conforme a largura.
- Cartões de alturas variáveis.
- Todos os cartões ativos do espaço atual aparecem no Mural, mesmo sem etiquetas.
- Faixa horizontal de filtros por etiquetas do espaço atual.
- Busca no cabeçalho, restrita ao espaço atual.
- Botão flutuante para criar cartões.
- Ordenação por fixação e última atividade.

### Prioridades

- Reúne cartões ativos do espaço atual marcados como prioritários.
- Prioridade é uma propriedade opcional do cartão.
- Não representa necessariamente urgência.
- Não possui níveis de prioridade.
- Não terá faixa própria de etiquetas.
- Cartões prioritários continuam aparecendo normalmente no Mural.

### Arquivo — tela de cartões arquivados

A tela Arquivo continua fazendo parte da navegação.

Ela não representa um tipo de cartão.

Sua função é reunir cartões do espaço atual que foram arquivados pelos participantes.

Características:

- Lista de uma coluna.
- Cartões compactos e horizontalizados.
- Exibição de título, prévia do conteúdo, tipo, etiquetas e data de arquivamento.
- Ordenação pelo arquivamento mais recente.
- Possibilidade de abrir o cartão completo e consultar seus comentários.

A Lixeira fica dentro dessa tela, como uma seção separada, e também é independente por espaço.

### Ajustes

Estrutura:

- Etiquetas.
- Aparência.
- Conta e compartilhamento.
- Arquivo e lixeira.
- Sobre.

Configurações compartilhadas pelo espaço:

- Etiquetas.
- Prazo de permanência na Lixeira.
- Participantes e convites.
- Dados do espaço.
- Integração com Google Calendar.

As configurações compartilhadas podem ser alteradas por qualquer membro do espaço.

Configurações individuais:

- Tema.
- Densidade da interface.
- Preferências pessoais.
- Sessão e conta.
- Escolha do espaço atual, sem alterar as configurações compartilhadas dos espaços.

Notificações não fazem parte da interface inicial. A funcionalidade será implementada em etapa posterior, sem seção funcional de notificações nos Ajustes do MVP.

## 7. Tipos de cartão

Existem quatro tipos de cartão:

### 1. Texto / Anotação

- Título.
- Conteúdo livre.

Utilizado para recados, informações, anotações e lembretes.

### 2. Lista

- Título.
- Itens marcáveis.
- Itens reorganizáveis.

Utilizado para compras, providências e listas práticas.

### 3. Link

- URL.
- Título.
- Descrição opcional.
- Provedor identificado automaticamente pela URL, quando possível.
- No MVP, exibir identificação do provedor, título e URL, com fallback quando o provedor não for reconhecido.
- Prévia visual e metadados avançados ficam para etapa posterior.

O tipo Link é universal. Não criar tipos separados para YouTube, Instagram, Pinterest, Spotify, Google Drive ou mapas.

Deve reconhecer, quando possível:

- YouTube.
- Instagram.
- Pinterest.
- Spotify.
- Sites comuns.
- Google Maps e localizações.
- Google Docs.
- Google Sheets.
- Google Slides.
- PDFs e outros arquivos compartilhados por links.

#### Google Drive

Documentos e arquivos armazenados no Google Drive serão representados por cartões do tipo Link.

Fluxo:

1. O usuário copia o link de compartilhamento do Drive.
2. Cria um cartão Link no Mural.
3. Cola o endereço.
4. O aplicativo tenta reconhecer o serviço e o tipo de documento.
5. O cartão apresenta identificação visual e opção de abrir o documento.

Não implementar integração direta com a API do Google Drive no MVP.

Não implementar upload ou armazenamento próprio de documentos.

O cartão guarda somente os dados necessários para apresentar e abrir o link.

O acesso ao documento continua dependendo das permissões configuradas no Google Drive. Compartilhar um cartão no Mural não concede automaticamente acesso ao documento.

#### Identificação de links

No MVP, o provedor é reconhecido a partir da URL.

O cartão exibe identificação do provedor, título e URL.

Quando o provedor não for reconhecido, o cartão deve continuar funcionando com um fallback de título e URL.

Metadados avançados, OpenGraph e oEmbed não fazem parte do MVP e ficam para etapa posterior.

Não baixar automaticamente conteúdo protegido.

Respeitar as condições de uso dos serviços externos.

### 4. Evento

Cartão destinado a compromissos e acontecimentos com data e horário.

Exemplos:

- Consultas médicas.
- Jantares.
- Festas.
- Casamentos.
- Reuniões.
- Compromissos familiares.

Campos:

- Título.
- Data.
- Horário de início.
- Horário de término.
- Localização opcional.
- Descrição ou observações.
- Identificador do evento correspondente no Google Calendar, quando sincronizado.
- Estado da integração com o Calendar.

O cartão Evento também poderá receber etiquetas, cor e prioridade, como os demais cartões.

#### Integração com Google Calendar

A integração será configurada por espaço. Cada espaço poderá ter sua própria agenda compartilhada no Google Calendar, com participantes e permissões definidos no próprio Google.

A agenda é compartilhada entre os participantes do espaço conforme as permissões configuradas no Google. A forma de autorização usada pelo aplicativo permanece como decisão técnica pendente.

A integração será unidirecional:

**Mural → Google Calendar.**

Comportamento planejado:

- Criar um cartão Evento no Mural cria um evento na agenda compartilhada do espaço.
- Editar o cartão atualiza o evento correspondente.
- Arquivar o cartão não altera nem exclui o evento no Calendar.
- Enviar o cartão para a Lixeira não altera nem exclui o evento no Calendar.
- Restaurar o cartão da Lixeira não cria um segundo evento no Calendar.
- Esvaziar a Lixeira manualmente não altera nem exclui eventos no Calendar.
- Excluir manualmente e definitivamente um cartão individual deve perguntar se o usuário também deseja excluir o evento correspondente no Calendar.
- A exclusão manual deve oferecer as opções de excluir somente o cartão ou excluir o cartão e o evento do Calendar.
- Se a integração estiver indisponível, a exclusão externa deve ficar pendente ou ser registrada como erro, sem apresentar a operação como sincronizada.
- A limpeza automática da Lixeira não deve excluir o evento do Calendar, não deve abrir pergunta e não deve executar exclusão externa silenciosa. O cartão é removido do Mural; o compromisso permanece no Calendar.
- O aplicativo deverá guardar o identificador remoto do evento e usar operações idempotentes para evitar duplicações ou exclusões incorretas.
- Eventos criados offline ficam pendentes até haver conexão.
- O cartão continua salvo no Mural se a integração falhar.
- O estado da integração deve ser visível ao usuário.

Não implementar inicialmente:

- Sincronização bidirecional.
- Atualização automática no Mural de eventos alterados diretamente no Calendar.
- Eventos recorrentes.
- Convites externos.
- Criação de eventos nas agendas pessoais de cada participante separadamente.
- Exclusão automática de eventos externos na limpeza da Lixeira.

A integração com Google Calendar será desenvolvida em uma etapa posterior, depois da implementação e validação do Mural e de sua sincronização offline.

A autenticação e as credenciais da integração devem ser tratadas com segurança, sem expor segredos no código cliente.

**Decisão pendente:** definir a forma de autorização do aplicativo com o Google (OAuth de uma conta designada ou service account).

## 8. Propriedades comuns dos cartões

Todos os cartões devem ter:

- Identificador único.
- Identificador do espaço compartilhado.
- Título.
- Conteúdo específico do tipo.
- Tipo.
- Zero ou mais etiquetas.
- Cor opcional.
- Data de criação.
- Data de atualização.
- Data de arquivamento, quando aplicável.
- Data de entrada na Lixeira, quando aplicável.
- Estado anterior, para restauração do estado de arquivamento ou da Lixeira.
- Autor.
- Estado.
- Comentários.
- Indicador de prioridade.
- Indicador de fixação.
- Data da última atividade.

A criação deve ser rápida, sem obrigar preenchimento excessivo.

O editor deve adaptar seus campos ao tipo do cartão, evitando experiências completamente independentes.

## 9. Etiquetas e cores

- Um cartão pode ter várias etiquetas.
- Etiquetas são opcionais.
- Etiquetas funcionam como classificações e filtros, não como seções.
- Excluir uma etiqueta não exclui os cartões associados.
- A cor do cartão é independente das cores das etiquetas.
- Cartões sem etiquetas aparecem normalmente no Mural.
- Se o usuário criar um cartão enquanto filtra uma etiqueta, sugerir essa etiqueta automaticamente.

Os usuários podem criar, renomear, reordenar, colorir e excluir etiquetas no espaço atual.

Etiquetas são compartilhadas apenas dentro do espaço ao qual pertencem. Cada espaço possui seu próprio conjunto de etiquetas; etiquetas não são compartilhadas entre espaços.

## 10. Comentários e atividade

- Comentários pertencem a cartões.
- Cartões e comentários pertencem ao espaço do cartão.
- Não existem salas de conversa ou mensagens independentes.
- Exibir autor e data/hora.
- Ordenação cronológica: mais antigos primeiro.
- Usuários podem editar e excluir os próprios comentários.

Distinguir:

- `updated_at`: última alteração no conteúdo ou propriedades.
- `last_activity_at`: última atividade, incluindo comentários.

Comentários atualizam `last_activity_at`, mas não `updated_at`.

A implementação deve considerar comentários criados offline e preservar sua identificação e autoria durante a sincronização.

## 11. Fixação, prioridade e ordenação

Essas regras são aplicadas dentro de cada espaço, sem misturar cartões de espaços diferentes.

- Cartões fixados aparecem primeiro.
- Dentro dos fixados, ordenar por `last_activity_at`, mais recente primeiro.
- Depois, exibir os não fixados, também por atividade recente.
- Cartões prioritários continuam aparecendo no Mural.
- A tela Prioridades reúne cartões ativos marcados como prioritários.
- Comentar um cartão atualiza sua posição conforme a atividade.
- Cartões prioritários terão indicação visual discreta.

## 12. Arquivamento e Lixeira

Estados:

- `active`
- `archived`
- `trash`

Cada cartão pertence a um espaço. Arquivo e Lixeira são independentes por espaço.

Fluxo:

- Arquivar remove o cartão do Mural e das Prioridades do espaço e registra a data de arquivamento. O evento correspondente, se houver, permanece no Google Calendar.
- Excluir envia o cartão à Lixeira e registra a data de entrada. O evento correspondente, se houver, permanece no Google Calendar.
- Restaurar recupera o estado anterior (`active` ou `archived`) e preserva etiquetas, cor, prioridade, fixação e comentários.
- Restaurar um Evento da Lixeira não cria um segundo evento no Google Calendar.
- A Lixeira é compartilhada entre os participantes do espaço.

Prazo padrão de permanência na Lixeira: 30 dias.

O prazo é configurável nos Ajustes e compartilhado pelo espaço.

Deve ser possível:

- Restaurar cartões.
- Excluir definitivamente um cartão.
- Esvaziar a Lixeira.
- Receber aviso antes de reduzir o prazo quando isso puder causar exclusões definitivas.

### Exclusão definitiva de Eventos

- Antes de excluir manualmente e definitivamente um Evento, perguntar se o usuário também deseja excluir o evento correspondente do Google Calendar.
- Oferecer as opções de excluir somente o cartão ou excluir o cartão e o evento do Calendar.
- Se a integração estiver indisponível, informar que a exclusão externa está pendente ou não pôde ser concluída, sem apresentar falsamente a operação como sincronizada.
- Usar o identificador remoto do evento e operações idempotentes para evitar duplicações ou exclusões incorretas.
- Se o cartão for removido antes de a exclusão externa ser concluída, manter apenas os registros técnicos mínimos necessários para concluir ou reportar a falha, sem conservar indefinidamente dados pessoais desnecessários.

### Esvaziamento manual da Lixeira

- Esvaziar a Lixeira manualmente remove os cartões do Mural, mas não exclui eventos do Google Calendar.
- A interface deve deixar explícito que os eventos correspondentes permanecem no Calendar, sem exclusão externa silenciosa.
- A exclusão manual e definitiva de um Evento individual continua oferecendo a pergunta sobre excluir também o evento do Calendar.

### Limpeza automática da Lixeira

A limpeza automática da Lixeira não deve excluir o evento do Google Calendar.

- Após o prazo de retenção, o cartão será removido definitivamente do Mural.
- O compromisso continuará no Google Calendar.
- A limpeza automática não deverá abrir uma pergunta, pois ocorre sem interação do usuário.
- Não executar exclusão externa silenciosa.
- Se necessário, manter registros técnicos mínimos para evitar inconsistências, sem conservar indefinidamente dados pessoais desnecessários.

Essa regra é intencional: somente a exclusão manual e explícita de um Evento individual poderá solicitar a exclusão do evento externo.

A limpeza automática deverá ser executada de forma segura no backend.

## 13. Busca

A busca inicial deverá considerar:

- Título dos cartões.
- Conteúdo textual dos cartões, conforme o tipo:
  - Texto / Anotação: conteúdo livre.
  - Lista: título e itens da lista.
  - Link: título e descrição.
  - Evento: título, descrição ou observações e localização.

Requisitos:

- Ignorar diferenças entre maiúsculas e minúsculas.
- Ignorar acentos.
- Funcionar com os dados disponíveis localmente.
- Funcionar sempre dentro do espaço atual.
- Respeitar as permissões do usuário e nunca cruzar dados entre espaços.

Comentários e etiquetas poderão ser incluídos em uma etapa posterior.

## 14. Interface e experiência

- Mobile-first e responsiva.
- Mural com aparência de mural físico e simplicidade de navegação.
- Cartões com cantos discretos e cores suaves.
- Cor neutra por padrão.
- Cabeçalho compacto.
- Seletor de espaço no cabeçalho, com indicação clara do espaço atual.
- Barra inferior persistente nas telas principais.
- Botão flutuante de criação.
- Detalhes de cartão em tela própria no celular.
- Grade masonry automática.
- Não usar posicionamento manual de cartões.
- Tema claro, escuro ou automático.
- Densidade confortável ou compacta.
- A interface deve deixar claro em qual espaço o usuário está e não misturar dados entre espaços.

O cartão Evento deverá ter uma apresentação visual própria, destacando data e horário.

O cartão Link deverá apresentar identificação do provedor reconhecido pela URL, título e URL, com fallback quando o provedor não for reconhecido. Prévias visuais e metadados avançados ficam para etapa posterior.

## 15. Navegadores, PWA e funcionamento offline

Ambientes de destino:

1. **Zen Browser no Fedora (base Firefox):**
   - O aplicativo deverá funcionar normalmente.
   - A leitura e a escrita local deverão funcionar.
   - A persistência dos dados deverá ser testada.
   - O funcionamento offline deverá ser testado.
   - Não é obrigatório instalar o PWA pelo Zen Browser.

2. **Google Chrome no Fedora:**
   - O aplicativo deverá funcionar normalmente.
   - A instalação como PWA deverá ser suportada.
   - A abertura em janela própria deverá ser testada.
   - O funcionamento offline e a persistência local deverão ser testados.

3. **Google Chrome no Android:**
   - O aplicativo deverá funcionar normalmente.
   - A instalação como PWA deverá ser suportada.
   - O funcionamento offline e a persistência local deverão ser testados em dispositivo real.

Não exigir instalação pelo Firefox ou Zen Browser no Linux.

Diferenciar claramente:

- compatibilidade do aplicativo no navegador;
- instalação como PWA;
- disponibilidade da interface offline;
- persistência real dos dados locais;
- sincronização quando a conexão retornar.

A instalação do PWA, por si só, não comprova que os dados estão disponíveis offline.

A aplicação deverá:

- Abrir em janela própria quando instalada no Google Chrome.
- Disponibilizar a casca da aplicação offline.
- Manter dados locais persistentes, respeitando os limites do navegador.
- Implementar estratégia de atualização segura.
- Exibir estado de conexão e sincronização.
- Respeitar a associação do usuário aos espaços.

O funcionamento offline dos dados depende do banco local e do mecanismo de sincronização, não apenas do service worker.

Testar especialmente:

- Zen Browser no Fedora.
- Google Chrome no Fedora.
- Google Chrome no Android em dispositivo real.
- Persistência local após fechar e reabrir o aplicativo.
- Funcionamento em modo avião.
- Retorno da conexão e sincronização.
- Isolamento de dados entre múltiplos espaços.
- Comportamento em navegação privada, documentando as limitações de persistência.

## 16. Segurança

- Nunca expor chaves secretas no código cliente.
- Não utilizar chave `service_role` no navegador.
- Utilizar políticas RLS no Supabase.
- Garantir que cada participante acesse somente os espaços aos quais pertence, em todas as tabelas e consultas.
- Aplicar RLS e Sync Streams por espaço, sem consultas globais que misturem espaços.
- Não conceder acesso por convite antes do aceite da conta autenticada correspondente ao e-mail convidado.
- Definir e implementar a limpeza dos dados locais ao sair da conta ou perder acesso a um espaço.
- Alinhar permissões do banco e regras de sincronização PowerSync.
- Proteger credenciais OAuth do Google.
- Não desativar regras de segurança para facilitar testes.
- Validar permissões com pelo menos dois usuários distintos e mais de um espaço.

## 17. Regras para agentes de IA

- Leia este arquivo antes de implementar funcionalidades.
- Preserve as decisões de produto registradas.
- Não invente funcionalidades sem consultar o usuário.
- Não altere dependências ou arquitetura sem explicar o motivo.
- Prefira implementações pequenas e incrementais.
- Explique mudanças importantes em linguagem acessível.
- Não esconda erros com soluções improvisadas.
- Não introduza dados fictícios na aplicação final.
- Mantenha componentes e responsabilidades organizados.
- Considere acessibilidade e responsividade.
- Nunca exponha chaves secretas ou credenciais.
- Escreva ou atualize testes para comportamentos importantes.
- Execute verificações pertinentes após as alterações.
- Antes de grandes mudanças, apresente um plano e aguarde aprovação.

## 18. Método de trabalho

O desenvolvimento será incremental.

Para cada tarefa:

1. Examinar a estrutura existente.
2. Explicar o objetivo e o plano.
3. Identificar arquivos que serão alterados.
4. Implementar apenas o escopo aprovado.
5. Executar verificações e testes.
6. Resumir o que foi feito e explicar os conceitos novos.

O usuário está aprendendo programação durante o desenvolvimento. Priorize explicações claras e evite decisões técnicas opacas ou desnecessariamente complexas.

## 19. Prioridades de desenvolvimento

### MVP — núcleo do aplicativo

- Mural masonry.
- Cartões Texto, Lista e Link.
- Cartões Evento em sua estrutura local, sem integração inicial com Google Calendar.
- Criação e edição de cartões.
- Etiquetas e múltiplas classificações.
- Cartões sem etiquetas.
- Filtros e busca por título e conteúdo, incluindo itens de listas, descrição e localização de Eventos, e título e descrição de Links.
- Identificação do provedor de Links pela URL, com título, URL e fallback.
- Comentários.
- Cores independentes das etiquetas.
- Fixação.
- Prioridades.
- Arquivamento e restauração.
- Lixeira com prazo configurável.
- Múltiplos espaços independentes desde a primeira versão: criação, alternância, participantes, etiquetas, cartões, arquivo, lixeira e configurações por espaço.
- Convites por e-mail associados a um espaço, com validade de 7 dias.
- Administração de participantes conforme as regras da Seção 5.
- Isolamento de dados entre espaços e permissões verificadas por espaço.
- Sincronização multiusuário.
- Funcionamento offline.
- Interface responsiva.
- PWA instalável no Google Chrome no Fedora e no Android; funcionamento no Zen Browser no Fedora, sem exigir instalação.

### Etapas posteriores

- Integração com Google Calendar por espaço.
- Criação e atualização de eventos na agenda compartilhada do espaço.
- Tratamento de eventos pendentes e falhas de sincronização.
- Prévias avançadas de links, incluindo OpenGraph, oEmbed e metadados.
- Recebimento de links pelo menu de compartilhamento do Android.
- Melhorias na busca.
- Notificações de comentários e atividades importantes.
- Histórico de alterações.
- Gerenciamento aprimorado de eventos.

### Fora do escopo atual

- Armazenamento próprio de documentos e imagens.
- Cartões do tipo Arquivo.
- Upload de documentos para o Mural.
- Integração direta com a API do Google Drive.
- Sincronização bidirecional com Google Calendar.
- Exclusão externa de eventos do Google Calendar ao esvaziar a Lixeira ou na limpeza automática.
- Convites por link público.
- Organizações, times hierárquicos ou permissões complexas.
- Mensagens independentes ou salas de conversa.
- Gerenciamento complexo de projetos, subtarefas ou responsáveis.
- Eventos recorrentes e convites externos no primeiro estágio da integração com Calendar.

## 20. Decisões pendentes

- Forma de autorização do aplicativo com o Google (OAuth de uma conta designada ou service account).
- Comportamento quando o criador do espaço quiser sair do espaço.
- Política de limpeza dos dados locais ao sair da conta ou perder acesso a um espaço.
- Definição de fuso horário, eventos de dia inteiro e obrigatoriedade do horário de término.
