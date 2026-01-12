# Implementation Plan — WhatsApp Cloud API Inbox MVP

**Projeto:** WhatsApp Cloud API Inbox MVP
**Data:** 2026-01-08
**Versão:** 1.0

---

## 1) Visão geral

- **Objetivo do produto:** Fornecer uma interface web privada tipo "WhatsApp Web" para um único operador gerenciar conversas de WhatsApp Business via Meta Cloud API com persistência completa em banco de dados.
- **Problema que resolve:** Meta WhatsApp Cloud API não oferece interface de inbox nem endpoint para recuperar histórico de mensagens. Empresas/profissionais precisam de uma UI para visualizar e responder mensagens recebidas via WhatsApp Business.
- **Personas / usuários principais:**
  - Operador único (proprietário do negócio, atendente, freelancer) que precisa responder clientes via WhatsApp de forma organizada
  - Usuário final não interage diretamente com o sistema (envia mensagens pelo app WhatsApp normal)
- **Resultados esperados:**
  - Operador visualiza todas conversas em tempo real
  - Operador responde mensagens de texto dentro da janela de 24h
  - Histórico completo persistido e acessível
  - Status de entrega/leitura visível (checks do WhatsApp)

## 2) Escopo

### Em escopo
- Receber mensagens inbound via webhook e persistir
- Listar conversas ordenadas por última mensagem
- Visualizar histórico completo de uma conversa
- Enviar mensagens de texto para usuários (dentro da janela de 24h)
- Exibir status de mensagens outbound (sent/delivered/read)
- Atualizar status em tempo real via webhooks
- Contador de mensagens não lidas por conversa
- Marcar conversa como lida
- Autenticação simples do operador (Basic Auth ou JWT)
- Validação de signature do webhook (X-Hub-Signature-256)
- Suporte básico a mídias (imagens/documentos): exibir link de download, enviar via upload
- Reply-to (citar mensagem anterior)
- Real-time updates via Socket.IO

### Fora de escopo (não faremos agora)
- Multi-operador / roteamento de conversas
- Automação / chatbots / IA
- Templates de mensagens business-initiated (apenas menção de erro quando fora da janela)
- Pipeline complexo de storage de mídia (S3/R2) — usaremos proxy download
- Dashboard de analytics/métricas
- Notificações push/email para operador
- Modo offline
- Multi-tenant / multi-WABA
- Busca/filtros avançados em mensagens
- Exportação de conversas
- Integração com CRM
- WhatsApp groups / broadcasts

## 3) Requisitos

### Funcionais (FR)
- **FR1:** Sistema recebe webhooks POST de mensagens inbound e status updates do Meta WhatsApp Cloud API
- **FR2:** Sistema persiste todos os contatos, conversas e mensagens em Neon Postgres
- **FR3:** Frontend exibe lista de conversas ordenada por `last_message_at DESC` com preview e unread badge
- **FR4:** Frontend exibe histórico cronológico de mensagens ao selecionar conversa
- **FR5:** Operador envia mensagens de texto para qualquer contato que enviou mensagem (dentro de 24h)
- **FR6:** Sistema valida janela de 24h antes de enviar e retorna erro apropriado se expirada
- **FR7:** Mensagens outbound mostram status visual (queued/sent/delivered/read/failed) com ícones tipo WhatsApp
- **FR8:** Sistema atualiza status de mensagens via webhooks de status e propaga via Socket.IO
- **FR9:** Frontend conecta via Socket.IO e recebe eventos em tempo real (message_new, message_status, conversation_upsert)
- **FR10:** Sistema implementa idempotência: duplicatas de webhook não criam registros duplicados
- **FR11:** Operador faz login com credenciais (Basic Auth ou JWT) para acessar inbox
- **FR12:** Sistema valida signature X-Hub-Signature-256 dos webhooks usando META_APP_SECRET
- **FR13:** Sistema responde 200 OK a webhooks em <5 segundos independente de processamento
- **FR14:** Operador marca conversa como lida, resetando unread_count
- **FR15:** Sistema suporta reply-to (contexto de citação) ao responder mensagens
- **FR16:** Sistema exibe mídias inbound (imagem/documento) com link de download via proxy
- **FR17:** Operador envia mídias outbound via upload (backend faz upload para Meta API)

### Não-funcionais (NFR)
- **NFR1 (Performance):**
  - Mensagens inbound aparecem na UI em <2 segundos após webhook
  - Webhook responde 200 em <5 segundos (requisito Meta)
  - Queries de listagem de conversas <500ms (índices apropriados)
  - Socket.IO mantém <100ms latência para eventos
  - Paginação de mensagens (50 por página) para evitar sobrecarga
- **NFR2 (Segurança/Privacidade):**
  - Secrets (ACCESS_TOKEN, APP_SECRET) nunca expostos ao frontend
  - Validação HMAC-SHA256 de webhooks
  - HTTPS obrigatório em produção (Railway + Netlify)
  - CORS restrito ao origin do Netlify
  - Rate limiting em endpoints de envio de mensagens (prevenir abuso)
  - Logs não devem conter tokens, secrets ou corpo completo de mensagens (PII)
  - Autenticação obrigatória em todos endpoints `/api/*`
  - Connection strings com SSL para Neon
