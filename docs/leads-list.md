# Listagem de leads (somente leitura)

`GET /api/leads` lista leads do tenant da chave Bearer `aicrm_ro_…` (a mesma do lookup). Sem token ou token inválido: `401`.

URL:

- `https://buildaicrm.web.app/api/leads`
- `https://aicrm-7246d.web.app/api/leads`

## Auth

```http
Authorization: Bearer aicrm_ro_…
```

Rate limit: 60 req/min por token (mesmo bucket `consulta` do lookup).

## Query

| Param | Default | Notas |
|-------|---------|--------|
| `limit` | 50 | Máximo 200 |
| `cursor` | — | Opaco; use `next_cursor` da página anterior |
| `origem` | — | Valor de `origem` (ex. `whatsapp`) **ou** `fonte_importacao` (ex. `meta_form`). Valor desconhecido → lista vazia |
| `etapa` | — | Ex. `novo`, `qualificando`. Valor desconhecido → lista vazia |
| `desde` | — | ISO, filtro em `created_at` |
| `ate` | — | ISO, filtro em `created_at` |

Ordenação: `created_at` desc, `id` desc.

## Exemplo

```bash
curl -s "https://buildaicrm.web.app/api/leads?limit=2&origem=meta_form" \
  -H "Authorization: Bearer $LOOKUP_TOKEN"
```

## Resposta

```json
{
  "ok": true,
  "tenant": "slug-ou-nome",
  "total_pagina": 2,
  "next_cursor": "...",
  "leads": [
    {
      "lead_id": "...",
      "nome": "...",
      "email": "...",
      "telefone": "...",
      "origem": "meta_ads",
      "campanha": "...",
      "etapa": "novo",
      "nota": 5,
      "handoff": false,
      "criado_em": "2026-12-01T12:00:00.000Z",
      "atualizado_em": "2026-12-01T12:00:00.000Z",
      "eventos_conversao": [{ "key": "cadastro", "at": "..." }],
      "eventos_app": []
    }
  ]
}
```

`tenant` é o slug da agenda do tenant, se existir; senão o nome da empresa.
