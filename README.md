# Mural Compartilhado

Aplicativo web para organizar informações práticas compartilhadas entre
pessoas. A experiência central é um mural digital de cartões, inspirado em
murais físicos e no Google Keep, com espaços independentes por grupo.

O projeto está sendo desenvolvido de forma incremental. O `AGENTS.md` é a
referência principal de produto e arquitetura.

## Estado atual

**Etapa 1 — Fundação técnica (concluída). Etapa 2 — Prova de conceito de
persistência local (concluída). Autenticação Supabase no cliente
(implementada, com testes automatizados usando cliente mockado).** A base da
aplicação está pronta, mas as funcionalidades de negócio ainda não foram
implementadas.

Já existe:

- Estrutura React + TypeScript + Vite.
- React Router com as quatro áreas principais.
- `AppShell` responsivo com cabeçalho, seletor visual de espaço e barra
  inferior de navegação.
- Páginas provisórias com estados vazios, sem dados fictícios.
- Tokens de estilo e temas claro e escuro automáticos.
- Testes de renderização e navegação com Vitest e Testing Library.
- Prova de conceito isolada de SQLite local em OPFS com PowerSync Web,
  validada no Chrome Android (detalhes abaixo).
- Autenticação Supabase Auth por e-mail e senha no cliente React: cadastro,
  login, logout, recuperação da sessão existente e proteção das rotas
  principais (`@supabase/supabase-js`, cliente singleton; detalhes abaixo).
- Leitura funcional do PowerSync: consulta reativa dos espaços do usuário
  autenticado a partir do SQLite local, seletor de espaço funcional com
  seleção compartilhada entre páginas e diagnóstico de contagens locais
  somente em desenvolvimento (`/diagnostico-persistencia`).
- Validação manual real do download (13/12/2026, modo download-only, três
  tabelas da POC): usuário A recebeu 2 espaços/`space_members: 2`/`cards: 2`;
  usuário B, após associação administrativa de teste sem fluxo de convites,
  recebeu somente o espaço compartilhado (`spaces: 1`, `space_members: 2`,
  `cards: 1`), com seletor atualizado sem recarregar a página. Isolamento por
  usuário/espaço autorizado validado no PWA real nesse escopo.

Ainda **não** existe:

- Escrita/upload de dados, criação de espaços e gestão/convites de
  participantes (a associação de teste do usuário B foi administrativa no
  Supabase, não funcionalidade do app).
- Cartões, etiquetas, comentários, prioridades, arquivo ou lixeira.
- Funcionamento offline completo do aplicativo, upload/fila de mutações e
  validação de persistência após fechar e reabrir completamente o navegador
  (o download-only de espaços já foi validado; `navigator.storage.persist()`
  foi concedido na validação real de 13/12/2026).
- PWA instalável/service worker ou Google Calendar.
- Notificações.

As telas vazias atuais são apenas a fundação visual. Elas não simulam dados
persistentes nem funcionalidades futuras.

### Prova de conceito de persistência local (Etapa 2) — concluída

Existe uma tela técnica isolada em `/diagnostico-persistencia` (também
acessível por um cartão em **Ajustes**) para validar SQLite local real no
navegador com o PowerSync Web, **sem** Supabase, servidor remoto, PowerSync
Cloud ou autenticação.

- A tabela de teste `test_records` é criada com `localOnly: true`; nada é
  enviado para fila de sincronização.
- O VFS é configurado explicitamente como `SimpleOpfsVFS` (OPFS). O modo
  `vfs: 'auto'` não é usado, para impedir fallback silencioso para memória.
- A tela permite criar, listar e excluir registros técnicos e mostra o
  mecanismo ativo, o estado do OPFS, Web Worker, contexto seguro,
  `navigator.storage.persist()` e estimativa de uso.
- Se OPFS ou worker não estiverem disponíveis, a tela mostra erro claro e
  **não** abre o banco. Não há fallback para `localStorage`, IndexedDB ou
  memória.

