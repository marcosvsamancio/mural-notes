import { useEffect, useState, type FormEvent } from 'react'
import type { TestRecord } from './schema'
import {
  detectStorageCapabilities,
  formatBytes,
  requestPersistentStorage,
  type StorageCapabilities,
} from './storage-support'
import { SyncDiagnosticsSection } from '../sync/SyncDiagnosticsSection'
import { DevUploadDiagnostics } from './DevUploadDiagnostics'
import styles from './PersistenceDiagnosticsPage.module.css'

type PageStatus = 'checking' | 'ready' | 'error'

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }

  return 'Erro desconhecido ao acessar o banco local.'
}

function persistenceLabel(persisted: boolean | null): string {
  if (persisted === true) {
    return 'Concedida pelo navegador'
  }

  if (persisted === false) {
    return 'Não concedida'
  }

  return 'Não informada'
}

export function PersistenceDiagnosticsPage() {
  const [status, setStatus] = useState<PageStatus>('checking')
  const [capabilities, setCapabilities] =
    useState<StorageCapabilities | null>(null)
  const [records, setRecords] = useState<TestRecord[]>([])
  const [sdkVersion, setSdkVersion] = useState<string | null>(null)
  const [configuredVfs, setConfiguredVfs] = useState<string | null>(null)
  const [databaseFilename, setDatabaseFilename] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false

    async function initialize() {
      try {
        const detected = await detectStorageCapabilities()

        if (cancelled) {
          return
        }

        setCapabilities(detected)

        if (!detected.secureContext) {
          throw new Error(
            'Esta página não está em um contexto seguro. Abra por HTTPS ou localhost. Nenhum dado foi gravado.',
          )
        }

        if (!detected.opfsAccessible) {
          throw new Error(
            'O navegador não permitiu acesso ao OPFS. Isso é comum em janela privada ou quando o armazenamento do site está bloqueado. Nenhum fallback em memória foi usado.',
          )
        }

        if (!detected.workerSupported) {
          throw new Error(
            'Web Workers não estão disponíveis. O VFS OPFS persistente não pode ser aberto.',
          )
        }

        const databaseModule = await import('./database')
        const database = await databaseModule.getPocDatabase()
        const rows = await databaseModule.listTestRecords()

        if (cancelled) {
          return
        }

        setSdkVersion(database.sdkVersion)
        setConfiguredVfs(databaseModule.CONFIGURED_VFS)
        setDatabaseFilename(databaseModule.DATABASE_FILENAME)
        setRecords(rows)
        setStatus('ready')
      } catch (caughtError) {
        if (!cancelled) {
          setError(getErrorMessage(caughtError))
          setStatus('error')
        }
      }
    }

    void initialize()

    return () => {
      cancelled = true
    }
  }, [])

  async function refreshRecords() {
    const { listTestRecords } = await import('./database')
    setRecords(await listTestRecords())
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmedLabel = label.trim()

    if (!trimmedLabel) {
      setFormError('Informe um rótulo para o registro de teste.')
      return
    }

    setBusy(true)
    setFormError(null)
    setNotice(null)

    try {
      const { createTestRecord } = await import('./database')
      await createTestRecord(trimmedLabel)
      await refreshRecords()
      setLabel('')
      setNotice(
        `Registro “${trimmedLabel}” gravado no SQLite local via OPFS.`,
      )
    } catch (caughtError) {
      setFormError(getErrorMessage(caughtError))
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete(record: TestRecord) {
    setBusy(true)
    setFormError(null)
    setNotice(null)

    try {
      const { deleteTestRecord } = await import('./database')
      await deleteTestRecord(record.id)
      await refreshRecords()
      setNotice(`Registro “${record.label}” excluído do banco local.`)
    } catch (caughtError) {
      setFormError(getErrorMessage(caughtError))
    } finally {
      setBusy(false)
    }
  }

  async function handleRefresh() {
    setBusy(true)
    setFormError(null)

    try {
      await refreshRecords()
      setNotice('Lista recarregada a partir do SQLite local.')
    } catch (caughtError) {
      setFormError(getErrorMessage(caughtError))
    } finally {
      setBusy(false)
    }
  }

  async function handleRequestPersistence() {
    setBusy(true)
    setFormError(null)
    setNotice(null)

    try {
      const result = await requestPersistentStorage()
      setCapabilities(await detectStorageCapabilities())

      if (result === 'granted') {
        setNotice('O navegador concedeu armazenamento persistente para este site.')
      } else if (result === 'unsupported') {
        setNotice('Este navegador não oferece a API de armazenamento persistente.')
      } else {
        setNotice(
          'O navegador negou armazenamento persistente. O OPFS continua ativo, mas os dados podem ser removidos sob pressão de armazenamento.',
        )
      }
    } catch (caughtError) {
      setFormError(getErrorMessage(caughtError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={styles.page} aria-labelledby="poc-title">
      <header className={styles.header}>
        <p className={styles.eyebrow}>Prova de conceito técnica</p>
        <h1 id="poc-title" className={styles.title}>
          Persistência local com PowerSync
        </h1>
        <p className={styles.description}>
          Esta tela valida SQLite local no navegador sem Supabase, sem PowerSync
          Cloud e sem autenticação. Os registros são apenas dados técnicos de
          teste.
        </p>
      </header>

      <div className={styles.infoBanner}>
        <strong>Fora do produto final.</strong> A tabela, a rota e esta tela
        serão removidas ou substituídas quando a arquitetura definitiva for
        implementada.
      </div>

      {status === 'checking' && (
        <p className={styles.checking} role="status">
          Verificando OPFS e abrindo o banco local…
        </p>
      )}

      {import.meta.env.DEV && <SyncDiagnosticsSection />}
      {import.meta.env.DEV && <DevUploadDiagnostics />}

      {error && (
        <div className={styles.errorBanner} role="alert">
          <strong>Persistência local indisponível.</strong>
          <p>{error}</p>
        </div>
      )}

      {formError && (
        <p className={styles.formError} role="alert">
          {formError}
        </p>
      )}

      {notice && (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      )}

      {capabilities && (
        <section
          className={styles.section}
          aria-labelledby="storage-status-title"
        >
          <div className={styles.sectionHeading}>
            <h2 id="storage-status-title" className={styles.sectionTitle}>
              Estado do armazenamento
            </h2>
            <span
              className={
                status === 'ready' ? styles.badgeReady : styles.badgeError
              }
            >
              {status === 'ready' ? 'OPFS ativo' : 'Sem banco ativo'}
            </span>
          </div>

          {status === 'ready' && (
            <p className={styles.activeStorage}>
              <strong>Mecanismo ativo:</strong> OPFS (Origin Private File
              System) via <code>{configuredVfs}</code>, arquivo{' '}
              <code>{databaseFilename}</code>.
            </p>
          )}

          <dl className={styles.statusGrid}>
            <div className={styles.statusItem}>
              <dt>OPFS</dt>
              <dd>
                {capabilities.opfsAccessible
                  ? 'Disponível e acessível'
                  : capabilities.opfsSupported
                    ? 'API presente, acesso negado'
                    : 'Indisponível'}
              </dd>
            </div>
            <div className={styles.statusItem}>
              <dt>Web Worker</dt>
              <dd>{capabilities.workerSupported ? 'Disponível' : 'Indisponível'}</dd>
            </div>
            <div className={styles.statusItem}>
              <dt>Contexto seguro</dt>
              <dd>{capabilities.secureContext ? 'Sim' : 'Não'}</dd>
            </div>
            <div className={styles.statusItem}>
              <dt>Persistência protegida</dt>
              <dd>{persistenceLabel(capabilities.persisted)}</dd>
            </div>
            <div className={styles.statusItem}>
              <dt>Uso estimado</dt>
              <dd>
                {formatBytes(capabilities.usage)} de{' '}
                {formatBytes(capabilities.quota)}
              </dd>
            </div>
            <div className={styles.statusItem}>
              <dt>PowerSync core</dt>
              <dd>{sdkVersion ?? 'não inicializado'}</dd>
            </div>
          </dl>

          {status === 'ready' && capabilities.persisted === false && (
            <p className={styles.warningBanner}>
              O OPFS está ativo, mas o navegador não concedeu proteção contra
              despejo automático. Os dados sobrevivem a recarregar e reabrir o
              navegador em condições normais, porém podem ser removidos pelo
              navegador sob pressão de armazenamento. Em janela privada ou ao
              limpar os dados do site, o banco é apagado pelo próprio
              navegador.
            </p>
          )}

          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => void handleRequestPersistence()}
            disabled={busy || status !== 'ready'}
          >
            Solicitar armazenamento persistente
          </button>
        </section>
      )}

      {status === 'ready' && (
        <>
          <section className={styles.section} aria-labelledby="new-record-title">
            <h2 id="new-record-title" className={styles.sectionTitle}>
              Novo registro de teste
            </h2>
            <p className={styles.sectionDescription}>
              O registro é inserido diretamente na tabela local{' '}
              <code>test_records</code>. Nenhum servidor é contatado.
            </p>

            <form className={styles.form} onSubmit={(event) => void handleCreate(event)}>
              <label className={styles.label} htmlFor="record-label">
                Rótulo do registro
              </label>
              <div className={styles.formRow}>
                <input
                  id="record-label"
                  className={styles.input}
                  value={label}
                  onChange={(event) => setLabel(event.target.value)}
                  maxLength={120}
                  placeholder="Ex.: teste de persistência"
                  disabled={busy}
                />
                <button
                  type="submit"
                  className={styles.primaryButton}
                  disabled={busy}
                >
                  Criar registro
                </button>
              </div>
            </form>

          </section>

          <section className={styles.section} aria-labelledby="records-title">
            <div className={styles.sectionHeading}>
              <h2 id="records-title" className={styles.sectionTitle}>
                Registros persistidos
              </h2>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => void handleRefresh()}
                disabled={busy}
              >
                Atualizar lista
              </button>
            </div>

            <p className={styles.sectionDescription}>
              {records.length === 0
                ? 'Nenhum registro no banco local.'
                : `${records.length} registro(s) no banco local.`}
            </p>

            {records.length > 0 && (
              <ul className={styles.recordList}>
                {records.map((record) => (
                  <li className={styles.recordItem} key={record.id}>
                    <div className={styles.recordContent}>
                      <span className={styles.recordLabel}>{record.label}</span>
                      <span className={styles.recordMeta}>
                        {new Date(record.created_at).toLocaleString('pt-BR')} ·{' '}
                        <code>{record.id}</code>
                      </span>
                    </div>
                    <button
                      type="button"
                      className={styles.dangerButton}
                      onClick={() => void handleDelete(record)}
                      disabled={busy}
                      aria-label={`Excluir registro ${record.label}`}
                    >
                      Excluir
                    </button>
                  </li>
                ))}
              </ul>
            )}

          </section>
        </>
      )}
    </section>
  )
}
