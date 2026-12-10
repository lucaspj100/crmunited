CREATE TABLE public.threec_agent_links (
  agent_id text PRIMARY KEY CHECK (length(agent_id) BETWEEN 1 AND 200),
  seller_id uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.threec_agent_links TO authenticated;
GRANT ALL ON public.threec_agent_links TO service_role;
ALTER TABLE public.threec_agent_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY threec_links_admin ON public.threec_agent_links FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'franqueado')) WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'franqueado'));
CREATE INDEX threec_links_seller_idx ON public.threec_agent_links(seller_id);
CREATE FUNCTION public.validate_threec_seller() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
 IF NOT public.has_role(NEW.seller_id, 'vendedor') THEN RAISE EXCEPTION 'user_not_seller'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER threec_validate_seller BEFORE INSERT OR UPDATE ON public.threec_agent_links FOR EACH ROW EXECUTE FUNCTION public.validate_threec_seller();

CREATE TABLE public.threec_call_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 external_id text NOT NULL UNIQUE CHECK (length(external_id) BETWEEN 1 AND 200),
 agent_id text, agent_name text, seller_id uuid REFERENCES public.profiles(id),
 phone text NOT NULL CHECK (phone ~ '^55[0-9]{10,11}$'),
 called_at timestamptz NOT NULL,
 attended boolean, duration_seconds numeric CHECK (duration_seconds BETWEEN 0 AND 86400),
 recording_url text CHECK (recording_url IS NULL OR recording_url LIKE 'https://%'),
 result text, note text,
 status text NOT NULL DEFAULT 'pending_agent' CHECK (status IN ('pending_agent', 'processed', 'no_agent')),
 prospect_contact_id uuid REFERENCES public.prospect_contacts(id) ON DELETE SET NULL,
 lead_id uuid REFERENCES public.leads(id) ON DELETE SET NULL,
 processed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.threec_call_events TO authenticated;
GRANT ALL ON public.threec_call_events TO service_role;
ALTER TABLE public.threec_call_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY threec_calls_read ON public.threec_call_events FOR SELECT TO authenticated USING (seller_id = auth.uid() OR public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'franqueado'));
CREATE INDEX threec_calls_seller_date_idx ON public.threec_call_events(seller_id, called_at);
CREATE INDEX threec_calls_pending_idx ON public.threec_call_events(agent_id) WHERE status = 'pending_agent';

CREATE FUNCTION public.process_threec_call(_id uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.threec_call_events; v_seller uuid; v_contacts uuid[]; v_leads uuid[]; v_contact uuid; v_lead uuid;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' AND NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'franqueado')) THEN RAISE EXCEPTION 'forbidden'; END IF;
 SELECT * INTO c FROM public.threec_call_events WHERE id = _id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'call_not_found'; END IF;
 IF c.status = 'processed' THEN RETURN 'duplicate'; END IF;
 IF c.agent_id IS NULL THEN UPDATE public.threec_call_events SET status = 'no_agent' WHERE id = _id; RETURN 'no_agent'; END IF;
 SELECT seller_id INTO v_seller FROM public.threec_agent_links WHERE agent_id = c.agent_id;
 IF v_seller IS NULL OR NOT public.has_role(v_seller, 'vendedor') THEN RETURN 'pending_agent'; END IF;
 SELECT array_agg(id) INTO v_contacts FROM public.prospect_contacts WHERE vendedor_responsavel_id = v_seller AND telefone_normalizado = c.phone;
 IF cardinality(v_contacts) = 1 THEN v_contact := v_contacts[1]; END IF;
 SELECT array_agg(id) INTO v_leads FROM public.leads WHERE owner_id = v_seller AND
  (regexp_replace(phone, '[^0-9]', '', 'g') = c.phone OR '55' || regexp_replace(phone, '[^0-9]', '', 'g') = c.phone);
 IF cardinality(v_leads) = 1 THEN v_lead := v_leads[1]; END IF;
 IF v_contact IS NOT NULL THEN
  INSERT INTO public.prospect_attempts(id, prospect_contact_id, vendedor_id, tipo_acao, telefone_normalizado, resultado, atendida, observacao, created_at)
  VALUES(c.id, v_contact, v_seller, 'ligacao', c.phone, c.result, c.attended, concat_ws(E'\n', '3C Plus', c.note, CASE WHEN c.duration_seconds IS NOT NULL THEN 'Duração: ' || c.duration_seconds || 's' END, c.recording_url), c.called_at);
 END IF;
 IF v_lead IS NOT NULL THEN
  INSERT INTO public.lead_events(lead_id, user_id, event_type, description, metadata, created_at)
  VALUES(v_lead, v_seller, 'call', 'Ligação pelo 3C Plus', jsonb_build_object('source', '3cplus', 'external_id', c.external_id, 'result', c.result, 'duration_seconds', c.duration_seconds, 'recording_url', c.recording_url, 'attended', c.attended, 'note', c.note), c.called_at);
 END IF;
 UPDATE public.threec_call_events SET seller_id = v_seller, status = 'processed', prospect_contact_id = v_contact, lead_id = v_lead, processed_at = now() WHERE id = _id;
 RETURN 'processed';
END $$;
REVOKE ALL ON FUNCTION public.process_threec_call(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_threec_call(uuid) TO authenticated, service_role;

CREATE FUNCTION public.ingest_threec_call(_call jsonb) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; v_status text;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'forbidden'; END IF;
 INSERT INTO public.threec_call_events(external_id, agent_id, agent_name, phone, called_at, attended, duration_seconds, recording_url, result, note)
 VALUES(_call->>'external_id', _call->>'agent_id', _call->>'agent_name', _call->>'phone', (_call->>'called_at')::timestamptz, (_call->>'attended')::boolean, (_call->>'duration_seconds')::numeric, _call->>'recording_url', _call->>'result', _call->>'note')
 ON CONFLICT (external_id) DO NOTHING RETURNING id INTO v_id;
 IF v_id IS NULL THEN SELECT id INTO v_id FROM public.threec_call_events WHERE external_id = _call->>'external_id'; END IF;
 RETURN public.process_threec_call(v_id);
END $$;
REVOKE ALL ON FUNCTION public.ingest_threec_call(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ingest_threec_call(jsonb) TO service_role;

-- Keep the existing caller-scoped productivity function and every other metric intact.
-- Only include external calls not already represented by a prospect_attempts row.
DO $$
DECLARE v_oid regprocedure; v_definition text; v_old text := 'FROM public.prospect_attempts'; v_new text := '(SELECT vendedor_id, tipo_acao, atendida, resultado, created_at FROM public.prospect_attempts UNION ALL SELECT c.seller_id AS vendedor_id, ''ligacao''::text AS tipo_acao, c.attended AS atendida, c.result AS resultado, c.called_at AS created_at FROM public.threec_call_events c WHERE c.status = ''processed'' AND NOT EXISTS (SELECT 1 FROM public.prospect_attempts pa WHERE pa.id = c.id))';
BEGIN
 SELECT p.oid::regprocedure INTO v_oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'productivity_summary';
 IF v_oid IS NULL THEN RAISE EXCEPTION 'productivity_summary_not_found'; END IF;
 v_definition := pg_get_functiondef(v_oid);
 IF (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old) <> 1 THEN RAISE EXCEPTION 'productivity_summary_requires_review'; END IF;
 EXECUTE replace(v_definition, v_old, 'FROM ' || v_new || ' threec_combined_attempts');
END $$;