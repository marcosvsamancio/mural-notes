import { useState, type FormEvent } from 'react'
import { useAuth } from '../auth/auth-context'
import { getSupabaseClient } from '../auth/supabaseClient'
import styles from '../pages/pages.module.css'
import { useSpaces } from './spaces-context'
import { useTrashRetention } from './useTrashRetention'

export function SpaceSettings() {
  const { currentSpace } = useSpaces()
  const userId = useAuth().user?.id
  const days = useTrashRetention(currentSpace?.id ?? null)
  if (!currentSpace || currentSpace.created_by !== userId) return null
  return (
    <Form key={`${currentSpace.id}.${days}`} spaceId={currentSpace.id} initialName={currentSpace.name}
      initialZone={currentSpace.timezone ?? 'America/Sao_Paulo'} initialDays={days} />
  )
}

function Form({ spaceId, initialName, initialZone, initialDays }: {
  spaceId: string; initialName: string; initialZone: string; initialDays: number
}) {
  const [name, setName] = useState(initialName)
  const [zone, setZone] = useState(initialZone)
  const [days, setDays] = useState(String(initialDays))
  const [message, setMessage] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    const value = Number(days)
    if (!name.trim() || !Number.isInteger(value) || value < 1 || value > 365) {
      return setMessage('Informe um nome e um prazo entre 1 e 365 dias.')
    }
    if (value < initialDays && !window.confirm(
      'Com um prazo menor, cartões que já estão na Lixeira podem ser excluídos para sempre. Continuar?')) return
    try {
      const { error } = await getSupabaseClient().rpc('update_space_settings', {
        p_space: spaceId, p_name: name, p_timezone: zone, p_days: value,
      })
      if (error) throw error
      localStorage.setItem(`mural.retention.${spaceId}`, String(value))
      setMessage('Configurações salvas.')
    } catch {
      setMessage('Não foi possível salvar. Verifique a conexão.')
    }
  }

  return (
    <form className={styles.cardForm} onSubmit={(e) => void submit(e)}>
      <h2 className={styles.formTitle}>Configurações do espaço</h2>
      <label className={styles.fieldLabel}>
        Nome do espaço
        <input className={styles.fieldInput} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className={styles.fieldLabel}>
        Fuso horário (muda o horário exibido nos eventos)
        <select className={styles.fieldInput} value={zone} onChange={(e) => setZone(e.target.value)}>
          {[...new Set([initialZone, ...Intl.supportedValuesOf('timeZone')])].map((z) => <option key={z}>{z}</option>)}
        </select>
      </label>
      <label className={styles.fieldLabel}>
        Dias na Lixeira
        <input className={styles.fieldInput} type="number" min={1} max={365} value={days}
          onChange={(e) => setDays(e.target.value)} />
      </label>
      <div className={styles.formActions}>
        <button type="submit" className={styles.primaryButton}>Salvar configurações</button>
      </div>
      {message && <p role="status" className={styles.description}>{message}</p>}
    </form>
  )
}
