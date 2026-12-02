INSERT INTO public.platform_settings (setting_key, setting_value, description, updated_at)
VALUES ('notification_sound', '"soft_chime"'::jsonb, 'النغمة الموحدة لإشعارات التطبيق', now())
ON CONFLICT (setting_key) DO NOTHING;
