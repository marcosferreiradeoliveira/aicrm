# Ingestão de leads

O n8n envia um POST para criar ou atualizar um lead no tenant da chave. A chave define o `empresa_id`. Um `empresa_id` no corpo é ignorado.

URL da function:

`https://southamerica-east1-aicrm-7246d.cloudfunctions.net/ingestLead`

Também responde em `https://buildaicrm.web.app/api/ingest` depois do deploy do rewrite.

## Headers

- `Content-Type: application/json`
- `X-AICRM-Key-Id`: id público da chave
- `X-AICRM-Timestamp`: unix time em segundos. A diferença máxima é 5 minutos
- `X-AICRM-Signature`: HMAC-SHA256 em hexadecimal de `timestamp + '.' + rawBody`
- `X-Idempotency-Key`: opcional. A mesma chave, por 30 dias, devolve a resposta anterior

O segredo fica só em `ingest_keys/{key_id}` e não vai para o app.

A fórmula, para o nó Crypto do n8n, é o timestamp, um ponto e o corpo cru, sem reformatar o JSON. O digest é SHA-256 em hex.

## Corpo

E-mail ou telefone é obrigatório para criar um lead. `telefone` aceita o alias `whatsapp`.

```json
{
  "nome": "opcional",
  "email": "pessoa@example.com",
  "telefone": "21999990000",
  "origem": "meta_ads",
  "fonte_importacao": "meta_form",
  "campanha": "Avalie seu projeto | Lead Form | Nov26",
  "produto": "Oráculo Cultural",
  "meta_lead_id": "id Meta",
  "form_id": "2676226939481394",
  "utm": { "source": "", "medium": "", "campaign": "", "content": "", "term": "" },
  "segmento": "cultura",
  "demanda": "Avaliação grátis de projeto cultural. Já inscreveu em edital: não.",
  "responsavel": "Oraculo Cultural",
  "proximo_passo": "Verificar se fez cadastro e a primeira avaliação no app",
  "urgencia": "media",
  "anuncio": {
    "nome": "prova_avaliacao - form",
    "conjunto": "BR 25-55 aberto - form",
    "formulario": "Avaliação grátis - Nov26-copy",
    "plataforma": "ig"
  },
  "etapa": "novo",
  "estagio": "lead",
  "evento": "cadastro",
  "eventos": { "cadastro": "2026-11-18T15:15:00.000Z" },
  "ocorrido_em": "2026-11-18T15:15:00.000Z",
  "resumo": "texto"
}
```

Sucesso:

```json
{ "ok": true, "lead_id": "...", "criado": false, "atualizado": ["email"], "etapa": "qualificando" }
```

Se vier só um evento e o lead não existir, a resposta é `404`:

```json
{ "ok": false, "motivo": "lead_nao_encontrado" }
```

## Dedupe e merge

A busca fica dentro da empresa: e-mail, telefone normalizado, variantes do telefone ou `meta_lead_id`. Não cruza tenants.

Campos já preenchidos permanecem. A etapa só avança: novo, qualificando, reunião agendada, proposta, ganho. A ingestão não marca perdido. Se o lead está perdido e chega cadastro, primeira avaliação ou pagante, ele reabre e o resumo ganha uma nota.

A origem do primeiro toque permanece, exceto quando o valor atual é `outro`. Campanha, anúncio e o primeiro `meta_lead_id` também permanecem. Cada chave de `eventos_app` só é gravada uma vez.

## Mapeamento

| Origem no n8n | Campos |
| --- | --- |
| Formulário da Meta | `origem=meta_ads`, `fonte_importacao=meta_form`, `estagio=lead`, `segmento=cultura` |

A planilha não tem UTM. `anuncio` guarda nome, conjunto, formulário e plataforma (`ig` ou `fb`). A demanda junta as respostas do formulário. Empresa e volume ficam vazios. `urgencia=alta` só quando a pessoa diz que tem projeto pronto nos próximos 60 dias.
| Brevo `ORACULO_CADASTRO_AT` | `evento=cadastro` |
| Brevo `ORACULO_PRIMEIRA_AVALIACAO_AT` | `evento=primeira_avaliacao` |
| Pago, atributo ou Stripe | `evento=pagante` |

| estagio ou evento | etapa | eventos_app |
| --- | --- | --- |
| lead | novo | — |
| conta_criada ou cadastro | no mínimo qualificando | cadastro |
| primeira_avaliacao | qualificando só se ainda estiver novo | primeira_avaliacao |
| pago ou pagante | ganho | pagante |

Um evento de app também grava uma interação `evento_app`.

## Curl

Use placeholders. Não grave o segredo no repositório.

```bash
TS=$(date +%s)
BODY='{"email":"pessoa@example.com","origem":"meta_ads","fonte_importacao":"meta_form","estagio":"lead","campanha":"Avalie seu projeto | Lead Form | Nov26","produto":"Oráculo Cultural","form_id":"2676226939481394"}'
SIG=$(node --input-type=module -e 'import { createHmac } from "node:crypto"; process.stdout.write(createHmac("sha256", process.env.HMAC_SECRET).update(process.argv[1]).digest("hex"))' "${TS}.${BODY}")
curl -sS -X POST "$INGEST_URL" \
  -H "content-type: application/json" \
  -H "X-AICRM-Key-Id: $KEY_ID" \
  -H "X-AICRM-Timestamp: $TS" \
  -H "X-AICRM-Signature: $SIG" \
  --data "$BODY"
```

`INGEST_URL` é a URL da function. `KEY_ID` e `HMAC_SECRET` saem de `scripts/create-ingest-key.ts`, uma vez.

## Chave e migração

Criar a chave do Oráculo, com a conta do Firebase já autenticada:

```bash
npx tsx scripts/create-ingest-key.ts --empresa bQvulZJke2E9PUECLTDL --label "n8n Oráculo Meta Nov26"
```

Preencher `telefone_normalizado` e normalizar e-mail nos leads já existentes, sem mudar `created_at` nem `empresa_id`:

```bash
npx tsx scripts/migrate-leads.ts
npx tsx scripts/migrate-leads.ts --apply
```

O primeiro comando só conta. O segundo grava.
