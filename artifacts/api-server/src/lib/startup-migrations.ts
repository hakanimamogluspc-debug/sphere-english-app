import { pool } from "@workspace/db";
import { logger } from "./logger.js";

/**
 * Açılışta koşan idempotent şema migration'ları (CREATE TABLE IF NOT EXISTS, ALTER ... IF NOT EXISTS).
 * index.ts (canlı) ve test globalSetup (vitest) aynı fonksiyonu kullanır.
 */
// ── Startup migrations — schema değişikliklerini güvenle uygular ─────────────
export async function runStartupMigrations() {
  const migrations = [
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS student_number VARCHAR(20)`,
    `ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS level VARCHAR(10)`,
    // GÜVENLİK: Hardcoded e-posta ile otomatik admin yükseltme kaldırıldı.
    // Eski davranış: belirli bir e-postayla kayıt olan kullanıcı otomatik admin oluyordu —
    // saldırgan o e-postayla kayıt olarak yetki yükseltebilirdi.
    // Admin'leri SEED_ADMIN_EMAIL ortam değişkeniyle ata (aşağıda promoteAdminFromEnv).
    // Modül yönetimi tablosu
    `CREATE TABLE IF NOT EXISTS feature_settings (
      id SERIAL PRIMARY KEY,
      key VARCHAR(50) NOT NULL UNIQUE,
      label VARCHAR(100) NOT NULL,
      is_enabled BOOLEAN NOT NULL DEFAULT true,
      visible_to TEXT[] NOT NULL DEFAULT ARRAY['student']::TEXT[],
      category VARCHAR(50) NOT NULL DEFAULT 'general',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    // account_type kolonu — bireysel/kurumsal ayrımı için
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS account_type VARCHAR(20)`,
    // Mevcut öğrencileri sınıflandır
    `UPDATE users SET account_type = 'bireysel' WHERE company_id IS NULL AND role = 'student' AND account_type IS NULL`,
    `UPDATE users SET account_type = 'kurumsal' WHERE company_id IS NOT NULL AND role = 'student' AND account_type IS NULL`,
    // Varsayılan modülleri ekle (zaten varsa atla)
    `INSERT INTO feature_settings (key, label, is_enabled, visible_to, category) VALUES
      ('student-materials',           'Materyallerim',          true, ARRAY['student']::TEXT[],             'student'),
      ('student-live-classes',        'Ders Takvimim',          true, ARRAY['student']::TEXT[],             'student'),
      ('student-quizzes',             'Alıştırmalar',           true, ARRAY['student']::TEXT[],             'student'),
      ('student-speaking-club',       'Speaking Club',          true, ARRAY['student']::TEXT[],             'student'),
      ('student-pronunciation-coach', 'Telaffuz Koçu',          true, ARRAY['student']::TEXT[],             'student'),
      ('student-writing-coach',       'Yazma Koçu',             true, ARRAY['student']::TEXT[],             'student'),
      ('student-forum',               'Forum',                  true, ARRAY['student']::TEXT[],             'student'),
      ('student-progress',            'İlerleme Durumum',       true, ARRAY['student']::TEXT[],             'student'),
      ('student-certificates',        'Sertifikalar',           true, ARRAY['student']::TEXT[],             'student'),
      ('student-leaderboard',         'Sıralama',               true, ARRAY['student']::TEXT[],             'student'),
      ('teacher-materials',           'Materyaller',            true, ARRAY['teacher','admin']::TEXT[],     'teacher'),
      ('teacher-live-classes',        'Canlı Oturumlar',        true, ARRAY['teacher','admin']::TEXT[],     'teacher'),
      ('teacher-quizzes',             'Quiz Yönetimi',          true, ARRAY['teacher','admin']::TEXT[],     'teacher'),
      ('teacher-speaking-club',       'Speaking Club',          true, ARRAY['teacher','admin']::TEXT[],     'teacher'),
      ('student-vocab-game',           'Kelime Oyunu',           true, ARRAY['student']::TEXT[],             'student'),
      ('student-speaking-scenes',      'Konuşma Sahneleri',      true, ARRAY['student']::TEXT[],             'ai-studio')
    ON CONFLICT (key) DO NOTHING`,
    // Ensure vocab-game and forum are always enabled (fix for production deployments)
    `UPDATE feature_settings SET is_enabled = true, visible_to = ARRAY['student']::TEXT[] WHERE key IN ('student-vocab-game', 'student-forum')`,
    // AI Studio modülleri — grammar coach ve simulation mode ekle
    `INSERT INTO feature_settings (key, label, is_enabled, visible_to, category) VALUES
      ('student-grammar-coach',    'Dilbilgisi Koçu', true, ARRAY['student']::TEXT[], 'ai-studio'),
      ('student-simulation-mode',  'İş Senaryoları',  true, ARRAY['student']::TEXT[], 'ai-studio')
    ON CONFLICT (key) DO NOTHING`,
    // Mevcut AI Studio modüllerini ai-studio kategorisine taşı
    `UPDATE feature_settings SET category = 'ai-studio' WHERE key IN ('student-pronunciation-coach', 'student-writing-coach', 'student-vocab-game')`,
    // student-courses modülünü ekle (yoksa)
    `INSERT INTO feature_settings (key, label, is_enabled, visible_to, category) VALUES
      ('student-courses', 'Kurslarım', true, ARRAY['student']::TEXT[], 'student')
    ON CONFLICT (key) DO NOTHING`,
    `CREATE TABLE IF NOT EXISTS vocab_words (
      id SERIAL PRIMARY KEY,
      word TEXT NOT NULL,
      turkish TEXT NOT NULL,
      image_prompt TEXT NOT NULL,
      level TEXT NOT NULL,
      category TEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )`,
    `CREATE TABLE IF NOT EXISTS vocab_game_sessions (
      id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
      username TEXT NOT NULL,
      level TEXT NOT NULL,
      total_words INTEGER NOT NULL DEFAULT 10,
      score INTEGER NOT NULL DEFAULT 0,
      hints_used INTEGER NOT NULL DEFAULT 0,
      words_correct INTEGER NOT NULL DEFAULT 0,
      words_seen INTEGER NOT NULL DEFAULT 0,
      is_finished BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )`,
    `CREATE TABLE IF NOT EXISTS vocab_session_words (
      id SERIAL PRIMARY KEY,
      session_id VARCHAR(36) NOT NULL,
      word_id INTEGER NOT NULL,
      word_index INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      hint_used BOOLEAN NOT NULL DEFAULT false,
      is_correct BOOLEAN,
      is_skipped BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )`,
    // Seviye testi tamamlandı mı? Yeni öğrenciler sisteme girmeden önce bu testi yapmalı.
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS placement_test_completed BOOLEAN NOT NULL DEFAULT false`,
    // Mevcut kullanıcılar için testi tamamlanmış say (sadece yeni kayıt olanlar zorunlu)
    `UPDATE users SET placement_test_completed = true WHERE placement_test_completed = false AND created_at < NOW() - INTERVAL '2 minutes'`,
    // ─── Onboarding wizard alanları (R0.5) ────────────────────────────────────
    // Yeni kayıt: onboarding wizard → placement test → dashboard
    // Not: 'sector' kolonu zaten var (schema/users.ts), tekrar eklenmez — onu kullanacağız.
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN NOT NULL DEFAULT false`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_language VARCHAR(5) DEFAULT 'tr'`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS learning_goal VARCHAR(60)`,
    // Mevcut tüm kullanıcılar için onboarding'i tamamlanmış say (grandfather)
    `UPDATE users SET onboarding_completed = true WHERE onboarding_completed = false AND created_at < NOW() - INTERVAL '2 minutes'`,
    `CREATE INDEX IF NOT EXISTS idx_users_onboarding ON users(onboarding_completed)`,
    // ─── Performans indexleri ─────────────────────────────────────────────────
    `CREATE INDEX IF NOT EXISTS idx_users_email ON users(email)`,
    `CREATE INDEX IF NOT EXISTS idx_users_company_id ON users(company_id)`,
    `CREATE INDEX IF NOT EXISTS idx_users_role ON users(role)`,
    `CREATE INDEX IF NOT EXISTS idx_users_placement ON users(placement_test_completed)`,
    `CREATE INDEX IF NOT EXISTS idx_vocab_words_level ON vocab_words(level)`,
    `CREATE INDEX IF NOT EXISTS idx_vocab_sessions_username ON vocab_game_sessions(username)`,
    `CREATE INDEX IF NOT EXISTS idx_vocab_session_words_session ON vocab_session_words(session_id)`,
    // Anlık çevrimiçi kullanıcı takibi — her worker aynı DB'ye yazar
    `CREATE TABLE IF NOT EXISTS user_presence (
      user_id INTEGER PRIMARY KEY,
      name VARCHAR(100) NOT NULL DEFAULT '',
      role VARCHAR(20) NOT NULL DEFAULT 'student',
      page VARCHAR(300) NOT NULL DEFAULT '/',
      last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    // E-posta takip sütunları — kampanya açılma/tıklama istatistikleri
    `ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS opened_count INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS clicked_count INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS delivered_count INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS bounced_count INTEGER NOT NULL DEFAULT 0`,
    // E-posta olayları tablosu — Resend webhook ile dolar
    `CREATE TABLE IF NOT EXISTS email_events (
      id SERIAL PRIMARY KEY,
      campaign_id INTEGER,
      resend_email_id TEXT,
      recipient_email TEXT,
      event_type TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_email_events_campaign ON email_events(campaign_id)`,
    `CREATE INDEX IF NOT EXISTS idx_email_events_resend_id ON email_events(resend_email_id)`,
    // Seviye geçme sınavları — CEFR başına Oxford Business Result tabanlı
    `CREATE TABLE IF NOT EXISTS level_exam_attempts (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      cefr_level TEXT NOT NULL,
      score INTEGER NOT NULL DEFAULT 0,
      total INTEGER NOT NULL,
      percent INTEGER NOT NULL DEFAULT 0,
      passed BOOLEAN NOT NULL DEFAULT false,
      answers JSONB NOT NULL DEFAULT '[]'::jsonb,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_level_exam_attempts_user ON level_exam_attempts(user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_level_exam_attempts_user_level ON level_exam_attempts(user_id, cefr_level)`,
    // Feature setting — sidebar'da gözüksün
    `INSERT INTO feature_settings (key, label, is_enabled, visible_to, category) VALUES
      ('student-level-exams', 'Seviye Geçme Sınavı', true, ARRAY['student','admin']::TEXT[], 'student')
    ON CONFLICT (key) DO UPDATE SET is_enabled = true, visible_to = EXCLUDED.visible_to, category = EXCLUDED.category`,
    // Abonelik tablosu — provider-agnostic (Iyzico ileride plug-in)
    `CREATE TABLE IF NOT EXISTS subscriptions (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      plan_key TEXT,
      status TEXT NOT NULL DEFAULT 'none',
      trial_started_at TIMESTAMPTZ,
      trial_ends_at TIMESTAMPTZ,
      current_period_start TIMESTAMPTZ,
      current_period_end TIMESTAMPTZ,
      cancel_at_period_end BOOLEAN NOT NULL DEFAULT false,
      canceled_at TIMESTAMPTZ,
      granted_by_admin_id INTEGER,
      provider TEXT,
      provider_subscription_id TEXT,
      provider_customer_id TEXT,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_user_id_unique ON subscriptions(user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_subscriptions_status ON subscriptions(status)`,
    // Veritabanı seviyesinde enum kısıtları (text + CHECK) — geçersiz state'leri ekleyemesin
    `DO $$ BEGIN
       IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='subscriptions_status_check') THEN
         ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_status_check
           CHECK (status IN ('none','trialing','active','past_due','canceled','expired'));
       END IF;
       IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='subscriptions_plan_key_check') THEN
         ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_plan_key_check
           CHECK (plan_key IS NULL OR plan_key IN ('pro_monthly','pro_yearly'));
       END IF;
     END $$`,
    // Genel "abonelik kilitlemesi açık mı?" anahtarı — Iyzico hazır olana kadar kapalı
    `INSERT INTO feature_settings (key, label, is_enabled, visible_to, category) VALUES
      ('subscription-enforcement', 'Abonelik Kilitleri (Pro paywall)', false, ARRAY['admin']::TEXT[], 'system')
      ON CONFLICT (key) DO NOTHING`,
    // ─── Iyzico için subscriptions tablosunu genişlet ────────────────────────
    // Yeni kolonlar: plan etiketi, tutar, faturalama tipi, süre, dönem bilgileri
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS plan_label VARCHAR(200)`,
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS amount DECIMAL(12,2)`,
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS currency VARCHAR(3) DEFAULT 'TRY'`,
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS billing_type VARCHAR(30)`,
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS duration_months INTEGER`,
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ`,
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ`,
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS provider_conversation_id TEXT`,
    `CREATE INDEX IF NOT EXISTS idx_subscriptions_expires_at ON subscriptions(status, expires_at)`,
    // Eski CHECK constraint'leri kaldır — yeni status ve plan_key değerleri için yer aç
    `DO $$ BEGIN
       IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname='subscriptions_status_check') THEN
         ALTER TABLE subscriptions DROP CONSTRAINT subscriptions_status_check;
       END IF;
       IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname='subscriptions_plan_key_check') THEN
         ALTER TABLE subscriptions DROP CONSTRAINT subscriptions_plan_key_check;
       END IF;
     END $$`,
    // Yeni geniş status set'i
    `DO $$ BEGIN
       IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='subscriptions_status_check_v2') THEN
         ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_status_check_v2
           CHECK (status IN ('none','pending','trialing','active','past_due','canceled','expired','failed'));
       END IF;
     END $$`,
    // ─── Iyzico ödeme olay geçmişi (audit trail) ─────────────────────────────
    `CREATE TABLE IF NOT EXISTS payments (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      subscription_id INTEGER,
      event_type VARCHAR(50) NOT NULL,
      status VARCHAR(30) NOT NULL,
      amount DECIMAL(12,2),
      currency VARCHAR(3) DEFAULT 'TRY',
      provider VARCHAR(30) DEFAULT 'iyzico',
      provider_payment_id VARCHAR(200),
      provider_conversation_id VARCHAR(200),
      iyzico_token VARCHAR(400),
      error_code VARCHAR(100),
      error_message TEXT,
      raw_payload JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS payments_user_idx ON payments(user_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS payments_subscription_idx ON payments(subscription_id)`,
    `CREATE INDEX IF NOT EXISTS payments_conversation_idx ON payments(provider_conversation_id)`,
    `CREATE INDEX IF NOT EXISTS payments_event_type_idx ON payments(event_type, created_at)`,
    // ─── Eğitmen başvuruları (pazarlama sitesi /egitmen-ol formu) ───────────
    `CREATE TABLE IF NOT EXISTS teacher_applications (
      id SERIAL PRIMARY KEY,
      full_name VARCHAR(200) NOT NULL,
      email VARCHAR(200) NOT NULL,
      phone VARCHAR(30) NOT NULL,
      birth_date VARCHAR(12) NOT NULL,
      nationality VARCHAR(100) NOT NULL,
      location VARCHAR(200) NOT NULL,
      experience VARCHAR(50) NOT NULL,
      education VARCHAR(50) NOT NULL,
      english_level VARCHAR(30) NOT NULL,
      certifications TEXT,
      references_text TEXT,
      cv_filename VARCHAR(300),
      cv_mime_type VARCHAR(100),
      cv_size_bytes INTEGER,
      cv_content BYTEA,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      admin_notes TEXT,
      reviewed_by INTEGER,
      reviewed_at TIMESTAMPTZ,
      kvkk_accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      submitter_ip VARCHAR(64),
      user_agent TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    // Eğer eski deploy "references" kolonu ile yarattıysa rename et — yoksa NO-OP
    `ALTER TABLE teacher_applications RENAME COLUMN "references" TO references_text`,
    // references_text yoksa ekle (eski tabloya migrate edenler için ek güvenlik)
    `ALTER TABLE teacher_applications ADD COLUMN IF NOT EXISTS references_text TEXT`,
    `CREATE INDEX IF NOT EXISTS teacher_apps_status_idx ON teacher_applications(status, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS teacher_apps_email_idx ON teacher_applications(email)`,
    // Defansif: drizzle-kit push schema'da kolon yoksa BYTEA'yı silebilir.
    // ALTER IF NOT EXISTS ile her startup'ta kolon varlığını garantile.
    `ALTER TABLE teacher_applications ADD COLUMN IF NOT EXISTS cv_content BYTEA`,
    `ALTER TABLE teacher_applications ADD COLUMN IF NOT EXISTS cv_filename VARCHAR(300)`,
    `ALTER TABLE teacher_applications ADD COLUMN IF NOT EXISTS cv_mime_type VARCHAR(100)`,
    `ALTER TABLE teacher_applications ADD COLUMN IF NOT EXISTS cv_size_bytes INTEGER`,
    // Sidebar entry + admin role
    `INSERT INTO feature_settings (key, label, is_enabled, visible_to, category) VALUES
      ('admin-teacher-applications', 'Eğitmen Başvuruları', true, ARRAY['admin']::TEXT[], 'admin')
      ON CONFLICT (key) DO NOTHING`,
    // ─── E-kitap kataloğu + satın alma ─────────────────────────────────────
    `CREATE TABLE IF NOT EXISTS ebooks (
      id SERIAL PRIMARY KEY,
      slug VARCHAR(200) NOT NULL,
      title VARCHAR(300) NOT NULL,
      subtitle VARCHAR(300),
      description TEXT NOT NULL,
      long_description TEXT,
      table_of_contents TEXT,
      author VARCHAR(200) NOT NULL,
      publisher VARCHAR(200) NOT NULL DEFAULT 'Sphere English',
      isbn VARCHAR(30),
      language VARCHAR(5) NOT NULL DEFAULT 'tr',
      content_language VARCHAR(50),
      series_slug VARCHAR(100),
      series_order INTEGER,
      series_title VARCHAR(300),
      cover_image_url VARCHAR(500),
      preview_pdf_url VARCHAR(500),
      full_pdf_path VARCHAR(500),
      page_count INTEGER,
      reading_time_min INTEGER,
      category VARCHAR(100),
      tags JSONB DEFAULT '[]'::JSONB,
      price_try DECIMAL(10,2) NOT NULL,
      list_price_try DECIMAL(10,2),
      currency VARCHAR(3) NOT NULL DEFAULT 'TRY',
      is_active BOOLEAN NOT NULL DEFAULT true,
      is_featured BOOLEAN NOT NULL DEFAULT false,
      published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      seo_title VARCHAR(200),
      seo_description VARCHAR(300),
      seo_keywords TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS ebooks_slug_unique ON ebooks(slug)`,
    `CREATE INDEX IF NOT EXISTS ebooks_active_idx ON ebooks(is_active, published_at DESC)`,
    `CREATE INDEX IF NOT EXISTS ebooks_series_idx ON ebooks(series_slug, series_order)`,
    `CREATE INDEX IF NOT EXISTS ebooks_featured_idx ON ebooks(is_featured)`,
    // Eski deploy'ta VARCHAR(20) ile yaratılan ebooks tablosunda content_language çok kısa idi.
    // ALTER ile güvenli genişletme (var olan veriyi koruyarak).
    `ALTER TABLE ebooks ALTER COLUMN content_language TYPE VARCHAR(50)`,
    // Ürün galerisi (mockup, tablet, sayfa içi) — JSONB array
    `ALTER TABLE ebooks ADD COLUMN IF NOT EXISTS gallery_urls JSONB DEFAULT '[]'::JSONB`,
    // İndirim geçerlilik tarihi + görünen download sayacı (trust signal)
    `ALTER TABLE ebooks ADD COLUMN IF NOT EXISTS discount_ends_at TIMESTAMPTZ`,
    `ALTER TABLE ebooks ADD COLUMN IF NOT EXISTS downloads_display_count INTEGER DEFAULT 0`,
    `ALTER TABLE ebook_bundles ADD COLUMN IF NOT EXISTS discount_ends_at TIMESTAMPTZ`,

    // ─── Kurumsal Grup Programı siparişleri ────────────────────────
    `CREATE TABLE IF NOT EXISTS course_orders (
      id SERIAL PRIMARY KEY,
      order_token VARCHAR(60) NOT NULL UNIQUE,           -- callback + kayıt formu için
      programme_slug VARCHAR(60) NOT NULL,               -- 'foundation' | 'diplomacy'
      programme_title VARCHAR(200) NOT NULL,

      -- Iyzico öncesi minimum
      buyer_name VARCHAR(200) NOT NULL,
      buyer_email VARCHAR(200) NOT NULL,
      buyer_phone VARCHAR(30) NOT NULL,

      -- Iyzico
      iyzico_conversation_id VARCHAR(100),
      iyzico_token VARCHAR(200),
      amount_kurus INTEGER NOT NULL,
      currency VARCHAR(4) NOT NULL DEFAULT 'TRY',

      status VARCHAR(20) NOT NULL DEFAULT 'pending',     -- pending / paid / failed / registered
      paid_at TIMESTAMPTZ,

      -- Kayıt formu (ödeme sonrası doldurulan)
      tc_kimlik VARCHAR(11),
      age INTEGER,
      sector VARCHAR(60),
      gender VARCHAR(20),                                -- kadin / erkek / belirtmek_istemiyorum
      registration_completed_at TIMESTAMPTZ,
      admin_notes TEXT,

      -- Grup atama (admin sonradan set eder)
      assigned_group_id INTEGER,
      contacted_at TIMESTAMPTZ,

      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS course_orders_status_idx ON course_orders (status, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS course_orders_email_idx ON course_orders (LOWER(buyer_email))`,
    `CREATE INDEX IF NOT EXISTS course_orders_prog_idx ON course_orders (programme_slug, status)`,
    // E-kitap dosya/görsel asset tablosu (admin upload → bytea → stream)
    `CREATE TABLE IF NOT EXISTS ebook_assets (
      id SERIAL PRIMARY KEY,
      ebook_id INTEGER NOT NULL REFERENCES ebooks(id) ON DELETE CASCADE,
      asset_type VARCHAR(20) NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      filename VARCHAR(300) NOT NULL,
      mime_type VARCHAR(100) NOT NULL,
      size_bytes INTEGER NOT NULL,
      data_base64 TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS ebook_assets_ebook_idx ON ebook_assets(ebook_id, asset_type, position)`,
    // Nesne deposu (Hetzner Object Storage): dosya bucket'taysa storage_key dolu, data_base64 NULL
    `ALTER TABLE ebook_assets ADD COLUMN IF NOT EXISTS storage_key VARCHAR(400)`,
    `ALTER TABLE ebook_assets ALTER COLUMN data_base64 DROP NOT NULL`,
    // Admin sidebar entry
    `INSERT INTO feature_settings (key, label, is_enabled, visible_to, category) VALUES
      ('admin-ebooks', 'E-Kitap Yönetimi', true, ARRAY['admin']::TEXT[], 'admin')
      ON CONFLICT (key) DO NOTHING`,
    `INSERT INTO feature_settings (key, label, is_enabled, visible_to, category) VALUES
      ('admin-ebook-purchases', 'E-Kitap Satışları', true, ARRAY['admin']::TEXT[], 'admin')
      ON CONFLICT (key) DO NOTHING`,
    `CREATE TABLE IF NOT EXISTS ebook_purchases (
      id SERIAL PRIMARY KEY,
      ebook_id INTEGER NOT NULL REFERENCES ebooks(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      buyer_email VARCHAR(200) NOT NULL,
      buyer_name VARCHAR(200),
      amount_paid DECIMAL(10,2) NOT NULL,
      currency VARCHAR(3) NOT NULL DEFAULT 'TRY',
      iyzico_payment_id VARCHAR(200),
      iyzico_conversation_id VARCHAR(200),
      download_token VARCHAR(100) NOT NULL,
      download_count INTEGER NOT NULL DEFAULT 0,
      download_expires_at TIMESTAMPTZ NOT NULL,
      paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS ebook_purchases_token_unique ON ebook_purchases(download_token)`,
    `CREATE INDEX IF NOT EXISTS ebook_purchases_email_idx ON ebook_purchases(buyer_email, paid_at)`,
    `CREATE INDEX IF NOT EXISTS ebook_purchases_ebook_idx ON ebook_purchases(ebook_id, paid_at)`,
    // ── Fatura alanları (Q2 2026 — Faz 1) — defansif ALTER ADD COLUMN IF NOT EXISTS
    // Mevcut satırlarda NULL kalır, yeni satın almalarda dolu gelecek
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS buyer_phone VARCHAR(30)`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS invoice_type VARCHAR(20) DEFAULT 'individual'`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS tax_id VARCHAR(20)`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS tax_office VARCHAR(150)`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS company_name VARCHAR(300)`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS billing_address TEXT`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS billing_city VARCHAR(100)`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS billing_district VARCHAR(100)`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS billing_postal_code VARCHAR(10)`,
    // Ödeme durumu — pending/success/failed/expired
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS payment_status VARCHAR(20) NOT NULL DEFAULT 'success'`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS payment_error TEXT`,
    // Fatura takibi
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS invoice_status VARCHAR(20) NOT NULL DEFAULT 'pending'`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS invoice_number VARCHAR(100)`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS invoice_issued_at TIMESTAMPTZ`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS invoice_notes TEXT`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`,
    // Mail gönderim takibi
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS mail_sent_at TIMESTAMPTZ`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS mail_status VARCHAR(20) DEFAULT 'pending'`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS mail_error TEXT`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS mail_attempts INTEGER NOT NULL DEFAULT 0`,
    // Audit log alanı — manuel aktivasyon, manuel düzeltme gibi admin müdahaleleri
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS notes TEXT`,
    // ── Meta Pixel/CAPI kimlik verisi — checkout initialize aşamasında yakalanır ──
    // Iyzico callback'i kullanıcının cookie/IP/UA'sını taşımaz. O yüzden
    // pending kayıt oluşturulurken _fbp, _fbc, IP, UA yakalanıp buraya yazılır.
    // Callback'te CAPI Purchase gönderirken bu satırdan okunur (attribution korunur).
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS meta_fbp VARCHAR(255)`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS meta_fbc VARCHAR(255)`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS meta_client_ip VARCHAR(60)`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS meta_client_user_agent TEXT`,
    // download_token + download_expires_at + paid_at NOT NULL idi — pending kayıtlar için NULL'a izin verelim
    `ALTER TABLE ebook_purchases ALTER COLUMN download_token DROP NOT NULL`,
    `ALTER TABLE ebook_purchases ALTER COLUMN download_expires_at DROP NOT NULL`,
    `ALTER TABLE ebook_purchases ALTER COLUMN paid_at DROP NOT NULL`,
    // Yeni index'ler
    `CREATE INDEX IF NOT EXISTS ebook_purchases_status_idx ON ebook_purchases(payment_status, created_at)`,
    `CREATE INDEX IF NOT EXISTS ebook_purchases_invoice_status_idx ON ebook_purchases(invoice_status, paid_at)`,
    `CREATE INDEX IF NOT EXISTS ebook_purchases_conv_idx ON ebook_purchases(iyzico_conversation_id)`,

    // ─── E-Kitap Paketleri (Bundle) ─────────────────────────────────────────
    // Birden fazla e-kitabı tek fiyata satmak için paket sistemi.
    // Admin panelden oluşturulur, www tarafında paketler sayfasında satılır.
    `CREATE TABLE IF NOT EXISTS ebook_bundles (
      id SERIAL PRIMARY KEY,
      slug VARCHAR(200) NOT NULL,
      title VARCHAR(300) NOT NULL,
      subtitle TEXT,
      description TEXT,
      cover_image_url TEXT,
      price_try DECIMAL(10, 2) NOT NULL,
      list_price_try DECIMAL(10, 2),
      currency VARCHAR(3) NOT NULL DEFAULT 'TRY',
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      is_featured BOOLEAN NOT NULL DEFAULT FALSE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      tags JSONB DEFAULT '[]'::JSONB,
      seo_title VARCHAR(300),
      seo_description TEXT,
      seo_keywords TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS ebook_bundles_slug_unique ON ebook_bundles(slug)`,
    `CREATE INDEX IF NOT EXISTS ebook_bundles_active_idx ON ebook_bundles(is_active, sort_order)`,
    `CREATE INDEX IF NOT EXISTS ebook_bundles_featured_idx ON ebook_bundles(is_featured, sort_order) WHERE is_featured = TRUE`,

    // Bundle içindeki kitap listesi (many-to-many junction)
    `CREATE TABLE IF NOT EXISTS ebook_bundle_items (
      id SERIAL PRIMARY KEY,
      bundle_id INTEGER NOT NULL REFERENCES ebook_bundles(id) ON DELETE CASCADE,
      ebook_id INTEGER NOT NULL REFERENCES ebooks(id) ON DELETE CASCADE,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(bundle_id, ebook_id)
    )`,
    `CREATE INDEX IF NOT EXISTS ebook_bundle_items_bundle_idx ON ebook_bundle_items(bundle_id, position)`,
    `CREATE INDEX IF NOT EXISTS ebook_bundle_items_ebook_idx ON ebook_bundle_items(ebook_id)`,

    // Bundle kapak görseli — DB'de bytea (Easypanel ephemeral filesystem çözümü)
    `ALTER TABLE ebook_bundles ADD COLUMN IF NOT EXISTS cover_data BYTEA`,
    `ALTER TABLE ebook_bundles ADD COLUMN IF NOT EXISTS cover_mime VARCHAR(100)`,
    `ALTER TABLE ebook_bundles ADD COLUMN IF NOT EXISTS cover_size INTEGER`,

    // Mail asset yönetimi — admin mail şablonlarında kullanılan görseller
    // Absolute URL: https://app.sphereenglish.com/api/mail-assets/:id (public, no auth)
    `CREATE TABLE IF NOT EXISTS mail_assets (
      id SERIAL PRIMARY KEY,
      filename VARCHAR(255) NOT NULL,
      description VARCHAR(500),
      mime VARCHAR(100) NOT NULL,
      size INTEGER NOT NULL,
      data BYTEA NOT NULL,
      uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS mail_assets_created_idx ON mail_assets(created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS mail_assets_uploaded_by_idx ON mail_assets(uploaded_by)`,
    // Medya Kütüphanesi: dosyalar nesne deposunda (storage_key), eski kayıtlar veritabanında (data)
    `ALTER TABLE mail_assets ADD COLUMN IF NOT EXISTS storage_key VARCHAR(300)`,
    `ALTER TABLE mail_assets ADD COLUMN IF NOT EXISTS width INTEGER`,
    `ALTER TABLE mail_assets ADD COLUMN IF NOT EXISTS height INTEGER`,
    `ALTER TABLE mail_assets ALTER COLUMN data DROP NOT NULL`,

    // ebook_purchases'a bundle bağlantısı — bundle satışlarında her item için kayıt açılır,
    // aynı order_id ile gruplanır, bundle_id ile hangi paketten geldiği izlenir.
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS bundle_id INTEGER REFERENCES ebook_bundles(id) ON DELETE SET NULL`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS order_id VARCHAR(100)`,
    `CREATE INDEX IF NOT EXISTS ebook_purchases_bundle_idx ON ebook_purchases(bundle_id) WHERE bundle_id IS NOT NULL`,
    `CREATE INDEX IF NOT EXISTS ebook_purchases_order_idx ON ebook_purchases(order_id) WHERE order_id IS NOT NULL`,

    // Terkedilmiş sepet hatırlatma maili — timestamp NULL ise henüz mail atılmadı
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS abandoned_mail_sent_at TIMESTAMPTZ`,
    `CREATE INDEX IF NOT EXISTS ebook_purchases_abandoned_idx ON ebook_purchases(payment_status, created_at) WHERE payment_status = 'pending' AND abandoned_mail_sent_at IS NULL`,

    // ─── E-Fatura / E-Arşiv sistemi ───────────────────────────────────
    // Entegratör-agnostik: provider alanı 'luca' bugün, yarın başka olabilir
    `CREATE TABLE IF NOT EXISTS invoices (
      id SERIAL PRIMARY KEY,
      -- Belge bilgileri
      provider VARCHAR(30) NOT NULL DEFAULT 'luca',
      env VARCHAR(10) NOT NULL DEFAULT 'test' CHECK (env IN ('test','prod')),
      invoice_type VARCHAR(20) NOT NULL CHECK (invoice_type IN ('einvoice','earchive')),
      scenario VARCHAR(30) DEFAULT 'TEMELFATURA',
      ettn VARCHAR(50),
      external_invoice_code VARCHAR(50) UNIQUE,
      invoice_series VARCHAR(10),
      invoice_number VARCHAR(20),
      invoice_date DATE NOT NULL,
      -- Kaynak: hangi sipariş için kesildi
      source_type VARCHAR(30) NOT NULL CHECK (source_type IN ('ebook','ebook_cart','subscription','manual')),
      source_id BIGINT,
      order_id VARCHAR(100),
      -- Alıcı (buyer) — snapshot at issue time
      buyer_email VARCHAR(200) NOT NULL,
      buyer_name VARCHAR(300) NOT NULL,
      buyer_type VARCHAR(20) NOT NULL DEFAULT 'individual' CHECK (buyer_type IN ('individual','corporate','foreign')),
      buyer_tax_id VARCHAR(20),
      buyer_tax_office VARCHAR(200),
      buyer_company_name VARCHAR(400),
      buyer_receiver_inbox_tag VARCHAR(200),
      buyer_address TEXT,
      buyer_city VARCHAR(100),
      buyer_district VARCHAR(100),
      buyer_postal_code VARCHAR(10),
      buyer_country VARCHAR(60) DEFAULT 'Türkiye',
      -- Tutar (kuruş cinsinden — hassasiyet)
      currency VARCHAR(3) NOT NULL DEFAULT 'TRY',
      subtotal_kurus INTEGER NOT NULL,
      discount_kurus INTEGER NOT NULL DEFAULT 0,
      vat_kurus INTEGER NOT NULL,
      total_kurus INTEGER NOT NULL,
      -- Kalemler
      line_items JSONB NOT NULL,
      -- Durum
      status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','canceled')),
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      provider_request_id VARCHAR(100),
      provider_response JSONB,
      viewer_url TEXT,
      viewer_url_expires_at TIMESTAMPTZ,
      -- Zaman damgaları
      sent_at TIMESTAMPTZ,
      canceled_at TIMESTAMPTZ,
      cancellation_reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS invoices_source_idx ON invoices(source_type, source_id)`,
    `CREATE INDEX IF NOT EXISTS invoices_status_idx ON invoices(status, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS invoices_order_idx ON invoices(order_id) WHERE order_id IS NOT NULL`,
    `CREATE INDEX IF NOT EXISTS invoices_ettn_idx ON invoices(ettn) WHERE ettn IS NOT NULL`,
    `CREATE UNIQUE INDEX IF NOT EXISTS invoices_source_unique_idx ON invoices(source_type, source_id) WHERE source_id IS NOT NULL AND status IN ('sent','pending')`,
    // Env-aware unique — test ve prod aynı kaynak için ayrı fatura tutabilsin
    // (Eski index sadece source_type+source_id — test'te kesilmiş fatura prod'da yeniden kesilmesin sanıyordu)
    `DROP INDEX IF EXISTS invoices_source_unique_idx`,
    `CREATE UNIQUE INDEX IF NOT EXISTS invoices_source_env_unique_idx
       ON invoices(source_type, source_id, env)
       WHERE source_id IS NOT NULL AND status IN ('sent','pending')`,

    // Backfill: mevcut sent invoices'tan ebook_purchases invoice_status sync
    // Sepet (ebook_cart): order_id ile match
    `UPDATE ebook_purchases p
       SET invoice_status = 'issued',
           invoice_number = i.external_invoice_code,
           invoice_issued_at = i.sent_at,
           updated_at = NOW()
       FROM invoices i
       WHERE i.source_type = 'ebook_cart'
         AND i.status = 'sent'
         AND i.env = 'prod'
         AND i.order_id IS NOT NULL
         AND p.order_id = i.order_id
         AND (p.invoice_status IS NULL OR p.invoice_status = 'pending')`,
    // Tek e-kitap (ebook): source_id = purchase.id ile match
    `UPDATE ebook_purchases p
       SET invoice_status = 'issued',
           invoice_number = i.external_invoice_code,
           invoice_issued_at = i.sent_at,
           updated_at = NOW()
       FROM invoices i
       WHERE i.source_type = 'ebook'
         AND i.status = 'sent'
         AND i.env = 'prod'
         AND p.id = i.source_id
         AND (p.invoice_status IS NULL OR p.invoice_status = 'pending')`,

    // ─── Demo Randevu Sistemi ────────────────────────────────────────
    // Haftalık recurring mesai saatleri (day_of_week: 0=Pzr, 1=Pzt, ..., 6=Cts)
    `CREATE TABLE IF NOT EXISTS demo_availability (
      id SERIAL PRIMARY KEY,
      day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
      start_time TIME NOT NULL,
      end_time TIME NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(day_of_week)
    )`,
    // Default: Pzt-Cts 09:00-18:00, Pazar kapalı
    `INSERT INTO demo_availability (day_of_week, start_time, end_time, is_active) VALUES
       (0, '09:00', '18:00', FALSE),
       (1, '09:00', '18:00', TRUE),
       (2, '09:00', '18:00', TRUE),
       (3, '09:00', '18:00', TRUE),
       (4, '09:00', '18:00', TRUE),
       (5, '09:00', '18:00', TRUE),
       (6, '09:00', '18:00', TRUE)
     ON CONFLICT (day_of_week) DO NOTHING`,

    // Spesifik tarih engellemeleri (izin, tatil, meeting)
    `CREATE TABLE IF NOT EXISTS demo_blocks (
      id SERIAL PRIMARY KEY,
      block_date DATE NOT NULL,
      start_time TIME,
      end_time TIME,
      reason VARCHAR(200),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS demo_blocks_date_idx ON demo_blocks(block_date)`,

    // Rezervasyonlar
    `CREATE TABLE IF NOT EXISTS demo_bookings (
      id SERIAL PRIMARY KEY,
      booking_date DATE NOT NULL,
      start_time TIME NOT NULL,
      end_time TIME NOT NULL,
      duration_min INTEGER NOT NULL DEFAULT 30,
      customer_name VARCHAR(200) NOT NULL,
      customer_email VARCHAR(200) NOT NULL,
      customer_phone VARCHAR(50),
      customer_company VARCHAR(300),
      message TEXT,
      status VARCHAR(20) NOT NULL DEFAULT 'confirmed',
      admin_notes TEXT,
      meeting_link VARCHAR(500),
      reminded_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS demo_bookings_slot_unique
       ON demo_bookings(booking_date, start_time)
       WHERE status = 'confirmed'`,
    `CREATE INDEX IF NOT EXISTS demo_bookings_date_idx ON demo_bookings(booking_date DESC)`,
    `CREATE INDEX IF NOT EXISTS demo_bookings_email_idx ON demo_bookings(customer_email)`,
    // Takvim öncesi kısa ihtiyaç formu yanıtları (unvan, sektör, durum puanları, seviye, hedef) + KVKK onay zamanı
    `ALTER TABLE demo_bookings ADD COLUMN IF NOT EXISTS profile JSONB`,
    `ALTER TABLE demo_bookings ADD COLUMN IF NOT EXISTS kvkk_consent_at TIMESTAMPTZ`,

    // Mevcut source_id INTEGER kolonunu BIGINT'e migrate et (Date.now() timestamp'leri INTEGER max'ı aşıyor)
    `DO $$ BEGIN
       IF EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_name='invoices' AND column_name='source_id' AND data_type='integer'
       ) THEN
         ALTER TABLE invoices ALTER COLUMN source_id TYPE BIGINT;
       END IF;
     END $$`,

    // ─── Speaking Role-Play Sahneleri ───────────────────────────────────
    // Sektör bazlı role-play sahnesi kütüphanesi
    `CREATE TABLE IF NOT EXISTS speaking_scenes (
      id SERIAL PRIMARY KEY,
      slug VARCHAR(200) NOT NULL UNIQUE,
      category VARCHAR(50) NOT NULL,
      title_en VARCHAR(300) NOT NULL,
      title_tr VARCHAR(300) NOT NULL,
      description_tr TEXT NOT NULL,
      user_role_tr VARCHAR(200),
      counterpart_role_tr VARCHAR(200),
      difficulty VARCHAR(4) NOT NULL DEFAULT 'B1' CHECK (difficulty IN ('A2','B1','B2','C1')),
      min_plan VARCHAR(20) NOT NULL DEFAULT 'free' CHECK (min_plan IN ('free','pro')),
      avg_duration_min INTEGER NOT NULL DEFAULT 5,
      voice VARCHAR(20) NOT NULL DEFAULT 'nova',
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS speaking_scenes_category_idx ON speaking_scenes(category, is_active, sort_order)`,

    // A1-C2 tam CEFR aralığı için CHECK constraint genişletme (R0.9)
    // Eski: A2-C1. Yeni başlayan (A1) ve yetkin (C2) seviyeleri için içerik üretmek istiyoruz.
    // DO block ile idempotent: constraint zaten yeni aralıksa hata vermez.
    `DO $$
     BEGIN
       IF EXISTS (
         SELECT 1 FROM information_schema.check_constraints
         WHERE constraint_name LIKE '%speaking_scenes_difficulty_check%'
       ) THEN
         ALTER TABLE speaking_scenes DROP CONSTRAINT IF EXISTS speaking_scenes_difficulty_check;
       END IF;
       ALTER TABLE speaking_scenes
         ADD CONSTRAINT speaking_scenes_difficulty_check
         CHECK (difficulty IN ('A1','A2','B1','B2','C1','C2'));
     END $$`,

    // Sahne turları — user ve ai konuşmaları sırayla
    `CREATE TABLE IF NOT EXISTS speaking_scene_turns (
      id SERIAL PRIMARY KEY,
      scene_id INTEGER NOT NULL REFERENCES speaking_scenes(id) ON DELETE CASCADE,
      turn_order INTEGER NOT NULL,
      speaker VARCHAR(10) NOT NULL CHECK (speaker IN ('user','ai')),
      text_en TEXT NOT NULL,
      text_tr TEXT,
      notes_tr TEXT,
      phonetic_hint TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(scene_id, turn_order)
    )`,
    `CREATE INDEX IF NOT EXISTS speaking_scene_turns_scene_idx ON speaking_scene_turns(scene_id, turn_order)`,

    // Kullanıcı sahne denemesi (session)
    `CREATE TABLE IF NOT EXISTS speaking_scene_attempts (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      scene_id INTEGER NOT NULL REFERENCES speaking_scenes(id) ON DELETE CASCADE,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMPTZ,
      status VARCHAR(20) NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','completed','abandoned')),
      total_score INTEGER,
      turn_count INTEGER NOT NULL DEFAULT 0,
      duration_seconds INTEGER,
      ai_summary_tr TEXT,
      weak_areas JSONB
    )`,
    `CREATE INDEX IF NOT EXISTS speaking_scene_attempts_user_idx ON speaking_scene_attempts(user_id, started_at DESC)`,
    `CREATE INDEX IF NOT EXISTS speaking_scene_attempts_quota_idx ON speaking_scene_attempts(user_id, started_at) WHERE status IN ('completed','in_progress')`,

    // Her turdaki kullanıcı denemesi (skor detayı)
    `CREATE TABLE IF NOT EXISTS speaking_scene_turn_attempts (
      id SERIAL PRIMARY KEY,
      attempt_id INTEGER NOT NULL REFERENCES speaking_scene_attempts(id) ON DELETE CASCADE,
      turn_id INTEGER REFERENCES speaking_scene_turns(id) ON DELETE SET NULL,
      turn_order INTEGER NOT NULL,
      target_text TEXT NOT NULL,
      transcript TEXT NOT NULL DEFAULT '',
      accuracy_score INTEGER,
      fluency_score INTEGER,
      pronunciation_score INTEGER,
      completeness_score INTEGER,
      overall_score INTEGER,
      word_analysis JSONB,
      duration_ms INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS speaking_scene_turn_attempts_attempt_idx ON speaking_scene_turn_attempts(attempt_id, turn_order)`,

    // ─── Website Analytics (ziyaretçi takibi) ──────────────────────────────
    `CREATE TABLE IF NOT EXISTS web_visitor_sessions (
      id BIGSERIAL PRIMARY KEY,
      visitor_id VARCHAR(64) NOT NULL,
      ip_hash VARCHAR(64),
      user_agent TEXT,
      device_type VARCHAR(20),
      browser VARCHAR(60),
      os VARCHAR(60),
      country VARCHAR(80),
      city VARCHAR(120),
      referrer TEXT,
      referrer_domain VARCHAR(255),
      utm_source VARCHAR(120),
      utm_medium VARCHAR(120),
      utm_campaign VARCHAR(255),
      utm_term VARCHAR(255),
      utm_content VARCHAR(255),
      landing_path VARCHAR(500),
      is_bot BOOLEAN NOT NULL DEFAULT FALSE,
      page_view_count INTEGER NOT NULL DEFAULT 0,
      first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS web_sessions_visitor_idx ON web_visitor_sessions(visitor_id, last_seen_at DESC)`,
    `CREATE INDEX IF NOT EXISTS web_sessions_lastseen_idx ON web_visitor_sessions(last_seen_at DESC)`,
    `CREATE INDEX IF NOT EXISTS web_sessions_bot_idx ON web_visitor_sessions(is_bot, last_seen_at DESC)`,
    `CREATE TABLE IF NOT EXISTS web_page_views (
      id BIGSERIAL PRIMARY KEY,
      session_id BIGINT REFERENCES web_visitor_sessions(id) ON DELETE CASCADE,
      visitor_id VARCHAR(64) NOT NULL,
      path VARCHAR(500) NOT NULL,
      full_url TEXT,
      page_title VARCHAR(500),
      referrer TEXT,
      viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS web_pageviews_viewed_idx ON web_page_views(viewed_at DESC)`,
    `CREATE INDEX IF NOT EXISTS web_pageviews_session_idx ON web_page_views(session_id, viewed_at)`,
    `CREATE INDEX IF NOT EXISTS web_pageviews_path_idx ON web_page_views(path, viewed_at DESC)`,
    `CREATE INDEX IF NOT EXISTS web_pageviews_visitor_idx ON web_page_views(visitor_id, viewed_at DESC)`,
    // ─── Magic link / şifre belirleme token'ları ─────────────────────────────
    // Pazarlama sitesinden abone olunduğunda kullanıcı hesabı oluşur,
    // bu token ile e-postadan şifre belirleyebilir
    `CREATE TABLE IF NOT EXISTS account_setup_tokens (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token VARCHAR(120) NOT NULL UNIQUE,
      purpose VARCHAR(20) NOT NULL DEFAULT 'welcome',
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS account_setup_tokens_user_idx ON account_setup_tokens(user_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS account_setup_tokens_expires_idx ON account_setup_tokens(expires_at)`,
    // ── Abonelik öncesi fatura draft'ları (pazarlama formu → callback eşlemesi) ──
    `CREATE TABLE IF NOT EXISTS pending_subscription_drafts (
      id SERIAL PRIMARY KEY,
      conversation_id VARCHAR(200) NOT NULL UNIQUE,
      plan_code VARCHAR(100) NOT NULL,
      buyer_email VARCHAR(200) NOT NULL,
      buyer_name VARCHAR(200),
      buyer_phone VARCHAR(30),
      invoice_type VARCHAR(20) NOT NULL DEFAULT 'individual',
      tax_id VARCHAR(20),
      tax_office VARCHAR(150),
      company_name VARCHAR(300),
      billing_address TEXT,
      billing_city VARCHAR(100),
      billing_district VARCHAR(100),
      billing_postal_code VARCHAR(10),
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS pending_sub_drafts_email_idx ON pending_subscription_drafts(buyer_email, created_at DESC)`,
    // subscriptions tablosuna fatura alanları (kalıcı kayıt)
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS invoice_type VARCHAR(20)`,
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS tax_id VARCHAR(20)`,
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS tax_office VARCHAR(150)`,
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS company_name VARCHAR(300)`,
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS billing_address TEXT`,
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS billing_city VARCHAR(100)`,
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS billing_district VARCHAR(100)`,
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS billing_postal_code VARCHAR(10)`,
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS invoice_status VARCHAR(20) NOT NULL DEFAULT 'pending'`,
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS invoice_number VARCHAR(100)`,
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS invoice_issued_at TIMESTAMPTZ`,
    // ─── Instagram bot (DM + Yorum AI cevap) ──────────────────────────────
    `CREATE TABLE IF NOT EXISTS instagram_threads (
      id SERIAL PRIMARY KEY,
      ig_user_id VARCHAR(60) NOT NULL UNIQUE,
      ig_username VARCHAR(100),
      ig_full_name VARCHAR(200),
      profile_pic_url TEXT,
      last_message_text TEXT,
      last_message_at TIMESTAMPTZ,
      last_inbound_at TIMESTAMPTZ,
      unread_count INTEGER NOT NULL DEFAULT 0,
      is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
      bot_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      escalated_at TIMESTAMPTZ,
      escalation_reason TEXT,
      first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS ig_threads_last_msg_idx ON instagram_threads(last_message_at DESC)`,
    `CREATE INDEX IF NOT EXISTS ig_threads_unread_idx ON instagram_threads(unread_count, last_message_at DESC) WHERE unread_count > 0`,
    `CREATE TABLE IF NOT EXISTS instagram_messages (
      id BIGSERIAL PRIMARY KEY,
      thread_id INTEGER NOT NULL REFERENCES instagram_threads(id) ON DELETE CASCADE,
      ig_message_id VARCHAR(120) UNIQUE,
      direction VARCHAR(10) NOT NULL,
      sender_id VARCHAR(60) NOT NULL,
      message_text TEXT,
      attachments JSONB DEFAULT '[]'::JSONB,
      ai_generated BOOLEAN NOT NULL DEFAULT FALSE,
      ai_confidence NUMERIC(4, 3),
      ai_model VARCHAR(60),
      ai_latency_ms INTEGER,
      delivery_status VARCHAR(20) DEFAULT 'pending',
      delivery_error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      sent_at TIMESTAMPTZ
    )`,
    `CREATE INDEX IF NOT EXISTS ig_messages_thread_idx ON instagram_messages(thread_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS ig_messages_direction_idx ON instagram_messages(direction, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS instagram_comments (
      id BIGSERIAL PRIMARY KEY,
      ig_comment_id VARCHAR(120) NOT NULL UNIQUE,
      ig_media_id VARCHAR(120),
      ig_parent_comment_id VARCHAR(120),
      sender_id VARCHAR(60) NOT NULL,
      sender_username VARCHAR(100),
      comment_text TEXT,
      reply_text TEXT,
      reply_ig_id VARCHAR(120),
      ai_generated BOOLEAN NOT NULL DEFAULT FALSE,
      ai_confidence NUMERIC(4, 3),
      reply_status VARCHAR(20) DEFAULT 'pending',
      reply_error TEXT,
      skipped_reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      replied_at TIMESTAMPTZ
    )`,
    `CREATE INDEX IF NOT EXISTS ig_comments_created_idx ON instagram_comments(created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS ig_comments_status_idx ON instagram_comments(reply_status, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS ig_comments_media_idx ON instagram_comments(ig_media_id, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS instagram_bot_settings (
      key VARCHAR(80) PRIMARY KEY,
      value TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `INSERT INTO instagram_bot_settings (key, value) VALUES
      ('bot_enabled', 'true'),
      ('reply_to_dms', 'true'),
      ('reply_to_comments', 'true'),
      ('persona_name', 'Sphere Asistanı'),
      ('persona_tone', 'samimi-profesyonel'),
      ('escalation_keywords', 'şikayet,iade,refund,iptal,müdür,manager,problem')
      ON CONFLICT (key) DO NOTHING`,
    `INSERT INTO feature_settings (key, label, is_enabled, visible_to, category) VALUES
      ('admin-instagram-bot', 'Instagram Bot', true, ARRAY['admin']::TEXT[], 'admin')
      ON CONFLICT (key) DO NOTHING`,
    // Instagram message ID'leri çok uzun (200+ karakter base64) — VARCHAR(120) yetmedi
    `ALTER TABLE instagram_messages ALTER COLUMN ig_message_id TYPE TEXT`,
    `ALTER TABLE instagram_comments ALTER COLUMN ig_comment_id TYPE TEXT`,
    `ALTER TABLE instagram_comments ALTER COLUMN ig_parent_comment_id TYPE TEXT`,
    `ALTER TABLE instagram_comments ALTER COLUMN ig_media_id TYPE TEXT`,
    `ALTER TABLE instagram_comments ALTER COLUMN reply_ig_id TYPE TEXT`,
    // ─── WhatsApp bot (Cloud API — DM AI cevap) ───────────────────────────
    `CREATE TABLE IF NOT EXISTS whatsapp_threads (
      id SERIAL PRIMARY KEY,
      wa_phone_number VARCHAR(30) NOT NULL UNIQUE,
      wa_profile_name VARCHAR(200),
      last_message_text TEXT,
      last_message_at TIMESTAMPTZ,
      last_inbound_at TIMESTAMPTZ,
      unread_count INTEGER NOT NULL DEFAULT 0,
      is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
      bot_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      escalated_at TIMESTAMPTZ,
      escalation_reason TEXT,
      first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS wa_threads_last_msg_idx ON whatsapp_threads(last_message_at DESC)`,
    `CREATE INDEX IF NOT EXISTS wa_threads_unread_idx ON whatsapp_threads(unread_count, last_message_at DESC) WHERE unread_count > 0`,
    `CREATE TABLE IF NOT EXISTS whatsapp_messages (
      id BIGSERIAL PRIMARY KEY,
      thread_id INTEGER NOT NULL REFERENCES whatsapp_threads(id) ON DELETE CASCADE,
      wa_message_id TEXT UNIQUE,
      direction VARCHAR(10) NOT NULL,
      sender_phone VARCHAR(30) NOT NULL,
      message_text TEXT,
      message_type VARCHAR(20) DEFAULT 'text',
      attachments JSONB DEFAULT '[]'::JSONB,
      ai_generated BOOLEAN NOT NULL DEFAULT FALSE,
      ai_confidence NUMERIC(4, 3),
      ai_model VARCHAR(60),
      ai_latency_ms INTEGER,
      delivery_status VARCHAR(20) DEFAULT 'pending',
      delivery_error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      sent_at TIMESTAMPTZ
    )`,
    `CREATE INDEX IF NOT EXISTS wa_messages_thread_idx ON whatsapp_messages(thread_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS wa_messages_direction_idx ON whatsapp_messages(direction, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS whatsapp_bot_settings (
      key VARCHAR(80) PRIMARY KEY,
      value TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `INSERT INTO whatsapp_bot_settings (key, value) VALUES
      ('bot_enabled', 'true'),
      ('reply_to_dms', 'true'),
      ('persona_name', 'Ezgi'),
      ('persona_tone', 'samimi-pazarlama'),
      ('escalation_keywords', 'şikayet,para iade,ücret iadesi,iptal et,müdürünüzle,avukat,dava açacağım,sahte,dolandırıcı,scam,fraud,refund')
      ON CONFLICT (key) DO NOTHING`,
    `INSERT INTO feature_settings (key, label, is_enabled, visible_to, category) VALUES
      ('admin-whatsapp-bot', 'WhatsApp Bot', true, ARRAY['admin']::TEXT[], 'admin')
      ON CONFLICT (key) DO NOTHING`,
    // ─── Affiliate Program ────────────────────────────────────────────────
    `CREATE TABLE IF NOT EXISTS affiliates (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      code VARCHAR(40) NOT NULL UNIQUE,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      full_name VARCHAR(200) NOT NULL,
      email VARCHAR(200) NOT NULL,
      phone VARCHAR(30),
      website VARCHAR(300),
      social_links TEXT,
      motivation TEXT,
      audience_description TEXT,
      tc_number VARCHAR(11),
      iban VARCHAR(34),
      bank_name VARCHAR(100),
      account_holder_name VARCHAR(200),
      approved_at TIMESTAMPTZ,
      approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      rejected_at TIMESTAMPTZ,
      rejection_reason TEXT,
      total_clicks INTEGER NOT NULL DEFAULT 0,
      total_conversions INTEGER NOT NULL DEFAULT 0,
      total_earned_kurus BIGINT NOT NULL DEFAULT 0,
      total_paid_kurus BIGINT NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS aff_code_idx ON affiliates(code)`,
    `CREATE INDEX IF NOT EXISTS aff_status_idx ON affiliates(status, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS aff_user_idx ON affiliates(user_id)`,
    `CREATE TABLE IF NOT EXISTS affiliate_commissions (
      id BIGSERIAL PRIMARY KEY,
      affiliate_id INTEGER NOT NULL REFERENCES affiliates(id) ON DELETE CASCADE,
      source_type VARCHAR(20) NOT NULL,
      source_id INTEGER NOT NULL,
      customer_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      sale_amount_kurus BIGINT NOT NULL,
      commission_rate NUMERIC(5,4) NOT NULL,
      commission_kurus BIGINT NOT NULL,
      billing_cycle INTEGER NOT NULL DEFAULT 1,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      approved_at TIMESTAMPTZ,
      paid_at TIMESTAMPTZ,
      payout_id INTEGER,
      refunded_at TIMESTAMPTZ,
      refund_reason TEXT,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS aff_comm_aff_idx ON affiliate_commissions(affiliate_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS aff_comm_status_idx ON affiliate_commissions(status, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS aff_comm_source_idx ON affiliate_commissions(source_type, source_id)`,
    `CREATE TABLE IF NOT EXISTS affiliate_payouts (
      id SERIAL PRIMARY KEY,
      affiliate_id INTEGER NOT NULL REFERENCES affiliates(id) ON DELETE CASCADE,
      amount_kurus BIGINT NOT NULL,
      commission_count INTEGER NOT NULL,
      period_start DATE NOT NULL,
      period_end DATE NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      iban VARCHAR(34),
      bank_name VARCHAR(100),
      account_holder_name VARCHAR(200),
      payment_reference VARCHAR(200),
      paid_at TIMESTAMPTZ,
      paid_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS aff_payout_aff_idx ON affiliate_payouts(affiliate_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS aff_payout_status_idx ON affiliate_payouts(status, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS affiliate_clicks (
      id BIGSERIAL PRIMARY KEY,
      affiliate_id INTEGER NOT NULL REFERENCES affiliates(id) ON DELETE CASCADE,
      landing_path TEXT,
      referrer TEXT,
      user_agent TEXT,
      ip_country VARCHAR(5),
      utm_source VARCHAR(100),
      utm_medium VARCHAR(100),
      utm_campaign VARCHAR(100),
      visitor_id VARCHAR(80),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS aff_click_aff_idx ON affiliate_clicks(affiliate_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS aff_click_date_idx ON affiliate_clicks(created_at DESC)`,
    // Subscription + ebook_purchases tablolarına affiliate kolonu
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS affiliate_id INTEGER REFERENCES affiliates(id) ON DELETE SET NULL`,
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS affiliate_attributed_at TIMESTAMPTZ`,
    `CREATE INDEX IF NOT EXISTS sub_affiliate_idx ON subscriptions(affiliate_id) WHERE affiliate_id IS NOT NULL`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS affiliate_id INTEGER REFERENCES affiliates(id) ON DELETE SET NULL`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS affiliate_attributed_at TIMESTAMPTZ`,
    `CREATE INDEX IF NOT EXISTS ebook_pur_affiliate_idx ON ebook_purchases(affiliate_id) WHERE affiliate_id IS NOT NULL`,
    `INSERT INTO feature_settings (key, label, is_enabled, visible_to, category) VALUES
      ('admin-affiliates', 'Affiliate Program', true, ARRAY['admin']::TEXT[], 'admin')
      ON CONFLICT (key) DO NOTHING`,
    // ─── Coupons (Indirim Kuponları) ──────────────────────────────────────
    `CREATE TABLE IF NOT EXISTS coupons (
      id SERIAL PRIMARY KEY,
      code VARCHAR(40) NOT NULL UNIQUE,
      description TEXT,
      discount_type VARCHAR(20) NOT NULL,
      discount_value NUMERIC(10, 2) NOT NULL,
      applies_to TEXT[] NOT NULL DEFAULT ARRAY['subscription_all','ebook']::TEXT[],
      min_purchase_kurus BIGINT NOT NULL DEFAULT 0,
      max_uses INTEGER,
      max_uses_per_user INTEGER NOT NULL DEFAULT 1,
      total_used_count INTEGER NOT NULL DEFAULT 0,
      valid_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      valid_until TIMESTAMPTZ,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS coupons_code_idx ON coupons(code)`,
    `CREATE INDEX IF NOT EXISTS coupons_active_idx ON coupons(is_active, valid_until) WHERE is_active = TRUE`,
    `CREATE TABLE IF NOT EXISTS coupon_redemptions (
      id BIGSERIAL PRIMARY KEY,
      coupon_id INTEGER NOT NULL REFERENCES coupons(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      source_type VARCHAR(20) NOT NULL,
      source_id INTEGER,
      buyer_email VARCHAR(200),
      original_amount_kurus BIGINT NOT NULL,
      discount_kurus BIGINT NOT NULL,
      final_amount_kurus BIGINT NOT NULL,
      conversation_id VARCHAR(100),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS cr_coupon_idx ON coupon_redemptions(coupon_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS cr_user_idx ON coupon_redemptions(user_id, coupon_id)`,
    `CREATE INDEX IF NOT EXISTS cr_source_idx ON coupon_redemptions(source_type, source_id)`,
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS coupon_id INTEGER REFERENCES coupons(id) ON DELETE SET NULL`,
    `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS coupon_discount_kurus BIGINT`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS coupon_id INTEGER REFERENCES coupons(id) ON DELETE SET NULL`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS coupon_discount_kurus BIGINT`,
    `ALTER TABLE pending_subscription_drafts ADD COLUMN IF NOT EXISTS coupon_code VARCHAR(40)`,
    `ALTER TABLE pending_subscription_drafts ADD COLUMN IF NOT EXISTS coupon_discount_kurus BIGINT`,
    `ALTER TABLE pending_subscription_drafts ADD COLUMN IF NOT EXISTS affiliate_code VARCHAR(40)`,

    // ─── www pop-up'ları + bülten aboneleri (kişiye özel hoş geldin kuponu) ───
    `CREATE TABLE IF NOT EXISTS site_popups (
      id SERIAL PRIMARY KEY,
      kind VARCHAR(20) NOT NULL DEFAULT 'announcement',
      title VARCHAR(200) NOT NULL,
      body TEXT,
      image_url TEXT,
      cta_text VARCHAR(80),
      cta_url TEXT,
      delay_seconds INTEGER NOT NULL DEFAULT 8,
      frequency_days INTEGER NOT NULL DEFAULT 7,
      priority INTEGER NOT NULL DEFAULT 0,
      is_active BOOLEAN NOT NULL DEFAULT FALSE,
      starts_at TIMESTAMPTZ,
      ends_at TIMESTAMPTZ,
      coupon_discount_type VARCHAR(20),
      coupon_discount_value NUMERIC(10,2),
      coupon_applies_to TEXT[],
      coupon_valid_days INTEGER NOT NULL DEFAULT 14,
      views INTEGER NOT NULL DEFAULT 0,
      clicks INTEGER NOT NULL DEFAULT 0,
      signups INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE TABLE IF NOT EXISTS newsletter_subscribers (
      id SERIAL PRIMARY KEY,
      email VARCHAR(320) NOT NULL,
      source VARCHAR(60) NOT NULL DEFAULT 'popup',
      popup_id INTEGER REFERENCES site_popups(id) ON DELETE SET NULL,
      coupon_id INTEGER REFERENCES coupons(id) ON DELETE SET NULL,
      consent_text TEXT NOT NULL,
      consent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ip_hash VARCHAR(64),
      user_agent VARCHAR(500),
      unsubscribed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS newsletter_subscribers_email_uniq ON newsletter_subscribers (lower(email))`,
    // Pazarlama e-postası engel listesi ("listeden çıkar") — bkz. lib/email-suppression.ts
    `CREATE TABLE IF NOT EXISTS email_suppressions (
      id SERIAL PRIMARY KEY,
      email VARCHAR(320) NOT NULL,
      reason VARCHAR(300),
      source VARCHAR(20) NOT NULL DEFAULT 'admin',
      created_by INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS email_suppressions_email_uniq ON email_suppressions (lower(email))`,
    // ─── Kitap pratikleri: PDF'ten AI ile çıkarılan kalıp/terimler (admin onaylar) — bkz. lib/ebook-practice-extract.ts
    `CREATE TABLE IF NOT EXISTS ebook_practice_items (
      id SERIAL PRIMARY KEY,
      ebook_id INTEGER NOT NULL REFERENCES ebooks(id) ON DELETE CASCADE,
      unit_order INTEGER NOT NULL DEFAULT 0,
      unit_title VARCHAR(300) NOT NULL DEFAULT '',
      position INTEGER NOT NULL DEFAULT 0,
      kind VARCHAR(20) NOT NULL,
      en TEXT NOT NULL,
      tr TEXT NOT NULL DEFAULT '',
      explanation TEXT,
      example_en TEXT,
      example_tr TEXT,
      source_pages VARCHAR(20),
      status VARCHAR(20) NOT NULL DEFAULT 'draft',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS ebook_practice_items_ebook_idx ON ebook_practice_items (ebook_id, unit_order, position)`,
    `CREATE TABLE IF NOT EXISTS ebook_practice_jobs (
      ebook_id INTEGER PRIMARY KEY REFERENCES ebooks(id) ON DELETE CASCADE,
      status VARCHAR(20) NOT NULL,
      done INTEGER NOT NULL DEFAULT 0,
      total INTEGER NOT NULL DEFAULT 0,
      item_count INTEGER NOT NULL DEFAULT 0,
      error TEXT,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      finished_at TIMESTAMPTZ
    )`,
    `ALTER TABLE ebooks ADD COLUMN IF NOT EXISTS practice_published BOOLEAN NOT NULL DEFAULT FALSE`,
    // Öğrencinin kart tekrarı (Leitner kutuları) ve mini test denemeleri — bkz. routes/my-ebook-practice.ts
    `CREATE TABLE IF NOT EXISTS ebook_practice_progress (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES ebook_practice_items(id) ON DELETE CASCADE,
      box INTEGER NOT NULL DEFAULT 0,
      due_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      correct INTEGER NOT NULL DEFAULT 0,
      wrong INTEGER NOT NULL DEFAULT 0,
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, item_id)
    )`,
    `CREATE INDEX IF NOT EXISTS ebook_practice_progress_due_idx ON ebook_practice_progress (user_id, due_at)`,
    `CREATE TABLE IF NOT EXISTS ebook_practice_quiz_attempts (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ebook_id INTEGER NOT NULL REFERENCES ebooks(id) ON DELETE CASCADE,
      unit_order INTEGER,
      correct INTEGER NOT NULL,
      total INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    // ─── Kampanyalar (X al Y öde, sepet eşiği, kademeli adet, süreli indirim) — bkz. lib/campaign-engine.ts
    `CREATE TABLE IF NOT EXISTS campaigns (
      id SERIAL PRIMARY KEY,
      name VARCHAR(200) NOT NULL,
      type VARCHAR(30) NOT NULL,
      scope VARCHAR(10) NOT NULL DEFAULT 'ebook',
      target_ebook_ids INTEGER[] NOT NULL DEFAULT '{}',
      target_categories TEXT[] NOT NULL DEFAULT '{}',
      target_course_slugs TEXT[] NOT NULL DEFAULT '{}',
      params JSONB NOT NULL DEFAULT '{}'::jsonb,
      badge_text VARCHAR(60),
      description TEXT,
      starts_at TIMESTAMPTZ,
      ends_at TIMESTAMPTZ,
      is_active BOOLEAN NOT NULL DEFAULT FALSE,
      show_on_home BOOLEAN NOT NULL DEFAULT FALSE,
      priority INTEGER NOT NULL DEFAULT 0,
      used_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    // ─── Ana sayfa banner'ları (www hero slaytları) — bkz. routes/home-banners.ts
    `CREATE TABLE IF NOT EXISTS home_banners (
      id SERIAL PRIMARY KEY,
      slot VARCHAR(20) NOT NULL DEFAULT 'general',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      eyebrow VARCHAR(80),
      title_line1 VARCHAR(80) NOT NULL,
      title_line2 VARCHAR(80),
      title_accent VARCHAR(80),
      subtitle TEXT,
      cta1_text VARCHAR(60),
      cta1_url VARCHAR(300),
      cta2_text VARCHAR(60),
      cta2_url VARCHAR(300),
      image_url TEXT,
      image_alt VARCHAR(200),
      image_badge VARCHAR(80),
      use_campaign BOOLEAN NOT NULL DEFAULT FALSE,
      starts_at TIMESTAMPTZ,
      ends_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    // İlk kurulumda 3 varsayılan slayt (tablo boşsa): e-kitap (kampanyayı öne çıkarır), kurslar, genel
    `INSERT INTO home_banners (slot, sort_order, eyebrow, title_line1, title_line2, title_accent, subtitle, cta1_text, cta1_url, cta2_text, cta2_url, image_url, image_alt, image_badge, use_campaign)
     SELECT * FROM (VALUES
      ('ebook', 1, 'E-KİTAPLAR', 'İş İngilizcesi', 'Kalıplarını', 'Cebinde Taşı.',
       'Toplantıdan finansa kurumsal kalıplar ve terimler; Türkçe açıklamalı, gerçek iş örnekleriyle. Aldığın kitapları uygulamada okur, kalıplarla pratik yaparsın.',
       'E-KİTAPLARI İNCELE', '/e-kitaplar', '5''Lİ SETİ GÖR', '/e-kitaplar/paketler/is-ingilizcesinde-kullanilan-bin-kelime',
       'https://app.sphereenglish.com/api-server/api/bundle-cover/1', 'İş İngilizcesinde Kullanılan 1000 Kelime e-kitap seti', 'PDF + uygulamada pratik', TRUE),
      ('course', 2, 'CANLI KURSLAR', 'Gerçek Eğitmenle', 'Canlı Derste', 'Konuş.',
       'Seviyene uygun programda, iş hayatından senaryolarla canlı konuşma pratiği. Toplantı, sunum ve e-posta dilini derste kullanarak öğren.',
       'KURSLARI İNCELE', '/is-ingilizcesi-kursu', 'ÜCRETSİZ DEMO AL', '/demo',
       'https://images.pexels.com/photos/3182773/pexels-photo-3182773.jpeg?auto=compress&cs=tinysrgb&w=1260&h=750&dpr=1', 'Profesyoneller çevrimiçi İş İngilizcesi dersinde', 'Canlı Ders Devam Ediyor', FALSE),
      ('general', 3, NULL, 'İş İngilizcesinde', 'Bir Üst Seviyeye', 'Geç.',
       'Türk profesyoneller için gerçek iş hayatına odaklanan online kurslar, dijital kaynaklar ve AI destekli pratik. Toplantıdan e-postaya, mülakattan pazarlığa kariyerinizde daha net ve güvenli iletişim.',
       'KURSLARI İNCELE', '/is-ingilizcesi-kursu', 'E-KİTAPLARI KEŞFET', '/e-kitaplar',
       'https://images.pexels.com/photos/3182773/pexels-photo-3182773.jpeg?auto=compress&cs=tinysrgb&w=1260&h=750&dpr=1', 'Profesyoneller Zoom üzerinden çevrimiçi İş İngilizcesi dersi yapıyor', 'Canlı Ders Devam Ediyor', FALSE)
     ) AS v(slot, sort_order, eyebrow, title_line1, title_line2, title_accent, subtitle, cta1_text, cta1_url, cta2_text, cta2_url, image_url, image_alt, image_badge, use_campaign)
     WHERE NOT EXISTS (SELECT 1 FROM home_banners)`,
    `ALTER TABLE home_banners ADD COLUMN IF NOT EXISTS video_url TEXT`,
    // Admin'in öğrenciye tanımladığı (hediye/kurumsal) e-kitaplar. Satış kaydı DEĞİLDİR:
    // ebook_purchases'a satır açılmaz; satış istatistikleri, faturalar ve indirme sayıları etkilenmez.
    `CREATE TABLE IF NOT EXISTS ebook_grants (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ebook_id INTEGER NOT NULL REFERENCES ebooks(id) ON DELETE CASCADE,
      granted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      note VARCHAR(300),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (user_id, ebook_id)
    )`,
    `CREATE INDEX IF NOT EXISTS ebook_grants_ebook_idx ON ebook_grants(ebook_id)`,
    // Blog yazıları: uygulama yönetici panelinden yazılır, www/blog'da yayımlanır (içerik Markdown).
    `CREATE TABLE IF NOT EXISTS blog_posts (
      id SERIAL PRIMARY KEY,
      slug VARCHAR(200) NOT NULL UNIQUE,
      title VARCHAR(200) NOT NULL,
      summary VARCHAR(400) NOT NULL,
      category VARCHAR(40) NOT NULL DEFAULT 'İngilizce',
      status VARCHAR(20) NOT NULL DEFAULT 'draft',
      author VARCHAR(120) NOT NULL DEFAULT 'Sphere English',
      cover_url TEXT,
      content_md TEXT NOT NULL,
      published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS blog_posts_published_idx ON blog_posts(status, published_at DESC)`,
    // Ders günlüğü: eğitmenin canlı ders sonrası tuttuğu özel kayıtlar. Yalnızca yazan eğitmen ve yönetici görür.
    `CREATE TABLE IF NOT EXISTS lesson_packages (
      id SERIAL PRIMARY KEY,
      teacher_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name VARCHAR(120) NOT NULL,
      planned_lessons INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS lesson_packages_student_idx ON lesson_packages(student_id, teacher_id)`,
    `CREATE TABLE IF NOT EXISTS lesson_logs (
      id SERIAL PRIMARY KEY,
      teacher_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      package_id INTEGER REFERENCES lesson_packages(id) ON DELETE SET NULL,
      lesson_date DATE NOT NULL,
      duration_min INTEGER NOT NULL DEFAULT 45,
      topic VARCHAR(200) NOT NULL DEFAULT '',
      status VARCHAR(20) NOT NULL DEFAULT 'done',
      note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS lesson_logs_student_idx ON lesson_logs(student_id, teacher_id, lesson_date)`,
    // Ödevler: eğitmenin yüklediği PDF + yapay zekânın çıkardığı form; öğrenci başına atama, cevaplar ve değerlendirme
    `CREATE TABLE IF NOT EXISTS homework (
      id SERIAL PRIMARY KEY,
      teacher_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      title VARCHAR(200) NOT NULL,
      pdf_filename VARCHAR(255),
      pdf_storage_key TEXT,
      pdf_base64 TEXT,
      form JSONB,
      status VARCHAR(20) NOT NULL DEFAULT 'processing',
      error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS homework_teacher_idx ON homework(teacher_id, created_at DESC)`,
    // 'form' = PDF doldurulabilir forma çevrilir · 'pdf' = çevrilmez, öğrenci PDF'i okur ve "tamamladım" der (okuma metni vb.)
    `ALTER TABLE homework ADD COLUMN IF NOT EXISTS mode VARCHAR(10) NOT NULL DEFAULT 'form'`,
    `CREATE TABLE IF NOT EXISTS homework_assignments (
      id SERIAL PRIMARY KEY,
      homework_id INTEGER NOT NULL REFERENCES homework(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status VARCHAR(20) NOT NULL DEFAULT 'assigned',
      answers JSONB NOT NULL DEFAULT '{}'::jsonb,
      submitted_at TIMESTAMPTZ,
      feedback TEXT,
      score INTEGER,
      graded_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (homework_id, student_id)
    )`,
    `CREATE INDEX IF NOT EXISTS homework_assignments_student_idx ON homework_assignments(student_id, created_at DESC)`,
    // Yarıda kalan çevirme (sunucu yeniden başlarsa) sonsuza dek "çevriliyor" görünmesin
    `UPDATE homework SET status = 'failed', error = 'Sunucu yeniden başlatıldı; "Yeniden dene" ile tekrar çevirin.' WHERE status = 'processing'`,
    // SEO: arama sonucunda görünecek başlık ve açıklama (boşsa başlık ve özet kullanılır)
    `ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS seo_title VARCHAR(120)`,
    `ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS seo_description VARCHAR(300)`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL`,
    `ALTER TABLE ebook_purchases ADD COLUMN IF NOT EXISTS campaign_discount_kurus BIGINT`,
    `ALTER TABLE course_orders ADD COLUMN IF NOT EXISTS campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL`,
    `ALTER TABLE course_orders ADD COLUMN IF NOT EXISTS list_amount_kurus INTEGER`,
    // Uygulama içi okuyucu: kaldığı sayfa (cihazlar arası)
    `CREATE TABLE IF NOT EXISTS ebook_reading_positions (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ebook_id INTEGER NOT NULL REFERENCES ebooks(id) ON DELETE CASCADE,
      page INTEGER NOT NULL DEFAULT 1,
      page_count INTEGER,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, ebook_id)
    )`,
    `CREATE INDEX IF NOT EXISTS ebook_practice_quiz_user_idx ON ebook_practice_quiz_attempts (user_id, ebook_id, created_at)`,
    `INSERT INTO feature_settings (key, label, is_enabled, visible_to, category) VALUES
      ('admin-coupons', 'Kupon Kodları', true, ARRAY['admin']::TEXT[], 'admin')
      ON CONFLICT (key) DO NOTHING`,
    // İlk kitap seed — sadece yoksa ekle
    `INSERT INTO ebooks (
      slug, title, subtitle, description, long_description,
      author, publisher, language, content_language,
      series_slug, series_order, series_title,
      cover_image_url, preview_pdf_url, full_pdf_path,
      page_count, reading_time_min, category, tags,
      price_try, list_price_try, is_active, is_featured,
      seo_title, seo_description, seo_keywords,
      table_of_contents
    ) VALUES (
      'kurumsal-iletisim-toplantilar',
      'Kurumsal İletişim & Toplantılar',
      'İş İngilizcesinde Kullanılan 1000 Kelime — Kitap 01',
      'Plaza dilini akıcı konuşmak isteyenler için 50 vazgeçilmez kurumsal kalıp, 150 temel iş terimi ve ünite alıştırmaları — toplantılardan e-postalara, gerçek iş hayatından örneklerle.',
      'Bu kitap, kurumsal hayatta İngilizceyi güvenle kullanmak isteyen profesyoneller için hazırlanmıştır. Toplantı yönetiminden günlük ofis diline, en sık kullanılan 50 kalıbı ve 150 temel terimi; anlamları, kullanım tüyoları ve gerçek iş hayatından örneklerle bir araya getirir.',
      'Didem İmamoğlu',
      'Sphere English',
      'tr', 'TR-EN',
      'is-ingilizcesinde-1000-kelime', 1, 'İş İngilizcesinde Kullanılan 1000 Kelime',
      '/assets/ebooks/kurumsal-iletisim-toplantilar-cover.svg',
      '/assets/ebooks/kurumsal-iletisim-toplantilar-preview.pdf',
      '/secure/ebooks/kurumsal-iletisim-toplantilar.pdf',
      72, 90, 'İş İngilizcesi',
      '["toplantı","e-posta","kurumsal iletişim","plaza dili","B2","C1"]'::JSONB,
      149, 249, true, true,
      'Kurumsal İletişim & Toplantılar E-kitabı | Sphere English',
      'Plaza dili — 50 kurumsal kalıp + 150 temel iş terimi + toplantı / e-posta örnekleri. PDF dijital kitap, hemen indir.',
      'kurumsal İngilizce, iş İngilizcesi, toplantı İngilizcesi, e-posta İngilizcesi, plaza dili, business English, dijital kitap, PDF kitap, iş İngilizcesi kitap',
      E'## İçindekiler\n\n**Bölüm 1 — Toplantı Açılış & Kapanış Kalıpları**\n- Toplantı başlatma\n- Gündem belirleme\n- Söz alma & verme\n- Toplantı sonlandırma\n\n**Bölüm 2 — E-posta Dili**\n- Profesyonel selamlama\n- Talep ifadeleri\n- Takip e-postaları\n- Kapanış formülleri\n\n**Bölüm 3 — Sunum & Müzakere**\n- Hedef belirleme\n- Önerme & karşılık verme\n- Anlaşmazlık ifadesi\n\n**Bölüm 4 — Günlük Ofis Diyalogları**\n- Kahve molası\n- Çalışan değerlendirmesi\n- Dönüş bildirimi\n\n**Ek — 150 Temel İş Terimi Sözlük**'
    )
    ON CONFLICT (slug) DO NOTHING`,
    // Yeni AI Studio modülleri — interview-sim, presentation-sim, ai-quiz, ai-tutor, learning-path
    `INSERT INTO feature_settings (key, label, is_enabled, visible_to, category) VALUES
      ('student-interview-sim',     'Mülakat Simülatörü',     true, ARRAY['student','bireysel_ogrenci','kurumsal_ogrenci','admin']::TEXT[], 'ai-studio'),
      ('student-presentation-sim',  'Sunum Simülatörü',       true, ARRAY['student','bireysel_ogrenci','kurumsal_ogrenci','admin']::TEXT[], 'ai-studio'),
      ('student-ai-quiz',           'Akıllı Quiz Üretici',    true, ARRAY['student','bireysel_ogrenci','kurumsal_ogrenci','admin']::TEXT[], 'ai-studio'),
      ('student-ai-tutor',          'Kişisel AI Öğretmen',    true, ARRAY['student','bireysel_ogrenci','kurumsal_ogrenci','admin']::TEXT[], 'ai-studio'),
      ('student-learning-path',     'Adaptif Öğrenme Yolu',   true, ARRAY['student','bireysel_ogrenci','kurumsal_ogrenci','admin']::TEXT[], 'ai-studio')
      ON CONFLICT (key) DO NOTHING`,
    // Kurumsal AI raporu
    `INSERT INTO feature_settings (key, label, is_enabled, visible_to, category) VALUES
      ('corporate-ai-report', 'AI Performans Raporu', true, ARRAY['admin']::TEXT[], 'corporate')
      ON CONFLICT (key) DO NOTHING`,
    // Sidebar'da görünsün
    `INSERT INTO feature_settings (key, label, is_enabled, visible_to, category) VALUES
      ('student-subscription', 'Aboneliğim', true, ARRAY['student']::TEXT[], 'student'),
      ('admin-subscriptions', 'Abonelikler', true, ARRAY['admin']::TEXT[], 'admin')
    ON CONFLICT (key) DO UPDATE SET is_enabled = true, visible_to = EXCLUDED.visible_to, category = EXCLUDED.category`,

    // ─── AI Studio yeni özellikler için tablolar ────────────────────────────
    // Pronunciation assessments (T001)
    `CREATE TABLE IF NOT EXISTS pronunciation_assessments (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      teacher_id VARCHAR(64) NOT NULL,
      teacher_name VARCHAR(64) NOT NULL,
      duration_seconds INTEGER NOT NULL DEFAULT 0,
      message_count INTEGER NOT NULL DEFAULT 0,
      avg_score INTEGER NOT NULL DEFAULT 0,
      estimated_cefr VARCHAR(8) NOT NULL,
      cefr_confidence VARCHAR(16) NOT NULL DEFAULT 'medium',
      strengths JSONB NOT NULL DEFAULT '[]'::JSONB,
      weak_areas JSONB NOT NULL DEFAULT '{"phonemes":[],"grammar":[],"vocabulary":[],"fluency":[]}'::JSONB,
      recommendations JSONB NOT NULL DEFAULT '[]'::JSONB,
      ai_summary TEXT NOT NULL DEFAULT '',
      transcript_summary JSONB NOT NULL DEFAULT '[]'::JSONB,
      raw_metrics JSONB NOT NULL DEFAULT '{"totalGrammarErrors":0,"totalVocabSuggestions":0,"totalPronunciationTips":0,"lowConfidenceWords":[]}'::JSONB,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS pron_assess_user_created_idx ON pronunciation_assessments (user_id, created_at)`,

    // Notifications (T002)
    `CREATE TABLE IF NOT EXISTS notifications (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind VARCHAR(48) NOT NULL,
      title VARCHAR(160) NOT NULL,
      body TEXT NOT NULL,
      action_url VARCHAR(256),
      icon_kind VARCHAR(32) NOT NULL DEFAULT 'bell',
      priority VARCHAR(16) NOT NULL DEFAULT 'normal',
      metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
      read_at TIMESTAMP,
      emailed_at TIMESTAMP,
      dedupe_key VARCHAR(128),
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS notif_user_created_idx ON notifications (user_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS notif_user_unread_idx ON notifications (user_id, read_at)`,
    `CREATE INDEX IF NOT EXISTS notif_dedupe_idx ON notifications (user_id, dedupe_key)`,
    `CREATE TABLE IF NOT EXISTS notification_preferences (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      email_enabled BOOLEAN NOT NULL DEFAULT true,
      in_app_enabled BOOLEAN NOT NULL DEFAULT true,
      streak_risk_email BOOLEAN NOT NULL DEFAULT true,
      inactivity_email BOOLEAN NOT NULL DEFAULT true,
      new_assessment_email BOOLEAN NOT NULL DEFAULT true,
      level_up_email BOOLEAN NOT NULL DEFAULT true,
      new_quiz_email BOOLEAN NOT NULL DEFAULT false,
      weekly_digest_email BOOLEAN NOT NULL DEFAULT true,
      last_email_sent_at TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )`,

    // Interview Simulator (T003)
    `CREATE TABLE IF NOT EXISTS interview_sessions (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status VARCHAR(16) NOT NULL DEFAULT 'active',
      setup JSONB NOT NULL,
      transcript JSONB NOT NULL DEFAULT '[]'::JSONB,
      questions_asked INTEGER NOT NULL DEFAULT 0,
      target_questions INTEGER NOT NULL DEFAULT 8,
      current_phase VARCHAR(24) NOT NULL DEFAULT 'intro',
      report JSONB,
      duration_sec INTEGER NOT NULL DEFAULT 0,
      started_at TIMESTAMP NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMP,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS interview_user_idx ON interview_sessions (user_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS interview_status_idx ON interview_sessions (user_id, status)`,

    // Presentation Simulator (T004)
    `CREATE TABLE IF NOT EXISTS presentation_sessions (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status VARCHAR(16) NOT NULL DEFAULT 'recording',
      setup JSONB NOT NULL,
      presentation_transcript TEXT,
      qa_turns JSONB NOT NULL DEFAULT '[]'::JSONB,
      target_qa_turns INTEGER NOT NULL DEFAULT 2,
      report JSONB,
      duration_sec INTEGER NOT NULL DEFAULT 0,
      started_at TIMESTAMP NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMP,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS presentation_user_idx ON presentation_sessions (user_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS presentation_status_idx ON presentation_sessions (user_id, status)`,

    // AI Quiz (T005)
    `CREATE TABLE IF NOT EXISTS ai_quiz_sessions (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title VARCHAR(200) NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'ready',
      setup JSONB NOT NULL,
      questions JSONB NOT NULL DEFAULT '[]'::JSONB,
      answers JSONB NOT NULL DEFAULT '[]'::JSONB,
      report JSONB,
      time_taken_sec INTEGER,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      submitted_at TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS ai_quiz_user_idx ON ai_quiz_sessions (user_id, created_at)`,

    // AI Tutor (T006)
    `CREATE TABLE IF NOT EXISTS ai_tutor_conversations (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title VARCHAR(200) NOT NULL DEFAULT 'Yeni Sohbet',
      focus_area VARCHAR(60),
      archived BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      last_message_at TIMESTAMP NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS ai_tutor_convo_user_idx ON ai_tutor_conversations (user_id, last_message_at)`,
    `CREATE TABLE IF NOT EXISTS ai_tutor_messages (
      id SERIAL PRIMARY KEY,
      conversation_id INTEGER NOT NULL REFERENCES ai_tutor_conversations(id) ON DELETE CASCADE,
      role VARCHAR(16) NOT NULL,
      content TEXT NOT NULL,
      meta JSONB,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS ai_tutor_msg_convo_idx ON ai_tutor_messages (conversation_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS ai_tutor_memory (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      facts JSONB NOT NULL DEFAULT '[]'::JSONB,
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS ai_tutor_memory_user_idx ON ai_tutor_memory (user_id)`,

    // Learning Paths (T007)
    `CREATE TABLE IF NOT EXISTS learning_paths (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title VARCHAR(200) NOT NULL DEFAULT 'Kişisel Öğrenme Yolun',
      cefr_at_generation VARCHAR(8),
      is_active BOOLEAN NOT NULL DEFAULT true,
      plan JSONB NOT NULL,
      progress JSONB NOT NULL DEFAULT '{}'::JSONB,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS learning_paths_user_idx ON learning_paths (user_id, is_active)`,
    // Günlük kullanıcı aktivite tablosu — admin analytics dashboard için
    `CREATE TABLE IF NOT EXISTS user_daily_activity (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date DATE NOT NULL,
      module VARCHAR(50) NOT NULL DEFAULT 'general',
      minutes INTEGER NOT NULL DEFAULT 0,
      last_updated TIMESTAMP NOT NULL DEFAULT NOW()
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS user_daily_activity_unique ON user_daily_activity (user_id, date, module)`,
    `CREATE INDEX IF NOT EXISTS user_daily_activity_date_idx ON user_daily_activity (date DESC)`,
    `CREATE INDEX IF NOT EXISTS user_daily_activity_user_idx ON user_daily_activity (user_id, date DESC)`,
    // Chatbot FAQ tablosu
    `CREATE TABLE IF NOT EXISTS chatbot_faqs (
      id SERIAL PRIMARY KEY,
      category TEXT,
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      keywords TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS chatbot_faqs_active_idx ON chatbot_faqs (is_active)`,
    `CREATE INDEX IF NOT EXISTS chatbot_faqs_sort_idx ON chatbot_faqs (sort_order)`,
    // Site asistanı için başlangıç SSS'leri: yalnızca tablo tamamen boşsa eklenir; admin sonradan düzenler/siler.
    `INSERT INTO chatbot_faqs (sort_order, category, question, answer, keywords)
     SELECT * FROM (VALUES
      (100, 'Genel', 'Sphere English nedir, neler sunuyor?', 'Sphere English, Türk profesyoneller ve şirketler için online İş İngilizcesi platformudur. Dört şey sunar: (1) A1-A2 ve B1-B2 seviyeleri için 4 haftalık canlı grup kursları, (2) Türkçe açıklamalı İş İngilizcesi e-kitapları ve setleri, (3) şirketlere özel kurumsal eğitim, (4) uygulamada yapay zeka koçlarıyla pratik (AI Studio). Kurslar: https://www.sphereenglish.com/is-ingilizcesi-kursu · E-kitaplar: https://www.sphereenglish.com/e-kitaplar · Kurumsal: https://www.sphereenglish.com/cozumler', 'nedir, ne yapıyorsunuz, hizmetler, neler var'),
      (95, 'Kurslar', 'Online kurslar nasıl işliyor?', 'Kurslar 4 haftalık canlı grup programlarıdır. Haftada 1 ders yapılır, her ders 60 dakikadır. Gruplar en fazla 6 kişidir ve dersler Zoom üzerinden, konuşma ağırlıklı işlenir. İki seviye vardır: A1-A2 (başlangıç) ve B1-B2 (orta). Güncel fiyat ve bir sonraki grubun başlangıç tarihi kurs sayfasında yazar: https://www.sphereenglish.com/is-ingilizcesi-kursu', 'kurs, ders, kaç hafta, kaç kişi, zoom, canlı ders, program'),
      (94, 'Kurslar', 'Seviyemi bilmiyorum, hangi kursa katılmalıyım?', 'Uygulamada ücretsiz bir seviye belirleme testi var: https://app.sphereenglish.com adresinden hesap açınca yapılır ve A1 ile C2 arasında bir sonuç verir. Kurslarda A1-A2 programı başlangıç düzeyi, B1-B2 programı orta düzey içindir.', 'seviye, seviyemi bilmiyorum, hangi kurs, başlangıç, orta seviye, test'),
      (90, 'E-kitaplar', 'Hangi e-kitabı almalıyım?', 'İhtiyaca göre seçilir. Toplantıda söz almak için Toplantı Yönetimi; yazışma için Profesyonel E-posta: 100 Hazır Şablon; sunum için Sunum Teknikleri; pazarlık için Müzakere Dili; telefon ve video görüşmeleri için Telefon & Video Görüşmeleri; iş ortamında sohbet için Small Talk & Networking; iş başvurusu için İş Mülakatı kitabı. Genel kurumsal kalıp ve terimler için İş İngilizcesinde Kullanılan 1000 Kelime serisi var. Birden çok konuya ihtiyaç varsa set almak daha hesaplıdır. Güncel fiyat ve bağlantılar için katalog bölümünü kullan.', 'hangi kitap, kitap önerisi, toplantı, e-posta, sunum, mülakat, müzakere'),
      (89, 'E-kitaplar', 'Setler arasındaki fark ne?', 'İki set var. 1000 Kelime Tam Seti 5 kitaptan oluşur; her kitapta 50 kurumsal kalıp ve 150 terim bulunur ve toplantıdan finansa genel iş dilini kapsar. Beceri Seti 6 kitaptan oluşur: toplantı, e-posta, sunum, müzakere, telefon/video görüşmeleri ve iş sohbeti. Genel kelime ve kalıp dağarcığı isteyen 1000 Kelime setini, belirli durumlarda konuşmayı ve yazmayı geliştirmek isteyen Beceri Setini seçer. Güncel fiyatlar katalog bölümündedir.', 'set, paket, 5 kitap, 6 kitap, tam set, beceri seti, fark'),
      (88, 'E-kitaplar', 'E-kitaplar nasıl teslim ediliyor? Basılı kitap mı?', 'Kitaplar basılı değil, PDF formatındadır. Ödeme tamamlanınca her kitabın indirme bağlantısı e-posta adresine gönderilir. Aynı e-postada kitapları uygulamada açmak için bir bağlantı da bulunur; uygulamadaki Kitaplarım bölümünden telefon, tablet ve bilgisayarda okunabilir.', 'pdf, teslimat, basılı, kargo, indirme, nasıl gelir'),
      (87, 'E-kitaplar', 'Kitaplarım bölümü nedir, uygulamada nasıl okurum?', 'Satın alma e-postasındaki “Kitaplarımı uygulamada aç” bağlantısına tıklayıp şifre belirleyince ücretsiz bir hesap açılır ve kitaplar Kitaplarım bölümüne eklenir. Zaten hesabın varsa kitaplar kendiliğinden eklenir. Kitaplar uygulama içinde sayfa çevirerek okunur. Pratik içeriği hazır olan kitaplarda kalıp kartları, mini testler ve yapay zeka koçuyla konuşma pratiği de açılır. Uygulama: https://app.sphereenglish.com/kitaplarim', 'kitaplarım, uygulamada okuma, hesap, pratik, kart, mini test'),
      (80, 'Ödeme', 'Ödeme güvenli mi? Taksit yapılıyor mu?', 'Ödemeler iyzico altyapısıyla 3D Secure olarak alınır; kart bilgileri Sphere English''e iletilmez. E-kitap ve set alımlarında ödeme tek çekimdir. Kurs ödemelerinde taksit seçenekleri iyzico ödeme sayfasında, karta göre gösterilir.', 'ödeme, güvenli, iyzico, taksit, kredi kartı, 3d secure'),
      (79, 'Ödeme', 'Ödeme yaptım ama e-posta ya da indirme bağlantısı gelmedi.', 'Önce spam ve gereksiz klasörlerine bakılmalı; e-posta info@sphereenglish.com adresinden gelir. Satın alırken yazılan e-posta adresinde yazım hatası olabilir. Gelmediyse satın alırken kullanılan ad ve e-posta info@sphereenglish.com adresine yazılır; bağlantı yeniden gönderilir. Uygulamada hesabı olanlar kitaplarını Kitaplarım bölümünden de açabilir.', 'mail gelmedi, bağlantı gelmedi, indiremiyorum, link, spam'),
      (78, 'Ödeme', 'Fatura kesiliyor mu? Şirket adına fatura alabilir miyim?', 'Evet, her satın alma için fatura düzenlenir. Şirket adına fatura için ödeme formunda kurumsal fatura seçeneğini işaretleyip vergi bilgilerini girmek yeterlidir.', 'fatura, kurumsal fatura, vergi no, e-fatura'),
      (77, 'Ödeme', 'İade ya da iptal mümkün mü?', 'Dijital ürünlerde teslimat, iade ve cayma koşulları şu sayfalarda yazar: https://www.sphereenglish.com/teslimat-iade ve https://www.sphereenglish.com/mesafeli-satis-sozlesmesi. Belirli bir sipariş için info@sphereenglish.com adresine yazılabilir. Koşulları kendi cümlelerinle özetleme; bağlantıyı ver.', 'iade, iptal, cayma, para iadesi'),
      (70, 'Kurumsal', 'Şirketimiz için eğitim nasıl alırız?', 'Kurumsal eğitim şirkete göre planlanır: önce ihtiyaç ve seviye belirlenir, çalışanlar seviyelerine göre birebir ya da en fazla 6 kişilik gruplara ayrılır, dersler sektöre ve role göre uyarlanır, İK ve yöneticilere düzenli ilerleme raporu verilir. Başlamak için demo randevusu alınabilir: https://www.sphereenglish.com/demo ya da iletişim formu doldurulabilir: https://www.sphereenglish.com/iletisim', 'kurumsal, şirket, ekip, çalışan, İK, eğitim programı'),
      (69, 'Kurumsal', 'Kurumsal eğitimin fiyatı nedir?', 'Kurumsal eğitimde liste fiyatı yoktur; fiyat katılımcı sayısına, ders formatına (birebir ya da grup) ve program süresine göre teklifle belirlenir. Tutar, indirim ya da sözleşme şartı söyleme. Teklif için: https://www.sphereenglish.com/iletisim', 'kurumsal fiyat, teklif, kaç para, ücret'),
      (68, 'Kurumsal', 'Ekibimiz için toplu e-kitap alabilir miyiz?', 'Evet. 10 ve üzeri lisans için kurumsal fiyat sunulur ve tek fatura kesilir. Talep için iletişim formu kullanılır: https://www.sphereenglish.com/iletisim', 'toplu alım, lisans, ekip için kitap, çoklu'),
      (60, 'Genel', 'Sertifika veriyor musunuz?', 'Hayır. Sphere English sertifika programı sunmaz ve IELTS, TOEFL gibi resmi dil yeterlilik belgeleri vermez. İlerleme CEFR seviyeleri (A1-C2) üzerinden, seviye sınavları ve raporlarla takip edilir.', 'sertifika, belge, diploma, ielts, toefl'),
      (59, 'Genel', 'Oxford University Press ile ortak mısınız?', 'Hayır. Eğitimlerde Oxford University Press''in yayımladığı müfredat ve kaynaklar kullanılır, ancak Sphere English Oxford University Press''in resmi ortağı ya da temsilcisi değildir ve Oxford adına sertifika vermez.', 'oxford, ortaklık, resmi, onaylı'),
      (58, 'Genel', 'Sınav hazırlığı (IELTS, TOEFL, YDS) ya da çocuklar için İngilizce var mı?', 'Hayır. Sphere English yalnızca İş İngilizcesine odaklanır: toplantı, e-posta, sunum, mülakat, müzakere gibi iş durumları. Sınav hazırlığı ve çocuklara yönelik programlar sunulmaz.', 'ielts, toefl, yds, çocuk, sınav hazırlık, genel ingilizce'),
      (50, 'İletişim', 'Size nasıl ulaşabilirim?', 'E-posta: info@sphereenglish.com · Telefon ve WhatsApp: +90 506 608 58 10 (https://wa.me/905066085810) · İletişim formu: https://www.sphereenglish.com/iletisim', 'iletişim, telefon, whatsapp, mail, ulaşmak')
     ) AS v(sort_order, category, question, answer, keywords)
     WHERE NOT EXISTS (SELECT 1 FROM chatbot_faqs)`,
    // Chatbot konuşmaları (lead capture + analytics)
    `CREATE TABLE IF NOT EXISTS chatbot_conversations (
      id SERIAL PRIMARY KEY,
      session_id TEXT NOT NULL,
      messages JSONB NOT NULL DEFAULT '[]'::JSONB,
      lead_email TEXT,
      lead_name TEXT,
      lead_company TEXT,
      lead_captured_at TIMESTAMP,
      user_agent TEXT,
      ip TEXT,
      referrer TEXT,
      page_url TEXT,
      message_count INTEGER NOT NULL DEFAULT 0,
      is_resolved BOOLEAN NOT NULL DEFAULT false,
      started_at TIMESTAMP NOT NULL DEFAULT NOW(),
      last_message_at TIMESTAMP NOT NULL DEFAULT NOW()
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS chatbot_conversations_session_unique ON chatbot_conversations (session_id)`,
    `CREATE INDEX IF NOT EXISTS chatbot_conversations_lead_idx ON chatbot_conversations (lead_email)`,
    `CREATE INDEX IF NOT EXISTS chatbot_conversations_started_idx ON chatbot_conversations (started_at DESC)`,
    // Eski deploy'lardan kalmış olabilecek versiyonlar için kolon eklemeleri
    `ALTER TABLE chatbot_conversations ADD COLUMN IF NOT EXISTS started_at TIMESTAMP NOT NULL DEFAULT NOW()`,
    `ALTER TABLE chatbot_conversations ADD COLUMN IF NOT EXISTS is_resolved BOOLEAN NOT NULL DEFAULT false`,
    `ALTER TABLE chatbot_conversations ADD COLUMN IF NOT EXISTS message_count INTEGER NOT NULL DEFAULT 0`,

    // ─── Content Articles (Guardian + manuel makale beslemeleri) ─────────────
    `CREATE TABLE IF NOT EXISTS content_articles (
      id SERIAL PRIMARY KEY,
      source VARCHAR(50) NOT NULL,               -- 'guardian', 'hbr', 'manual', ...
      external_id VARCHAR(500),                  -- Guardian article id (nullable manuel için)
      url TEXT NOT NULL,
      title TEXT NOT NULL,
      subtitle TEXT,
      snippet TEXT,                              -- API'den gelen trail/standfirst
      body_html TEXT,                            -- makale gövdesi (mümkünse)
      body_text TEXT,                            -- düz metin (aramalar için)
      word_count INTEGER,
      image_url TEXT,
      author VARCHAR(300),
      original_section VARCHAR(100),             -- Guardian section (business/technology)
      published_at TIMESTAMPTZ,

      -- LLM enrichment
      tr_summary TEXT,                           -- 3 satır Türkçe özet
      cefr_level VARCHAR(4),                     -- A2, B1, B2, C1, C2
      category VARCHAR(30),                      -- finance/tech/leadership/negotiation/general
      key_vocab JSONB,                           -- [{"word":"...", "meaning_tr":"...", "context":"..."}]
      tags TEXT[] DEFAULT '{}',

      status VARCHAR(20) NOT NULL DEFAULT 'draft', -- draft / published / archived / failed
      admin_notes TEXT,
      enriched_at TIMESTAMPTZ,
      published_admin_at TIMESTAMPTZ,            -- admin publish tarihi
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS content_articles_source_ext_unique
       ON content_articles (source, external_id) WHERE external_id IS NOT NULL`,
    `CREATE INDEX IF NOT EXISTS content_articles_status_idx ON content_articles (status, published_admin_at DESC)`,
    `CREATE INDEX IF NOT EXISTS content_articles_category_level_idx ON content_articles (category, cefr_level, status)`,
    `CREATE INDEX IF NOT EXISTS content_articles_published_idx ON content_articles (published_at DESC)`,

    // Ingestion log — her cron run için özet
    `CREATE TABLE IF NOT EXISTS content_ingestion_log (
      id SERIAL PRIMARY KEY,
      source VARCHAR(50) NOT NULL,
      run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      fetched_count INTEGER DEFAULT 0,
      new_count INTEGER DEFAULT 0,
      enriched_count INTEGER DEFAULT 0,
      error_count INTEGER DEFAULT 0,
      duration_ms INTEGER,
      details JSONB
    )`,
    `CREATE INDEX IF NOT EXISTS content_ingestion_log_source_idx ON content_ingestion_log (source, run_at DESC)`,

    // Kullanıcı save + interaction (Faz 2 için de hazır)
    `CREATE TABLE IF NOT EXISTS user_saved_articles (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      article_id INTEGER NOT NULL REFERENCES content_articles(id) ON DELETE CASCADE,
      saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      note TEXT,
      PRIMARY KEY (user_id, article_id)
    )`,
    `CREATE INDEX IF NOT EXISTS user_saved_articles_user_idx ON user_saved_articles (user_id, saved_at DESC)`,

    `CREATE TABLE IF NOT EXISTS article_interactions (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      article_id INTEGER NOT NULL REFERENCES content_articles(id) ON DELETE CASCADE,
      action VARCHAR(20) NOT NULL,               -- view / like / save / dismiss / complete_read
      metadata JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS article_interactions_user_idx ON article_interactions (user_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS article_interactions_article_idx ON article_interactions (article_id, action)`,

    // ─── User Mistakes (merkezi hata hafızası) ───────────────────────────────
    `CREATE TABLE IF NOT EXISTS user_mistakes (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      mistake_type VARCHAR(30) NOT NULL,         -- grammar/vocab/pronunciation/collocation/spelling/register/other
      wrong_text TEXT NOT NULL,                  -- kullanıcının söylediği/yazdığı yanlış
      correct_text TEXT,                         -- doğrusu (biliniyorsa)
      explanation TEXT,                          -- Türkçe kısa açıklama (kural + neden)
      context TEXT,                              -- hatanın geçtiği cümle/durum
      source_module VARCHAR(40) NOT NULL,        -- placement_test / ai_tutor / grammar_coach / writing_coach / pronunciation / quiz / speaking_scene
      source_ref VARCHAR(100),                   -- ilgili record id/slug
      cefr_tag VARCHAR(4),                       -- hangi seviyeye ait (A2..C2)
      tags TEXT[] DEFAULT '{}',                  -- ['past-simple','articles','collocation-verb-noun']
      occurrence_count INTEGER NOT NULL DEFAULT 1,
      first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      resolved_at TIMESTAMPTZ,                   -- kullanıcı bunu "anladım" işaretledi
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS user_mistakes_user_idx ON user_mistakes (user_id, last_seen_at DESC)`,
    `CREATE INDEX IF NOT EXISTS user_mistakes_user_type_idx ON user_mistakes (user_id, mistake_type, resolved_at)`,
    `CREATE INDEX IF NOT EXISTS user_mistakes_source_idx ON user_mistakes (user_id, source_module, source_ref)`,

    // AI Tutor konuşmalarında mistake extraction işlendi mi işareti
    `ALTER TABLE ai_tutor_conversations ADD COLUMN IF NOT EXISTS mistakes_extracted_at TIMESTAMPTZ`,

    // Haftalık rapor log — kime, ne zaman gönderildi
    `CREATE TABLE IF NOT EXISTS weekly_reports_sent (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      week_start DATE NOT NULL,                  -- pazartesi
      sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      summary JSONB NOT NULL,                    -- rendered data (frontend'de tekrar göstermek için)
      email_sent BOOLEAN NOT NULL DEFAULT FALSE,
      UNIQUE (user_id, week_start)
    )`,
    `CREATE INDEX IF NOT EXISTS weekly_reports_user_idx ON weekly_reports_sent (user_id, week_start DESC)`,

    // ─── Dictionary Cache (Free Dictionary + GPT TR çevirisi) ────────────────
    `CREATE TABLE IF NOT EXISTS dictionary_cache (
      id SERIAL PRIMARY KEY,
      word VARCHAR(200) NOT NULL,                -- normalize: lowercase
      tr_translation TEXT,                       -- GPT'den TR (kısa, 1-3 kelime)
      phonetic VARCHAR(120),                     -- /ˈsɜːkəl/
      audio_url TEXT,
      definitions JSONB,                         -- [{"pos":"noun","meaning":"...","example":"..."}]
      source VARCHAR(30) NOT NULL,               -- 'free_dict' | 'gpt' | 'both' | 'not_found'
      fetch_count INTEGER NOT NULL DEFAULT 1,
      last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS dictionary_cache_word_unique ON dictionary_cache (word)`,
    `CREATE INDEX IF NOT EXISTS dictionary_cache_used_idx ON dictionary_cache (last_used_at DESC)`,

    // ─── Kariyer & Motivasyon Content (Video + Podcast) ─────────────────────
    // Kaynak listesi (admin panelden yönetilir — RSS URL)
    `CREATE TABLE IF NOT EXISTS career_sources (
      id SERIAL PRIMARY KEY,
      slug VARCHAR(120) NOT NULL UNIQUE,        -- 'ted', 'hbr-ideacast', ...
      name VARCHAR(200) NOT NULL,               -- 'TED', 'HBR IdeaCast'
      source_type VARCHAR(20) NOT NULL,         -- 'video' | 'podcast'
      language VARCHAR(4) NOT NULL DEFAULT 'en',
      feed_url TEXT NOT NULL,                   -- RSS/Atom URL
      site_url TEXT,                            -- kanal/show ana sayfası
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      last_fetched_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,

    // İçerik itemları (video/podcast episode)
    `CREATE TABLE IF NOT EXISTS career_content (
      id SERIAL PRIMARY KEY,
      source_id INTEGER REFERENCES career_sources(id) ON DELETE SET NULL,
      source_slug VARCHAR(120),                 -- redundant ama admin filter için
      source_type VARCHAR(20) NOT NULL,         -- 'video' | 'podcast'
      external_id VARCHAR(500),                 -- RSS guid / video id
      url TEXT NOT NULL,
      audio_url TEXT,                           -- podcast enclosure (mp3)
      title TEXT NOT NULL,
      description TEXT,
      thumbnail_url TEXT,
      author VARCHAR(300),                      -- kanal/show adı
      duration_sec INTEGER,
      language VARCHAR(4) NOT NULL DEFAULT 'en',
      published_at TIMESTAMPTZ,

      -- LLM enrichment
      tr_summary TEXT,                          -- 2-3 satır Türkçe özet
      category VARCHAR(40),                     -- career/motivation/entrepreneurship/leadership/productivity
      tags TEXT[] DEFAULT '{}',

      status VARCHAR(20) NOT NULL DEFAULT 'draft',
      admin_notes TEXT,
      enriched_at TIMESTAMPTZ,
      published_admin_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS career_content_source_ext_uniq
       ON career_content (source_id, external_id) WHERE external_id IS NOT NULL`,
    `CREATE INDEX IF NOT EXISTS career_content_status_idx ON career_content (status, published_at DESC)`,
    `CREATE INDEX IF NOT EXISTS career_content_type_lang_idx ON career_content (source_type, language, status)`,

    // ─── Word of the Day (Merriam-Webster RSS + GPT TR) ─────────────────────
    `CREATE TABLE IF NOT EXISTS daily_words (
      id SERIAL PRIMARY KEY,
      word VARCHAR(120) NOT NULL,
      phonetic VARCHAR(120),
      part_of_speech VARCHAR(40),
      definition_en TEXT,
      example_en TEXT,
      tr_meaning TEXT,                          -- GPT ile Türkçe çeviri
      tr_note TEXT,                             -- kısa kullanım notu
      source VARCHAR(60) DEFAULT 'merriam-webster',
      source_url TEXT,
      published_at DATE NOT NULL,               -- yayınlanma günü (YYYY-MM-DD)
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS daily_words_date_uniq ON daily_words (published_at)`,
    `CREATE INDEX IF NOT EXISTS daily_words_word_idx ON daily_words (LOWER(word))`,

    // ─── User Sector (kişiselleştirme) ─────────────────────────────────────
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS sector VARCHAR(60)`,

    // ─── Course orders — iyzico_payment_id (Iyzico'nun döndürdüğü ödeme id) ──
    // Refund/dispute/reconciliation için gerekli. Www callback activate ederken doldurur.
    `ALTER TABLE course_orders ADD COLUMN IF NOT EXISTS iyzico_payment_id VARCHAR(100)`,

    // ─── Course orders — fatura adresi (Iyzico Auth + e-Arşiv için gerçek adres) ──
    `ALTER TABLE course_orders ADD COLUMN IF NOT EXISTS billing_address TEXT`,
    `ALTER TABLE course_orders ADD COLUMN IF NOT EXISTS billing_city VARCHAR(60)`,
    `ALTER TABLE course_orders ADD COLUMN IF NOT EXISTS billing_district VARCHAR(60)`,
    `ALTER TABLE course_orders ADD COLUMN IF NOT EXISTS billing_postal_code VARCHAR(10)`,

    // ─── Invoice drafts — admin panelden manuel fatura taslakları ──────
    // Luca'ya gitmeden önce admin gözden geçirir, onaylayınca "Kes" edilir.
    `CREATE TABLE IF NOT EXISTS invoice_drafts (
      id SERIAL PRIMARY KEY,
      input_json JSONB NOT NULL,
      buyer_name VARCHAR(200),
      buyer_email VARCHAR(200),
      product_name VARCHAR(300),
      amount_kurus INTEGER,
      created_by INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      issued_at TIMESTAMPTZ,
      issued_invoice_id INTEGER
    )`,
    `CREATE INDEX IF NOT EXISTS invoice_drafts_pending_idx ON invoice_drafts (created_at DESC) WHERE issued_at IS NULL`,

    // ─── Courses (Admin CRUD katalog) ─────────────────────────────────
    // E-kitap gibi admin panelden yönetilebilir kurs kataloğu.
    // course-orders bu tablodan slug ile programme çeker.
    `CREATE TABLE IF NOT EXISTS marketing_courses (
      id SERIAL PRIMARY KEY,
      slug VARCHAR(60) NOT NULL UNIQUE,
      title VARCHAR(200) NOT NULL,
      title_en VARCHAR(200),
      subtitle TEXT,
      description TEXT,
      level VARCHAR(20),
      level_badge VARCHAR(30),
      level_cefr VARCHAR(20),
      level_audience VARCHAR(120),
      duration_weeks INTEGER DEFAULT 4,
      duration_label VARCHAR(200),
      price_kurus INTEGER NOT NULL,
      price_display VARCHAR(30),
      -- İçerik JSON alanları
      weeks JSONB NOT NULL DEFAULT '[]'::jsonb,
      audience JSONB NOT NULL DEFAULT '[]'::jsonb,
      related_ebook_slugs TEXT[] DEFAULT '{}',
      -- Aktif cohort bilgisi
      cohort_status VARCHAR(20) NOT NULL DEFAULT 'waitlist',
      cohort_start_date DATE,
      cohort_start_display VARCHAR(120),
      cohort_capacity INTEGER DEFAULT 6,
      cohort_registrations INTEGER DEFAULT 0,
      -- SEO
      seo_title VARCHAR(200),
      seo_description TEXT,
      -- Yönetim
      is_active BOOLEAN NOT NULL DEFAULT true,
      sort_order INTEGER DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS marketing_courses_active_sort_idx ON marketing_courses(is_active, sort_order, id)`,
    `CREATE INDEX IF NOT EXISTS marketing_courses_slug_idx ON marketing_courses(slug)`,

    // level_slug — URL parameter için (www /is-ingilizcesi-kursu/[levelSlug])
    // slug (foundation/diplomacy) = payment identifier; level_slug (a1-a2/b1-b2) = URL identifier
    `ALTER TABLE marketing_courses ADD COLUMN IF NOT EXISTS level_slug VARCHAR(30)`,
    `CREATE INDEX IF NOT EXISTS marketing_courses_level_slug_idx ON marketing_courses(level_slug)`,
    `UPDATE marketing_courses SET level_slug = 'a1-a2' WHERE slug = 'foundation' AND (level_slug IS NULL OR level_slug = '')`,
    `UPDATE marketing_courses SET level_slug = 'b1-b2' WHERE slug = 'diplomacy' AND (level_slug IS NULL OR level_slug = '')`,

    // Cohort ön-kayıt rozet metni — admin panelden per-course editable
    // (Card'da "EYLÜL ÖN KAYIT" pill'i — dönem değişince buradan güncelle)
    `ALTER TABLE marketing_courses ADD COLUMN IF NOT EXISTS cohort_waitlist_label VARCHAR(60) DEFAULT 'Eylül Ön Kayıt'`,
    `UPDATE marketing_courses SET cohort_waitlist_label = 'Eylül Ön Kayıt' WHERE cohort_waitlist_label IS NULL`,

    // ─── Seed initial 2 courses (idempotent — ON CONFLICT DO NOTHING) ──
    `INSERT INTO marketing_courses (
      slug, title, title_en, subtitle, description,
      level, level_badge, level_cefr, level_audience,
      duration_weeks, duration_label,
      price_kurus, price_display,
      weeks, audience, related_ebook_slugs,
      cohort_status, cohort_start_display, cohort_capacity,
      seo_title, seo_description,
      is_active, sort_order
    ) VALUES (
      'foundation',
      'İş İngilizcesine Sıfırdan Başla',
      'Business English Foundation',
      'İş hayatında İngilizce iletişim kurmaya yeni başlayan profesyoneller için.',
      'A1–A2 seviyesindeki profesyoneller için 4 haftalık, canlı grup programı. Sıfırdan başlayarak günlük iş İngilizcesinde ihtiyaç duyduğunuz kalıpları, tanışmaları, e-postaları, telefon görüşmelerini ve toplantı planlamasını gerçek iş senaryoları üzerinden öğrenirsiniz.',
      'A1-A2', 'Seviye 1', 'A1 – A2', 'Yeni başlayanlar için',
      4, '4 Hafta · 60 dk · Haftada 1 canlı ders',
      499900, '4.999 TL',
      '[
        {"n": 1, "title": "Kurumsal Kimlik ve İlk Tanışmalar", "desc": "Tanıtım, iletişim bilgileri ve tanışma e-postaları."},
        {"n": 2, "title": "Günlük İş Akışı ve Talepler", "desc": "Bilgi istemek, yardım talep etmek ve nazik iletişim kurmak."},
        {"n": 3, "title": "Toplantı Planlama ve Zaman Yönetimi", "desc": "Toplantı saatlerini planlamak, uygunluk bildirmek ve takvim yanıtları."},
        {"n": 4, "title": "Telefon Görüşmeleri ve Mesaj Yönetimi", "desc": "Telefonu açmak, mesaj almak ve notları iletmek."}
      ]'::jsonb,
      '["İş hayatında İngilizceyi ilk kez düzenli kullanacaklar","Basit e-posta ve tanışma cümlelerinde takılanlar","İngilizce toplantı davetlerine cevap vermekte zorlananlar","Yurt dışı meslektaşlarla telefonda temel iletişim kuramayanlar"]'::jsonb,
      ARRAY['kurumsal-iletisim-toplantilar'],
      'waitlist', 'Eylül 2026''nın ilk haftası', 6,
      'A1-A2 İş İngilizcesi Kursu | Business English Foundation',
      'İş İngilizcesine sıfırdan başlayın. A1-A2 profesyoneller için 4 haftalık online Business English programı.',
      true, 1
    ) ON CONFLICT (slug) DO NOTHING`,

    `INSERT INTO marketing_courses (
      slug, title, title_en, subtitle, description,
      level, level_badge, level_cefr, level_audience,
      duration_weeks, duration_label,
      price_kurus, price_display,
      weeks, audience, related_ebook_slugs,
      cohort_status, cohort_start_display, cohort_capacity,
      seo_title, seo_description,
      is_active, sort_order
    ) VALUES (
      'diplomacy',
      'Toplantıyı Sen Yönet',
      'Corporate Diplomacy & Crisis Management',
      'Toplantılarda söz almak, kriz yönetmek, diplomatik iletişim kurmak ve etki yaratmak için.',
      'B1–B2 seviyesindeki orta ve üst düzey profesyoneller için 4 haftalık, canlı grup programı. Toplantı yönetiminden zorlu mülakatlara, kriz e-postalarından ikna konuşmalarına kadar profesyonel etki alanınızı genişletecek stratejik iletişim becerilerini gerçek iş senaryoları üzerinden geliştirin.',
      'B1-B2', 'Seviye 2', 'B1 – B2', 'Orta seviye ve üstü',
      4, '4 Hafta · 60 dk · Haftada 1 canlı ders',
      499900, '4.999 TL',
      '[
        {"n": 1, "title": "Profesyonel İmaj ve Zorlu Mülakatlar", "desc": "STAR yöntemi, zorlu sorulara stratejik ve etkili yanıtlar."},
        {"n": 2, "title": "Toplantı Yönetimi ve Kararlı İletişim", "desc": "Söz almak, profesyonel şekilde söz kesmek, karşıt görüşleri yönetmek ve toplantıya yön vermek."},
        {"n": 3, "title": "Kriz E-postaları ve Diplomatik İletişim", "desc": "Kötü haber verme, diplomatik ''hayır'' deme ve kriz anlarında iletişim."},
        {"n": 4, "title": "İkna Teknikleri ve Paydaş Yönetimi", "desc": "Fikir satma, ikna konuşmaları ve paydaşları etkileme."}
      ]'::jsonb,
      '["Uluslararası toplantılarda söz alıp yön vermek isteyenler","Diplomatik hayır demeyi öğrenmek isteyen yöneticiler","Kriz anlarında etkili iletişim kurması gereken profesyoneller","Zorlu mülakatlarda STAR yöntemiyle güçlü cevaplar vermek isteyenler","Yurt dışı paydaşlarla ikna konuşmaları yapan satış, satınalma, yönetim ekipleri"]'::jsonb,
      ARRAY['kurumsal-iletisim-toplantilar','liderlik-insan-kaynaklari-kuresel-operasyonlar','kurumsal-strateji-finansal-analiz-risk-yonetimi','pazarlama-satis-musteri-iliskileri'],
      'waitlist', 'Eylül 2026''nın ilk haftası', 6,
      'B1-B2 İş İngilizcesi Kursu | Toplantı ve İletişim',
      'B1-B2 profesyoneller için 4 haftalık online İş İngilizcesi programı. Toplantı yönetimi, kriz iletişimi, ikna teknikleri ve zorlu mülakatlar.',
      true, 2
    ) ON CONFLICT (slug) DO NOTHING`,

    // content_articles'a podcast audio + duration kolonları
    // content_type değerleri: 'article' | 'podcast' | 'video'
    `ALTER TABLE content_articles ADD COLUMN IF NOT EXISTS audio_url TEXT`,
    `ALTER TABLE content_articles ADD COLUMN IF NOT EXISTS duration_sec INTEGER`,
    `ALTER TABLE content_articles ADD COLUMN IF NOT EXISTS content_type VARCHAR(20) DEFAULT 'article'`,

    // ─── Points Events (audit log + daily cap) ─────────────────────────
    `CREATE TABLE IF NOT EXISTS points_events (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source VARCHAR(60) NOT NULL,               -- login/article_view/scene_turn/dictionary_click/...
      amount INTEGER NOT NULL,
      ref_id VARCHAR(120),                       -- ilgili record id (article_id, scene_id, vs)
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS points_events_user_date_idx ON points_events (user_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS points_events_user_source_daily_idx ON points_events (user_id, source, (created_at::date))`,

    // Ingestion log
    `CREATE TABLE IF NOT EXISTS career_ingestion_log (
      id SERIAL PRIMARY KEY,
      run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      fetched_count INTEGER DEFAULT 0,
      new_count INTEGER DEFAULT 0,
      enriched_count INTEGER DEFAULT 0,
      error_count INTEGER DEFAULT 0,
      duration_ms INTEGER,
      details JSONB
    )`,

    // ─── Seed kaynaklar ────────────────────────────────────────────
    `INSERT INTO career_sources (slug, name, source_type, language, feed_url, site_url) VALUES
      ('ted-talks',        'TED',                        'video',   'en', 'https://www.youtube.com/feeds/videos.xml?channel_id=UCAuUUnT6oDeKwE6v1NGQxug', 'https://www.youtube.com/@TED'),
      ('ted-ed',           'TED-Ed',                     'video',   'en', 'https://www.youtube.com/feeds/videos.xml?channel_id=UCsooa4yRKGN_zEE8iknghZA', 'https://www.youtube.com/@TEDEd'),
      ('hbr-youtube',      'Harvard Business Review',    'video',   'en', 'https://www.youtube.com/feeds/videos.xml?channel_id=UCw2GRGY0qeTMzP2acy9wong', 'https://www.youtube.com/@harvardbusinessreview'),
      ('yc',               'Y Combinator',               'video',   'en', 'https://www.youtube.com/feeds/videos.xml?channel_id=UCcefcZRL2oaA_uBNeo5UOWg', 'https://www.youtube.com/@ycombinator'),
      ('talks-at-google',  'Talks at Google',            'video',   'en', 'https://www.youtube.com/feeds/videos.xml?channel_id=UCbmNph6atAoGfqLoCL_duAg', 'https://www.youtube.com/@TalksAtGoogle'),
      ('simon-sinek',      'Simon Sinek',                'video',   'en', 'https://www.youtube.com/feeds/videos.xml?channel_id=UCPHz3ynqIcQK5ByPuXKI7wg', 'https://www.youtube.com/@simonsinek'),
      ('ali-abdaal',       'Ali Abdaal',                 'video',   'en', 'https://www.youtube.com/feeds/videos.xml?channel_id=UCoOae5nYA7VqaXzerajD0lg', 'https://www.youtube.com/@aliabdaal'),
      ('baris-ozcan',      'Barış Özcan',                'video',   'tr', 'https://www.youtube.com/feeds/videos.xml?channel_id=UCzo9pWtNaFxxxNVLXVJmedg', 'https://www.youtube.com/@BarisOzcan'),
      ('hbr-ideacast',     'HBR IdeaCast',               'podcast', 'en', 'https://feeds.harvardbusiness.org/harvardbusiness/ideacast', 'https://hbr.org/podcasts/ideacast'),
      ('how-i-built-this', 'How I Built This',           'podcast', 'en', 'https://feeds.npr.org/510313/podcast.xml', 'https://www.npr.org/podcasts/510313/how-i-built-this'),
      ('diary-of-a-ceo',   'The Diary Of A CEO',         'podcast', 'en', 'https://feeds.megaphone.fm/thediaryofaceo', 'https://stevenbartlett.com/the-diary-of-a-ceo/'),
      ('worklife',         'WorkLife with Adam Grant',   'podcast', 'en', 'https://feeds.simplecast.com/xL3nlBnj', 'https://www.adamgrant.net/podcast/'),
      ('masters-of-scale', 'Masters of Scale',           'podcast', 'en', 'https://feeds.megaphone.fm/mastersofscale', 'https://mastersofscale.com/')
    ON CONFLICT (slug) DO NOTHING`,

    // ─── Yardım Merkezi (help center) ──────────────────────────────
    `CREATE TABLE IF NOT EXISTS help_categories (
      id SERIAL PRIMARY KEY,
      slug VARCHAR(80) NOT NULL UNIQUE,
      title VARCHAR(120) NOT NULL,
      description TEXT,
      icon VARCHAR(40),
      audience VARCHAR(20) NOT NULL DEFAULT 'all',
      sort_order INTEGER NOT NULL DEFAULT 100,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE TABLE IF NOT EXISTS help_articles (
      id SERIAL PRIMARY KEY,
      category_id INTEGER REFERENCES help_categories(id) ON DELETE SET NULL,
      slug VARCHAR(120) NOT NULL UNIQUE,
      title VARCHAR(200) NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      body_md TEXT NOT NULL DEFAULT '',
      audience VARCHAR(20) NOT NULL DEFAULT 'all',
      tags TEXT[] NOT NULL DEFAULT '{}',
      is_published BOOLEAN NOT NULL DEFAULT false,
      sort_order INTEGER NOT NULL DEFAULT 100,
      view_count INTEGER NOT NULL DEFAULT 0,
      helpful_yes INTEGER NOT NULL DEFAULT 0,
      helpful_no INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS help_articles_cat_idx ON help_articles(category_id, is_published, sort_order)`,
    // Tam metin arama (basit 'simple' sözlük — Türkçe için kök bulma yok ama ek/önek eşleşir; ILIKE ile birlikte kullanılır)
    `CREATE INDEX IF NOT EXISTS help_articles_fts_idx ON help_articles
       USING GIN (to_tsvector('simple', coalesce(title,'') || ' ' || coalesce(summary,'') || ' ' || coalesce(body_md,'')))`,
    `CREATE TABLE IF NOT EXISTS help_article_feedback (
      id SERIAL PRIMARY KEY,
      article_id INTEGER NOT NULL REFERENCES help_articles(id) ON DELETE CASCADE,
      user_id INTEGER,
      voter_hash VARCHAR(64) NOT NULL,
      helpful BOOLEAN NOT NULL,
      comment TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS help_feedback_unique_idx ON help_article_feedback(article_id, voter_hash)`,
    `CREATE TABLE IF NOT EXISTS help_search_log (
      id SERIAL PRIMARY KEY,
      query VARCHAR(200) NOT NULL,
      result_count INTEGER NOT NULL DEFAULT 0,
      source VARCHAR(20) NOT NULL DEFAULT 'app',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS help_search_log_created_idx ON help_search_log(created_at DESC)`,

    // ─── Lara ile Ders (AI öğretmen — sesli, yönlendirmeli dersler) ─────────
    `CREATE TABLE IF NOT EXISTS tutor_lessons (
      id SERIAL PRIMARY KEY,
      slug VARCHAR(120) NOT NULL UNIQUE,
      title VARCHAR(200) NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      category VARCHAR(30) NOT NULL DEFAULT 'ofis',
      level_min VARCHAR(2) NOT NULL DEFAULT 'A2',
      level_max VARCHAR(2) NOT NULL DEFAULT 'C1',
      sectors TEXT[] NOT NULL DEFAULT '{}',
      est_minutes INTEGER NOT NULL DEFAULT 6,
      intro_tr TEXT NOT NULL DEFAULT '',
      outro_tr TEXT NOT NULL DEFAULT '',
      steps JSONB NOT NULL DEFAULT '[]'::jsonb,
      is_published BOOLEAN NOT NULL DEFAULT true,
      sort_order INTEGER NOT NULL DEFAULT 100,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE TABLE IF NOT EXISTS tutor_lesson_sessions (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      lesson_id INTEGER REFERENCES tutor_lessons(id) ON DELETE SET NULL,
      kind VARCHAR(12) NOT NULL DEFAULT 'library',      -- library | personal
      lesson_snapshot JSONB NOT NULL,                   -- ders o anki hâli (admin sonradan düzenlese de oturum bozulmaz)
      current_step INTEGER NOT NULL DEFAULT 0,
      step_attempts INTEGER NOT NULL DEFAULT 0,
      status VARCHAR(12) NOT NULL DEFAULT 'active',     -- active | completed | abandoned
      turns INTEGER NOT NULL DEFAULT 0,
      voice_turns INTEGER NOT NULL DEFAULT 0,
      corrections INTEGER NOT NULL DEFAULT 0,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_turn_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      finished_at TIMESTAMPTZ
    )`,
    `CREATE INDEX IF NOT EXISTS tutor_lesson_sessions_user_idx ON tutor_lesson_sessions(user_id, started_at DESC)`,
    `CREATE INDEX IF NOT EXISTS tutor_lesson_sessions_lesson_idx ON tutor_lesson_sessions(lesson_id, status)`,
    `CREATE TABLE IF NOT EXISTS tutor_lesson_turns (
      id SERIAL PRIMARY KEY,
      session_id INTEGER NOT NULL REFERENCES tutor_lesson_sessions(id) ON DELETE CASCADE,
      role VARCHAR(10) NOT NULL,                        -- merve | user
      text TEXT NOT NULL,
      input_mode VARCHAR(10),                           -- voice | text (yalnız user)
      step_index INTEGER NOT NULL DEFAULT 0,
      meta JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS tutor_lesson_turns_session_idx ON tutor_lesson_turns(session_id, id)`,
    // Adımlardan sonra "gerçek konuşma" (rol yapma) bölümü
    `ALTER TABLE tutor_lesson_sessions ADD COLUMN IF NOT EXISTS phase VARCHAR(12) NOT NULL DEFAULT 'steps'`,
    `ALTER TABLE tutor_lesson_sessions ADD COLUMN IF NOT EXISTS roleplay_turns INTEGER NOT NULL DEFAULT 0`,
  ];
  for (const sql of migrations) {
    try {
      await pool.query(sql);
      logger.info({ sql: sql.slice(0, 60) }, "Startup migration applied");
    } catch (err: any) {
      logger.warn({ sql: sql.slice(0, 60), err: err.message }, "Startup migration skipped");
    }
  }
}