A prova de conceito cumpriu seu objetivo e foi validada em **Chrome Android
real**, acessando o servidor de desenvolvimento por HTTPS local com mkcert:

- contexto seguro reconhecido;
- OPFS suportado e acessível;
- Web Worker disponível;
- criação de registro e leitura após atualizar a lista;
- dados preservados após recarregar a página;
- dados preservados após fechar e reabrir a guia;
- dados preservados após fechar completamente e reabrir o Chrome.

Limitações confirmadas:

- `navigator.storage.persist()` **não foi concedido** no Android. O OPFS
  permanece ativo, mas os dados podem ser removidos pelo navegador sob pressão
  de armazenamento.
- A validação não cobre Supabase, PowerSync Service, autenticação,
  sincronização, multiusuário, múltiplos espaços, múltiplas abas, busca,
  migrações de schema nem casca offline.
- O funcionamento offline do aplicativo completo **não** foi validado: a prova
  de conceito não possui service worker.
- Em janela privada do Firefox o OPFS é bloqueado e a tela exibe erro, como
  esperado. No Chrome anônimo o OPFS funciona, mas os dados são descartados ao
  encerrar a sessão privada.

A rota `/diagnostico-persistencia`, a tela, a tabela `test_records` e o módulo
`src/persistence-poc/` são **temporários**. Serão removidos quando a
persistência real estiver implementada e validada, sem manter dados técnicos na
aplicação final.

O HTTPS local com mkcert foi usado apenas para os testes no Android. Os
certificados ficam em `.cert/`, não são versionados e não fazem parte do produto
final. A hospedagem planejada é a **Vercel**, com HTTPS fornecido pela
plataforma; a configuração ainda não foi feita.

O modelo de dados real, as fases de implementação e os riscos técnicos estão
registrados como **planejamento** no `AGENTS.md`. Na etapa da POC local,
nenhuma tabela do produto, autenticação, sincronização ou integração havia
sido implementada (etapas posteriores são descritas acima).

### Autenticação Supabase no cliente

A integração com Supabase Auth (projeto de desenvolvimento `Mural-teste`) está
implementada no cliente React, sem qualquer alteração de migrations, RLS,
Sync Streams ou PowerSync nesta etapa:

