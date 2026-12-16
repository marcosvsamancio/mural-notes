import { useEffect, useRef, useState } from 'react'
import {
  REVOCATION_POC_DATABASE_FILENAME,
  REVOCATION_POC_VFS,
} from './database'
import {
  getRevocationPocRunner,
  type PocEvent,
  type PocSnapshot,
  type RevocationPocRunner,
  type TestCheck,
  type TestResult,
  type TestStatus,
} from './runner'
import styles from './RevocationPocPage.module.css'

type RunMode = 'all' | 'revocation' | 'mixed' | 'retry'

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }

  return 'Erro desconhecido durante a prova.'
}

function statusLabel(status: TestStatus): string {
  switch (status) {
    case 'PASSOU':
      return 'Passou'
    case 'FALHOU':
      return 'Falhou'
    case 'PARCIAL':
      return 'Parcial'
    case 'BLOQUEADO':
      return 'Bloqueado'
  }
}

function statusClassName(status: TestStatus): string {
  switch (status) {
    case 'PASSOU':
      return styles.badgePass ?? ''
    case 'FALHOU':
      return styles.badgeFail ?? ''
    case 'PARCIAL':
      return styles.badgePartial ?? ''
    case 'BLOQUEADO':
      return styles.badgeBlocked ?? ''
  }
}

function checkStatusLabel(status: TestCheck['status']): string {
  switch (status) {
    case 'pass':
      return 'passou'
    case 'fail':
      return 'falhou'
    case 'unknown':
      return 'não validado'
  }
}

function checkSymbol(status: TestCheck['status']): string {
  switch (status) {
    case 'pass':
      return '✓'
    case 'fail':
      return '✗'
    case 'unknown':
      return '?'
  }
}

function checkClassName(status: TestCheck['status']): string {
  switch (status) {
    case 'pass':
      return styles.checkPass ?? ''
    case 'fail':
      return styles.checkFail ?? ''
    case 'unknown':
      return styles.checkUnknown ?? ''
  }
}

function shortId(id: string): string {
  return id.slice(0, 8)
}

function formatDateTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString('pt-BR')
}

