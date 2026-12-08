-- =============================================================================
-- National AI Citizen Grievance & Redress Platform (Government of Bangladesh)
-- Migration: 001_init_postgis_grievance_schema.sql
-- Engine: PostgreSQL 16 + PostGIS 3.4 + Uber H3 Spatial Indexing
-- =============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "postgis";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. Canonical Domain Enumerations
-- -----------------------------------------------------------------------------

CREATE TYPE complaint_status AS ENUM (
  'SUBMITTED',
  'ROUTED',
  'TRANSFERRED',
  'ARBITRATION_LOCKED',
  'IN_PROGRESS',
  'ON_HOLD_PROCUREMENT',
  'DISASTER_SLA_SUSPENDED',
  'PENDING_CITIZEN_VERIFY',
  'CONTESTED_BY_OFFICER',
  'UNFOUNDED_CLEARED',
  'CLOSED'
);

CREATE TYPE urgency_tier AS ENUM (
  'P1_EMERGENCY',       -- 4 hours SLA (live wires, gas leaks, embankment breach)
  'P2_URGENT',          -- 48 hours SLA (water supply outage, blocked main drains)
  'P3_STANDARD',        -- 7-15 days SLA (potholes, streetlights, service delays)
  'P4_INFRASTRUCTURE'   -- 30 days SLA (structural & capital works)
);

CREATE TYPE intake_channel AS ENUM (
  'WEB_PORTAL',
  'MOBILE_OFFLINE_SYNC',
  'WHATSAPP_BOT',
  'MESSENGER_BOT',
  'UDC_ASSISTED_DESK',
  'SMS_USSD_DEGRADED',
  'VOICE_HOTLINE_999'
);

CREATE TYPE doptor_role_level AS ENUM (
  'FIELD_WORKER',
  'UNIT_SUPERVISOR',
  'GRO',
  'DISTRICT_DC_OR_EXEC_ENG',
  'DIVISIONAL_COMM_OR_DG',
  'MINISTRY_SECRETARY_CABINET'
);

CREATE TYPE hold_reason_code AS ENUM (
  'EGP_TENDER_REQUIRED',
  'DNOTHI_BUDGET_APPROVAL',
  'INTER_AGENCY_NOC_PENDING'
);

CREATE TYPE citizen_verdict_type AS ENUM (
  'ACCEPTED',
  'REJECTED_WITH_EVIDENCE',
  'AUTO_CLOSED_72H_TIMEOUT'
);

-- -----------------------------------------------------------------------------
-- 2. Citizen SSO (myGov / Porichoy) & Credibility Ledger
-- -----------------------------------------------------------------------------