- cliente Supabase singleton em `src/auth/supabaseClient.ts`, criado a partir
  de `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (validadas na inicialização,
  com erro claro quando ausentes);
- contexto de autenticação em `src/auth/AuthProvider.tsx` /
  `src/auth/auth-context.ts`: recupera a sessão existente, escuta
  `onAuthStateChange`, expõe `signIn`, `signUp` e `signOut` e trata a corrida
  entre `getSession` e eventos de autenticação;
- tela de entrada/cadastro responsiva em `/entrar` (alias `/login`), que
  distingue o cadastro com sessão imediata daquele que exige confirmação de
  e-mail (usuário sem sessão);
- rotas principais protegidas por `src/auth/ProtectedRoute.tsx`: sem sessão,
  o usuário é redirecionado para `/entrar` preservando o destino pretendido;
  durante a recuperação da sessão, um estado de carregamento é exibido;
- logout disponível na seção **Conta** de Ajustes, que também mostra o e-mail
  da sessão.

A persistência da sessão é responsabilidade do SDK do Supabase; tokens não são
armazenados manualmente. Projetos novos do Supabase usam a chave publicável
(`VITE_SUPABASE_PUBLISHABLE_KEY`) como substituta direta da anon key, por isso
o cliente também a aceita quando `VITE_SUPABASE_ANON_KEY` não está definida.

Os testes automatizados usam um cliente Supabase mockado
(`src/test/mockSupabaseClient.ts`) e não dependem de conexão real. Login/sessões
reais foram exercitados na validação manual de 13/12/2026; cadastro com
confirmação de e-mail e troca de conta em situações de sincronização ainda
não foram validados.

## Tecnologias

| Tecnologia | Uso |
| --- | --- |
| React 19 | Interface |
| TypeScript 6 | Tipagem estática em modo `strict` |
| Vite 8 | Servidor de desenvolvimento e build |
| React Router 7 | Navegação entre as áreas |
| PowerSync Web 2.7.2 | SQLite local no OPFS; prova de conceito de persistência e integração download-only |
| Supabase JS (`@supabase/supabase-js`) | Autenticação Supabase Auth no cliente |
| CSS custom properties | Tokens de estilo e temas claro/escuro |
| ESLint 10 | Análise estática |
| Vitest 5 + Testing Library | Testes automatizados |
| jsdom | Ambiente de DOM nos testes |

Planejadas, mas **não instaladas** nesta etapa: PWA/service worker e
integração com Google Calendar. O PowerSync Web é usado pela prova de
conceito de persistência local e pela integração download-only do cliente;
ainda não há escrita/upload do aplicativo.

## Requisitos

- Node.js 22.22.2 ou superior (LTS 22), 24.15 ou superior (LTS 24), ou 26+.
- npm 10 ou superior.

Versões usadas no desenvolvimento desta etapa: Node.js 22.23.4 e npm 10.9.9.

## Instalação e comandos

```bash
npm install
npm run dev
```

O Vite exibirá no terminal o endereço local da aplicação. O Mural é servido
sob o prefixo `/mural/`, por exemplo `http://localhost:5173/mural/`.

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Inicia o servidor de desenvolvimento |
| `npm run dev:lan` | Inicia o servidor em HTTPS na rede local (requer mkcert e certificados em `.cert/`) |
| `npm run build` | Verifica os tipos e gera o build de produção em `dist/` |
| `npm run preview` | Serve localmente o build de produção |
| `npm run lint` | Executa o ESLint |
| `npm run typecheck` | Executa apenas a verificação de tipos |
| `npm test` | Executa os testes uma vez |
| `npm run test:watch` | Executa os testes em modo observação |

## HTTPS na rede local (mkcert)

A prova de conceito de persistência usa OPFS, que o navegador só libera em
contexto seguro. `localhost` já é contexto seguro, mas um IP da rede local em
HTTP não é. Para testar no Chrome do Android sem Tailscale e sem serviço pago,
o projeto usa uma CA local criada pelo `mkcert`.

O HTTPS é opcional: `npm run dev` continua em HTTP, e `npm run dev:lan` ativa
o TLS lendo `.cert/lan-key.pem` e `.cert/lan-cert.pem`. Certificados e chaves
ficam em `.cert/`, que é ignorado pelo Git.

### 1. Instalar o mkcert e criar a CA local (Fedora)

```bash
sudo dnf install mkcert
mkcert -install
```

`mkcert -install` instala a CA local no armazenamento de confiança do sistema
(Chrome) e no NSS (Firefox/Zen). Execute apenas na máquina de desenvolvimento.

### 2. Gerar o certificado para o IP da rede local

Com o IP atual `192.168.0.66`:

```bash
mkdir -p .cert
mkcert \
  -key-file .cert/lan-key.pem \
  -cert-file .cert/lan-cert.pem \
  192.168.0.66 localhost 127.0.0.1
```

O IP precisa estar na lista para o Chrome validar o endereço. Se o IP mudar no
roteador, gere o certificado novamente com o novo IP.

### 3. Instalar a CA pública no Android

Instale **somente** o certificado público (`rootCA.pem`), nunca o
`rootCA-key.pem`.

1. Descubra a pasta da CA: `mkcert -CAROOT`.
2. Transfira `rootCA.pem` para o celular com a extensão `.crt` (o conteúdo PEM
   é o mesmo). Use cabo USB ou, temporariamente:
   ```bash
   cd "$(mkcert -CAROOT)"
   python3 -m http.server 8000
   ```
   e baixe `http://192.168.0.66:8000/rootCA.crt` no Android.
