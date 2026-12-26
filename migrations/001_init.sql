create table if not exists guandan_rooms (
  code text primary key,
  version integer not null default 1,
  state jsonb not null,
  next_bot_at bigint not null default 0,
  updated_at timestamptz not null default now()
);

create index if not exists guandan_rooms_updated_at_idx on guandan_rooms (updated_at);

create table if not exists guandan_sessions (
  token text primary key,
  player_id text not null,
  name text not null default 'Player',
  room_code text,
  last_seen timestamptz not null default now()
);

create index if not exists guandan_sessions_last_seen_idx on guandan_sessions (last_seen);
