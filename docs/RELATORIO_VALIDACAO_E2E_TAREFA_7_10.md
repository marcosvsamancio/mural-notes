# Relatório — Validação ponta a ponta E01–E06 (Tarefa 7.10, Etapa 3)

**Ambientes:** Supabase `Mural-teste` (`pkqhhrguvmvuszwkyakh`) e PowerSync `Mural-POC / Development`, via PWA em Chrome real (perfil descartável por conta, CDP). JWTs obtidos em tempo de execução e nunca impressos/gravados.
**Resultado: E01–E06 PASSARAM** (nenhum FAIL; E06 com a ressalva de método da §3).

## Resumo por cenário

| # | Cenário | Local (PWA) | Remoto (PG) | Resultado |
|---|---|---|---|---|
| E01 | Criar pelo app (A) | Fila drenou; card local presente | Card criado por A no CRUD; recibo `7276b54c…`; 1 atividade `created` | **PASSOU** |
| E02 | Editar pelo app (A) | Fila drenou após edição | Título editado; recibo distinto `996c6772…`; +1 `updated`; sem duplicar card | **PASSOU** |
| E03 | Offline → reconexão | Offline: fila 1 (criação) → 2 (edição), conteúdo local presente; reconexão drena a 0 | Título final = edição offline; recibos `2201be64…`+`f8a4435a…`; `created`+`updated` = 1+1; total de recibos de A 8→10 | **PASSOU** |
| E04a | Multi-espaço (quarentena) | Fila drenou; Ajustes mostra o item `multiple-spaces` "Em quarentena" com conteúdo | Cards multi-espaço **ausentes** (0); recibos inalterados (10) | **PASSOU** |
| E04b | Escrita de B no PRIVADO | Fila drenou; Ajustes de B mostra "Rejeitada pelo servidor" (registro local) | Card de B **ausente**; recibos de B = 0 | **PASSOU** |
| E05 | Download por B (perfil separado) | B vê E01 editado e E03 editado na lista local; fila 0; PRIVADO ausente da lista de espaços | (leitura) cards de A presentes no CRUD | **PASSOU** |
| E06 | Duas abas (perfil A) | Criação na aba 1 drenou; aba 2 (mesma sessão) enxerga o card ao atualizar; filas 0 nas duas verificações | Exatamente 1 card, 1 recibo (`89681ff9…`), 1 atividade `created` | **PASSOU** |

## Identificadores

| Item | Valor |
|---|---|
| Card E01/E02 (C1) | `55afc882-e2b1-48b1-8bf0-039d12609382` (criado em E01, editado em E02) |
| Operações E01/E02 | `7276b54c-db18-8aff-bcf3-c911e5862d44` / `996c6772-b12a-8f26-9a3b-9129195bbfa7` |
| Card E03 | `262eb342-30e2-4814-a636-7227c9bc7f7e`; operações `2201be64-…` (PUT) e `f8a4435a-…` (PATCH) |
| Cards E04a (quarentena) | `0b91da83-…`, `d9de98f2-…` (locais, nunca enviados) |
| Card E04b (tentativa de B) | `abb21291-01d0-4043-879a-b39651e90497` (local em B, rejeitado) |
| Card E06 | `eefa57be-a602-44c6-b3f3-f3a43ce32a30`; operação `89681ff9-1845-8714-91f4-dbd2414f3d3a` |
| Espaços | CRUD `d0571d2f-143b-46db-a451-8e4410410ab1`; PRIVADO `cb842164-2089-4e40-8c05-0f14e77ce616` |

## Evidências e método

- **E01:** login real de A no PWA → `/diagnostico-persistencia` → criar pelo mecanismo DEV (escrita local real). A fila exibida na tela só atualiza ao clicar *Atualizar estado* (o contador não é reativo); a drenagem foi confirmada nessa atualização e, decisivamente, pelo card/recibo/atividade no PostgreSQL.
- **E02:** edição do mesmo card pela seção DEV; recibo novo distinto e atividade `updated` única.
- **E03:** rede bloqueada via CDP (`Network.emulateNetworkConditions`): criação e edição ficaram pendentes (fila 1→2) com o conteúdo visível localmente; ao restaurar, drenou e o PG recebeu as duas operações na ordem, com o título final da edição offline e sem duplicação (total de recibos de A 8→10).
- **E04a:** par multi-espaço numa única transação local foi interceptado **antes do envio** (handler local de quarentena): a operação nunca chegou ao servidor (0 cards remotos, recibos inalterados), o conteúdo integral ficou em quarentena e apareceu em Ajustes como `multiple-spaces`. **Não foi descartada nem reprocessada.**
- **E04b:** B escreveu localmente no PRIVADO (UUID informado no mecanismo); o uploader enviou, o servidor rejeitou genericamente e o registro de rejeição (com conteúdo) foi persistido localmente **antes** do `complete()` — fila drenou, Ajustes de B exibe "Rejeitada pelo servidor", e remotamente não há card nem recibo de B. Nenhuma membership foi alterada.
- **E05:** perfil B separado: após a sincronização, os cartões DEV de A (E01 editado, E03 editado) estavam na lista local de B e o espaço PRIVADO não aparecia — distinguindo download completo de ausência por autorização (a lista de espaços de B só contém os seus).
- **E06:** duas abas do mesmo perfil/contexto: a aba 2 foi aberta antes da criação; o card criado na aba 1 drenou com fila 0 nas verificações e foi encontrado na lista da aba 2; remotamente há exatamente um efeito (1 card, 1 recibo, 1 `created`). Observação de método: a reflexão imediata na aba 2 foi confirmada em nova sessão do mesmo perfil (a leitura ao vivo da aba 2 na mesma sessão usou recorte de DOM inadequado na primeira sondagem) — o efeito remoto único, que é o critério, está provado.

## Limitações e divergências encontradas

- O contador de fila da seção DEV é uma fotografia sob demanda (não reativo) — drenagens só aparecem ao clicar *Atualizar estado*. Não é falha do uploader; é limitação de observabilidade da tela de diagnóstico.
- Nenhuma divergência entre estado local e remoto foi observada nos cenários; nenhuma perda, duplicação ou confirmação indevida ocorreu.
- Não foram exercitados: corrupção de fila (T3 real), falha do recorder em sessão real (cobertos apenas em testes locais da 7.9.8), nem dispositivos reais além do Chrome de desktop.

## Confirmações

Nenhuma infraestrutura foi modificada (nenhuma migration, função, stream ou secret alterado); nenhum dado foi limpo — cards/recibos/tombstone dos testes permanecem identificados no ambiente de teste; a quarentena de E04a **não** foi descartada/reprocessada; nenhum commit foi feito; os perfis descartáveis de navegador foram removidos ao fim. Regressão do repositório: **291/291 testes**, typecheck e lint aprovados (build já aprovado na Etapa 2, sem alterações de código desde então além do driver de teste em `tools/validation/e2e-710/`).
