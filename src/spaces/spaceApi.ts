import { tryGetSupabaseClient } from '../auth/supabaseClient'

/** Operações de espaço/convite: só online, via RPC do Supabase. */
const MESSAGES: Record<string, string> = {
  INVALID_EMAIL: 'Informe um e-mail válido.',
  ALREADY_MEMBER: 'Essa pessoa já participa do espaço.',
  NOT_MEMBER: 'Essa pessoa não participa deste espaço.',
  NOT_OWNER: 'Só quem criou o espaço pode remover participantes.',
  EMAIL_MISMATCH: 'Este convite é para outro e-mail ou o e-mail ainda não foi confirmado.',
  INVALID_INVITE: 'Convite inválido ou já utilizado.',
  INVITE_EXPIRED: 'O convite expirou. Peça um novo.',
  INVALID_LINK: 'Este link de convite é inválido, expirou ou já foi usado.',
  EMAIL_NOT_CONFIRMED: 'Confirme o e-mail da sua conta antes de entrar no espaço.',
  TOO_MANY_LINKS: 'Já existem 5 links ativos. Cancele algum antes de criar outro.',
  OWNER_CANNOT_LEAVE: 'Quem criou o espaço não pode sair dele.',
}

export function friendlyError(error: { message?: string } | null): string {
  const code = Object.keys(MESSAGES).find((key) => error?.message?.includes(key))
  if (code) return MESSAGES[code] as string
  return 'Não foi possível concluir. Verifique a conexão e tente de novo.'
}

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { client } = tryGetSupabaseClient()
  if (!client) throw new Error('Supabase não configurado.')
  const { data, error } = await client.rpc(name, args)
  if (error) throw new Error(friendlyError(error))
  return data as T
}

export interface Invite { id: string; email: string; status: 'pending' | 'expired'; expires_at: string }
export interface Member { user_id: string; email: string; role: 'owner' | 'member' }
export interface MyInvite { id: string; space_name: string; invited_by_email: string | null; expires_at: string }

export interface LinkInvite { id: string; expires_at: string }
export interface LinkPreview { space_name: string; invited_by_email: string | null }

export const spaceApi = {
  createSpace: (name: string) =>
    rpc<string>('create_space', {
      p_name: name,
      p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo',
    }),
  invite: (spaceId: string, email: string) =>
    rpc<string>('create_space_invite', { p_space_id: spaceId, p_email: email }),
  revoke: (inviteId: string) => rpc<void>('revoke_space_invite', { p_invite_id: inviteId }),
  invites: (spaceId: string) => rpc<Invite[]>('list_space_invites', { p_space_id: spaceId }),
  members: (spaceId: string) => rpc<Member[]>('list_space_members', { p_space_id: spaceId }),
  myInvites: () => rpc<MyInvite[]>('my_pending_invites'),
  accept: (inviteId: string) => rpc<string>('accept_space_invite', { p_invite_id: inviteId }),
  removeMember: (spaceId: string, userId: string) =>
    rpc<void>('remove_space_member', { p_space_id: spaceId, p_user_id: userId }),
  createLink: (spaceId: string) => rpc<string>('create_space_link_invite', { p_space_id: spaceId }),
  links: (spaceId: string) => rpc<LinkInvite[]>('list_space_link_invites', { p_space_id: spaceId }),
  revokeLink: (id: string) => rpc<void>('revoke_space_link_invite', { p_invite_id: id }),
  previewLink: (token: string) =>
    rpc<LinkPreview[]>('preview_space_link_invite', { p_token: token }),
  acceptLink: (token: string) => rpc<string>('accept_space_link_invite', { p_token: token }),
  leave: (spaceId: string) => rpc<void>('leave_space', { p_space_id: spaceId }),
}
