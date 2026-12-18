-- Connection mutations must go through the RPCs below, not direct table writes.
DROP POLICY IF EXISTS "Users can send connection requests" ON connections;
DROP POLICY IF EXISTS "Users can update own connections" ON connections;

ALTER FUNCTION public.send_connection_request(uuid) SET search_path = public;
ALTER FUNCTION public.respond_to_connection(uuid, text) SET search_path = public;
ALTER FUNCTION public.get_connections_for_user() SET search_path = public;
ALTER FUNCTION public.get_pending_connection_count() SET search_path = public;
ALTER FUNCTION public.backfill_matches_for_connection(uuid) SET search_path = public;
ALTER FUNCTION public.get_matches_for_connection(uuid) SET search_path = public;
ALTER FUNCTION public.get_match_counts() SET search_path = public;
ALTER FUNCTION public.filter_unswiped_movie_ids(bigint[]) SET search_path = public;
CREATE OR REPLACE FUNCTION public.get_profile_by_username(p_username text)
RETURNS json
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT row_to_json(p)
  FROM (
    SELECT id, username, display_name, avatar_url, phone_verified,
      preferred_genres, preferred_languages, created_at
    FROM profiles
    WHERE lower(username) = lower(p_username)
  ) p;
$$;

CREATE OR REPLACE FUNCTION public.uuid_generate_v7()
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SET search_path = public, extensions
AS $$
DECLARE
  v_time bigint;
  v_bytes bytea;
BEGIN
  v_time := (extract(epoch from clock_timestamp()) * 1000)::bigint;

  v_bytes := set_byte(
    set_byte(
      set_byte(
        set_byte(
          set_byte(
            set_byte(
              extensions.gen_random_bytes(16),
              0, ((v_time >> 40) & 255)::int
            ),
            1, ((v_time >> 32) & 255)::int
          ),
          2, ((v_time >> 24) & 255)::int
        ),
        3, ((v_time >> 16) & 255)::int
      ),
      4, ((v_time >> 8) & 255)::int
    ),
    5, (v_time & 255)::int
  );

  v_bytes := set_byte(v_bytes, 6, (get_byte(v_bytes, 6) & 15) | 112);
  v_bytes := set_byte(v_bytes, 8, (get_byte(v_bytes, 8) & 63) | 128);

  RETURN encode(v_bytes, 'hex')::uuid;
END;
$$;

