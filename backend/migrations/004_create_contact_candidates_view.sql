CREATE OR REPLACE VIEW wa_inbox.contact_candidates AS
SELECT
  c.id AS candidate_id,
  c.id_conversa,
  c.lead_nome,
  c.stage,
  c.score_total,
  c.status,
  c.hard_fail,
  c.last_interaction_at,
  c.candidate_email,
  c.timezone,
  c.ai_disabled,
  c.created_at AS candidate_created_at,
  c.updated_at AS candidate_updated_at
FROM public.candidates c;
