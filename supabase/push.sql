-- Keuerleber CRM – Mitteilungen aufs Handy (Datenbank-Teil). Einmalig im Supabase-SQL-Editor ausführen; mehrfaches Ausführen schadet nicht.
-- Voraussetzung: Edge Function „push“ ist bereitgestellt (supabase/functions/push/index.ts, JWT-Prüfung an).
-- Ablauf: pg_cron schaut jede Minute, was fällig ist (Termin-Erinnerungen, Aufgaben mit Uhrzeit, Tagesüberblick) und stellt es in
-- privat.push_queue; neue Anfragen und E-Mails stellt ein Trigger sofort ein. Die Edge Function holt die Einträge ab und sendet.
-- Jeder Anlass hat einen festen Schlüssel – dadurch kommt nichts doppelt. Einstellungen: settings.push im CRM.
-- Empfänger sind nur Geräte des Inhabers (erstes Konto mit CRM-Daten). Die Datei enthält keine Schlüssel oder Geheimnisse.
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;
create schema if not exists privat;
revoke all on schema privat from public, anon, authenticated;
create table if not exists privat.push (
  id int primary key default 1 check (id = 1),
  geheim text not null default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  oeffentlich text, privat text, kontakt text not null default 'mailto:info@keuerleber-immobilien.de',
  anon text   -- öffentlicher Projektschlüssel für den Funktionsaufruf (steht auch im CRM), übernommen aus dem Job des Mail-Abgleichs
);
insert into privat.push (id) values (1) on conflict (id) do nothing;
update privat.push set anon = coalesce(null /*ANON*/, (select substring(j.command from 'Bearer ([A-Za-z0-9._-]+)') from cron.job j where j.jobname = 'crm-mailsync' limit 1), anon) where id = 1;
create table if not exists privat.push_geraet (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, endpoint text not null unique, p256dh text not null, auth text not null,
  name text, erstellt timestamptz not null default now(), zuletzt timestamptz
);
create table if not exists privat.push_queue (
  id bigserial primary key, schluessel text not null unique, user_id uuid not null, art text not null, titel text not null, text text not null default '', url text not null default '',
  ab timestamptz not null default now(), bis timestamptz not null default now() + interval '1 hour', versuche int not null default 0, geholt timestamptz, gesendet timestamptz
);
create index if not exists push_queue_offen on privat.push_queue (ab) where gesendet is null;
alter table privat.push enable row level security; alter table privat.push_geraet enable row level security; alter table privat.push_queue enable row level security;
revoke all on privat.push, privat.push_geraet, privat.push_queue from public, anon, authenticated;

-- Inhaber = das erste angelegte Konto, das CRM-Daten hat. Andere Konten bekommen nie etwas.
create or replace function privat.push_inhaber() returns uuid language sql stable security definer set search_path = public, auth as $$
  select u.id from auth.users u where exists (select 1 from public.records r where r.user_id = u.id) order by u.created_at, u.id limit 1
$$;
-- Einstellungen des Benutzers (settings.push), fehlende Werte = Standard
create or replace function privat.push_opt(p_user uuid, p_key text, p_std text) returns text language sql stable set search_path = public as $$
  select coalesce((select r.data->'push'->>p_key from public.records r where r.user_id = p_user and r.collection = 'settings' and r.id = 'main'), p_std)
$$;
-- Ruhezeit: E-Mails werden auf das Ende der Ruhezeit gelegt (Termine und Anfragen kommen immer sofort)
create or replace function privat.push_nach_ruhe(p_user uuid, p_jetzt timestamptz) returns timestamptz language plpgsql stable set search_path = public as $$
declare v time; b time; l timestamp := p_jetzt at time zone 'Europe/Berlin';
begin
  if privat.push_opt(p_user, 'ruhe', 'true') <> 'true' then return p_jetzt; end if;
  v := privat.push_opt(p_user, 'ruheVon', '21:30')::time; b := privat.push_opt(p_user, 'ruheBis', '07:00')::time;
  if v > b then
    if l::time >= v then return ((l::date + 1) + b) at time zone 'Europe/Berlin'; elsif l::time < b then return (l::date + b) at time zone 'Europe/Berlin'; end if;
  elsif l::time >= v and l::time < b then return (l::date + b) at time zone 'Europe/Berlin'; end if;
  return p_jetzt;