3. Em **Configurações → Segurança e privacidade → Mais configurações de
   segurança → Criptografia e credenciais → Instalar um certificado →
   Certificado CA**, escolha o arquivo e confirme o aviso. Em aparelhos
   Samsung, o caminho costuma ser **Biometria e segurança → Outras
   configurações de segurança → Instalar do armazenamento**.
4. Confira em **Credenciais confiáveis → aba Usuário** e reinicie o Chrome se
   necessário.

### 4. Iniciar o servidor e acessar

```bash
npm run dev:lan
```

No Android, abra `https://192.168.0.66:5173/mural/` e depois
`https://192.168.0.66:5173/mural/diagnostico-persistencia`.

### 5. Validar a persistência

Na tela de diagnóstico, confirme **contexto seguro**, **OPFS suportado**,
**OPFS acessível** e **Web Worker**. Crie um registro, recarregue a página e
confirme que ele permanece. Feche a aba e abra novamente para verificar a
persistência real.

O modo avião ainda não valida a casca do aplicativo: não há service worker
nesta etapa, então a dev server precisa estar acessível. O teste offline do PWA
será feito separadamente.

### Problemas comuns

- `ERR_CERT_AUTHORITY_INVALID`: a CA não foi instalada no Android, o arquivo
  não tem extensão `.crt` ou o Chrome não foi reiniciado.
- `ERR_CERT_COMMON_NAME_INVALID`: o IP mudou ou não foi incluído no comando do
  `mkcert`.
- A tela continua sem contexto seguro: confirme que a URL usa `https://` e o
  mesmo IP do certificado.
- Zen Browser Flatpak pode não enxergar a CA do sistema por causa do sandbox
  NSS. No desktop isso não bloqueia os testes, pois `http://localhost` já é
  contexto seguro.

### Segurança

- `.cert/` é ignorado pelo Git. Nunca versione chaves privadas.
- `rootCA-key.pem`, na pasta indicada por `mkcert -CAROOT`, é o arquivo mais
  sensível: ele permite emitir certificados aceitos pelos seus dispositivos.
- Instalar a CA no celular faz o aparelho confiar em qualquer certificado
  emitido por ela. Use um aparelho de teste e remova a CA depois das
  validações.
- O servidor de desenvolvimento não deve ser exposto fora da rede local
  confiável.

## Estrutura de pastas

```text
.
├── public/
│   └── favicon.svg
├── src/
│   ├── app/                  # Composição das rotas e testes da aplicação
│   ├── auth/                 # Cliente Supabase, contexto de autenticação e proteção de rotas
│   ├── spaces/               # Consulta reativa de espaços e seleção do espaço atual
│   ├── components/
│   │   ├── layout/           # AppShell e navegação principal
│   │   ├── spaces/           # Seletor funcional de espaço
│   │   └── ui/               # Componentes reutilizáveis e ícones
│   ├── pages/                # Mural, Prioridades, Arquivo, Ajustes e autenticação
│   ├── persistence-poc/      # Prova de conceito de persistência local
│   ├── styles/               # Tokens e estilos globais
│   ├── test/                 # Configuração de apoio aos testes
│   ├── main.tsx              # Entrada da aplicação
│   └── ...
├── AGENTS.md                 # Referência de produto e arquitetura
├── eslint.config.js
├── index.html
├── tsconfig.app.json
├── tsconfig.node.json
├── vite.config.ts
└── package.json
```

## Rotas disponíveis

O aplicativo ocupa o prefixo `/mural/` para conviver com outro serviço na raiz
do mesmo domínio. As rotas abaixo são relativas a esse prefixo.

| Rota | Área |
| --- | --- |
| `/mural/` | Mural |
| `/mural/prioridades` | Prioridades |
| `/mural/arquivo` | Arquivo |
| `/mural/ajustes` | Ajustes |
| `/mural/diagnostico-persistencia` | Prova de conceito de persistência local (fora do produto) |
| `/mural/entrar` | Autenticação (login/cadastro); alias em `/mural/login` |

Rotas desconhecidas redirecionam para `/mural/`. As rotas principais exigem
sessão autenticada e redirecionam usuários não autenticados para `/entrar`.
Ainda não existem rotas de cartão, edição ou lixeira.

