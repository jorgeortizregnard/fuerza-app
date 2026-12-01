-- Endurece permisos de funciones SECURITY DEFINER (avisos del asesor de seguridad de Supabase).
-- Las de trigger no las llama nadie directamente; las auxiliares de RLS solo las necesita un usuario con sesión.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.protect_profile() from public, anon, authenticated;
revoke execute on function public.is_coach() from public, anon;
revoke execute on function public.is_my_client(uuid) from public, anon;
revoke execute on function public.my_coach_id() from public, anon;
revoke execute on function public.can_see_client(uuid) from public, anon;
grant execute on function public.is_coach() to authenticated;
grant execute on function public.is_my_client(uuid) to authenticated;
grant execute on function public.my_coach_id() to authenticated;
grant execute on function public.can_see_client(uuid) to authenticated;
