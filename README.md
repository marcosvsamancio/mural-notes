# Mural Compartilhado

Aplicativo web para organizar informações práticas compartilhadas entre
pessoas. A experiência central é um mural digital de cartões, inspirado em
murais físicos e no Google Keep, com espaços independentes por grupo.

O projeto está sendo desenvolvido de forma incremental. O `AGENTS.md` é a
referência principal de produto e arquitetura.

## Estado atual

**Etapa 1 — Fundação técnica.** A base da aplicação está pronta, mas as
funcionalidades de negócio ainda não foram implementadas.

Já existe:

- Estrutura React + TypeScript + Vite.
- React Router com as quatro áreas principais.
- `AppShell` responsivo com cabeçalho, seletor visual de espaço e barra
  inferior de navegação.
- Páginas provisórias com estados vazios, sem dados fictícios.
- Tokens de estilo e temas claro e escuro automáticos.
- Testes de renderização e navegação com Vitest e Testing Library.

Ainda **não** existe:

- Autenticação, Supabase ou banco de dados.
- Gestão real de espaços e participantes.
- Cartões, etiquetas, comentários, prioridades, arquivo ou lixeira.
- Persistência local, funcionamento offline ou sincronização.
- PowerSync, PWA, service worker ou Google Calendar.
- Notificações.

As telas vazias atuais são apenas a fundação visual. Elas não simulam dados
persistentes nem funcionalidades futuras.

## Tecnologias

| Tecnologia | Uso |
| --- | --- |
| React 19 | Interface |
| TypeScript 6 | Tipagem estática em modo `strict` |
| Vite 8 | Servidor de desenvolvimento e build |
| React Router 7 | Navegação entre as áreas |
| CSS custom properties | Tokens de estilo e temas claro/escuro |
| ESLint 10 | Análise estática |
| Vitest 5 + Testing Library | Testes automatizados |
| jsdom | Ambiente de DOM nos testes |

Planejadas, mas **não instaladas** nesta etapa: Supabase, PowerSync, SQLite
local, PWA/service worker e integração com Google Calendar.

## Requisitos

- Node.js 22.22.2 ou superior (LTS 22), 24.15 ou superior (LTS 24), ou 26+.
- npm 10 ou superior.

Versões usadas no desenvolvimento desta etapa: Node.js 22.23.4 e npm 10.9.9.

## Instalação e comandos

```bash
npm install
npm run dev
```

O Vite exibirá no terminal o endereço local da aplicação.

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Inicia o servidor de desenvolvimento |
| `npm run build` | Verifica os tipos e gera o build de produção em `dist/` |
| `npm run preview` | Serve localmente o build de produção |
| `npm run lint` | Executa o ESLint |
| `npm run typecheck` | Executa apenas a verificação de tipos |
| `npm test` | Executa os testes uma vez |
| `npm run test:watch` | Executa os testes em modo observação |

## Estrutura de pastas

```text
.
├── public/
│   └── favicon.svg
├── src/
│   ├── app/                  # Composição das rotas e testes da aplicação
│   ├── components/
│   │   ├── layout/           # AppShell e navegação principal
│   │   ├── spaces/           # Seletor visual de espaço (placeholder)
│   │   └── ui/               # Componentes reutilizáveis e ícones
│   ├── pages/                # Mural, Prioridades, Arquivo e Ajustes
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

| Rota | Área |
| --- | --- |
| `/` | Mural |
| `/prioridades` | Prioridades |
| `/arquivo` | Arquivo |
| `/ajustes` | Ajustes |

Rotas desconhecidas redirecionam para `/`. Ainda não existem rotas de cartão,
edição, lixeira ou autenticação.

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

Para executar:

```bash
npm test
```

## Segurança e ambiente

- Nenhum segredo deve ser versionado.
- Arquivos `.env` e `.env.*` são ignorados pelo Git; `.env.example` pode ser
  versionado quando existir uma variável documentada.
- Ainda não há variáveis de ambiente necessárias.
- Chaves com poder administrativo jamais devem ser usadas no código cliente
  quando o backend for implementado.

## Documentação do produto

Consulte o [`AGENTS.md`](./AGENTS.md) para visão do produto, regras de
privacidade, funcionamento offline, tipos de cartão, espaços, permissões e
prioridades de desenvolvimento.

Este README descreve apenas o que existe no código hoje. Funcionalidades
planejadas no `AGENTS.md` não devem ser consideradas implementadas.