## TypeScript

Além de `strict`, o projeto habilita verificações como:

- `noUncheckedIndexedAccess` — acesso a índices é tratado como possivelmente
  indefinido.
- `exactOptionalPropertyTypes` — propriedades opcionais não aceitam
  `undefined` de forma implícita.
- `noImplicitOverride` — sobrescritas precisam ser explícitas.
- `noUnusedLocals` e `noUnusedParameters` — variáveis e parâmetros sem uso
  geram erro.
- `noFallthroughCasesInSwitch` — impede quedas acidentais entre casos de
  `switch`.
- `noUncheckedSideEffectImports` — imports apenas por efeito colateral
  precisam existir.

Os testes também são verificados pelo TypeScript.

## Estilos e temas

- Os tokens ficam em `src/styles/tokens.css`: cores, tipografia,
  espaçamentos, bordas, sombras, layout e transições.
- O tema segue a preferência do sistema (`prefers-color-scheme`).
- O atributo `data-theme` já é suportado no CSS para uma futura escolha manual
  de tema, mas ainda não há seletor na interface.
- O layout é mobile-first, com barra inferior persistente e áreas de toque
  confortáveis.
- Não há biblioteca de UI externa nesta etapa.

## Testes

Os testes atuais verificam:

- Renderização do Mural e das quatro áreas de navegação.
- Navegação entre Mural, Prioridades, Arquivo e Ajustes.
- Indicação da área atual com `aria-current`.
- Acesso ao Mural pelo link da marca.
- Redirecionamento de rotas desconhecidas.
- Estado indisponível do seletor de espaço, sem dados fictícios.
- Detecção de OPFS e da API de armazenamento persistente em
  `src/persistence-poc/storage-support.test.ts`, incluindo negação de acesso e
  ausência de suporte.
- Espaços com banco mockado (sem rede/OPFS): lista com dois espaços, vazia,
  carregando e com erro; associação ao UUID da sessão; atualização reativa;
  alternância e persistência da seleção por usuário; isolamento entre
  usuários; cancelamento do watcher ao desmontar; seletor acessível e
  diagnóstico de contagens.
- Autenticação com cliente Supabase mockado (sem rede): estado inicial de
  carregamento, sessão existente, usuário não autenticado, login com sucesso e
  com erro, cadastro com sessão e cadastro que exige confirmação de e-mail,
  logout e proteção de rotas com retorno ao destino pretendido após o login.

O banco PowerSync real não é exercitado no jsdom, que não implementa OPFS. A
gravação foi validada manualmente no Chrome 159 no Fedora, no Firefox 162 e no
Zen Browser 1.26b (Flatpak).

Para executar:

```bash
npm test
```

## Segurança e ambiente

- Nenhum segredo deve ser versionado.
- Arquivos `.env` e `.env.*` são ignorados pelo Git; `.env.example` pode ser
  versionado e documenta as variáveis públicas do cliente.
- O cliente Supabase usa `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`
  (definidas em `.env.local`, nunca versionado). Como alternativa para projetos
  novos, `VITE_SUPABASE_PUBLISHABLE_KEY` também é aceita. Nunca use
  `service_role` ou qualquer segredo privilegiado no cliente.
- A variável `MURAL_HTTPS=1` habilita o HTTPS local; ela não é necessária no
  fluxo padrão em HTTP.
- Certificados e chaves do `mkcert` ficam em `.cert/`, que é ignorado pelo Git.
- Chaves com poder administrativo jamais devem ser usadas no código cliente
  quando o backend for implementado.

## Documentação do produto

Consulte o [`AGENTS.md`](./AGENTS.md) para visão do produto, regras de
privacidade, funcionamento offline, tipos de cartão, espaços, permissões e
prioridades de desenvolvimento.

Este README descreve apenas o que existe no código hoje. Funcionalidades
planejadas no `AGENTS.md` não devem ser consideradas implementadas.
