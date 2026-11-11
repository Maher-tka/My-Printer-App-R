create table public.printer_app_r_release (
  singleton boolean primary key default true check (singleton),
  version text not null check (version ~ '^(0|[1-9][0-9]{0,8})[.](0|[1-9][0-9]{0,8})[.](0|[1-9][0-9]{0,8})$'),
  published_at timestamptz not null
);

alter table public.printer_app_r_release enable row level security;
revoke all on public.printer_app_r_release from public, anon, authenticated;
grant select (version, published_at) on public.printer_app_r_release to anon, authenticated;

create policy printer_app_r_release_read on public.printer_app_r_release
  for select to anon, authenticated using (true);

insert into public.printer_app_r_release (version, published_at)
values ('0.3.6', '2026-11-10 09:04:14+00');
