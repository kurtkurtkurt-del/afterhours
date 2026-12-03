-- afterhours — sixty-one more sparks (119, after 39 and 56)
--
-- The app has ninety-two sparks since 03.12.2026 (app/src/content/sparks.ts), one
-- generic list for every city. The table takes them here; nothing else changes — a
-- kind is a word the app turns into a photo and a text.
--
--   run · basketball · volleyball · tennis · badminton · frisbee · yoga · gym · swimpool
--   kayak · boat · iceskate · sled · snow · kite · roadtrip · camping · fishing · beach
--   sunset · bowling · minigolf · darts · billiards · escaperoom · lasertag · gokart
--   arcade · hideseek · scavenger · charades · monopoly · cards · chess · videogames
--   mafia · puzzle · theatre · standup · museum · gallery · bookclub · painting · pottery
--   photowalk · movienight · dance · language · potluck · bake · brunch · coffee
--   icecream · streetfood · tasting · wintermarket · citytour · volunteer · thrift · zoo
--   study

alter table public.sparks drop constraint if exists sparks_kind_check;
alter table public.sparks add constraint sparks_kind_check check (kind in (
  'derby', 'grill', 'hike',
  'sunrise', 'breakfast', 'rooftop', 'swim', 'quiz', 'newplace', 'camera', 'festival',
  'karaoke', 'vinyl', 'openair', 'bike', 'cinema',
  'boardgames', 'flea', 'skate', 'cook', 'sauna',
  'openmic', 'pingpong', 'bouldering', 'picnic', 'crawl',
  'stars', 'football', 'tram', 'jazz', 'walk',
  'run', 'basketball', 'volleyball', 'tennis', 'badminton', 'frisbee', 'yoga', 'gym',
  'swimpool', 'kayak', 'boat', 'iceskate', 'sled', 'snow', 'kite', 'roadtrip',
  'camping', 'fishing', 'beach', 'sunset', 'bowling', 'minigolf', 'darts', 'billiards',
  'escaperoom', 'lasertag', 'gokart', 'arcade', 'hideseek', 'scavenger', 'charades', 'monopoly',
  'cards', 'chess', 'videogames', 'mafia', 'puzzle', 'theatre', 'standup', 'museum',
  'gallery', 'bookclub', 'painting', 'pottery', 'photowalk', 'movienight', 'dance', 'language',
  'potluck', 'bake', 'brunch', 'coffee', 'icecream', 'streetfood', 'tasting', 'wintermarket',
  'citytour', 'volunteer', 'thrift', 'zoo', 'study'
));

do $$ begin
  if to_regprocedure('public.migration_done(text, text)') is not null then
    perform public.migration_done('119_spark_kinds_3.sql', '7bee922e4e77c13893c8c68e5075b4f4ba2b659415205b3da6220e8f93edf8cb');
  elsif to_regprocedure('public.migration_done(text)') is not null then
    perform public.migration_done('119_spark_kinds_3.sql');
  end if;
end $$;