CREATE OR REPLACE FUNCTION public.check_rate_limit(
  p_user_id uuid,
  p_action text,
  p_max_count int,
  p_window_seconds int
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count int;
  v_window_start timestamptz;
BEGIN
  IF auth.role() IS NOT NULL
    AND auth.role() <> 'service_role'
    AND auth.uid() IS DISTINCT FROM p_user_id THEN
    RETURN false;
  END IF;

  IF p_max_count <= 0 OR p_window_seconds <= 0 THEN
    RETURN false;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_user_id::text || ':' || p_action));

  v_window_start := now() - (p_window_seconds || ' seconds')::interval;

  SELECT count(*) INTO v_count
  FROM rate_limit_log
  WHERE user_id = p_user_id
    AND action = p_action
    AND created_at > v_window_start;

  IF v_count >= p_max_count THEN
    RETURN false;
  END IF;

  INSERT INTO rate_limit_log (user_id, action)
  VALUES (p_user_id, p_action);

  DELETE FROM rate_limit_log
  WHERE user_id = p_user_id
    AND action = p_action
    AND created_at < v_window_start;

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_swiped_movie_ids(p_user_id uuid)
RETURNS bigint[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() IS NOT NULL
    AND auth.role() <> 'service_role'
    AND auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  RETURN (
    SELECT COALESCE(array_agg(tmdb_movie_id), '{}')
    FROM user_swipes
    WHERE user_id = p_user_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.check_matches_for_swipe(p_user_id uuid, p_movie_id bigint)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_match_count int := 0;
  v_conn RECORD;
  v_lock_key bigint;
BEGIN
  IF auth.role() IS NOT NULL
    AND auth.role() <> 'service_role'
    AND auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  FOR v_conn IN
    SELECT c.id AS connection_id,
      CASE
        WHEN c.requester_id = p_user_id THEN c.addressee_id
        ELSE c.requester_id
      END AS other_user_id
    FROM connections c
    WHERE (c.requester_id = p_user_id OR c.addressee_id = p_user_id)
      AND c.status = 'accepted'
  LOOP
    v_lock_key := hashtext(v_conn.connection_id::text || p_movie_id::text);
    PERFORM pg_advisory_xact_lock(v_lock_key);

    IF EXISTS (
      SELECT 1 FROM user_swipes
      WHERE user_id = v_conn.other_user_id
        AND tmdb_movie_id = p_movie_id
        AND liked = true
    ) THEN
      INSERT INTO connection_matches (connection_id, tmdb_movie_id)
      VALUES (v_conn.connection_id, p_movie_id)
      ON CONFLICT (connection_id, tmdb_movie_id) DO NOTHING;

      IF FOUND THEN
        v_match_count := v_match_count + 1;
      END IF;
    END IF;
  END LOOP;

  RETURN v_match_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.send_connection_request(p_addressee_id uuid)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_requester_id uuid := auth.uid();
  v_existing connections;
  v_result connections;
BEGIN
  IF v_requester_id IS NULL THEN
    RETURN json_build_object('error', 'Authentication required');
  END IF;

  IF v_requester_id = p_addressee_id THEN
    RETURN json_build_object('error', 'Cannot connect with yourself');
  END IF;

  IF NOT check_rate_limit(v_requester_id, 'connection_request_persistence', 10, 3600) THEN
    RETURN json_build_object('error', 'Too many connection requests. Please wait.');
  END IF;

  SELECT * INTO v_existing
  FROM connections
  WHERE (requester_id = v_requester_id AND addressee_id = p_addressee_id)
     OR (requester_id = p_addressee_id AND addressee_id = v_requester_id);

  IF v_existing IS NOT NULL THEN
    IF v_existing.status = 'accepted' THEN
      RETURN json_build_object('error', 'Already connected');
    ELSIF v_existing.status = 'pending' AND v_existing.addressee_id = v_requester_id THEN
      UPDATE connections
      SET status = 'accepted', updated_at = now()
      WHERE id = v_existing.id
      RETURNING * INTO v_result;
      PERFORM backfill_matches_for_connection(v_result.id);
      RETURN row_to_json(v_result);
    ELSIF v_existing.status = 'pending' THEN
      RETURN json_build_object('error', 'Request already sent');
    ELSIF v_existing.status = 'blocked' THEN
      RETURN json_build_object('error', 'Connection blocked');
    END IF;
  END IF;

  INSERT INTO connections (requester_id, addressee_id, status)
  VALUES (v_requester_id, p_addressee_id, 'pending')
  RETURNING * INTO v_result;

  RETURN row_to_json(v_result);
END;
$$;

CREATE OR REPLACE FUNCTION public.backfill_matches_for_connection(p_connection_id uuid)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conn connections;
  v_match_count int;
BEGIN
  SELECT * INTO v_conn
  FROM connections
  WHERE id = p_connection_id
    AND status = 'accepted';

  IF v_conn IS NULL THEN
    RETURN 0;
  END IF;

  IF auth.role() IS NOT NULL
    AND auth.role() <> 'service_role'
    AND auth.uid() IS DISTINCT FROM v_conn.requester_id
    AND auth.uid() IS DISTINCT FROM v_conn.addressee_id THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  WITH new_matches AS (
    INSERT INTO connection_matches (connection_id, tmdb_movie_id)
    SELECT p_connection_id, s1.tmdb_movie_id
    FROM user_swipes s1
    JOIN user_swipes s2 ON s1.tmdb_movie_id = s2.tmdb_movie_id
    WHERE s1.user_id = v_conn.requester_id
      AND s2.user_id = v_conn.addressee_id
      AND s1.liked = true
      AND s2.liked = true
    ON CONFLICT (connection_id, tmdb_movie_id) DO NOTHING
    RETURNING id
  )
  SELECT count(*) INTO v_match_count FROM new_matches;

  RETURN v_match_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_swipe_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF NOT check_rate_limit(NEW.user_id, 'swipe_persistence', 60, 60) THEN
    RAISE EXCEPTION 'Too many swipes. Please wait.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_swipe_rate_limit ON user_swipes;
CREATE TRIGGER trg_enforce_swipe_rate_limit
  BEFORE INSERT OR UPDATE ON user_swipes
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_swipe_rate_limit();

CREATE OR REPLACE FUNCTION public.trigger_check_matches()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.liked = true THEN
    PERFORM check_matches_for_swipe(NEW.user_id, NEW.tmdb_movie_id);
  ELSIF TG_OP = 'UPDATE' AND OLD.liked = true THEN
    DELETE FROM connection_matches cm
    USING connections c
    WHERE c.id = cm.connection_id
      AND cm.tmdb_movie_id = NEW.tmdb_movie_id
      AND c.status = 'accepted'
      AND (c.requester_id = NEW.user_id OR c.addressee_id = NEW.user_id);
  END IF;
  RETURN NEW;
END;
$$;
