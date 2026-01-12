DROP VIEW IF EXISTS wa_inbox.contact_candidates;

CREATE VIEW wa_inbox.contact_candidates AS
SELECT
  c.id AS candidate_id,
  regexp_replace(c.id_conversa, '\D', '', 'g') AS id_conversa,
  c.lead_nome,
  c.stage,
  c.score_total,
  trim(c.status) AS status,
  c.hard_fail,
  c.last_interaction_at,
  c.candidate_email,
  c.timezone,
  c.ai_disabled,
  c.created_at AS candidate_created_at,
  c.updated_at AS candidate_updated_at,
  c.id_conversa AS id_conversa_raw
FROM public.candidates c;
