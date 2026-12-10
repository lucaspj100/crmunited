-- Run with psql -v ON_ERROR_STOP=1 -f database/tests/threec-call-history.sql.
-- All fixtures and changes are rolled back. No existing lead is edited.
BEGIN;
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);
DO $$
DECLARE seller uuid; other uuid; c jsonb; result text; event_id uuid; contact_id uuid; lead_id uuid; baseline text; prod jsonb; item jsonb;
BEGIN
 SELECT user_id INTO seller FROM public.user_roles WHERE role = 'vendedor' ORDER BY user_id LIMIT 1;
 SELECT user_id INTO other FROM public.user_roles WHERE role = 'vendedor' AND user_id <> seller ORDER BY user_id LIMIT 1;
 IF seller IS NULL OR other IS NULL THEN RAISE EXCEPTION 'Two sellers required for isolation tests'; END IF;
 INSERT INTO public.prospect_contacts(nome, telefone_normalizado, vendedor_responsavel_id) VALUES ('3C transaction fixture', '5541990000001', seller) RETURNING id INTO contact_id;
 INSERT INTO public.leads(name, phone, owner_id, status) VALUES ('3C transaction fixture', '+5541990000001', seller, 'perdido') RETURNING id INTO lead_id;
 SELECT md5(row_to_json(l)::text) INTO baseline FROM public.leads l WHERE id = lead_id;
 INSERT INTO public.threec_agent_links(agent_id, seller_id) VALUES ('threec-test-agent', seller);
 c := jsonb_build_object('external_id', 'threec-test-call', 'agent_id', 'threec-test-agent', 'phone', '5541990000001', 'called_at', now(), 'attended', true, 'duration_seconds', 150, 'result', 'Atendeu');
 result := public.ingest_threec_call(c);
 IF result <> 'processed' THEN RAISE EXCEPTION 'mapped call must process'; END IF;
 SELECT id INTO event_id FROM public.threec_call_events WHERE external_id = 'threec-test-call';
 IF (SELECT count(*) FROM public.prospect_attempts WHERE id = event_id AND vendedor_id = seller AND prospect_contact_id = contact_id AND atendida) <> 1 THEN RAISE EXCEPTION 'one attributed answered attempt required'; END IF;
 IF (SELECT count(*) FROM public.lead_events WHERE lead_events.lead_id = lead_id AND metadata->>'external_id' = 'threec-test-call') <> 1 THEN RAISE EXCEPTION 'one lead history event required'; END IF;
 IF (SELECT md5(row_to_json(l)::text) FROM public.leads l WHERE id = lead_id) <> baseline THEN RAISE EXCEPTION 'lead status and owner changed'; END IF;
 IF public.ingest_threec_call(c) <> 'duplicate' THEN RAISE EXCEPTION 'retry must be duplicate'; END IF;
 IF (SELECT count(*) FROM public.prospect_attempts WHERE id = event_id) <> 1 THEN RAISE EXCEPTION 'retry duplicated attempt'; END IF;
 IF (SELECT count(*) FROM public.lead_events WHERE lead_events.lead_id = lead_id AND metadata->>'external_id' = 'threec-test-call') <> 1 THEN RAISE EXCEPTION 'retry duplicated lead event'; END IF;
 RAISE NOTICE 'PASS mapped call, duration, answered, retry, original lead preserved';

 c := c || jsonb_build_object('external_id', 'threec-test-pending', 'agent_id', 'threec-unknown-agent');
 IF public.ingest_threec_call(c) <> 'pending_agent' THEN RAISE EXCEPTION 'unknown agents must remain pending'; END IF;
 IF EXISTS (SELECT 1 FROM public.threec_call_events WHERE external_id = 'threec-test-pending' AND seller_id IS NOT NULL) THEN RAISE EXCEPTION 'unknown agent credited a seller'; END IF;
 INSERT INTO public.threec_agent_links(agent_id, seller_id) VALUES ('threec-unknown-agent', other);
 SELECT id INTO event_id FROM public.threec_call_events WHERE external_id = 'threec-test-pending';
 IF public.process_threec_call(event_id) <> 'processed' THEN RAISE EXCEPTION 'pending call failed after mapping'; END IF;
 IF EXISTS (SELECT 1 FROM public.prospect_attempts WHERE id = event_id) OR EXISTS (SELECT 1 FROM public.lead_events WHERE metadata->>'external_id' = 'threec-test-pending') THEN RAISE EXCEPTION 'call attached to another sellers contact'; END IF;
 IF (SELECT seller_id FROM public.threec_call_events WHERE id = event_id) <> other THEN RAISE EXCEPTION 'mapped seller incorrect'; END IF;
 RAISE NOTICE 'PASS pending agent, manual reprocessing, cross-seller isolation';

 c := c || jsonb_build_object('external_id', 'threec-test-no-agent', 'agent_id', null, 'attended', false);
 IF public.ingest_threec_call(c) <> 'no_agent' THEN RAISE EXCEPTION 'agentless calls must not credit a seller'; END IF;
 IF EXISTS (SELECT 1 FROM public.threec_call_events WHERE external_id = 'threec-test-no-agent' AND seller_id IS NOT NULL) THEN RAISE EXCEPTION 'agentless call credited'; END IF;
 IF has_function_privilege('authenticated', 'public.ingest_threec_call(jsonb)', 'EXECUTE') OR has_function_privilege('anon', 'public.ingest_threec_call(jsonb)', 'EXECUTE') THEN RAISE EXCEPTION 'ingest must be service-only'; END IF;
 IF has_table_privilege('authenticated', 'public.threec_call_events', 'INSERT') OR has_table_privilege('anon', 'public.threec_call_events', 'SELECT') THEN RAISE EXCEPTION 'unsafe event grants'; END IF;
 PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', seller)::text, true);
 BEGIN
  PERFORM public.process_threec_call(event_id);
  RAISE EXCEPTION 'seller was allowed to reprocess';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'forbidden' THEN RAISE; END IF;
 END;
 RAISE NOTICE 'PASS agentless calls, public grants, seller cannot process';
END $$;
ROLLBACK;