exception when others then return p_jetzt;
end $$;
-- Funktion „push“ anstoßen (nur wenn etwas zu senden ist)
create or replace function privat.push_anstossen() returns void language plpgsql security definer set search_path = public, privat, extensions as $$
declare p privat.push;
begin
  select * into p from privat.push where id = 1;
  if p.anon is null then return; end if;
  -- ohne Schlüssel (erster Lauf) ruft sie die Funktion ebenfalls: die legt ihn dann an
  if p.oeffentlich is null or (exists (select 1 from privat.push_queue where gesendet is null and ab <= now() and bis > now() and versuche < 5) and exists (select 1 from privat.push_geraet)) then
    perform net.http_post(url := 'https://silkguwwkfwoqdfisfky.supabase.co/functions/v1/push', body := '{}'::jsonb, timeout_milliseconds := 30000,
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || p.anon, 'x-push', p.geheim));
  end if;
end $$;

-- Hat der Kunde diesen Termin über den Bestätigungslink abgesagt? (dann keine Erinnerung und nicht im Tagesüberblick; gleiche Formel wie im CRM)
create or replace function privat.termin_abgesagt(p_user uuid, d jsonb) returns boolean language sql stable security definer set search_path = public, privat as $$
  select exists (select 1 from public.records s where s.id = (d->'bestaetigung'->>'linkId') || ':s' and s.user_id = p_user and s.collection = 'linkstatus' and s.data->'termin'->>'ja' = 'false'
    and s.data->'termin'->>'fuer' = coalesce(d->>'datum', '') || '|' || coalesce(d->>'start', '') || '|' || coalesce(d->>'ort', ''));
$$;

