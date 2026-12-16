import { column, Schema, Table } from '@powersync/web'

/**
 * Tabelas exclusivas da prova técnica de revogação.
 *
 * `cards` é uma tabela sincronizada (nesta POC, apenas local, sem serviço
 * conectado). `trackPrevious` guarda o `space_id` anterior em UPDATE e DELETE,
 * porque um DELETE não carrega `opData` e sem isso não seria possível saber a
 * qual espaço a operação pertence.
 *
 * `poc_discard_log` é `localOnly`: registrar o descarte nunca pode gerar uma
 * nova operação na fila de upload.
 */
const cards = new Table(
  {
    space_id: column.text,
    title: column.text,
    updated_at: column.text,
  },
  { trackPrevious: { columns: ['space_id'] } },
)

const discardLog = new Table(
  {
    transaction_id: column.integer,
    space_id: column.text,
    reason: column.text,
    operation_count: column.integer,
    operation_types: column.text,
    discarded_at: column.text,
  },
  { localOnly: true },
)

export const revocationPocSchema = new Schema({
  cards,
  poc_discard_log: discardLog,
})

export type CardRow = {
  id: string
  space_id: string
  title: string
  updated_at: string
}

export type DiscardLogRow = {
  id: string
  transaction_id: number | null
  space_id: string
  reason: string
  operation_count: number
  operation_types: string
  discarded_at: string
}
