CREATE TABLE kitchen_data (
    kitchen_id UUID PRIMARY KEY REFERENCES kitchens(id) ON DELETE CASCADE,
    revision BIGINT NOT NULL DEFAULT 0 CHECK (revision >= 0),
    data JSONB,
    updated_by UUID REFERENCES users(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (data IS NULL OR jsonb_typeof(data) = 'object')
);

CREATE TABLE kitchen_media (
    id UUID PRIMARY KEY,
    kitchen_id UUID NOT NULL REFERENCES kitchens(id) ON DELETE CASCADE,
    uploaded_by UUID NOT NULL REFERENCES users(id),
    content_type TEXT NOT NULL CHECK (content_type IN ('image/png', 'image/jpeg', 'image/webp')),
    content BYTEA NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 2097152),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX kitchen_media_kitchen_idx ON kitchen_media(kitchen_id);
