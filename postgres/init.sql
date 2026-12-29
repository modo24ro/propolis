-- Initial PostgreSQL extensions and timezone configuration for Police Staff Manager
CREATE EXTENSION IF NOT EXISTS pg_trgm;
ALTER DATABASE police_staff_manager SET timezone TO 'Europe/Bucharest';
