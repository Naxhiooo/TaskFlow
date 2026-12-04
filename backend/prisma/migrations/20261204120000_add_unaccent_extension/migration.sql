-- Accent-insensitive task search (F81): unaccent() turns "Diseño" into "Diseno", so a search without accents finds
-- titles and descriptions with them. The extension ships with PostgreSQL's contrib modules (postgres:16-alpine has
-- it); creating it takes the CREATE privilege on the database (its owner, on managed services).

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "unaccent";
