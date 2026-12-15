# Consulta de lead (lookup)

Endpoint de leitura autenticado por tenant. O produto ou a automação pergunta se um contato já existe no CRM e recebe o estado atual (etapa, eventos de conversão etc.). A chave HMAC define o `empresa_id`; a busca nunca cruza tenants.

URL:

- `https://buildaicrm.web.app/api/lookup`
- `https://aicrm-7246d.web.app/api/lookup`
- `https://southamerica-east1-aicrm-7246d.cloudfunctions.net/lookupLead`

## Headers

Iguais à ingestão:

- `Content-Type: application/json`
- `X-AICRM-Key-Id`
- `X-AICRM-Timestamp` (unix segundos, janela de 5 minutos)
- `X-AICRM-Signature`: HMAC-SHA256 hex de `timestamp + '.' + rawBody`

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

Não encontrado:

```json
{ "ok": false, "found": false, "motivo": "lead_nao_encontrado" }
```

Sem assinatura válida: `401`. Rate limit: `429` (120 req/min por chave/tenant).

## Exemplo curl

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
