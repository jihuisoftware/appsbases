CREATE TABLE personal_sites (
  owner uuid PRIMARY KEY REFERENCES accounts(id), handle text NOT NULL UNIQUE,
  draft jsonb NOT NULL, version int NOT NULL DEFAULT 1,
  live jsonb, published int, views bigint NOT NULL DEFAULT 0,
  reviewer uuid REFERENCES accounts(id), reviewed_at timestamptz
);
CREATE TABLE site_messages (
  id uuid PRIMARY KEY, site uuid NOT NULL REFERENCES personal_sites(owner), author uuid NOT NULL REFERENCES accounts(id),
  subject text NOT NULL, content text NOT NULL, approved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_by_site ON site_messages(site,created_at DESC);

ALTER TABLE pets ADD COLUMN breed text NOT NULL DEFAULT '';
ALTER TABLE pets ADD COLUMN birthday date;
ALTER TABLE pets ADD COLUMN care_version int NOT NULL DEFAULT 1;
CREATE TABLE pet_family (
  pet uuid NOT NULL REFERENCES pets(id), member uuid NOT NULL REFERENCES accounts(id), PRIMARY KEY(pet,member)
);
CREATE TABLE pet_care (
  id uuid PRIMARY KEY, pet uuid NOT NULL REFERENCES pets(id), author uuid NOT NULL REFERENCES accounts(id),
  kind text NOT NULL, day date NOT NULL, amount int, note text NOT NULL,
  done boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX care_by_pet ON pet_care(pet,day DESC,created_at DESC);
CREATE TABLE pet_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), pet uuid NOT NULL UNIQUE REFERENCES pets(id),
  nickname text NOT NULL, intro text NOT NULL, visible boolean NOT NULL DEFAULT false
);
CREATE TABLE pet_posts (
  id uuid PRIMARY KEY, page uuid NOT NULL REFERENCES pet_pages(id) ON DELETE CASCADE, content text NOT NULL, photo text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pet_posts_by_page ON pet_posts(page,created_at DESC);
CREATE TABLE pet_likes (
  post uuid NOT NULL REFERENCES pet_posts(id) ON DELETE CASCADE, actor uuid NOT NULL REFERENCES accounts(id), PRIMARY KEY(post,actor)
);
CREATE TABLE pet_follows (
  page uuid NOT NULL REFERENCES pet_pages(id) ON DELETE CASCADE, actor uuid NOT NULL REFERENCES accounts(id), PRIMARY KEY(page,actor)
);
CREATE TABLE pet_replies (
  id uuid PRIMARY KEY, post uuid NOT NULL REFERENCES pet_posts(id) ON DELETE CASCADE,
  actor uuid NOT NULL REFERENCES accounts(id), content text NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX replies_by_post ON pet_replies(post,created_at);
ALTER TABLE media_items ADD COLUMN category text NOT NULL DEFAULT '';
ALTER TABLE media_items ADD COLUMN tags text NOT NULL DEFAULT '';
ALTER TABLE media_items ADD COLUMN variants boolean NOT NULL DEFAULT false;
ALTER TABLE media_items ADD COLUMN plays bigint NOT NULL DEFAULT 0;
ALTER TABLE media_progress ADD COLUMN watched_at timestamptz;
CREATE TABLE media_lists (
  id uuid PRIMARY KEY, owner uuid NOT NULL REFERENCES accounts(id), title text NOT NULL, UNIQUE(owner,title)
);
CREATE TABLE media_list_entries (
  list uuid NOT NULL REFERENCES media_lists(id) ON DELETE CASCADE, item uuid NOT NULL REFERENCES media_items(id),
  added timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(list,item)
);
CREATE TABLE media_favorites (
  actor uuid NOT NULL REFERENCES accounts(id), item uuid NOT NULL REFERENCES media_items(id), PRIMARY KEY(actor,item)
);
CREATE TABLE media_subtitles (
  item uuid PRIMARY KEY REFERENCES media_items(id), content text NOT NULL
);