CREATE TABLE citizens (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  uct_token VARCHAR(128) NOT NULL UNIQUE,           -- Unified Citizen Token
  citizen_uct_hash CHAR(64) NOT NULL UNIQUE,        -- Pseudonymous SHA-256 public hash
  nid_verified BOOLEAN NOT NULL DEFAULT FALSE,
  vault_pii_ref VARCHAR(255) NOT NULL,              -- HashiCorp Vault encrypted PII reference
  credibility_score INTEGER NOT NULL DEFAULT 100 CHECK (credibility_score BETWEEN 0 AND 100),
  false_strike_count SMALLINT NOT NULL DEFAULT 0 CHECK (false_strike_count >= 0),
  requires_pre_moderation BOOLEAN GENERATED ALWAYS AS (false_strike_count >= 3) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 3. Doptor Organogram & Dynamic Seat-Based Routing
-- -----------------------------------------------------------------------------

CREATE TABLE doptor_seats (
  doptor_seat_id VARCHAR(64) PRIMARY KEY,           -- e.g., 'EXEC_ENG_DPDC_MIRPUR', 'UNO_SAVAR'
  doptor_office_id VARCHAR(64) NOT NULL,            -- e.g., 'DPDC_ZONE_MIRPUR', 'OFFICE_UNO_SAVAR'
  ministry_code VARCHAR(32) NOT NULL,               -- BBS/Cabinet Ministry ID (58+ Ministries)
  directorate_code VARCHAR(48) NOT NULL,            -- Directorate/Agency ID (350+ Agencies)
  designation_title_en VARCHAR(160) NOT NULL,
  designation_title_bn VARCHAR(160) NOT NULL,
  role_level doptor_role_level NOT NULL,
  admin_geo_code VARCHAR(16) NOT NULL,              -- BBS Admin Geo-Code (Div/Dist/Upazila/Union)
  incumbent_officer_id VARCHAR(64),                 -- NULL when seat is vacant
  incumbent_officer_name VARCHAR(160),
  is_vacant BOOLEAN NOT NULL DEFAULT FALSE,
  additional_charge_seat_id VARCHAR(64) REFERENCES doptor_seats(doptor_seat_id),
  immediate_supervisor_seat_id VARCHAR(64) REFERENCES doptor_seats(doptor_seat_id),
  esb_integration_tier SMALLINT NOT NULL DEFAULT 3 CHECK (esb_integration_tier IN (1, 2, 3)),
  webhook_endpoint_url TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_doptor_seats_office ON doptor_seats(doptor_office_id);
CREATE INDEX idx_doptor_seats_geo ON doptor_seats(admin_geo_code);

-- -----------------------------------------------------------------------------
-- 4. PostGIS Administrative & Utility Service Polygons
-- -----------------------------------------------------------------------------

CREATE TABLE gis_jurisdictions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  jurisdiction_code VARCHAR(64) NOT NULL UNIQUE,    -- e.g., 'DNCC_WARD_14', 'WASA_MODS_4', 'DPDC_FEEDER_M2'
  jurisdiction_type VARCHAR(32) NOT NULL,           -- 'BBS_ADMIN' | 'CITY_CORP_WARD' | 'WASA_MODS' | 'POWER_FEEDER' | 'ROAD_AUTHORITY'
  name_en VARCHAR(160) NOT NULL,
  name_bn VARCHAR(160) NOT NULL,
  bbs_geo_code VARCHAR(16) NOT NULL,
  primary_seat_id VARCHAR(64) NOT NULL REFERENCES doptor_seats(doptor_seat_id),
  boundary GEOMETRY(MultiPolygon, 4326) NOT NULL
);

CREATE INDEX idx_gis_jurisdictions_geom ON gis_jurisdictions USING GIST(boundary);

-- -----------------------------------------------------------------------------
-- 5. Disaster Crisis Zones & H3 Macro-Clusters
-- -----------------------------------------------------------------------------

CREATE TABLE crisis_zones (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  zone_code VARCHAR(64) NOT NULL UNIQUE,
  title_en VARCHAR(160) NOT NULL,
  title_bn VARCHAR(160) NOT NULL,
  declared_by_seat_id VARCHAR(64) NOT NULL REFERENCES doptor_seats(doptor_seat_id),
  surge_multiplier NUMERIC(5,2) NOT NULL DEFAULT 1.00,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  affected_area GEOMETRY(MultiPolygon, 4326) NOT NULL,
  activated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deactivated_at TIMESTAMPTZ
);

CREATE INDEX idx_crisis_zones_geom ON crisis_zones USING GIST(affected_area);

CREATE TABLE master_clusters (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  h3_hex_index VARCHAR(20) NOT NULL,                -- Uber H3 Resolution 8 Index
  ai_category_code VARCHAR(48) NOT NULL,
  centroid GEOGRAPHY(Point, 4326) NOT NULL,
  linked_complaint_count INTEGER NOT NULL DEFAULT 1,
  dynamic_priority_boost SMALLINT NOT NULL DEFAULT 0,
  is_macro_disaster_incident BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_master_clusters_h3 ON master_clusters(h3_hex_index, ai_category_code);
CREATE INDEX idx_master_clusters_geo ON master_clusters USING GIST(centroid);

-- -----------------------------------------------------------------------------
-- 6. Core Complaints & Compound Sub-Tickets
-- -----------------------------------------------------------------------------

CREATE TABLE complaints (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tracking_code VARCHAR(32) NOT NULL UNIQUE,        -- e.g., 'BD-2026-DHK-004812'
  parent_case_id UUID REFERENCES complaints(id) ON DELETE CASCADE,
  master_cluster_id UUID REFERENCES master_clusters(id),
  citizen_uct_hash CHAR(64) NOT NULL REFERENCES citizens(citizen_uct_hash),
  is_anonymous BOOLEAN NOT NULL DEFAULT FALSE,      -- Whistleblower mode: masks identity from field offices
  intake_channel intake_channel NOT NULL DEFAULT 'WEB_PORTAL',
  raw_text_original TEXT NOT NULL,                  -- Bangla, Banglish, or English
  detected_language VARCHAR(16) NOT NULL DEFAULT 'bn',
  ai_category_code VARCHAR(48) NOT NULL,
  ai_confidence NUMERIC(4,3) NOT NULL CHECK (ai_confidence BETWEEN 0 AND 1),
  urgency_tier urgency_tier NOT NULL,
  geo_point GEOGRAPHY(Point, 4326) NOT NULL,
  admin_geo_code VARCHAR(16) NOT NULL,              -- BBS Admin Geo-Code
  h3_hex_index VARCHAR(20) NOT NULL,                -- H3 Resolution 8
  transfer_count SMALLINT NOT NULL DEFAULT 0 CHECK (transfer_count <= 2), -- Hard 2-Hop Transfer Cap
  is_arbitration_locked BOOLEAN NOT NULL DEFAULT FALSE,
  crisis_zone_id UUID REFERENCES crisis_zones(id),
  hold_reason_code hold_reason_code,
  hold_reference_id VARCHAR(64),                    -- e-GP Tender ID or D-Nothi Reference
  sla_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sla_deadline_at TIMESTAMPTZ NOT NULL,
  sla_paused_at TIMESTAMPTZ,
  citizen_verify_deadline_at TIMESTAMPTZ,           -- 72-hour Two-Key verification window
  escalation_level SMALLINT NOT NULL DEFAULT 0,
  status complaint_status NOT NULL DEFAULT 'SUBMITTED',
  evidence_media_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_complaints_geo ON complaints USING GIST(geo_point);
CREATE INDEX idx_complaints_h3 ON complaints(h3_hex_index);
CREATE INDEX idx_complaints_status_sla ON complaints(status, sla_deadline_at);
CREATE INDEX idx_complaints_parent ON complaints(parent_case_id);
CREATE INDEX idx_complaints_cluster ON complaints(master_cluster_id);

-- -----------------------------------------------------------------------------
-- 7. Seat-Based Ticket Assignments
-- -----------------------------------------------------------------------------

CREATE TABLE ticket_assignments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  complaint_id UUID NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  doptor_office_id VARCHAR(64) NOT NULL,
  doptor_seat_id VARCHAR(64) NOT NULL REFERENCES doptor_seats(doptor_seat_id),
  role_level doptor_role_level NOT NULL,
  assigned_reason VARCHAR(64) NOT NULL,             -- 'AI_AUTO_ROUTE' | 'VACANT_FALLBACK_CHARGE' | 'VACANT_ESCALATION' | 'TRANSFER_HOP' | 'ARBITRATION_BINDING' | 'SLA_ESCALATION'
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  released_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX idx_single_active_assignment
  ON ticket_assignments(complaint_id)
  WHERE is_active = TRUE;

-- -----------------------------------------------------------------------------
-- 8. Two-Key Resolution Reports & Officer Rebuttals
-- -----------------------------------------------------------------------------

CREATE TABLE resolution_reports (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  complaint_id UUID NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  submitted_by_seat_id VARCHAR(64) NOT NULL REFERENCES doptor_seats(doptor_seat_id),
  supervisor_signed_by_seat_id VARCHAR(64) REFERENCES doptor_seats(doptor_seat_id),
  after_photo_url TEXT NOT NULL,
  after_geo_point GEOGRAPHY(Point, 4326) NOT NULL,
  gps_distance_meters NUMERIC(8,2) NOT NULL CHECK (gps_distance_meters <= 100.00), -- Enforced <= 100m
  work_summary TEXT NOT NULL,
  citizen_verdict citizen_verdict_type,
  citizen_rejection_reason TEXT,
  citizen_rejection_photo_url TEXT,
  officer_rebuttal_url TEXT,
  officer_rebuttal_note TEXT,
  rebuttal_deadline_at TIMESTAMPTZ,                 -- 48-hour Right of Reply
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verified_at TIMESTAMPTZ
);

-- -----------------------------------------------------------------------------
-- 9. Immutable Append-Only Cryptographic Audit Log (SHA-256 Hash Chain)
-- -----------------------------------------------------------------------------

CREATE TABLE audit_logs (
  seq_id BIGSERIAL PRIMARY KEY,
  complaint_id UUID NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  actor_type VARCHAR(32) NOT NULL,                  -- 'CITIZEN' | 'DOPTOR_SEAT' | 'AI_TRIAGE' | 'SLA_WORKER' | 'ARBITRATOR'
  actor_identifier VARCHAR(128) NOT NULL,
  event_type VARCHAR(64) NOT NULL,
  from_status complaint_status,
  to_status complaint_status,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  prev_hash CHAR(64) NOT NULL,
  entry_hash CHAR(64) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only; UPDATE and DELETE are prohibited';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_logs_immutable
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

-- -----------------------------------------------------------------------------
-- 10. 3-Tier National Interoperability Bus (ESB Outbox)
-- -----------------------------------------------------------------------------

CREATE TABLE esb_webhook_outbox (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  complaint_id UUID NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  target_agency_code VARCHAR(48) NOT NULL,          -- 'GRS' | 'D_NOTHI' | '999_POLICE' | 'DESCO' | 'DPDC' | 'WASA' | 'BRTA' | 'DNCC' | 'DSCC'
  integration_tier SMALLINT NOT NULL CHECK (integration_tier IN (1, 2, 3)),
  event_type VARCHAR(64) NOT NULL,
  payload JSONB NOT NULL,
  delivery_status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
  retry_count SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  dispatched_at TIMESTAMPTZ
);

COMMIT;
