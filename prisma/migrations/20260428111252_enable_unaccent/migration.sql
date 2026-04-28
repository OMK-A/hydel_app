-- Enable Postgres unaccent extension so accent-insensitive ILIKE search
-- works in the product typeahead ("manometre" → "Manomètre").
CREATE EXTENSION IF NOT EXISTS unaccent;
