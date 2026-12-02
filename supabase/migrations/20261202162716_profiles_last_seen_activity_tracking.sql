ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;
CREATE INDEX IF NOT EXISTS profiles_last_seen_at_idx ON public.profiles(last_seen_at DESC);

CREATE OR REPLACE FUNCTION public.touch_profile_last_seen()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE u uuid:=auth.uid();
BEGIN
 IF u IS NULL THEN RETURN false; END IF;
 UPDATE public.profiles SET last_seen_at=now() WHERE id=u
   AND (last_seen_at IS NULL OR last_seen_at < now() - interval '3 minutes');
 RETURN FOUND;
END;
$function$;
REVOKE ALL ON FUNCTION public.touch_profile_last_seen() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.touch_profile_last_seen() TO authenticated;
