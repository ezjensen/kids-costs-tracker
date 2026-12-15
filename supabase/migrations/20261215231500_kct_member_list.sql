-- List members (with email) of a household the caller belongs to.
create function public.kct_list_members(hh uuid)
returns table (user_id uuid, email text, role text, joined_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.user_id, u.email::text, m.role, m.created_at
  from public.kct_members m join auth.users u on u.id = m.user_id
  where m.household_id = hh and public.kct_is_member(hh)
  order by m.created_at;
$$;
revoke all on function public.kct_list_members(uuid) from public, anon;
grant execute on function public.kct_list_members(uuid) to authenticated;
