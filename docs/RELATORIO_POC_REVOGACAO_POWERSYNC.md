# Relatório de validação — POC de revogação de acesso
**Projeto:** Mural Compartilhado  
**Ambiente:** Supabase `Mural-teste` + PowerSync Cloud `Mural-POC / Development`  
**Data:** 11/12/2026

## 1. Objetivo

Comprovar que a remoção de um participante de um espaço compartilhado impede que ele continue recebendo os dados daquele espaço, removendo também os dados já replicados localmente após a sincronização da revogação.

A POC também verifica que a revogação de um participante não prejudica os demais membros.

## 2. Ambiente utilizado

- Supabase PostgreSQL, projeto descartável `Mural-teste`.
- PowerSync Cloud, projeto `Mural-POC`, instância Development.
- Conexão PostgreSQL direta, com SSL `verify-full`.
- Usuário de replicação `powersync_role`.
- Publicação PostgreSQL `powersync`.
- Supabase Auth integrado ao PowerSync por JWKS.
- Sync Streams em edition 3.

### Configuração de autenticação

- Supabase Auth habilitado.
- JWKS URL: `https://pkqhhrguvmvuszwkyakh.supabase.co/auth/v1/.well-known/jwks.json`
- JWT Audience aceito: `authenticated`.
- Segredo legado HS256 não utilizado.
- Development Tokens habilitados temporariamente para os testes iniciais.

## 3. Escopo da POC

Foram utilizadas três tabelas:

- `spaces`
- `space_members`
- `cards`

A autorização das Sync Streams usa `space_members` como fonte de verdade. Cada usuário recebe somente os espaços dos quais participa e os dados associados a esses espaços.

## 4. Preparação dos dados

Foram criados dois espaços de teste:

1. `POC - Compartilhado`
2. `POC - Privado A`

Participantes:

- Usuário A: proprietário dos dois espaços.
- Usuário B: participante do espaço compartilhado inicialmente.

Foram criados dois cartões:

- Um cartão compartilhado.
- Um cartão privado, pertencente ao espaço de A.

## 5. Testes executados e resultados

### 5.1 Conectividade e implantação

- Conexão PowerSync ↔ PostgreSQL: aprovada.
- Publicação PostgreSQL: validada.
- Sync Streams: validadas e implantadas.
- Supabase Auth/JWKS: configurado e implantado.
- JWT Audience `authenticated`: configurado após diagnóstico de erro HTTP 401.

### 5.2 Isolamento inicial com Development Token

O usuário B recebeu:

| Tabela | Registros |
|---|---:|
| `spaces` | 1 |
| `space_members` | 2 |
| `cards` | 1 |

O espaço privado de A e seu cartão não foram entregues a B.

**Resultado: aprovado.**

### 5.3 Revogação com Development Token

A associação de B ao espaço compartilhado foi removida no PostgreSQL.

Após B executar uma nova sincronização:

- As tabelas de aplicação deixaram de aparecer no Data Inspector.
- `ps_buckets` retornou zero registros.
- O painel indicou zero buckets e zero operações pendentes.

**Resultado: aprovado.**

### 5.4 Preservação do acesso de A

O usuário A continuou recebendo os dois espaços e os dados associados, mesmo após a revogação de B.

**Resultado: aprovado.**

### 5.5 Autenticação com JWT real do Supabase

Foi utilizado um access token emitido pelo endpoint de autenticação por senha do Supabase Auth.

O primeiro teste retornou:

`PSYNC_S2105 — Unexpected "aud" claim value: "authenticated"`

A configuração de JWT Audience foi corrigida para aceitar `authenticated`.

Após o novo deploy:

- JWT real aceito pelo PowerSync.
- Conexão estabelecida.
- Sincronização em 100%.
- Duas linhas em cada uma das três tabelas para o usuário A.
- Seis registros de buckets no painel.

**Resultado: aprovado.**

### 5.6 Isolamento com JWT real

B foi autenticado com seu próprio JWT real, mas sem associação a qualquer espaço.

Resultado:

| Indicador | Resultado |
|---|---:|
| Sincronização | 100% |
| Buckets | 0 |
| Tabelas de aplicação | 0 registros |
| Operações pendentes | 0 |

**Resultado: aprovado.**

### 5.7 Revogação com JWT real

B foi temporariamente reinserido como participante do espaço compartilhado.

Com seu JWT real, recebeu:

| Tabela | Registros |
|---|---:|
| `spaces` | 1 |
| `space_members` | 2 |
| `cards` | 1 |

Em seguida, sua associação foi removida novamente no PostgreSQL, enquanto a sessão de B permanecia conectada.

Após executar a sincronização:

- As tabelas de aplicação desapareceram do Data Inspector.
- O painel indicou zero buckets.
- Os dados do espaço deixaram de estar presentes na réplica local de B.

**Resultado: aprovado.**

## 6. Resultado consolidado

| Verificação | Resultado |
|---|---|
| Conexão PostgreSQL | Aprovado |
| Publicação PostgreSQL | Aprovado |
| Sync Streams | Aprovado |
| Isolamento entre espaços | Aprovado |
| Supabase Auth via JWKS | Aprovado |
| JWT Audience `authenticated` | Aprovado |
| Autenticação com JWT real | Aprovado |
| Revogação com Development Token | Aprovado |
| Revogação com JWT real | Aprovado |
| Remoção dos dados da réplica local | Aprovado |
| Preservação do acesso de A | Aprovado |

**Conclusão:** a POC demonstrou que as Sync Streams conseguem limitar os dados sincronizados por associação ao espaço e que, após a sincronização da revogação, os dados do espaço removido deixam de estar presentes na réplica local do participante revogado.

## 7. Limitações e ressalvas

1. A POC utiliza somente três tabelas, não o schema definitivo de 12 tabelas.
2. Os testes foram executados pelo Sync Test do PowerSync, não pela integração final do PWA.
3. A remoção dos dados foi comprovada após a sincronização da revogação. Um dispositivo offline não recebe a revogação até reconectar.
4. A POC não comprova ainda o comportamento de todas as operações offline pendentes no momento da revogação.
5. A integração de escrita do cliente com PowerSync ainda precisa ser implementada e validada.
6. A autenticação e a sincronização foram testadas com JWT real, mas o fluxo completo de sessão, renovação de token e logout no aplicativo ainda está pendente.
7. Development Tokens foram utilizados temporariamente. Devem ser desabilitados na configuração destinada à produção.

## 8. Próximas etapas

1. Atualizar os documentos de status e contexto mestre.
2. Revisar o schema definitivo de 12 tabelas.
3. Planejar as Sync Streams completas, incluindo as tabelas filhas e os dados privados de backend.
4. Definir as regras de escrita, RLS, validação de autorização e operações offline.
5. Integrar Supabase Auth e PowerSync ao PWA React.
6. Validar persistência, sincronização, reconexão, conflitos e revogação no aplicativo real.
7. Manter Google Calendar para uma etapa posterior, após a validação do núcleo offline.

## 9. Decisão técnica

A arquitetura Supabase Auth + PostgreSQL + PowerSync está aprovada como base técnica para avançar à implementação integrada do Mural, respeitando as limitações e validações pendentes descritas neste relatório.

Esta aprovação não representa aprovação do schema definitivo, da integração completa do cliente ou de implantação em produção.