-- DeepShaft initial schema. Safe to re-run; preserves existing world state.
BEGIN;
CREATE TABLE IF NOT EXISTS public.deepshaft_world (
  id integer PRIMARY KEY CHECK (id = 1),
  state jsonb NOT NULL
);
INSERT INTO public.deepshaft_world (id, state)
VALUES (1, '{"players":{},"bags":[],"wallets":{}}'::jsonb)
ON CONFLICT (id) DO NOTHING;
COMMIT;
