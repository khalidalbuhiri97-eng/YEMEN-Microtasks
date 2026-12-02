-- Fix the primary ExoClick mining video placement.
-- Use the VAST zone whose response contains the verified MP4 creative, and keep
-- that MP4 as a playback fallback if the VAST endpoint/proxy is temporarily unavailable.
UPDATE public.mining_ad_templates
SET
  title = 'YemenTask_ExoClick_Video_VAST_6107832',
  placement_key = 'mining_video_primary',
  template_type = 'vast_url',
  ad_format = 'instream_video',
  source_name = 'ExoClick',
  code_content = '',
  vast_url = 'https://s.magsrv.com/v1/vast.php?idz=6107832',
  media_url = 'https://n2j9y0x0.bxcdn.net/library/952586/33413d568c14ddab3a5c2488e92692853fb643f5.mp4',
  width = 640,
  height = 360,
  tracking_enabled = true,
  is_active = true,
  updated_at = timezone('utc'::text, now())
WHERE title IN (
    'YemenTask_ExoClick_Video_VAST_6107774',
    'YemenTask_ExoClick_Video_VAST_6107832'
  )
  OR vast_url IN (
    'https://s.magsrv.com/v1/vast.php?idz=6107774',
    'https://s.magsrv.com/v1/vast.php?idz=6107832'
  );

NOTIFY pgrst, 'reload schema';