-- Was ist jetzt fällig? (läuft jede Minute)
create or replace function privat.push_sammeln(p_jetzt timestamptz default now()) returns int language plpgsql security definer set search_path = public, privat as $$
declare u uuid; r record; m int; n int := 0; l timestamp := p_jetzt at time zone 'Europe/Berlin'; heute text := to_char(l, 'YYYY-MM-DD'); std int; wann timestamptz; faellig timestamptz; morgen time; nt int; na int; erster text; wo text;
begin
  for u in select distinct user_id from privat.push_geraet where user_id = privat.push_inhaber() loop
    if privat.push_opt(u, 'termine', 'true') = 'true' then
      std := coalesce(nullif((select s.data->>'erinnerungStandard' from public.records s where s.user_id = u and s.collection = 'settings' and s.id = 'main'), '')::int, 30);
      for r in select e.id, e.data d from public.records e where e.user_id = u and e.collection = 'events' and not privat.termin_abgesagt(u, e.data) and e.data->>'datum' between heute and to_char(l + interval '8 days', 'YYYY-MM-DD') and coalesce(e.data->>'start', '') ~ '^[0-2][0-9]:[0-5][0-9]' loop
        begin
          wann := ((r.d->>'datum') || ' ' || left(r.d->>'start', 5))::timestamp at time zone 'Europe/Berlin';
          for m in select distinct x::int from jsonb_array_elements_text(
              case when jsonb_typeof(r.d->'erinnerungen') = 'array' then r.d->'erinnerungen'
                   when coalesce(r.d->>'erinnerung', '') <> '' then jsonb_build_array(r.d->>'erinnerung') else jsonb_build_array(std) end) x where x ~ '^[0-9]{1,5}$' loop
            faellig := wann - make_interval(mins => m);
            if m >= 0 and faellig <= p_jetzt and faellig > p_jetzt - interval '10 minutes' and wann > p_jetzt - interval '2 minutes' then
              select concat_ws(' ', nullif(k.data->>'vorname', ''), nullif(k.data->>'nachname', '')) into erster from public.records k where k.user_id = u and k.id = r.d->>'contactId';
              insert into privat.push_queue (schluessel, user_id, art, titel, text, url, bis) values (
                'termin:' || r.id || ':' || (r.d->>'datum') || left(r.d->>'start', 5) || ':' || m, u, 'termin',
                '⏰ ' || case when wann - p_jetzt < interval '1 minute' then 'Jetzt' when wann - p_jetzt < interval '100 minutes' then 'In ' || ceil(extract(epoch from wann - p_jetzt) / 60)::int || ' Min.'
                  when (r.d->>'datum') = heute then 'Heute ' || left(r.d->>'start', 5) when (r.d->>'datum') = to_char(l + interval '1 day', 'YYYY-MM-DD') then 'Morgen ' || left(r.d->>'start', 5) else to_char((r.d->>'datum')::date, 'DD.MM.') || ' ' || left(r.d->>'start', 5) end
                  || ': ' || coalesce(nullif(r.d->>'titel', ''), r.d->>'art', 'Termin'),
                concat_ws(' · ', left(r.d->>'start', 5) || ' Uhr', case when coalesce(erster, '') <> '' and position(lower(erster) in lower(coalesce(r.d->>'titel', ''))) = 0 then erster end, nullif(r.d->>'ort', '')),
                '#/kalender/' || r.id, greatest(wann + interval '10 minutes', p_jetzt + interval '5 minutes')) on conflict (schluessel) do nothing;
              if found then n := n + 1; end if;
            end if;
          end loop;
        exception when others then null;   -- ein kaputter Termin hält die anderen nicht auf
        end;
      end loop;
    end if;
    if privat.push_opt(u, 'aufgaben', 'true') = 'true' then
      for r in select t.id, t.data d from public.records t where t.user_id = u and t.collection = 'tasks' and t.data->>'faellig' = heute and coalesce(t.data->>'done', 'false') <> 'true' and coalesce(t.data->>'zeit', '') ~ '^[0-2][0-9]:[0-5][0-9]' loop
        begin
          faellig := (heute || ' ' || left(r.d->>'zeit', 5))::timestamp at time zone 'Europe/Berlin';
          if faellig <= p_jetzt and faellig > p_jetzt - interval '10 minutes' then
            insert into privat.push_queue (schluessel, user_id, art, titel, text, url, bis) values ('aufgabe:' || r.id || ':' || heute || left(r.d->>'zeit', 5), u, 'aufgabe', '✓ ' || regexp_replace(coalesce(r.d->>'titel', 'Aufgabe'), '^⚡ ', ''), 'Jetzt fällig', '#/aufgaben', p_jetzt + interval '6 hours') on conflict (schluessel) do nothing;
            if found then n := n + 1; end if;
          end if;
        exception when others then null;
        end;
      end loop;
    end if;
    if privat.push_opt(u, 'morgens', 'true') = 'true' then
      begin
        morgen := privat.push_opt(u, 'morgensUm', '07:30')::time;
        if l::time >= morgen and l::time < morgen + interval '10 minutes' and not exists (select 1 from privat.push_queue where schluessel = 'tag:' || u || ':' || heute) then
          select count(*), min(left(e.data->>'start', 5) || ' ' || (e.data->>'titel')) into nt, wo from public.records e where e.user_id = u and e.collection = 'events' and not privat.termin_abgesagt(u, e.data) and e.data->>'datum' = heute;
          select count(*) into na from public.records t where t.user_id = u and t.collection = 'tasks' and coalesce(t.data->>'done', 'false') <> 'true' and coalesce(t.data->>'faellig', '') <> '' and t.data->>'faellig' <= heute;
          if nt + na > 0 then
            insert into privat.push_queue (schluessel, user_id, art, titel, text, url, bis) values ('tag:' || u || ':' || heute, u, 'tag', '☀️ Heute: ' || nt || case when nt = 1 then ' Termin, ' else ' Termine, ' end || na || case when na = 1 then ' Aufgabe' else ' Aufgaben' end, coalesce('Zuerst: ' || wo, ''), '#/dashboard', p_jetzt + interval '3 hours') on conflict (schluessel) do nothing;
            if found then n := n + 1; end if;
          end if;
        end if;
      exception when others then null;
      end;
    end if;
  end loop;
  return n;
end $$;
create or replace function privat.push_takt() returns void language plpgsql security definer set search_path = public, privat as $$
begin
  perform privat.push_sammeln();
  perform privat.push_anstossen();
  if extract(minute from now()) = 7 then
    delete from privat.push_queue where bis < now() - interval '3 days';
    begin   -- Protokoll dieses einen Jobs kurz halten (jede Minute eine Zeile); andere Jobs bleiben unberührt
      delete from cron.job_run_details d where d.jobid = (select j.jobid from cron.job j where j.jobname = 'crm-push') and d.end_time < now() - interval '3 days';
    exception when others then null; end;
  end if;
end $$;