export function RevocationPocPage() {
  const runnerRef = useRef<RevocationPocRunner | null>(null)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [snapshot, setSnapshot] = useState<PocSnapshot | null>(null)
  const [results, setResults] = useState<TestResult[]>([])
  const [events, setEvents] = useState<PocEvent[]>([])

  async function refresh(runner: NonNullable<typeof runnerRef.current>) {
    const nextSnapshot = await runner.snapshot()
    setSnapshot(nextSnapshot)
    setEvents([...runner.events])
  }

  useEffect(() => {
    let cancelled = false

    void (async () => {
      try {
        const runner = await getRevocationPocRunner()

        if (cancelled) {
          return
        }

        runnerRef.current = runner
        setSnapshot(await runner.snapshot())
        setEvents([...runner.events])
        setReady(true)
      } catch (loadError: unknown) {
        if (!cancelled) {
          setError(errorMessage(loadError))
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [])

  async function handleRun(mode: RunMode) {
    if (busy) {
      return
    }

    setBusy(true)
    setError(null)
    setResults([])

    try {
      const runner =
        runnerRef.current ?? (await getRevocationPocRunner())
      runnerRef.current = runner

      let produced: TestResult[]

      switch (mode) {
        case 'all':
          produced = await runner.runAll()
          break
        case 'revocation':
          produced = await runner.runRevocationScenario()
          break
        case 'mixed':
          produced = [await runner.runMixedTransactionScenario()]
          break
        case 'retry':
          produced = [await runner.runRetryScenario()]
          break
      }

      setResults(produced)
      await refresh(runner)
    } catch (runError: unknown) {
      setError(errorMessage(runError))
      if (runnerRef.current) {
        setEvents([...runnerRef.current.events])
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleReset() {
    if (busy) {
      return
    }

    setBusy(true)
    setError(null)

    try {
      const runner =
        runnerRef.current ?? (await getRevocationPocRunner())
      runnerRef.current = runner

      await runner.reset()
      setResults([])
      await refresh(runner)
    } catch (resetError: unknown) {
      setError(errorMessage(resetError))
    } finally {
      setBusy(false)
    }
  }

  async function handleRefresh() {
    if (busy || !runnerRef.current) {
      return
    }

    setBusy(true)
    setError(null)

    try {
      await refresh(runnerRef.current)
    } catch (refreshError: unknown) {
      setError(errorMessage(refreshError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Prova técnica isolada</p>
        <h1 className={styles.title}>
          PowerSync: revogação e limpeza por espaço
        </h1>
        <p className={styles.description}>
          Esta página valida o comportamento real do SDK{' '}
          <code>@powersync/web</code> ao descartar operações pendentes de um
          espaço revogado, preservando os demais espaços. Ela não faz parte da
          navegação do Mural e não altera o aplicativo principal.
        </p>
      </header>

      <div className={styles.infoBanner}>
        <strong>Sem serviço externo.</strong> A prova usa um banco local
        próprio (<code>{REVOCATION_POC_DATABASE_FILENAME}</code>) com{' '}
        <code>{REVOCATION_POC_VFS}</code>. Não há conexão com Supabase,
        PowerSync Service ou qualquer backend real. O teste 5 usa um servidor
        simulado em memória.
      </div>

      {error && (
        <div className={styles.errorBanner} role="alert">
          <strong>A prova não pôde continuar.</strong>
          <p>{error}</p>
        </div>
      )}

      <section className={styles.section} aria-labelledby="controls-title">
        <div className={styles.sectionHeading}>
          <div>
            <h2 id="controls-title" className={styles.sectionTitle}>
              Executar
            </h2>
            <p className={styles.sectionDescription}>
              Cada execução limpa o banco da POC antes de montar o cenário. A
              limpeza usa <code>disconnectAndClear()</code>, não SQL direto nas
              tabelas internas.
            </p>
          </div>
          <span
            className={ready ? styles.badgeReady : styles.badgeBlocked}
            role="status"
          >
            {ready ? 'Banco local pronto' : 'Abrindo banco local'}
          </span>
        </div>

        <div className={styles.buttonRow}>
          <button
            type="button"
            className={styles.primaryButton}
            onClick={() => void handleRun('all')}
            disabled={busy || !ready}
          >
            Executar todos os testes
          </button>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => void handleRun('revocation')}
            disabled={busy || !ready}
          >
            Testes 1 a 3 (espaços A e B)
          </button>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => void handleRun('mixed')}
            disabled={busy || !ready}
          >
            Teste 4 (transação mista)
          </button>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => void handleRun('retry')}
            disabled={busy || !ready}
          >
            Teste 5 (reenvio, erros e tombstone)
          </button>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => void handleRefresh()}
            disabled={busy || !ready}
          >
            Atualizar estado
          </button>
          <button
            type="button"
            className={styles.dangerButton}
            onClick={() => void handleReset()}
            disabled={busy || !ready}
          >
            Limpar banco da POC
          </button>
        </div>

        {busy && (
          <p className={styles.busy} role="status">
            Executando operações locais…
          </p>
        )}
      </section>

      {snapshot && (
        <section className={styles.section} aria-labelledby="state-title">
          <div className={styles.sectionHeading}>
            <h2 id="state-title" className={styles.sectionTitle}>
              Estado do banco local
            </h2>
            <span className={styles.badgeNeutral}>
              {snapshot.queueCount} operação(ões) na fila
            </span>
          </div>

          <dl className={styles.statusGrid}>
            <div className={styles.statusItem}>
              <dt>Arquivo</dt>
              <dd>
                <code>{snapshot.databaseFilename}</code>
              </dd>
            </div>
            <div className={styles.statusItem}>
              <dt>SDK PowerSync</dt>
              <dd>{snapshot.sdkVersion}</dd>
            </div>
            <div className={styles.statusItem}>
              <dt>Cartões locais</dt>
              <dd>{snapshot.cards.length}</dd>
            </div>
            <div className={styles.statusItem}>
              <dt>Descartes registrados</dt>
              <dd>{snapshot.discardLog.length}</dd>
            </div>
          </dl>

          <h3 className={styles.subTitle}>Cartões no SQLite local</h3>
          {snapshot.cards.length === 0 ? (
            <p className={styles.muted}>Nenhum cartão no banco da POC.</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">ID</th>
                    <th scope="col">Espaço</th>
                    <th scope="col">Título</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.cards.map((card) => (
                    <tr key={card.id}>
                      <td>
                        <code title={card.id}>{shortId(card.id)}</code>
                      </td>
                      <td>
                        <code>{card.space_id}</code>
                      </td>
                      <td>{card.title}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 className={styles.subTitle}>Registros de descarte (localOnly)</h3>
          {snapshot.discardLog.length === 0 ? (
            <p className={styles.muted}>
              Nenhum descarte registrado no momento.
            </p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Transação</th>
                    <th scope="col">Espaço</th>
                    <th scope="col">Motivo</th>
                    <th scope="col">Operações</th>
                    <th scope="col">Tipos</th>
                    <th scope="col">Data</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.discardLog.map((row) => (
                    <tr key={row.id}>
                      <td>{row.transaction_id ?? 'sem id'}</td>
                      <td>
                        <code>{row.space_id}</code>
                      </td>
                      <td>{row.reason}</td>
                      <td>{row.operation_count}</td>
                      <td>{row.operation_types}</td>
                      <td>{formatDateTime(row.discarded_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <section className={styles.section} aria-labelledby="results-title">
        <div className={styles.sectionHeading}>
          <div>
            <h2 id="results-title" className={styles.sectionTitle}>
              Resultados
            </h2>
            <p className={styles.sectionDescription}>
              Critérios classificados como passou, falhou, parcial ou
              bloqueado. “Não validado” indica dependência de serviço real.
            </p>
          </div>
        </div>

        {results.length === 0 ? (
          <p className={styles.muted}>
            Execute um cenário para ver os resultados.
          </p>
        ) : (
          <div className={styles.resultList} aria-live="polite">
            {results.map((result) => (
              <article className={styles.resultCard} key={result.id}>
                <div className={styles.resultHeader}>
                  <h3 className={styles.resultTitle}>{result.title}</h3>
                  <span
                    className={statusClassName(result.status)}
                    aria-label={`Status: ${statusLabel(result.status)}`}
                  >
                    {result.status}
                  </span>
                </div>

                <ul className={styles.checkList}>
                  {result.checks.map((item) => (
                    <li
                      className={styles.checkItem}
                      key={item.label}
                      aria-label={`${item.label}: ${checkStatusLabel(item.status)}`}
                    >
                      <span
                        className={`${styles.checkSymbol} ${checkClassName(item.status)}`}
                        aria-hidden="true"
                      >
                        {checkSymbol(item.status)}
                      </span>
                      <div className={styles.checkBody}>
                        <span className={styles.checkLabel}>{item.label}</span>
                        {item.detail && (
                          <span className={styles.checkDetail}>
                            {item.detail}
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>

                {result.notes.length > 0 && (
                  <ul className={styles.noteList}>
                    {result.notes.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className={styles.section} aria-labelledby="limits-title">
        <h2 id="limits-title" className={styles.sectionTitle}>
          O que esta prova valida — e o que não valida
        </h2>

        <h3 className={styles.subTitle}>Validado localmente</h3>
        <ul className={styles.plainList}>
          <li>
            Identificação do espaço de cada operação pendente, inclusive PATCH
            e DELETE, com <code>trackPrevious</code>.
          </li>
          <li>
            Descarte de transações de um espaço revogado com registro prévio em
            tabela <code>localOnly</code> e <code>transaction.complete()</code>.
          </li>
          <li>
            Preservação e continuidade das operações dos demais espaços.
          </li>
          <li>
            Detecção de transação mista e interrupção sem descarte automático.
          </li>
          <li>
            Idempotência de reenvio, erro transitório, rejeição permanente e
            tombstone, simulados em um backend em memória.
          </li>
        </ul>

        <h3 className={styles.subTitle}>Não validado nesta POC</h3>
        <ul className={styles.plainList}>
          <li>
            Remoção das linhas locais pelo Sync Stream após a revogação. Isso
            exige PowerSync Service e Supabase reais; o descarte da fila sozinho
            não apaga a linha local.
          </li>
          <li>
            RLS, triggers, constraints, unicidade e tombstones reais no
            Postgres.
          </li>
          <li>
            Sessão expirada, renovação de token e troca de conta.
          </li>
          <li>Múltiplas abas e comportamento do OPFS sob pressão de disco.</li>
          <li>
            Revogação de acesso percebida por um dispositivo offline antes de
            reconectar.
          </li>
        </ul>

        <div className={styles.warningBanner}>
          <strong>Limite intencional do teste 3.</strong> A POC não simula uma
          resposta de download do servidor. Ela demonstra que o descarte não
          gera DELETE de limpeza, mas a remoção de A1 e A2 do SQLite só pode ser
          provada com uma Sync Stream real. O status fica PARCIAL por isso.
        </div>
      </section>

      <section className={styles.section} aria-labelledby="events-title">
        <div className={styles.sectionHeading}>
          <h2 id="events-title" className={styles.sectionTitle}>
            Registro de execução
          </h2>
          <span className={styles.badgeNeutral}>
            {events.length} evento(s)
          </span>
        </div>

        {events.length === 0 ? (
          <p className={styles.muted}>Nenhum evento registrado ainda.</p>
        ) : (
          <ol className={styles.eventList}>
            {[...events].reverse().map((event, index) => (
              <li className={styles.eventItem} key={`${event.at}-${index}`}>
                <time className={styles.eventTime} dateTime={event.at}>
                  {formatDateTime(event.at)}
                </time>
                <span>{event.message}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  )
}
