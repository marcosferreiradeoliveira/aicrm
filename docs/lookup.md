# Consulta de lead (lookup)

Endpoint de leitura autenticado por tenant. O produto ou a automação pergunta se um contato já existe no CRM e recebe o estado atual (etapa, eventos de conversão etc.). A busca nunca cruza tenants.

URL:

- `https://buildaicrm.web.app/api/lookup`
- `https://aicrm-7246d.web.app/api/lookup`
- `https://southamerica-east1-aicrm-7246d.cloudfunctions.net/lookupLead`

Há **dois modos de autenticação**. Use um ou outro; sem nenhum dos dois a resposta é `401`.

A mesma chave Bearer também autentica `GET /api/leads` (listagem). Ver `docs/leads-list.md`.

## Modo 1 — Bearer (somente leitura)

Para agentes que não guardam segredo HMAC. O token é escopado a um tenant e **só** autoriza `POST /api/lookup`. Em qualquer outra rota HTTP do aicrm (`/api/ingest`, `/api/conversion`, agenda, analyze-lead) o mesmo Bearer responde `403`.

Header:

```http
Authorization: Bearer aicrm_ro_…
```

O valor em claro não fica no banco: só o SHA-256. Tokens podem ser revogados (`ativo: false`) e ter `expires_at` opcional. Rate limit: **60 req/min** por token (`429` ao exceder).

Corpo e respostas iguais ao modo HMAC (abaixo).

Exemplo:

```bash
curl -s -X POST https://buildaicrm.web.app/api/lookup \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $LOOKUP_TOKEN" \
  -d '{"email":"pessoa@example.com"}'
```

Emitir um token (Admin SDK / Application Default Credentials):

```bash
npx tsx scripts/create-lookup-token.ts --empresa <EMPRESA_ID> --label "agente-leitura"
# opcional: --expires-days 90
```

O script imprime o token **uma vez**. Guarde no cofre; não versionar.

## Modo 2 — HMAC (igual à ingestão)

Headers:

- `Content-Type: application/json`
- `X-AICRM-Key-Id`
- `X-AICRM-Timestamp` (unix segundos, janela de 5 minutos)
- `X-AICRM-Signature`: HMAC-SHA256 hex de `timestamp + '.' + rawBody`

```bash
TS=$(date +%s)
BODY='{"email":"pessoa@example.com"}'
SIG=$(printf "%s.%s" "$TS" "$BODY" | openssl dgst -sha256 -hmac "$INGEST_SECRET" -hex | awk '{print $2}')

curl -s -X POST https://buildaicrm.web.app/api/lookup \
  -H "Content-Type: application/json" \
  -H "X-AICRM-Key-Id: $KEY_ID" \
  -H "X-AICRM-Timestamp: $TS" \
  -H "X-AICRM-Signature: sha256=$SIG" \
  -d "$BODY"
```

Sem autenticação:

```json
{ "ok": false, "error": "Assinatura obrigatória." }
```

## Corpo

Informe pelo menos um de: `lead_id`, `email`, `telefone` (alias `whatsapp`).

```json
{
  "email": "pessoa@example.com",
  "telefone": "21999990000"
}
```

Ou:

```json
{ "lead_id": "abc123" }
```

## Respostas

Encontrado:

```json
{
  "ok": true,
  "found": true,
  "lead": {
    "id": "...",
    "nome": "...",
    "email": "...",
    "telefone": "...",
    "empresa": null,
    "etapa": "qualificando",
    "origem": "whatsapp",
    "fonte_importacao": "whatsapp_bot",
    "campanha": null,
    "produto": null,
    "handoff": false,
    "nota": 5,
    "urgencia": "media",
    "sentimento": "neutro",
    "eventos_conversao": { "cadastro": "2026-12-01T12:00:00.000Z" },
    "eventos_app": {},
    "created_at": "...",
    "updated_at": "..."
  }
}
```

Não encontrado (também quando o contato existe só em **outro** tenant):

```json
{ "ok": false, "found": false, "motivo": "lead_nao_encontrado" }
```

Token inválido ou revogado: `401`. Rate limit: `429`.

## Privacidade

Logs de aplicação não registram o token, o e-mail nem o telefone da busca. `last_used_at` no documento do token é só um timestamp.