-- Neue Website-Anfrage → sofort
create or replace function public.push_anfrage() returns trigger language plpgsql security definer set search_path = public, privat as $$
declare d jsonb := new.daten; u uuid; nm text; betr text := coalesce(new.betreff, '');
begin
  if coalesce(new.quelle, '') like '/selbsttest%' then return new; end if;
  if (select count(*) from public.website_anfragen where created_at > now() - interval '10 minutes') > 30 then return new; end if;
  nm := coalesce(nullif(trim(d->>'name'), ''), nullif(trim(d->>'Name'), ''), nullif(trim(d->>'Anfrage von'), ''), nullif(trim(d->>'email'), ''), nullif(trim(d->>'E-Mail'), ''), 'Unbekannt');
  for u in select distinct user_id from privat.push_geraet where user_id = privat.push_inhaber() loop
    if privat.push_opt(u, 'anfragen', 'true') = 'true' then
      insert into privat.push_queue (schluessel, user_id, art, titel, text, url, bis) values ('anfrage:' || new.id, u, 'anfrage', '🔥 Neue Anfrage: ' || left(nm, 60),
        left(concat_ws(' · ', nullif(d->>'Ergebnis', ''), nullif(nullif(d->>'Telefon', ''), '—'), case when coalesce(d->>'Eigenkapital', '') <> '' then 'EK ' || (d->>'Eigenkapital') end, nullif(betr, '')), 200), '#/anfragen', now() + interval '12 hours') on conflict (schluessel) do nothing;
    end if;
  end loop;
  perform privat.push_anstossen();
  return new;
exception when others then return new;   -- Mitteilungen dürfen eine Anfrage nie verhindern
end $$;
drop trigger if exists anfrage_push on public.website_anfragen;
create trigger anfrage_push after insert on public.website_anfragen for each row execute function public.push_anfrage();

-- Neue E-Mail / Mietanfrage im CRM → sofort (nachts gesammelt am Morgen); alte Mails beim ersten Abgleich bleiben still
create or replace function public.push_mail() returns trigger language plpgsql security definer set search_path = public, privat as $$
declare d jsonb := new.data; ts timestamptz;
begin
  if coalesce(d->>'richtung', '') <> 'ein' or coalesce(d->>'status', '') not in ('neu', 'zugeordnet') then return new; end if;
  if new.user_id is distinct from privat.push_inhaber() or privat.push_opt(new.user_id, 'mails', 'true') <> 'true' or not exists (select 1 from privat.push_geraet where user_id = new.user_id) then return new; end if;
  -- Website-Anfrage kam schon über push_anfrage(): die Bestätigungsmail dazu nicht noch einmal melden
  if d->>'typ' = 'anfrage' and exists (select 1 from privat.push_queue q where q.art = 'anfrage' and q.ab > now() - interval '30 minutes') then return new; end if;
  ts := (d->>'datum')::timestamptz; if ts is null or ts < now() - interval '3 hours' then return new; end if;
  insert into privat.push_queue (schluessel, user_id, art, titel, text, url, ab, bis) values ('mail:' || new.id, new.user_id, 'mail', case when d->>'typ' = 'anfrage' then '🔥 Neue Anfrage: ' else '✉️ ' end || left(coalesce(nullif(d->>'vonName', ''), d->>'vonAdresse', 'Neue E-Mail'), 60),
    left(coalesce(nullif(d->>'betreff', ''), '(ohne Betreff)'), 180), '#/posteingang/' || new.id, privat.push_nach_ruhe(new.user_id, now()), privat.push_nach_ruhe(new.user_id, now()) + interval '6 hours') on conflict (schluessel) do nothing;
  if found then perform privat.push_anstossen(); end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists records_push_mail on public.records;
create trigger records_push_mail after insert on public.records for each row when (new.collection = 'mails') execute function public.push_mail();

-- Kundenwunsch über einen Kundenlink (Reservierungsanfrage, Frage, Finanzierungsmappe) → sofort
create or replace function public.push_wunsch() returns trigger language plpgsql security definer set search_path = public, privat as $$
declare d jsonb := new.data; k text := coalesce(d->>'art', '');
begin
  if k not in ('reservierung', 'frage', 'mappe') or coalesce(d->>'status', '') <> 'neu' then return new; end if;
  if tg_op = 'UPDATE' and coalesce(old.data->>'status', '') <> 'zurueck' then return new; end if;   -- nur wenn der Kunde nach dem Zurückziehen erneut anfragt
  if new.user_id is distinct from privat.push_inhaber() or privat.push_opt(new.user_id, 'anfragen', 'true') <> 'true' or not exists (select 1 from privat.push_geraet where user_id = new.user_id) then return new; end if;
  insert into privat.push_queue (schluessel, user_id, art, titel, text, url, bis) values ('wunsch:' || new.id || ':' || coalesce(d->>'created', ''), new.user_id, 'wunsch',
    case k when 'reservierung' then case when d->>'warteliste' = 'true' then '⏳ Warteliste: ' else '🔑 Möchte reservieren: ' end when 'mappe' then '📁 Finanzierungsmappe da: ' else '💬 Frage von ' end || left(coalesce(nullif(d->>'name', ''), 'Kunde'), 60),
    left(coalesce(nullif(d->>'text', ''), nullif(d->>'titel', ''), ''), 180), '#/wuensche/' || new.id, now() + interval '12 hours') on conflict (schluessel) do nothing;
  if found then perform privat.push_anstossen(); end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists records_push_wunsch on public.records;
