import { column, Schema, Table } from '@powersync/web'

/**
 * Tabela exclusiva da prova de conceito.
 *
 * `localOnly: true` evita que as escritas entrem na fila de upload do
 * PowerSync. Não há sincronização remota nesta etapa.
 */
const testRecords = new Table(
  {
    label: column.text,
    created_at: column.text,
  },
  { localOnly: true },
)

export const pocSchema = new Schema({
  test_records: testRecords,
})

export type PocDatabase = (typeof pocSchema)['types']

export type TestRecord = {
  id: string
  label: string
  created_at: string
}