- **NFR3 (Observabilidade):**
  - Logs estruturados (JSON) com request_id, wa_message_id, event_type
  - Armazenar payload bruto de webhooks em `webhook_events` para debugging
  - Endpoint `/healthz` com status de conectividade DB
  - Capturar erros de WhatsApp API (status code, error body) e persistir em `messages.error_code/error_message`
  - Logs de nível INFO para eventos normais, WARN para duplicatas, ERROR para falhas críticas
- **NFR4 (Disponibilidade/DR):**
  - Backend stateless (horizontal scaling no Railway se necessário)
  - Neon Postgres com backups automáticos
  - Webhooks idempotentes (reprocessamento seguro)
  - Graceful shutdown (drain Socket.IO connections)
  - Frontend estático (Netlify CDN, alta disponibilidade)
  - Retry logic para chamadas a WhatsApp API (exponential backoff)
- **NFR5 (Compatibilidade):**
  - TypeScript strict mode em frontend e backend
  - Node.js 20+ (LTS)
  - React 18+
  - Suporte a navegadores modernos (Chrome, Firefox, Safari, Edge - últimas 2 versões)

## 4) Assunções e dependências

### Assunções
- **A1:** Operador já possui Meta Developer App configurado com WhatsApp Business Account (WABA) e número de telefone registrado
- **A2:** Operador possui permanent access token (system user token recomendado) válido
- **A3:** Neon database suporta até 20 conexões simultâneas (pool size limit)
- **A4:** Meta Cloud API v21.0 é estável e contratos não mudam drasticamente (versionamento explícito)
- **A5:** Operador usará apenas um dispositivo/navegador por vez (sem sincronização multi-device necessária)
- **A6:** URLs de mídia do WhatsApp expiram em ~5 minutos (download deve ser imediato ou via proxy)
- **A7:** Janela de atendimento é de 24 horas após última mensagem inbound do usuário
- **A8:** Webhooks do Meta podem ser duplicados ou chegar fora de ordem
- **A9:** Não há necessidade de suportar mensagens de voz, vídeo, stickers, localização em MVP (apenas texto, imagem, documento)
- **A10:** Frontend roda em dispositivos com resolução mínima 1024x768