create trigger records_push_wunsch after insert or update on public.records for each row when (new.collection = 'wuensche') execute function public.push_wunsch();

-- Antwort auf eine Terminbestätigung („✓ hat bestätigt“ / „✕ kann nicht“) → sofort
create or replace function public.push_terminantwort() returns trigger language plpgsql security definer set search_path = public, privat as $$
declare t jsonb := new.data->'termin';
begin
  if t is null or coalesce(t->>'zeit', '') = '' then return new; end if;
  if tg_op = 'UPDATE' and coalesce(old.data->'termin'->>'zeit', '') = t->>'zeit' then return new; end if;
  if new.user_id is distinct from privat.push_inhaber() or privat.push_opt(new.user_id, 'anfragen', 'true') <> 'true' or not exists (select 1 from privat.push_geraet where user_id = new.user_id) then return new; end if;
  insert into privat.push_queue (schluessel, user_id, art, titel, text, url, bis) values ('terminantwort:' || new.id || ':' || (t->>'zeit'), new.user_id, 'wunsch',
    case when t->>'ja' = 'true' then '✓ Termin bestätigt: ' else '✕ Termin abgesagt: ' end || left(coalesce(nullif(t->>'name', ''), 'Kunde'), 60),
    left(to_char((t->>'datum')::date, 'DD.MM.') || coalesce(', ' || nullif(t->>'start', '') || ' Uhr', '') || coalesce(' – ' || nullif(t->>'text', ''), ''), 180), '#/kalender/' || coalesce(t->>'eventId', ''), now() + interval '12 hours') on conflict (schluessel) do nothing;
  if found then perform privat.push_anstossen(); end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists records_push_terminantwort on public.records;
create trigger records_push_terminantwort after insert or update on public.records for each row when (new.collection = 'linkstatus') execute function public.push_terminantwort();

-- Für das CRM (nur angemeldet, nur der Inhaber der Daten)
create or replace function public.push_status() returns jsonb language plpgsql security definer set search_path = public, privat as $$
begin
  if auth.uid() is null or auth.uid() is distinct from privat.push_inhaber() then raise exception 'nicht berechtigt'; end if;
  return (select jsonb_build_object('oeffentlich', p.oeffentlich, 'geraete', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'erstellt', g.erstellt, 'zuletzt', g.zuletzt, 'kennung', right(g.endpoint, 24)) order by g.erstellt) from privat.push_geraet g where g.user_id = auth.uid()), '[]'::jsonb)) from privat.push p where p.id = 1);
end $$;
create or replace function public.push_anmelden(p_endpoint text, p_p256dh text, p_auth text, p_name text) returns jsonb language plpgsql security definer set search_path = public, privat as $$
begin
  if auth.uid() is null or auth.uid() is distinct from privat.push_inhaber() then raise exception 'nicht berechtigt'; end if;
  if p_endpoint !~ '^https://[a-z0-9.-]+[.](apple[.]com|googleapis[.]com|google[.]com|mozilla[.]com|windows[.]com)/' or length(p_endpoint) > 1000 or length(p_p256dh) > 200 or length(p_auth) > 60 then raise exception 'ungültige Anmeldung'; end if;
  if (select count(*) from privat.push_geraet g where g.user_id = auth.uid() and g.endpoint <> p_endpoint) >= 12 then raise exception 'Zu viele Geräte – bitte erst alte entfernen'; end if;
  insert into privat.push_geraet (user_id, endpoint, p256dh, auth, name) values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_name, 60))
    on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, name = excluded.name;
  return public.push_status();
end $$;
create or replace function public.push_abmelden(p_id uuid default null, p_endpoint text default null, p_alle boolean default false) returns jsonb language plpgsql security definer set search_path = public, privat as $$
begin
  if auth.uid() is null or auth.uid() is distinct from privat.push_inhaber() then raise exception 'nicht berechtigt'; end if;
  delete from privat.push_geraet g where g.user_id = auth.uid() and (p_alle or g.id = p_id or g.endpoint = p_endpoint);
  return public.push_status();
