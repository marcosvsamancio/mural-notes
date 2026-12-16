// Edge Function de upload de transações CRUD do PowerSync (Tarefa 7.9.8).
//
// Fluxo: valida o JWT do Supabase Auth (actor = sub, exclusivamente),
// recalcula o operation_id (Alternativa A) e delega TODA a aplicação à
// rotina transacional PostgreSQL `public.upload_crud_transaction`, chamada
// com service_role (segredo apenas no servidor). Nenhuma mutação é feita
// via PostgREST diretamente — atomicidade real só existe dentro da RPC.
//
// Deploy (ambiente autorizado `Mural-teste`):
//   supabase functions deploy upload-crud
// Requer os secrets padrão do projeto (SUPABASE_URL já vem do runtime;
// SUPABASE_SERVICE_ROLE_KEY é injetado pela plataforma).

import { createClient } from 'jsr:@supabase/supabase-js@2'
import { deriveOperationId } from '../_shared/operationIdentity.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function permanentRejection(operationId: string | null): Response {
  return jsonResponse({
    status: 'permanent-rejection',
    code: 'rejected',
    operationId,
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'method not allowed' }, 405)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  const authHeader = req.headers.get('Authorization') ?? ''
  const bearer = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice('bearer '.length).trim()
    : ''

  if (!supabaseUrl || !anonKey || !serviceRoleKey || !bearer) {
    return jsonResponse({ error: 'unauthorized' }, 401)
  }

  // 1) Identidade exclusivamente do JWT validado pelo Supabase Auth.
  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${bearer}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: userData, error: userError } = await authClient.auth.getUser(bearer)
  const actorId = userData?.user?.id
  if (userError || !actorId) {
    return jsonResponse({ error: 'unauthorized' }, 401)
  }

  // 2) Estrutura mínima do payload (sem confiar em userId do cliente).
  let payload: unknown
  try {
    payload = await req.json()
  } catch {
    return permanentRejection(null)
  }
  if (!isRecord(payload)) return permanentRejection(null)

  const operationId = typeof payload.operationId === 'string' ? payload.operationId : null
  const powersyncClientId =
    typeof payload.powersyncClientId === 'string' ? payload.powersyncClientId : null
  const crudClientIds = payload.crudClientIds
  const routingSpaceId =
    typeof payload.routingSpaceId === 'string' ? payload.routingSpaceId : null
  const entries = payload.entries

  if (
    !operationId ||
    !powersyncClientId ||
    powersyncClientId.trim().length === 0 ||
    !Array.isArray(crudClientIds) ||
    crudClientIds.length === 0 ||
    !crudClientIds.every(
      (value) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0,
    ) ||
    !Array.isArray(entries) ||
    entries.length === 0
  ) {
    return permanentRejection(operationId)
  }

  // 3) Alternativa A: recalcular com actor=sub e comparar (antes da RPC).
  let expected: string
  try {
    expected = deriveOperationId({
      userId: actorId,
      powersyncClientId,
      crudClientIds: crudClientIds as number[],
    })
  } catch {
    return permanentRejection(operationId)
  }
  if (expected !== operationId) {
    return permanentRejection(operationId)
  }

  // 4) Aplicação atômica no PostgreSQL (service_role, server-only).
  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await serviceClient.rpc('upload_crud_transaction', {
    p_actor_id: actorId,
    p_operation_id: operationId,
    p_powersync_client_id: powersyncClientId,
    p_crud_client_ids: crudClientIds,
    p_routing_space_id: routingSpaceId,
    p_entries: entries,
  })
  if (error || !isRecord(data)) {
    // Erro não classificado no banco: transitório para o cliente (5xx).
    console.error('upload_crud_transaction falhou', {
      operationId,
      actorId,
      message: error?.message ?? 'sem resultado',
    })
    return jsonResponse({ error: 'transient failure' }, 500)
  }

  return jsonResponse(data as Record<string, unknown>)
})
