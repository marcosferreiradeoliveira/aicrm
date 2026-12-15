# Tokens de API (Bearer)

Tokens por tenant, sem HMAC. O valor em claro só aparece na criação; no Firestore fica o SHA-256.

| Prefixo | Kind | Rotas |
|---------|------|--------|
| `aicrm_ro_` | read | `POST /api/lookup`, `GET /api/leads` |
| `aicrm_rw_` | write | as de leitura **+** `POST /api/ingest`, `POST /api/conversion`, `POST /api/lead/stage`, `POST /api/lead/note` |

Qualquer outro endpoint responde `403` para esses Bearer. Escopo = `empresa_id` do token. Rate limit: 60/min (consulta ou escrita).

## Criar

```bash
# Leitura
npx tsx scripts/create-api-token.ts --empresa <EMPRESA_ID> --kind read --label "agente-leitura"

# Escrita limitada (ex.: Muse / Build AI)
npx tsx scripts/create-api-token.ts --empresa 7lIWxE2MOyEQGDwZZq6z --kind write --label "Muse BuildAI"
```

Opcional: `--expires-days 90`.

Copie o `token:` impresso para o cofre. Não commitar.

## Revogar

```bash
npx tsx scripts/revoke-api-token.ts --token 'aicrm_rw_…'
# ou
npx tsx scripts/revoke-api-token.ts --hash <sha256>
```

## Escrita limitada

Header: `Authorization: Bearer aicrm_rw_…`

Cada escrita grava no lead/interação `via: "api_token_rw"` e `api_token_label` (label do token). Webhooks `lead_created` / `lead_stage_changed` disparam pelos triggers do Firestore como nas outras origens.

### Mover etapa

```bash
curl -s -X POST https://buildaicrm.web.app/api/lead/stage \
  -H "Authorization: Bearer $RW_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"lead_id":"...","etapa":"qualificando"}'
```

### Nota

```bash
curl -s -X POST https://buildaicrm.web.app/api/lead/note \
  -H "Authorization: Bearer $RW_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"email":"a@b.com","nota":"Prospectou no LinkedIn"}'
```

Não apaga lead, nota nem evento; não altera config, usuários, webhooks nem outros tokens.