end $$;
create or replace function public.push_test() returns boolean language plpgsql security definer set search_path = public, privat as $$
begin
  if auth.uid() is null or auth.uid() is distinct from privat.push_inhaber() or not exists (select 1 from privat.push_geraet g where g.user_id = auth.uid()) then return false; end if;
  insert into privat.push_queue (schluessel, user_id, art, titel, text, url, bis) values ('test:' || gen_random_uuid(), auth.uid(), 'test', '✓ Mitteilungen funktionieren', 'So meldet sich dein CRM vor Terminen, bei Anfragen und E-Mails.', '#/kalender', now() + interval '10 minutes');
  perform privat.push_anstossen(); return true;
end $$;
-- Für die Edge Function (nur service_role, zusätzlich geschützt durch den Zufallswert)
create or replace function public.push_holen(p_geheim text, p_neu jsonb default null) returns jsonb language plpgsql security definer set search_path = public, privat as $$
declare p privat.push; e jsonb;
begin
  select * into p from privat.push where id = 1 for update;
  if p.id is null or p.geheim is distinct from p_geheim then return jsonb_build_object('ok', false); end if;
  if p.oeffentlich is null then
    if p_neu is null then return jsonb_build_object('ok', true, 'schluessel_fehlt', true); end if;
    update privat.push set oeffentlich = p_neu->>'oeffentlich', privat = p_neu->>'privat' where id = 1 returning * into p;
  end if;
  with x as (update privat.push_queue q set geholt = now(), versuche = versuche + 1 where q.id in (select id from privat.push_queue where user_id = privat.push_inhaber() and gesendet is null and ab <= now() and bis > now() and versuche < 5 and (geholt is null or geholt < now() - interval '50 seconds') order by ab limit 20 for update skip locked) returning q.*)
  select jsonb_agg(jsonb_build_object('id', x.id, 'art', x.art, 'titel', x.titel, 'text', x.text, 'url', x.url, 'tag', x.schluessel, 'ttl', greatest(60, extract(epoch from x.bis - now())::int)) order by x.ab, x.id) into e from x;
  return jsonb_build_object('ok', true, 'vapid', jsonb_build_object('oeffentlich', p.oeffentlich, 'privat', p.privat, 'kontakt', p.kontakt), 'eintraege', coalesce(e, '[]'::jsonb),
    'geraete', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'endpoint', g.endpoint, 'p256dh', g.p256dh, 'auth', g.auth)) from privat.push_geraet g where g.user_id = privat.push_inhaber()), '[]'::jsonb));
end $$;
create or replace function public.push_ende(p_geheim text, p_fertig bigint[], p_nochmal bigint[], p_weg uuid[], p_erfolg uuid[]) returns boolean language plpgsql security definer set search_path = public, privat as $$
begin
  if not exists (select 1 from privat.push where id = 1 and geheim = p_geheim) then return false; end if;
  update privat.push_queue set gesendet = now() where id = any (p_fertig);
  update privat.push_queue set geholt = null where id = any (p_nochmal);
  update privat.push_geraet set zuletzt = now() where id = any (p_erfolg);
  delete from privat.push_geraet where id = any (p_weg);
  return true;
end $$;
revoke all on function privat.push_inhaber(), privat.push_opt(uuid, text, text), privat.push_nach_ruhe(uuid, timestamptz), privat.push_anstossen(), privat.push_sammeln(timestamptz), privat.push_takt() from public, anon, authenticated;
revoke all on function public.push_status(), public.push_anmelden(text, text, text, text), public.push_abmelden(uuid, text, boolean), public.push_test() from public, anon;
revoke all on function public.push_anfrage(), public.push_mail(), public.push_wunsch() from public, anon, authenticated;
revoke all on function public.push_holen(text, jsonb), public.push_ende(text, bigint[], bigint[], uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.push_status(), public.push_anmelden(text, text, text, text), public.push_abmelden(uuid, text, boolean), public.push_test() to authenticated;
grant execute on function public.push_holen(text, jsonb), public.push_ende(text, bigint[], bigint[], uuid[], uuid[]) to service_role;
select cron.schedule('crm-push', '* * * * *', $c$ select privat.push_takt() $c$);
-- Schlüssel für die Geräte gleich erzeugen lassen (klappt es beim ersten Mal nicht, versucht es der Job jede Minute wieder)
select privat.push_anstossen();
