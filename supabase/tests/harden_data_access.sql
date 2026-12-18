\set ON_ERROR_STOP on

CREATE FUNCTION pg_temp.assert(passed boolean, label text)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  IF passed IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL: %', label;
  END IF;
  RAISE NOTICE 'PASS: %', label;
END;
$$;

DELETE FROM rate_limit_log
WHERE user_id IN (
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000002',
  '10000000-0000-0000-0000-000000000003',
  '10000000-0000-0000-0000-000000000004',
  '10000000-0000-0000-0000-000000000005'
);
DELETE FROM auth.users
WHERE id IN (
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000002',
  '10000000-0000-0000-0000-000000000003',
  '10000000-0000-0000-0000-000000000004',
  '10000000-0000-0000-0000-000000000005'
);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
VALUES
  ('10000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'a@movie-matcher.test', 'x', now(), now(), now()),
  ('10000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'b@movie-matcher.test', 'x', now(), now(), now()),
  ('10000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 'c@movie-matcher.test', 'x', now(), now(), now()),
  ('10000000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 'd@movie-matcher.test', 'x', now(), now(), now()),
  ('10000000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', 'e@movie-matcher.test', 'x', now(), now(), now());

INSERT INTO profiles (id, username, display_name)
VALUES
  ('10000000-0000-0000-0000-000000000001', 'user_a', 'User A'),
  ('10000000-0000-0000-0000-000000000002', 'user_b', 'User B'),
  ('10000000-0000-0000-0000-000000000003', 'user_c', 'User C'),
  ('10000000-0000-0000-0000-000000000004', 'user_d', 'User D'),
  ('10000000-0000-0000-0000-000000000005', 'user_e', 'User E');

SELECT pg_temp.assert(
  (get_profile_by_username('user_a')->>'preferred_genres') IS NOT NULL,
  'public profile lookup includes genre preferences'
);
SELECT pg_temp.assert(
  (get_profile_by_username('user_a')->>'preferred_languages') IS NOT NULL,
  'public profile lookup includes language preferences'
);

BEGIN;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert(
  (send_connection_request('10000000-0000-0000-0000-000000000002')->>'error') IS NULL,
  'requester can send a connection request through the RPC'
);
SELECT pg_temp.assert(
  (SELECT status FROM connections WHERE requester_id = '10000000-0000-0000-0000-000000000001'
    AND addressee_id = '10000000-0000-0000-0000-000000000002') = 'pending',
  'RPC-created connection starts pending'
);
SELECT pg_temp.assert(
  (SELECT substring(id::text from 15 for 1) FROM connections
    WHERE requester_id = '10000000-0000-0000-0000-000000000001'
      AND addressee_id = '10000000-0000-0000-0000-000000000002') = '7',
  'generated connection IDs are valid UUID v7 values'
);
COMMIT;

BEGIN;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  affected int;
BEGIN
  UPDATE connections SET status = 'accepted'
  WHERE requester_id = '10000000-0000-0000-0000-000000000001'
    AND addressee_id = '10000000-0000-0000-0000-000000000002';
  GET DIAGNOSTICS affected = ROW_COUNT;
  PERFORM pg_temp.assert(affected = 0, 'direct connection status update affects no rows');
END;
$$;
ROLLBACK;

BEGIN;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert(
  (SELECT (respond_to_connection(id, 'accepted')->>'error') IS NULL FROM connections
    WHERE requester_id = '10000000-0000-0000-0000-000000000001'
      AND addressee_id = '10000000-0000-0000-0000-000000000002'),
  'addressee can accept through the RPC'
);
COMMIT;

BEGIN;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
INSERT INTO user_swipes (user_id, tmdb_movie_id, liked)
VALUES ('10000000-0000-0000-0000-000000000001', 100, true);
COMMIT;

BEGIN;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
INSERT INTO user_swipes (user_id, tmdb_movie_id, liked)
VALUES ('10000000-0000-0000-0000-000000000002', 100, true);
COMMIT;

SELECT pg_temp.assert(
  (SELECT count(*) FROM connection_matches cm JOIN connections c ON c.id = cm.connection_id
    WHERE c.requester_id = '10000000-0000-0000-0000-000000000001'
      AND c.addressee_id = '10000000-0000-0000-0000-000000000002'
      AND cm.tmdb_movie_id = 100) = 1,
  'mutual likes create exactly one match'
);

BEGIN;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
UPDATE user_swipes SET liked = false
WHERE user_id = '10000000-0000-0000-0000-000000000001' AND tmdb_movie_id = 100;
COMMIT;

SELECT pg_temp.assert(
  (SELECT count(*) FROM connection_matches WHERE tmdb_movie_id = 100) = 0,
  'unliking a movie removes the stale match'
);

BEGIN;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
UPDATE user_swipes SET liked = true
WHERE user_id = '10000000-0000-0000-0000-000000000001' AND tmdb_movie_id = 100;
COMMIT;

SELECT pg_temp.assert(
  (SELECT count(*) FROM connection_matches WHERE tmdb_movie_id = 100) = 1,
  'reliking a movie recreates one match'
);

BEGIN;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert(
  NOT check_rate_limit('10000000-0000-0000-0000-000000000002', 'test', 1, 60),
  'one user cannot consume another user rate-limit budget'
);
DO $$
BEGIN
  BEGIN
    PERFORM get_swiped_movie_ids('10000000-0000-0000-0000-000000000002');
    RAISE EXCEPTION 'cross-user swipe history was returned';
  EXCEPTION WHEN insufficient_privilege THEN
    PERFORM pg_temp.assert(true, 'cross-user swipe history is rejected');
  END;
END;
$$;
COMMIT;

BEGIN;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
INSERT INTO user_swipes (user_id, tmdb_movie_id, liked)
VALUES ('10000000-0000-0000-0000-000000000003', 200, true);
SELECT send_connection_request('10000000-0000-0000-0000-000000000004');
COMMIT;

BEGIN;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-0000-0000-000000000004","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
INSERT INTO user_swipes (user_id, tmdb_movie_id, liked)
VALUES ('10000000-0000-0000-0000-000000000004', 200, true);
SELECT send_connection_request('10000000-0000-0000-0000-000000000003');
COMMIT;

SELECT pg_temp.assert(
  (SELECT count(*) FROM connection_matches cm JOIN connections c ON c.id = cm.connection_id
    WHERE c.requester_id = '10000000-0000-0000-0000-000000000003'
      AND c.addressee_id = '10000000-0000-0000-0000-000000000004'
      AND cm.tmdb_movie_id = 200) = 1,
  'reverse-request auto-accept backfills existing mutual likes'
);

CREATE TEMP TABLE test_connection_ids (id uuid);
INSERT INTO test_connection_ids
SELECT id FROM connections
WHERE requester_id = '10000000-0000-0000-0000-000000000001'
  AND addressee_id = '10000000-0000-0000-0000-000000000002';
GRANT SELECT ON test_connection_ids TO authenticated;

BEGIN;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  target_id uuid;
BEGIN
  SELECT id INTO target_id FROM test_connection_ids LIMIT 1;
  BEGIN
    PERFORM backfill_matches_for_connection(target_id);
    RAISE EXCEPTION 'nonparticipant backfill was allowed';
  EXCEPTION WHEN insufficient_privilege THEN
    PERFORM pg_temp.assert(true, 'nonparticipant match backfill is rejected');
  END;
END;
$$;
COMMIT;

BEGIN;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-0000-0000-000000000005","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  FOR i IN 1..60 LOOP
    INSERT INTO user_swipes (user_id, tmdb_movie_id, liked)
    VALUES ('10000000-0000-0000-0000-000000000005', 1000 + i, i % 2 = 0);
  END LOOP;
  BEGIN
    INSERT INTO user_swipes (user_id, tmdb_movie_id, liked)
    VALUES ('10000000-0000-0000-0000-000000000005', 9999, true);
    RAISE EXCEPTION '61st swipe was accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'Too many swipes. Please wait.' THEN
      RAISE;
    END IF;
    PERFORM pg_temp.assert(true, 'database rejects the 61st swipe in one minute');
  END;
END;
$$;
ROLLBACK;

DELETE FROM rate_limit_log
WHERE user_id IN (
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000002',
  '10000000-0000-0000-0000-000000000003',
  '10000000-0000-0000-0000-000000000004',
  '10000000-0000-0000-0000-000000000005'
);
DELETE FROM auth.users
WHERE id IN (
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000002',
  '10000000-0000-0000-0000-000000000003',
  '10000000-0000-0000-0000-000000000004',
  '10000000-0000-0000-0000-000000000005'
);

SELECT pg_temp.assert(true, 'all SQL integration checks completed');
