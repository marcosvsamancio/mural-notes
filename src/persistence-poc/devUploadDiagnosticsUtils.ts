/**
 * Constantes e validações do diagnóstico DEV do uploader (Tarefa 7.10),
 * separados do componente para manter o arquivo do componente exportando
 * apenas componentes (react-refresh).
 */

export const DEV_TITLE_PREFIX = 'T7.10 DEV '
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function withDevTitlePrefix(title: string): string {
  const trimmed = title.trim()
  return trimmed.startsWith(DEV_TITLE_PREFIX)
    ? trimmed
    : `${DEV_TITLE_PREFIX}${trimmed}`
}

export function validateDevCardInput(input: {
  title: string
  spaceId: string
}): string | null {
  if (!input.title.trim()) return 'Informe um título para o cartão de teste.'
  if (withDevTitlePrefix(input.title).length > 200) {
    return 'O título (com o prefixo de teste) deve ter no máximo 200 caracteres.'
  }
  if (!UUID_PATTERN.test(input.spaceId.trim())) {
    return 'Selecione um espaço válido ou informe um UUID de espaço válido.'
  }
  return null
}
