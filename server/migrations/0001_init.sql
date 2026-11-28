-- Schema del server di sincronizzazione.
-- Il server conserva solo dati cifrati sul dispositivo: non può leggere niente.
-- Tutti i tempi sono in millisecondi (epoch).

-- Una "cassaforte" per studente: i dati cifrati condivisi tra i suoi dispositivi.
CREATE TABLE IF NOT EXISTS vaults (
  id          TEXT PRIMARY KEY,      -- 32 hex, derivato dalla chiave segreta (HKDF)
  token_hash  TEXT NOT NULL,         -- SHA-256 del token di accesso (il token non viene mai salvato)
  data        BLOB,                  -- dati cifrati (AES-GCM); NULL se eliminata
  version     INTEGER NOT NULL,      -- aumenta a ogni scrittura (controllo dei conflitti)
  size        INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  accessed_at INTEGER NOT NULL,      -- per eliminare le cassaforti abbandonate
  deleted_at  INTEGER                -- eliminata dall'utente: resta una lapide per avvisare gli altri dispositivi
);
CREATE INDEX IF NOT EXISTS vaults_accessed_at ON vaults (accessed_at);
CREATE INDEX IF NOT EXISTS vaults_deleted_at ON vaults (deleted_at);

-- Codici di collegamento temporanei (10 minuti, monouso).
CREATE TABLE IF NOT EXISTS pairings (
  id         TEXT PRIMARY KEY,       -- 32 hex, derivato dal codice (PBKDF2)
  data       BLOB NOT NULL,          -- chiave segreta cifrata con una chiave derivata dal codice
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS pairings_expires_at ON pairings (expires_at);