### Dependências
- **D1:** Meta WhatsApp Cloud API disponível e acessível (https://graph.facebook.com)
- **D2:** Neon Postgres database provisionado e acessível via CONNECTION_STRING
- **D3:** Railway platform para deploy de backend (Node.js + WebSocket support)
- **D4:** Netlify platform para deploy de frontend estático
- **D5:** Domínio público HTTPS para backend (Railway auto-provisiona ou custom domain)
- **D6:** ngrok ou similar para desenvolvimento local com webhooks
- **D7:** Meta Developer Dashboard para configurar webhook callback URL e verify token
- **D8:** npm/Node.js ecosystem disponível

## 5) Decisões de arquitetura (ADRs resumidos)

### ADR-01: Banco de dados como única fonte de verdade para histórico
**Contexto:** Meta WhatsApp Cloud API não oferece endpoint para buscar histórico de mensagens.
**Opções:**
1. Confiar apenas em webhooks e persistir localmente
2. Tentar workarounds não oficiais
**Decisão:** Persistir 100% das mensagens (inbound/outbound) no Postgres. DB é source of truth.
**Consequências:** Backup e integridade do DB são críticos. Não podemos "re-sincronizar" histórico do WhatsApp.

### ADR-02: Socket.IO para comunicação real-time
**Contexto:** Precisamos de updates instantâneos (mensagens inbound, status outbound).
**Opções:**
1. Polling (frontend consulta API a cada X segundos)
2. Server-Sent Events (SSE)
3. WebSockets (Socket.IO)
**Decisão:** Socket.IO (WebSockets com fallback).
**Consequências:** Backend precisa manter conexões persistentes. Railway suporta bem. Adiciona complexidade vs polling, mas UX muito superior.

### ADR-03: Idempotência via unique constraint em wa_message_id
**Contexto:** Meta pode enviar webhooks duplicados.
**Opções:**
1. Deduplicação em memória (cache/Redis)
2. Unique constraint no banco + ON CONFLICT DO NOTHING
**Decisão:** Unique constraint `messages.wa_message_id` + ON CONFLICT.
**Consequências:** Simplicidade, sem dependência adicional. DB garante atomicidade.

### ADR-04: Responder 200 a webhooks mesmo em caso de erro
**Contexto:** Meta retenta webhook se não receber 200, causando loops.
**Opções:**
1. Retornar 4xx/5xx em erros
2. Sempre retornar 200 e logar erros
**Decisão:** Sempre 200 dentro de 5 segundos. Erros vão para `webhook_events` + logs.
**Consequências:** Debugging via logs/DB. Evita retry storms.

### ADR-05: Autenticação simples (Basic Auth para MVP)
**Contexto:** Operador único, não precisa de sistema complexo de usuários.
**Opções:**
1. HTTP Basic Auth
2. JWT com login
3. OAuth2
**Decisão:** Basic Auth (usuário/senha em env var). Upgrade para JWT se UX exigir.
**Consequências:** Implementação mínima. Browser gerencia credenciais. Suficiente para uso privado.

### ADR-06: Validação de webhook signature
**Contexto:** Webhooks públicos podem ser spoofed.
**Opções:**
1. Confiar em qualquer POST
2. Validar X-Hub-Signature-256 com HMAC-SHA256
**Decisão:** Validar signature usando META_APP_SECRET. Logar warning se inválido mas ainda responder 200.
**Consequências:** Segurança adicional. Precisa preservar raw body antes de JSON parse.

### ADR-07: Middleware para raw body preservation
**Contexto:** Validação de signature requer raw bytes do body.
**Opções:**
1. express.json() (consome body)
2. Middleware custom que preserva rawBody
**Decisão:** Middleware customizado em `/webhook` que armazena rawBody antes de parse.
**Consequências:** Pequena complexidade adicional. Necessário para segurança.

### ADR-08: Migrations SQL manuais (não ORM)
**Contexto:** Schema simples, 4 tabelas, MVP.
**Opções:**
1. Prisma (ORM completo)
2. SQL puro com arquivos de migration
**Decisão:** SQL puro em `backend/migrations/*.sql`. Executor simples de migrations.
**Consequências:** Controle total. Menos abstração. Footprint menor.

### ADR-09: Frontend stateless com estado em React Context
**Contexto:** Estado global simples (conversas, mensagens, socket).
**Opções:**
1. Redux/Zustand
2. React Context + useState
**Decisão:** React Context para estado global mínimo.
**Consequências:** Menos boilerplate. Suficiente para single-page app sem rotas complexas.

### ADR-10: Proxy download para mídias inbound
**Contexto:** URLs de mídia da Meta expiram em ~5 minutos e requerem Authorization header.
**Opções:**
1. Passar URL diretamente ao frontend (não funciona - requer auth header)
2. Backend faz download e stream para frontend
3. Backend faz download e salva em S3/R2
**Decisão:** Backend proxia download (GET /api/media/:id/proxy).
**Consequências:** Backend faz streaming. Usa banda do Railway mas evita infraestrutura adicional.

### ADR-11: Deployment em plataformas serverless/managed
**Contexto:** MVP precisa ser simples de deployar.
**Opções:**
1. VPS (DigitalOcean, Linode)
2. Kubernetes
3. Railway (backend) + Netlify (frontend) + Neon (DB)
**Decisão:** Railway + Netlify + Neon.
**Consequências:** Zero gerenciamento de infra. Auto-scaling. HTTPS gratuito. Custo baixo para MVP.

### ADR-12: TypeScript strict mode
**Contexto:** Prevenção de bugs em runtime.
**Opções:**
1. JavaScript puro
2. TypeScript loose
3. TypeScript strict
**Decisão:** Strict mode em ambos repos.
**Consequências:** Maior segurança de tipos. Pequeno overhead de tipagem. Menos bugs.

## 6) Componentes e responsabilidades (visão lógica)

### Frontend (Netlify - React + Vite)
- **Responsabilidades:**
  - Renderizar sidebar com lista de conversas (ordenação, preview, unread badge)
  - Renderizar chat window com histórico de mensagens (scroll infinito, paginação)
  - Composer para enviar mensagens de texto
  - Upload de mídias (form multipart)
  - Display de status com ícones (clock, check, double-check)
  - Conexão Socket.IO (listeners para events)
  - Chamadas REST para backend (/api/conversations, /api/messages)
  - Autenticação (credentials: 'include' para Basic Auth)
  - Optimistic UI (adicionar mensagem localmente antes de confirmar com server)
- **Dependências:** socket.io-client, fetch API, React 18, TypeScript

### Backend/API (Railway - Node.js + Express + Socket.IO)
- **Responsabilidades:**
  - Receber webhooks do Meta (GET verify, POST events)
  - Validar signature de webhooks (HMAC-SHA256)
  - Parsear payloads de mensagens e status updates
  - Persistir dados em Postgres (upsert contacts/conversations, insert messages)
  - Enviar mensagens via WhatsApp Graph API
  - Upload de mídias para Graph API
  - Proxy de download de mídias inbound
  - Emitir eventos Socket.IO para clientes conectados
  - Servir API REST privada (/api/*)
  - Middleware de autenticação (Basic Auth)
  - Health check endpoint (/healthz)
  - Logging estruturado
- **Dependências:** express, socket.io, pg (Postgres client), crypto (signature), zod (validation)

### Banco de dados (Neon - PostgreSQL)
- **Responsabilidades:**
  - Armazenar contacts (wa_id, display_name)
  - Armazenar conversations (contact_id, last_message_at, unread_count)
  - Armazenar messages (wa_message_id, direction, type, text_body, media_id, status, timestamps)
  - Armazenar webhook_events (payload bruto para auditoria)
  - Índices para performance (conversation_id + created_at, last_message_at DESC)
  - Constraints: wa_message_id UNIQUE, foreign keys com CASCADE
- **Schema:** 4 tabelas

### Cache/filas
- **MVP:** Não utilizado. Processamento síncrono de webhooks (resposta rápida <5s é suficiente).
- **Futuro:** Redis para rate limiting, fila para retry de envio de mensagens.

### Autenticação/autorização
- **Estratégia:** HTTP Basic Auth em todos endpoints `/api/*`.
- **Credenciais:** Variáveis de ambiente `BASIC_AUTH_USER` e `BASIC_AUTH_PASS`.
- **Middleware:** `backend/src/middleware/auth.ts` valida header Authorization.
- **Socket.IO:** Valida credenciais no handshake (query param ou cookie).

### Armazenamento de arquivos
- **MVP:** Não há storage persistente de mídias.
- **Inbound:** Proxy download sob demanda (URLs expiram, não cachear).
- **Outbound:** Upload direto para Meta API, armazenamos apenas `media_id`.

### Integrações externas
- **Meta WhatsApp Cloud API (Graph API v21.0):**
  - Endpoints usados:
    - `POST /{PHONE_NUMBER_ID}/messages` (enviar mensagens)
    - `POST /{PHONE_NUMBER_ID}/media` (upload de mídias)
    - `GET /{MEDIA_ID}` (obter URL de mídia)
    - `GET {media_url}` (download bytes de mídia com Authorization)
  - Autenticação: Bearer token (permanent access token)
  - Rate limits: desconhecidos, assumir limites generosos (monitorar headers)
  - Erros: capturar status code + body, persistir em DB

### Observabilidade
- **Logs:** Estruturados (JSON), incluir request_id, wa_message_id, event_type, timestamp.
- **Armazenamento:** stdout (Railway captura automaticamente).
- **Payloads de webhook:** Salvos em `webhook_events` table.
- **Health check:** `GET /healthz` retorna status + DB connectivity.
- **Errors de API:** Salvos em `messages.error_code` e `messages.error_message`.

## 7) Modelo de dados (alto nível)

### Entidades principais e relações

**contacts (1:1 com WhatsApp user)**
- Representa um usuário do WhatsApp (cliente/customer)
- `wa_id` (TEXT UNIQUE): identificador WhatsApp (telefone em formato internacional)
- `display_name` (TEXT): nome do perfil do usuário
- Timestamps: `created_at`, `updated_at`, `last_seen_at`

**conversations (1:1 com contact no MVP)**
- Representa uma thread de conversa
- Relacionamento: `contact_id` FK → `contacts(id)` ON DELETE CASCADE
- `last_message_at` (TIMESTAMPTZ): para ordenação na sidebar
- `unread_count` (INTEGER): incrementado em inbound, resetado em mark-read
- `is_open` (BOOLEAN): para futuro "close conversation" (não usado no MVP)
- Timestamps: `created_at`, `updated_at`

**messages (N:1 com conversation)**
- Representa mensagem individual (inbound ou outbound)
- Relacionamento: `conversation_id` FK → `conversations(id)` ON DELETE CASCADE
- `wa_message_id` (TEXT UNIQUE): ID do WhatsApp (idempotência)
- `wa_context_message_id` (TEXT): se reply-to, ID da mensagem pai
- `direction` (ENUM: inbound/outbound)
- `type` (TEXT): text, image, document, audio, etc.
- `text_body` (TEXT): conteúdo de mensagem de texto
- `media_id` (TEXT): ID de mídia do WhatsApp (se aplicável)
- `media_mime_type`, `media_filename`: metadados de mídia
- `status` (ENUM: received, queued, sent, delivered, read, failed)
- `error_code`, `error_message`: se falha
- `timestamp_wa` (TIMESTAMPTZ): timestamp do WhatsApp
- `created_at` (TIMESTAMPTZ): timestamp de inserção no DB

**webhook_events (opcional, auditoria)**
- Armazena payload bruto de webhooks recebidos
- `event_type` (TEXT): inbound_message, status_update, unknown
- `wa_object` (TEXT): "whatsapp_business_account"
- `payload` (JSONB): payload completo
- `received_at` (TIMESTAMPTZ)

### Relações:
```
contacts (1) ←→ (1) conversations
conversations (1) ←→ (N) messages
```

### Estratégia de migrações:
- Arquivos SQL numerados em `backend/migrations/`
- Formato: `001_create_tables.sql`, `002_add_indices.sql`
- Executor simples: script Node.js que lê migrations em ordem e aplica se não aplicadas
- Tabela `migrations` (metadata) armazena quais já foram executadas
- Rollback manual (criar `*_down.sql` se necessário)

### Estratégia de versionamento de schema:
- Migrations aplicadas em ordem sequencial
- Nunca modificar migrations já aplicadas em produção
- Novas mudanças = nova migration
- Documentar breaking changes em CHANGELOG.md

## 8) Contratos e integrações (alto nível, sem código)

### Principais ações/endpoints (backend → frontend)

**Webhooks (público, Meta → Backend):**
- `GET /webhook` - Webhook verification (challenge)
  - Query params: hub.mode, hub.verify_token, hub.challenge
  - Retorna: hub.challenge (se verify_token válido) ou 403
- `POST /webhook` - Receber eventos de mensagens e status
  - Body: payload JSON do Meta
  - Headers: X-Hub-Signature-256 (validar HMAC)
  - Retorna: 200 OK (sempre, em <5s)

**API privada (Frontend → Backend):**
- `GET /healthz` - Health check
  - Auth: nenhuma
  - Retorna: `{ status: "ok", db: true }` ou 503

- `GET /api/conversations` - Listar conversas
  - Auth: Basic Auth
  - Query params: nenhum (retorna todas, ordenadas por last_message_at DESC)
  - Retorna: array de ConversationDTO

- `GET /api/conversations/:conversationId/messages` - Histórico de mensagens
  - Auth: Basic Auth
  - Query params: limit (default 50), before (messageId para paginação)
  - Retorna: array de MessageDTO (ordenado por created_at ASC)

- `POST /api/messages` - Enviar mensagem
  - Auth: Basic Auth
  - Body: `{ conversationId, type: "text", text, replyToMessageId? }`
  - Retorna: MessageDTO (mensagem criada)
  - Erros: 400 se fora da janela 24h (OUTSIDE_WINDOW)

- `POST /api/conversations/:conversationId/mark-read` - Marcar como lida
  - Auth: Basic Auth
  - Body: vazio
  - Retorna: 204 No Content
  - Side-effect: reseta unread_count, chama Meta API mark-as-read

- `POST /api/media/upload` - Upload de mídia (opcional MVP)
  - Auth: Basic Auth
  - Body: multipart/form-data (file)
  - Query params: conversationId, type (image/document)
  - Retorna: MessageDTO (mensagem criada com media_id)

- `GET /api/media/:mediaId/proxy` - Download de mídia inbound (opcional MVP)
  - Auth: Basic Auth
  - Retorna: stream de bytes (Content-Type da mídia)

### Eventos/mensageria (Socket.IO)

**Client → Server:**
- `auth` - Autenticação inicial (token ou credenciais)
- `subscribe` - Inscrever em conversa: `{ conversationId }`
- `unsubscribe` - Desinscrever: `{ conversationId }`
- (Opcional) `send_message` - Alternativa ao REST POST

**Server → Client:**
- `conversation_upsert` - Nova conversa ou atualização (sidebar)
  - Payload: ConversationDTO
- `message_new` - Nova mensagem (inbound ou outbound confirmada)
  - Payload: MessageDTO
- `message_status` - Atualização de status (sent/delivered/read/failed)
  - Payload: `{ waMessageId, status, timestamp, errorCode?, errorMessage? }`
- `error` - Erro recuperável
  - Payload: `{ code, message }`

### Integrações: o que entra/sai, autenticação, limites

**Meta WhatsApp Cloud API:**
- **Entrada (webhooks):**
  - Meta → Backend POST /webhook
  - Payloads: mensagens inbound, status updates
  - Autenticação: X-Hub-Signature-256 (HMAC-SHA256 com META_APP_SECRET)
  - Rate limits: não há (Meta envia conforme eventos ocorrem)
  - Timeout: Meta espera 200 em <20s (nossa meta: <5s)

- **Saída (Graph API):**
  - Backend → Meta Graph API
  - Endpoints: `POST /messages`, `POST /media`, `GET /media`
  - Autenticação: `Authorization: Bearer {ACCESS_TOKEN}`
  - Rate limits: desconhecidos (assumir generosos, monitorar 429 responses)
  - Retry: exponential backoff em 5xx/429

## 9) Segurança e privacidade

### Ameaças relevantes e mitigação

**T1: Webhook spoofing (atacante envia webhooks falsos)**
- Mitigação: Validar X-Hub-Signature-256 com HMAC-SHA256
- Implementação: middleware rawBody + crypto.timingSafeEqual

**T2: Exposição de secrets (access token, app secret)**
- Mitigação: Nunca enviar secrets ao frontend. Armazenar em env vars. Não logar.
- Implementação: Backend-only access. .env.example sem valores reais.

**T3: Acesso não autorizado à inbox**
- Mitigação: Basic Auth em todos endpoints /api/*.
- Implementação: middleware de autenticação (401 se inválido).

**T4: CSRF em endpoints /api/**
- Mitigação: SameSite cookies (se usar cookies). Basic Auth não usa cookies.
- Implementação: Não aplicável para Basic Auth. Se JWT: SameSite=Strict.

**T5: XSS (mensagens podem conter HTML malicioso)**
- Mitigação: Sanitizar ou escapar mensagens no frontend.
- Implementação: React escapa por padrão. Não usar dangerouslySetInnerHTML.

**T6: SQL Injection**
- Mitigação: Queries parametrizadas (prepared statements).
- Implementação: `pg` com placeholders $1, $2.

**T7: Rate limiting bypass (atacante envia muitas mensagens)**
- Mitigação: Rate limit em POST /api/messages (e.g. 10 req/min por IP).
- Implementação: middleware express-rate-limit.

**T8: Logs com PII (corpo de mensagens em logs)**
- Mitigação: Não logar text_body completo. Logar apenas IDs e metadata.
- Implementação: Logger configurado para redact.

### Autenticação e autorização
- **Método:** HTTP Basic Auth (MVP). Upgrade para JWT se necessário.
- **Credenciais:** `BASIC_AUTH_USER` e `BASIC_AUTH_PASS` em env vars.
- **Autorização:** Todos endpoints `/api/*` requerem auth. Webhook endpoints públicos (sem auth).
- **Socket.IO:** Autenticação via handshake (query param ou cookie).

### Proteção de dados sensíveis
- **Em trânsito:** HTTPS obrigatório (Railway + Netlify fornecem).
- **Em repouso:** Neon Postgres com SSL. Connection string com `?sslmode=require`.
- **Access token:** Nunca expor ao frontend. Armazenado apenas em env vars do backend.
- **App secret:** Idem.

### LGPD (retenção, auditoria, PII)
- **PII identificada:** wa_id (telefone), display_name, text_body.
- **Retenção:** Indefinida no MVP (operador gerencia manualmente). Futuro: policy de retenção.
- **Auditoria:** webhook_events table armazena payloads brutos (incluir no backup).
- **Direito ao esquecimento:** Operador pode deletar contato (CASCADE deleta conversation + messages).
- **Consentimento:** Assumir que usuários consentem ao enviar mensagem (contexto B2C). Documentar em termos de uso.

### Logging seguro
- **NÃO logar:** ACCESS_TOKEN, META_APP_SECRET, BASIC_AUTH_PASS, text_body completo.
- **LOGAR:** request_id, wa_message_id, event_type, status_code, error codes.
- **Formato:** JSON estruturado.
- **Exemplo:** `{ "level": "info", "request_id": "abc", "wa_message_id": "wamid.xyz", "event": "message_received" }`

## 10) Observabilidade e operações

### Logs
- **Formato:** JSON estruturado (winston ou pino).
- **Campos obrigatórios:** timestamp, level, request_id, event_type.
- **Níveis:** DEBUG (dev only), INFO (eventos normais), WARN (duplicatas), ERROR (falhas críticas).
- **Destino:** stdout (Railway captura e armazena).
- **Retenção:** Conforme plano Railway (default ~1 semana). Exportar para long-term se necessário.

### Métricas
- **MVP:** Não implementado (Railway fornece CPU/RAM/network básico).
- **Futuro:** Prometheus/Grafana (mensagens/s, latência de webhook, erro rate).

### Tracing
- **MVP:** Não implementado.
- **Futuro:** OpenTelemetry para tracing distribuído (webhook → DB → Socket.IO).

### Alertas
- **MVP:** Manual (operador monitora `/healthz`).
- **Futuro:** UptimeRobot ou similar para ping de `/healthz`. Alert em email/Slack se down.

### Runbooks
- **RB-01: Backend não recebe webhooks**
  - Verificar: Railway URL acessível? Meta dashboard configurado corretamente? Verify token correto?
  - Logs: buscar por "webhook verification failed" ou 403.

- **RB-02: Mensagens não aparecem na UI**
  - Verificar: Socket.IO conectado? (console do browser). Backend emitindo eventos? (logs backend).
  - Refresh frontend. Verificar DB (query messages table).

- **RB-03: Envio de mensagem falha**
  - Verificar: dentro da janela 24h? Access token válido? (testar via curl).
  - Logs: buscar error_code e error_message no DB.

- **RB-04: DB connection lost**
  - Verificar: Neon dashboard (quota excedida?). Restart backend Railway.

## 11) Estratégia de testes e qualidade

### Pirâmide de testes
```
       /\
      /E2E\       ← Manual (real WhatsApp number)
     /------\
    /Integr.\    ← API tests (supertest), Socket.IO tests
   /----------\
  /   Unit     \  ← Webhook parsing, DB queries, WhatsApp client functions
 /--------------\
```

**Distribuição alvo (MVP):**
- 60% unit tests (funções puras, parsing, validation)
- 30% integration tests (endpoints + DB, mocked WhatsApp API)
- 10% E2E manual (enviar mensagem real, verificar UI)

### Testes críticos por risco

**Alto risco:**
- [ ] Idempotência: webhook duplicado não cria mensagem duplicada
- [ ] Signature validation: webhook com signature inválida é rejeitado (mas retorna 200)
- [ ] Janela 24h: envio fora da janela retorna OUTSIDE_WINDOW
- [ ] Status update: status de mensagem outbound atualiza corretamente
- [ ] SQL injection: queries com inputs maliciosos não quebram/vazam dados

**Médio risco:**
- [ ] Parsing de webhook: todos os campos extraídos corretamente
- [ ] Socket.IO: eventos emitidos e recebidos corretamente
- [ ] Auth middleware: requisições sem auth retornam 401
- [ ] Paginação: mensagens retornam corretamente com limit/offset

**Baixo risco:**
- [ ] Health check retorna 200 quando DB está up
- [ ] CORS permite origin do Netlify

### Definition of Done (DoD)
Para considerar uma tarefa completa:
- [ ] Código escrito e commitado
- [ ] Testes unitários/integration passando (se aplicável)
- [ ] TypeScript compila sem erros
- [ ] Linting passa (`npm run lint`)
- [ ] Testado localmente (manual smoke test)
- [ ] Documentação atualizada (se mudança de API/comportamento)
- [ ] PR reviewed (se multi-dev) ou self-review
- [ ] Deployed em dev/staging (se aplicável)

## 12) Deploy e ambientes

### Ambientes
- **Local (dev):**
  - Backend: `localhost:3000`
  - Frontend: `localhost:5173`
  - DB: Neon dev database (connection string em .env.local)
  - Webhooks: ngrok tunnel para backend local

- **Staging (opcional para MVP):**
  - Backend: Railway (branch `staging`)
  - Frontend: Netlify (branch `staging`)
  - DB: Neon staging database

- **Production:**
  - Backend: Railway (branch `main`)
  - Frontend: Netlify (branch `main`)
  - DB: Neon production database

### CI/CD (alto nível)
- **Backend (Railway):**
  - Trigger: push para `main` branch
  - Steps: install → build → migrate → deploy
  - Healthcheck: ping `/healthz` após deploy
  - Rollback: Railway permite rollback via dashboard

- **Frontend (Netlify):**
  - Trigger: push para `main` branch
  - Steps: install → build → deploy
  - Atomic deploys (Netlify default)
  - Rollback: via Netlify dashboard

### Segredos
- **Gestão:** Environment variables em Railway (backend) e Netlify (frontend).
- **Rotação:** Manual. Procedure: gerar novo token no Meta Dashboard → atualizar Railway env var → restart.
- **Backup:** Não commitamos secrets. Documentar procedure em README.

### Rollback/flags
- **Rollback:** Railway e Netlify permitem rollback para deploy anterior via dashboard.
- **Feature flags:** Não implementado em MVP. Futuro: usar variável de ambiente booleana.

## 13) Riscos e mitigação

### R1: Meta WhatsApp API muda contrato sem aviso
- **Impacto:** Alto (quebra integração)
- **Probabilidade:** Baixa (Graph API é versionada)
- **Mitigação:**
  - Usar versão explícita (v21.0)
  - Monitorar Meta Developer changelog
  - Armazenar payloads brutos (permite replay/debug)
  - Ter testes de contrato (verificar shape de payload)

### R2: Neon database atinge limite de conexões/storage
- **Impacto:** Alto (aplicação para)
- **Probabilidade:** Média (crescimento de mensagens)
- **Mitigação:**
  - Monitorar uso de storage no Neon dashboard
  - Implementar limpeza de mensagens antigas (se necessário)
  - Pool size controlado (max 20)
  - Upgrade para plano pago se necessário

### R3: Webhook delivery failures (Meta não consegue entregar)
- **Impacto:** Alto (mensagens perdidas)
- **Probabilidade:** Baixa (Railway uptime >99%)
- **Mitigação:**
  - Garantir /webhook responde <5s
  - Sempre retornar 200 (evitar retries infinitas)
  - Alertar se backend está down (healthcheck monitoring)
  - Meta retenta por 24h (documentado)

### R4: Access token expira ou é revogado
- **Impacto:** Alto (não consegue enviar mensagens)
- **Probabilidade:** Baixa (system user token não expira)
- **Mitigação:**
  - Usar system user token (permanent)
  - Monitorar erros 401/403 em logs
  - Alertar operador (email/Slack)
  - Procedure de regeneração documentada

### R5: Ataque DDoS em webhook endpoint
- **Impacto:** Médio (sobrecarga, mas Meta valida IPs)
- **Probabilidade:** Baixa
- **Mitigação:**
  - Validar signature (rejeita spoofing)
  - Railway auto-scaling (se necessário)
  - Rate limiting (se Meta IPs variarem - improvável)

### R6: Operador perde acesso (esqueceu senha)
- **Impacto:** Médio (não acessa inbox)
- **Probabilidade:** Baixa
- **Mitigação:**
  - Procedure de reset: atualizar BASIC_AUTH_PASS via Railway dashboard
  - Documentar em README

### R7: Bug crítico em produção (mensagens não salvam)
- **Impacto:** Alto (perda de dados)
- **Probabilidade:** Baixa (testes + code review)
- **Mitigação:**
  - Staging environment para teste antes de prod
  - Rollback rápido (Railway + Netlify)
  - Webhook_events table preserva payloads (permite replay)

## 14) Plano de entrega (milestones)

### M1: Fundação (Semana 1)
**Objetivo:** Infraestrutura básica funcional.
**Entregáveis:**
- Repositório Git estruturado (backend/ e frontend/)
- Neon database provisionado + migrations aplicadas
- Backend scaffolding (Express + health endpoint)
- Frontend scaffolding (React + Vite)
- README com instruções de setup local
- Railway + Netlify configurados (deploy dummy)
**Critério de aceite:** `GET /healthz` retorna 200. Frontend exibe "Hello World".

### M2: Webhook + Persistência (Semana 2)
**Objetivo:** Receber e armazenar mensagens inbound.
**Entregáveis:**
- Webhook GET (verify) e POST (events) implementados
- Signature validation
- Parsing de payload de mensagem inbound
- Upsert de contacts, conversations, messages
- Testes unitários de parsing
- Testes de integração (webhook → DB)
**Critério de aceite:** Enviar mensagem via WhatsApp real → webhook recebe → DB persiste → logs confirmam.

### M3: Frontend Básico + API de Leitura (Semana 3)
**Objetivo:** Visualizar conversas e mensagens.
**Entregáveis:**
- API GET /api/conversations (com auth)
- API GET /api/conversations/:id/messages
- Frontend: sidebar com lista de conversas
- Frontend: chat window com histórico
- Auth middleware (Basic Auth)
- Socket.IO server + client (conexão básica)
**Critério de aceite:** Abrir UI → ver conversas → clicar → ver mensagens.

### M4: Envio de Mensagens + Real-time (Semana 4)
**Objetivo:** Responder mensagens e ver updates em tempo real.
**Entregáveis:**
- WhatsApp client (sendTextMessage)
- API POST /api/messages
- Validação de janela 24h
- Socket.IO eventos (message_new, conversation_upsert)
- Frontend composer (enviar texto)
- Optimistic UI
**Critério de aceite:** Enviar resposta via UI → usuário recebe no WhatsApp. Nova mensagem inbound aparece em <2s.

### M5: Status Updates + Polimento (Semana 5)
**Objetivo:** Status de mensagens e features finais.
**Entregáveis:**
- Webhook status update processing
- Socket.IO message_status event
- Frontend status icons (checks)
- API POST /api/conversations/:id/mark-read
- Reply-to (contexto)
- Testes E2E manuais completos
- Bug fixes
**Critério de aceite:** Enviar mensagem → ver "sent" → "delivered" → "read" na UI.

### M6: Deploy Production + Documentação (Semana 6)
**Objetivo:** Sistema em produção estável.
**Entregáveis:**
- Deploy em Railway/Netlify production
- Configurar webhook no Meta Dashboard (prod URL)
- Testes em produção com número real
- Documentação completa (README, CLAUDE.md, etc.)
- Runbooks
- Handoff para operador (treinamento)
**Critério de aceite:** Operador usa inbox em produção por 1 semana sem issues críticos.

## 15) Critérios de aceitação do plano

Este Implementation Plan está completo quando:
- [ ] **Critério 1:** Todos os requisitos funcionais (FR1-FR17) estão mapeados para componentes e tasks.
- [ ] **Critério 2:** Todos os riscos identificados (R1-R7) possuem estratégia de mitigação definida.
- [ ] **Critério 3:** Decisões arquiteturais críticas (ADR-01 a ADR-12) estão documentadas com contexto e consequências.
- [ ] **Critério 4:** Modelo de dados cobre todas as entidades necessárias (contacts, conversations, messages, webhook_events) com constraints de idempotência.
- [ ] **Critério 5:** Integrações externas (Meta API) estão mapeadas com endpoints, autenticação e tratamento de erros.
- [ ] **Critério 6:** Estratégia de segurança cobre ameaças principais (T1-T8) e atende requisitos LGPD.
- [ ] **Critério 7:** Plano de entrega (M1-M6) é incremental e cada milestone é testável independentemente.
- [ ] **Critério 8:** Observabilidade (logs, health checks, auditoria de webhooks) está definida.
- [ ] **Critério 9:** Estratégia de testes cobre riscos críticos (idempotência, signature, janela 24h, SQL injection).
- [ ] **Critério 10:** Plano é agnóstico de código (não inclui implementação) e pode ser usado por desenvolvedores humanos ou LLMs.

## 16) Perguntas em aberto

### Q1: Qual a estratégia de backup do Neon database?
- Neon fornece backups automáticos? Frequência? Retenção?
- Necessário implementar dumps manuais periódicos?
- Quem é responsável por testar restore?

### Q2: Como o operador será treinado/onboarded?
- Documentação suficiente ou precisa de vídeo/tutorial?
- Quem faz suporte se houver problemas?

### Q3: Limites de rate da Meta API são conhecidos?
- Quantas mensagens/minuto podem ser enviadas?
- Existe documentação oficial?
- Precisamos implementar throttling no backend?

### Q4: Plano de crescimento além de MVP?
- Multi-operador está no roadmap?
- Quando considerar Redis/fila de mensagens?
- Quando migrar de Basic Auth para JWT?

### Q5: Requisitos de acessibilidade (a11y)?
- UI precisa ser compatível com screen readers?
- Contraste de cores e WCAG compliance necessários?

### Q6: Estratégia de monitoramento de custos?
- Orçamento mensal esperado (Railway + Netlify + Neon)?
- Alertas se custos excederem threshold?

---

**Documento gerado em:** 2026-01-08
**Última atualização:** 2026-01-08
**Versão:** 1.0
