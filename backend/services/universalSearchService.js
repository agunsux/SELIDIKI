// services/universalSearchService.js
/**
 * UniversalSearchService — Single-Box Universal Fraud & Threat-Intel Search Engine.
 *
 * Automatically detects and checks:
 *  1. Indonesian Bank / E-Wallet Account (`BCA 1234567890`, `DANA 0812...`)
 *  2. Indonesian Phone Number (`0812...`, `+62811...`)
 *  3. Full URL, Domain, or IPv4 (`https://...`, `evil.shop`, `1.117.74.144`)
 *  4. Illegal Financial Entity / App Name (`Smart Wallet`, `Dana Siap`, `GPUCore`, `Pangkalan Gadai`) — OJK Satgas PASTI
 *  5. Forwarded / Free-form Chat Text (local rule engine + embedded URL/domain + OJK entity + phone/bank checks)
 *
 * Strictly enforces:
 *  - Non-definitive, source-attributed risk language (UU PDP & anti-defamation safety)
 *  - Neutral 0-match status: "Belum ada laporan tercatat — tetap waspada."
 *  - Strict DI: routes -> services -> repositories -> sqliteDb
 */
const { v4: uuidv4 } = require('uuid');
const { threatIntelRepo } = require('../repositories');
const EntityNormalizer = require('../utils/entityNormalizer');
const EntityCheckService = require('./entityCheckService');
const ScamAnalyzerService = require('./scamAnalyzerService');
const SocialEngineeringService = require('./socialEngineeringService');
const verifiedService = require('./verifiedEntityService');
const liveVerifier = require('./liveUrlVerifierService');
const urlShield = require('./urlShieldService');
const { scoreToRiskLabel, buildDisplayMessage, getDisputeUrl } = require('../utils/riskLabels');
const { ValidationError, UnprocessableEntityError } = require('../utils/errors');

const MAX_QUERY_LENGTH = 10_000;

const DIRECT_BANK_REGEX =
  /^(?:cek\s+)?(?:bank\s+)?(BCA|BRI|BNI|MANDIRI|BSI|BTN|CIMB(?:\s+NIAGA)?|PERMATA|SEABANK|BANK\s+JAGO|JAGO|NEO(?:BANK)?|BLU|DANAMON|OCBC(?:\s+NISP)?|PANIN|MEGA|DANA|OVO|GOPAY|GO-PAY|SHOPEEPAY|SPAY|LINKAJA|ISAKU|SAKU)[\s:\-]+([0-9][0-9\s\-\.\(\)]{4,24}[0-9])$/i;
const DIRECT_PHONE_REGEX = /^(?:cek\s+)?((?:\+62|62|0)[2-9][0-9\s\-\.\(\)]{6,18}[0-9])$/i;
const DIRECT_URL_REGEX = /^(?:hxxps?:\/\/|https?:\/\/)[^\s]+$/i;
const DIRECT_DOMAIN_OR_IP_REGEX =
  /^(?:(?:\d{1,3}\.){3}\d{1,3}|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+)(?:\/[^\s]*)?$/i;
const EMBEDDED_URL_REGEX = /(?:hxxps?:\/\/|https?:\/\/)[^\s<>"']+/gi;
const EMBEDDED_BARE_DOMAIN_REGEX =
  /\b([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:xyz|top|site|shop|click|cfd|icu|buzz|info|online|live|vip|club|tk|ml|ga|cf|id|com|net|org)(?:\/[^\s<>"']*)?)\b/gi;

const SOURCE_LABELS = Object.freeze({
  phishtank: 'PhishTank Verified',
  cert_pl_phishing: 'CERT.PL Warning List',
  ojk_satgas_pasti: 'OJK Satgas PASTI',
  bappebti_illegal: 'Bappebti / Kemendag',
  social_public_x: 'Laporan Publik Media Sosial (Belum Terverifikasi)',
  curated_seed: 'Kurasi Publik',
  community: 'Laporan Komunitas',
  google_web_risk: 'Google Web Risk',
  urlscan_public: 'URLScan.io Public (Domain Search)',
});

const SOURCE_TYPE_LABELS = Object.freeze({
  regulatory_list: 'Daftar Otoritas Resmi Indonesia',
  threat_feed: 'Umpan Intelijen Ancaman Publik (Otomatis)',
  auto_extracted: 'Ekstraksi Publik Media Sosial (≥3 Akun Unik, Belum Terverifikasi Resmi)',
  curated_seed: 'Kurasi Publik (Antrean Moderasi)',
  community: 'Laporan Komunitas Terverifikasi',
});

const CATEGORY_LABELS = threatIntelRepo.constructor.CATEGORY_LABELS || {};

function formatMatchItem(entity) {
  return {
    id: entity.id,
    type: entity.entityType,
    display: entity.maskedDisplay,
    category: entity.primaryCategory || 'other',
    categoryLabel: CATEGORY_LABELS[entity.primaryCategory] || entity.primaryCategory || 'Lainnya',
    riskScore: entity.riskScore,
    source: entity.sourceName || 'community',
    sourceLabel: SOURCE_LABELS[entity.sourceName] || entity.sourceName || 'SELIDIKI',
    sourceType: entity.sourceType || 'community',
    scope: entity.sourceType === 'threat_feed' ? 'global_threat_intel' : 'indonesia_local',
    sourceTypeLabel: SOURCE_TYPE_LABELS[entity.sourceType] || 'Data Publik',
    externalRef: entity.externalRef || null,
    lastSeenAt: entity.lastSeenAt || null,
    matchQuality: entity.matchQuality || 'EXACT',
  };
}

function buildSourceAttributedMessage(detectedType, matches, fallbackScore, disputeStatus = 'NONE') {
  if (!matches || matches.length === 0) {
    const label = scoreToRiskLabel(fallbackScore);
    if (detectedType === 'ILLEGAL_ENTITY' && label === 'BELUM_ADA_LAPORAN') {
      return 'Belum ada laporan tercatat — tetap waspada. Nama entitas belum ditemukan pada daftar terindeks; tetap pastikan legalitas melalui Kontak OJK 157 atau ojk.go.id.';
    }
    return buildDisplayMessage(label, disputeStatus);
  }

  const primary = matches[0];
  if (primary.source === 'bappebti_illegal') {
    return 'Indikator ini tercantum dalam rilis pemblokiran Bappebti/Kemendag pada periode yang dirujuk. Ini bukan putusan pengadilan; periksa rilis dan status terbaru sebelum bertransaksi.';
  }
  if (primary.source === 'ojk_satgas_pasti' || primary.sourceType === 'regulatory_list') {
    if (detectedType === 'URL_DOMAIN') return `Alamat yang diperiksa cocok dengan indikator dalam lampiran OJK Satgas PASTI (${primary.categoryLabel}). Temuan ini tidak menetapkan legalitas platform secara keseluruhan.`;
    return `Terindikasi cocok dengan entitas tanpa izin pada daftar OJK Satgas PASTI (${primary.categoryLabel}). Informasi ini bersumber dari rilis pengawasan publik OJK, bukan putusan pengadilan — konfirmasi legalitas resmi melalui Kontak OJK 157 atau ojk.go.id.`;
  }
  if (['phishtank', 'cert_pl_phishing'].includes(primary.source)) {
    return `Terdeteksi kecocokan pada umpan intelijen phishing publik aktif (${primary.sourceLabel}). Hindari membuka tautan atau memasukkan OTP, PIN, maupun kata sandi.`;
  }
  return buildDisplayMessage(scoreToRiskLabel(Math.max(fallbackScore, primary.riskScore)), disputeStatus);
}

function extractUrlsFromText(text) {
  const candidates = new Set();
  EMBEDDED_URL_REGEX.lastIndex = 0;
  let m;
  while ((m = EMBEDDED_URL_REGEX.exec(text)) !== null) {
    const cleaned = m[0].replace(/[),.;!?]+$/, '');
    if (cleaned) candidates.add(cleaned);
    if (candidates.size >= 5) break;
  }
  if (candidates.size < 5) {
    EMBEDDED_BARE_DOMAIN_REGEX.lastIndex = 0;
    while ((m = EMBEDDED_BARE_DOMAIN_REGEX.exec(text)) !== null) {
      const cleaned = m[1].replace(/[),.;!?]+$/, '');
      if (cleaned) candidates.add(cleaned);
      if (candidates.size >= 5) break;
    }
  }
  return Array.from(candidates);
}

function looksLikeShortEntityName(trimmed) {
  if (!trimmed || trimmed.includes('\n') || trimmed.length > 80) return false;
  if (/[?!]/.test(trimmed)) return false;
  const words = trimmed.split(/\s+/).filter(Boolean);
  return words.length >= 1 && words.length <= 6;
}

class UniversalSearchService {
  static async search(options = {}) {
    const result = await this.searchInternal(options);
    if (result.status) return result;
    const regulatoryMatch = result.matches?.some((match) => match.sourceType === 'regulatory_list' && match.matchQuality === 'EXACT');
    const status = regulatoryMatch ? 'confirmed_illegal' : result.risk.score >= 70 || result.matches?.some((match) => match.sourceType === 'threat_feed')
      ? 'high_risk' : 'unreported';
    return { ...result, status };
  }

  static async searchInternal({ query, actorId = null, queryId = null, localOnly = false, liveOptIn = false } = {}) {
    const raw = typeof query === 'string' ? query.trim() : '';
    if (!raw) {
      throw new ValidationError('Field "query" wajib diisi dan tidak boleh kosong', 'MISSING_QUERY');
    }
    if (raw.length > MAX_QUERY_LENGTH) {
      throw new UnprocessableEntityError(
        `Kueri terlalu panjang (maksimal ${MAX_QUERY_LENGTH} karakter)`,
        'QUERY_TOO_LONG'
      );
    }

    const resolvedQueryId = queryId || uuidv4();
    const nowIso = new Date().toISOString();
    const legalResult = (record, type, display) => ({
      queryId: resolvedQueryId, detectedType: type, queryDisplay: display, matched: true, entity: null,
      status: 'verified_legal', verified_entity: record, matches: [], signals: [], extractedEntities: [],
      risk: { score: 0, label: scoreToRiskLabel(0), displayMessage: verifiedService.notice,
        breakdown: { base: 0, content: 0, reports: 0, velocity: 0 } },
      sourceAttribution: [{ source: 'regulatory_whitelist', label: record.regulator,
        sourceType: 'regulatory_whitelist', externalRef: record.source_reference }],
      dataFreshness: record.verified_as_of, actions: { canReport: true, disputeUrl: getDisputeUrl() },
    });

    // 1. Direct Bank / E-Wallet Check
    if (!raw.includes('\n') && raw.length <= 64) {
      const bankMatch = raw.match(DIRECT_BANK_REGEX);
      if (bankMatch) {
        try {
          const normBank = EntityNormalizer.normalizeBankAccount(bankMatch[2], bankMatch[1]);
          const checkResult = await EntityCheckService.checkEntity({
            type: 'BANK_ACCOUNT',
            value: normBank.accountNumber,
            bankCode: normBank.bankCode,
            actorId,
            queryId: resolvedQueryId,
            localOnly,
          });
          return {
            queryId: resolvedQueryId,
            detectedType: 'BANK_ACCOUNT',
            matched: checkResult.risk.score > 0,
            queryDisplay: checkResult.entity.maskedDisplay,
            entity: checkResult.entity,
            risk: checkResult.risk,
            velocity: checkResult.velocity,
            confidence: checkResult.confidence,
            disputeStatus: checkResult.disputeStatus,
            ...(checkResult.verified_merchant ? { verified_merchant: checkResult.verified_merchant } : {}),
            ...(checkResult.merchant_status ? { merchant_status: checkResult.merchant_status, merchant_notice: checkResult.merchant_notice } : {}),
            matches: [],
            signals: [],
            extractedEntities: [],
            sourceAttribution: [
              checkResult.entity?.source === 'social_public_x'
                ? {
                    source: 'social_public_x',
                    label: SOURCE_LABELS.social_public_x,
                    sourceType: 'auto_extracted',
                  }
                : {
                    source: 'community',
                    label: SOURCE_LABELS.community,
                    sourceType: 'community',
                  },
            ],
            dataFreshness: nowIso,
            actions: checkResult.actions,
          };
        } catch {
          // Fall through
        }
      }

      // 2. Direct Indonesian Phone Number Check
      const phoneMatch = raw.match(DIRECT_PHONE_REGEX);
      if (phoneMatch) {
        try {
          const normPhone = EntityNormalizer.normalizePhone(phoneMatch[1]);
          const checkResult = await EntityCheckService.checkEntity({
            type: 'PHONE',
            value: normPhone.canonical,
            actorId,
            queryId: resolvedQueryId,
          });
          return {
            queryId: resolvedQueryId,
            detectedType: 'PHONE',
            matched: checkResult.risk.score > 0,
            queryDisplay: checkResult.entity.maskedDisplay,
            entity: checkResult.entity,
            risk: checkResult.risk,
            velocity: checkResult.velocity,
            confidence: checkResult.confidence,
            disputeStatus: checkResult.disputeStatus,
            ...(checkResult.verified_merchant ? { verified_merchant: checkResult.verified_merchant } : {}),
            ...(checkResult.merchant_status ? { merchant_status: checkResult.merchant_status, merchant_notice: checkResult.merchant_notice } : {}),
            matches: [],
            signals: [],
            extractedEntities: [],
            sourceAttribution: [
              checkResult.entity?.source === 'social_public_x'
                ? {
                    source: 'social_public_x',
                    label: SOURCE_LABELS.social_public_x,
                    sourceType: 'auto_extracted',
                  }
                : {
                    source: 'community',
                    label: SOURCE_LABELS.community,
                    sourceType: 'community',
                  },
            ],
            dataFreshness: nowIso,
            actions: checkResult.actions,
          };
        } catch {
          // Fall through
        }
      }
    }

    // 3. Direct URL / Domain / IPv4 Check (supports full URLs up to 2048 chars without spaces)
    const linkCandidate = raw.replace(/\[\.\]|\(\.\)/g, '.');
    if (!/\s/.test(raw) && raw.length <= 2048 && (DIRECT_URL_REGEX.test(raw) || (DIRECT_DOMAIN_OR_IP_REGEX.test(linkCandidate) && linkCandidate.includes('.')))) {
      try {
        const normUrl = EntityNormalizer.normalizeUrlOrDomain(raw);
        let dbMatches = await threatIntelRepo.findByUrlOrDomain({
          lookupHash: normUrl.lookupHash,
          domain: normUrl.domain,
          limit: 5,
        });
        const initialInspect = await verifiedService.inspectHost(normUrl.domain);
        const parsedInput = new URL(/^https?:\/\//i.test(linkCandidate.replace(/^hxxp/i, 'http'))
          ? linkCandidate.replace(/^hxxp/i, 'http') : `https://${linkCandidate}`);
        const untrustedSyntax = Boolean(parsedInput.username || parsedInput.password || parsedInput.port);
        if (initialInspect.official && !dbMatches.length && !untrustedSyntax) {
          return legalResult(initialInspect.official, 'URL_DOMAIN', normUrl.maskedDisplay);
        }

        // v1.12 Real-Time URL Shield (Rp 0): SSRF guard, unshorten, RDAP age, optional GSB v4 & URLScan domain search
        const shieldActive = urlShield.isEnabled(localOnly);
        let shieldMeta = null;
        let shieldSignals = [];
        let effectiveNorm = normUrl;
        let effectiveOfficial = initialInspect.official || null;
        let effectiveImpersonates = initialInspect.impersonates || null;
        let resolvedFromShortener = false;

        if (shieldActive) {
          const resolved = await urlShield.resolveTarget(linkCandidate);
          shieldMeta = {
            isShortener: Boolean(resolved.isShortener),
            originalUrl: resolved.originalUrl,
            finalUrl: resolved.finalUrl,
            finalDomain: resolved.finalDomain,
            redirectHops: resolved.redirectHops || [],
            ssrfBlocked: Boolean(resolved.ssrfBlocked),
            blockReason: resolved.blockReason || null,
            rdapStatus: 'skipped',
            rdapSource: null,
            domainAgeDays: null,
            registeredAt: null,
            realtimeFlags: [],
            advisoryNotice: null,
            cacheHits: {
              unshorten: Boolean(resolved.cacheHit),
              rdap: false,
              webRisk: false,
              urlscan: false,
            },
          };

          if (resolved.ssrfBlocked) {
            shieldSignals.push({
              code: 'SSRF_BLOCKED_TARGET',
              category: 'security_guard',
              weight: 0,
              explanation: 'Alamat ini mengarah ke jaringan lokal/privat atau skema tidak diizinkan sehingga pemeriksaan lanjutan diblokir otomatis demi keamanan.',
            });
          } else {
            if (resolved.finalUrl && resolved.finalDomain && resolved.finalDomain !== normUrl.domain) {
              try {
                const finalNorm = EntityNormalizer.normalizeUrlOrDomain(resolved.finalUrl);
                effectiveNorm = finalNorm;
                resolvedFromShortener = true;
                const finalDbMatches = await threatIntelRepo.findByUrlOrDomain({
                  lookupHash: finalNorm.lookupHash,
                  domain: finalNorm.domain,
                  limit: 5,
                });
                const seenIds = new Set(dbMatches.map((m) => m.id));
                for (const fm of finalDbMatches) {
                  if (!seenIds.has(fm.id)) {
                    seenIds.add(fm.id);
                    dbMatches.push(fm);
                  }
                }
                const finalInspect = await verifiedService.inspectHost(finalNorm.domain);
                effectiveOfficial = finalInspect.official || effectiveOfficial;
                effectiveImpersonates = finalInspect.impersonates || effectiveImpersonates;
                shieldSignals.push({
                  code: 'SHORTENER_REDIRECT_TARGET',
                  category: 'redirect',
                  weight: 0,
                  explanation: `Tautan mengarah ke domain tujuan akhir: ${finalNorm.domain}.`,
                });
              } catch {
                // Keep original normalized URL if redirect display URL fails normalization
              }
            }

            if (!effectiveOfficial) {
              const targetUrlForShield = resolved.finalUrl || parsedInput.toString();
              const targetDomainForShield = effectiveNorm.domain;
              const external = await urlShield.inspectExternalSignals({
                targetUrl: targetUrlForShield,
                targetDomain: targetDomainForShield,
                skipThreatApis: dbMatches.length > 0,
              });
              shieldMeta.rdapStatus = external.rdap.rdapStatus;
              shieldMeta.rdapSource = external.rdap.rdapSource || null;
              shieldMeta.domainAgeDays = external.rdap.domainAgeDays;
              shieldMeta.registeredAt = external.rdap.registeredAt;
              shieldMeta.realtimeFlags = external.realtimeFlags;
              shieldMeta.advisoryNotice = external.advisoryNotice || null;
              shieldMeta.cacheHits.rdap = Boolean(external.rdap.cacheHit);
              shieldMeta.cacheHits.webRisk = Boolean(external.webRisk.cacheHit);
              shieldMeta.cacheHits.urlscan = Boolean(external.urlscan.cacheHit);
              shieldSignals = shieldSignals.concat(external.signals);
            }
          }
        }

        const externalMatches = (!localOnly && liveOptIn && !effectiveOfficial && !effectiveImpersonates && !dbMatches.length && !shieldMeta?.ssrfBlocked)
          ? await liveVerifier.verify(linkCandidate) : [];

        const localScan = await ScamAnalyzerService.analyzeText({
          text: raw,
          source: 'url_search',
          queryId: resolvedQueryId,
        });

        const formattedMatches = dbMatches.map(formatMatchItem);
        const threatScore = formattedMatches.reduce((max, m) => Math.max(max, m.riskScore), 0);
        const officialCsHint = effectiveImpersonates?.official_cs?.length
          ? ` Kanal CS resmi: ${effectiveImpersonates.official_cs[0]}.`
          : '';
        const warning = effectiveImpersonates
          ? `Domain ${resolvedFromShortener ? `tujuan akhir (${effectiveNorm.domain}) ` : ''}MENYERUPAI ${effectiveImpersonates.name}, namun BUKAN domain resmi (${effectiveImpersonates.official_domains.join(', ')}).${officialCsHint} Ini sinyal impersonation, bukan penetapan regulator.`
          : null;
        const allRealtimeFlags = Array.from(new Set([...(externalMatches || []), ...(shieldMeta?.realtimeFlags || [])]));
        const externalWarning = allRealtimeFlags.length
          ? `Reputasi tautan ditandai oleh ${allRealtimeFlags.join(', ')}. Jangan masukkan data rahasia.`
          : null;
        const shieldSignalScore = shieldSignals.reduce((sum, s) => sum + (Number(s.weight) || 0), 0);
        const contentScore = Math.min(
          100,
          Math.max(
            (localScan.risk?.breakdown?.content || 0) + Math.min(35, shieldSignals.filter((s) => s.category === 'domain_age').reduce((sum, s) => sum + (s.weight || 0), 0)),
            warning ? 80 : 0,
            externalWarning ? 75 : 0,
            shieldSignalScore >= 70 ? shieldSignalScore : 0
          )
        );
        const totalScore = Math.max(0, Math.min(100, Math.max(threatScore, contentScore)));
        const label = scoreToRiskLabel(totalScore);
        const displayMessage = shieldMeta?.ssrfBlocked
          ? 'Tautan mengarah ke alamat lokal/privat yang diblokir otomatis demi keamanan. Tidak ada pemeriksaan jaringan dilakukan.'
          : (warning || (shieldMeta?.advisoryNotice ? `${externalWarning} ${shieldMeta.advisoryNotice}` : externalWarning) || buildSourceAttributedMessage('URL_DOMAIN', formattedMatches, totalScore));

        const sourceAttributionMap = new Map();
        if (formattedMatches.length > 0) {
          for (const m of formattedMatches) {
            sourceAttributionMap.set(m.source, {
              source: m.source,
              label: m.sourceLabel,
              sourceType: m.sourceType,
              externalRef: m.externalRef,
            });
          }
        } else {
          sourceAttributionMap.set('local_rule_engine', {
            source: 'local_rule_engine',
            label: 'Mesin Aturan Lokal & Indeks SELIDIKI',
            sourceType: 'local_engine',
          });
        }
        if (shieldMeta?.rdapStatus === 'ok' && shieldMeta.rdapSource) {
          sourceAttributionMap.set(shieldMeta.rdapSource, {
            source: shieldMeta.rdapSource,
            label: `RDAP (${shieldMeta.rdapSource})`,
            sourceType: 'rdap_public',
          });
        }
        if (allRealtimeFlags.includes('google_web_risk')) {
          sourceAttributionMap.set('google_web_risk', {
            source: 'google_web_risk',
            label: 'Google Web Risk',
            sourceType: 'realtime_api',
          });
        }
        if (allRealtimeFlags.includes('urlscan_public')) {
          sourceAttributionMap.set('urlscan_public', {
            source: 'urlscan_public',
            label: 'URLScan.io Public (Domain Search)',
            sourceType: 'realtime_api',
          });
        }
        const sourceAttribution = Array.from(sourceAttributionMap.values());

        const urlSignals = [
          ...(localScan.signals || []),
          ...shieldSignals,
          ...(warning ? [{ code: 'BRAND_IMPERSONATION', weight: 80, explanation: warning }] : []),
          ...(externalMatches.length ? [{ code: 'EXTERNAL_URL_REPUTATION', weight: 75, explanation: `Reputasi origin ditandai oleh ${externalMatches.join(', ')}. Jangan masukkan data rahasia.` }] : []),
        ];
        const urlSe = SocialEngineeringService.analyze({
          text: raw,
          signals: urlSignals,
          riskScore: totalScore,
        });

        return {
          queryId: resolvedQueryId,
          detectedType: 'URL_DOMAIN',
          matched: formattedMatches.length > 0 || Boolean(warning || externalWarning),
          ...(effectiveImpersonates ? { impersonation: { entity: effectiveImpersonates, warning } } : {}),
          ...(shieldMeta ? { urlShield: shieldMeta } : {}),
          queryDisplay: normUrl.maskedDisplay,
          entity: {
            type: 'URL_DOMAIN',
            bankCode: null,
            maskedDisplay: normUrl.maskedDisplay,
            domain: effectiveNorm.domain,
            accountHolderName: null,
            nameValidated: false,
          },
          risk: {
            score: totalScore,
            label,
            displayMessage,
            breakdown: {
              base: 0,
              content: contentScore,
              reports: threatScore,
              velocity: 0,
            },
          },
          matches: formattedMatches,
          signals: urlSignals,
          tactics: urlSe.tactics,
          nextSteps: urlSe.nextSteps,
          officialEscalationLinks: urlSe.officialEscalationLinks,
          extractedEntities: localScan.extractedEntities || [],
          sourceAttribution,
          dataFreshness: nowIso,
          actions: {
            canReport: true,
            disputeUrl: getDisputeUrl(),
          },
        };
      } catch {
        // Fall through to entity name / message analysis
      }
    }

    // 4. Short Entity / App Name Check (OJK Satgas PASTI)
    if (looksLikeShortEntityName(raw)) {
      try {
        const normName = EntityNormalizer.normalizeEntityName(raw);
        const ojkMatches = await threatIntelRepo.searchIllegalEntitiesByName(normName.normalizedName, {
          limit: 10,
        });
        const legal = await verifiedService.findName(raw);
        if (legal && !ojkMatches.some((item) => item.matchQuality === 'EXACT' && item.sourceType === 'regulatory_list')) {
          return legalResult(legal, 'ILLEGAL_ENTITY', legal.name);
        }

        if (ojkMatches.length > 0) {
          const formattedMatches = ojkMatches.map(formatMatchItem);
          const topScore = formattedMatches.reduce((max, m) => Math.max(max, m.riskScore), 0);
          const label = scoreToRiskLabel(topScore);
          const displayMessage = buildSourceAttributedMessage('ILLEGAL_ENTITY', formattedMatches, topScore);

          return {
            queryId: resolvedQueryId,
            detectedType: 'ILLEGAL_ENTITY',
            matched: true,
            queryDisplay: normName.displayName,
            entity: {
              type: 'ILLEGAL_ENTITY',
              bankCode: null,
              maskedDisplay: formattedMatches[0].display,
              accountHolderName: null,
              nameValidated: false,
            },
            risk: {
              score: topScore,
              label,
              displayMessage,
              breakdown: {
                base: 0,
                content: 0,
                reports: topScore,
                velocity: 0,
              },
            },
            matches: formattedMatches,
            signals: [],
            extractedEntities: [],
            sourceAttribution: [
              {
                source: 'ojk_satgas_pasti',
                label: SOURCE_LABELS.ojk_satgas_pasti,
                sourceType: 'regulatory_list',
                externalRef: formattedMatches[0].externalRef,
              },
            ],
            dataFreshness: nowIso,
            actions: {
              canReport: true,
              disputeUrl: getDisputeUrl(),
            },
          };
        }

        // Check whether short input triggers any chat scam signal before concluding it's an unmatched entity name
        const quickScan = await ScamAnalyzerService.analyzeText({
          text: raw,
          source: 'universal_search',
          queryId: resolvedQueryId,
        });

        if ((quickScan.signals || []).length === 0 && (quickScan.extractedEntities || []).length === 0) {
          const displayMessage = buildSourceAttributedMessage('ILLEGAL_ENTITY', [], 0);
          return {
            queryId: resolvedQueryId,
            detectedType: 'ILLEGAL_ENTITY',
            matched: false,
            queryDisplay: normName.displayName,
            entity: {
              type: 'ILLEGAL_ENTITY',
              bankCode: null,
              maskedDisplay: normName.displayName,
              accountHolderName: null,
              nameValidated: false,
            },
            risk: {
              score: 0,
              label: 'BELUM_ADA_LAPORAN',
              displayMessage,
              breakdown: { base: 0, content: 0, reports: 0, velocity: 0 },
            },
            matches: [],
            signals: [],
            extractedEntities: [],
            sourceAttribution: [
              {
                source: 'ojk_satgas_pasti',
                label: SOURCE_LABELS.ojk_satgas_pasti,
                sourceType: 'regulatory_list',
              },
            ],
            dataFreshness: nowIso,
            actions: {
              canReport: true,
              disputeUrl: getDisputeUrl(),
            },
          };
        }
      } catch {
        // Fall through to full message scan
      }
    }

    // 5. Forwarded / Free-Form Chat Text Analysis + Embedded Threat-Intel URL & OJK Entity Enrichment
    const analysis = await ScamAnalyzerService.analyzeText({
      text: raw,
      source: 'universal_search',
      queryId: resolvedQueryId,
    });

    const matches = [];
    const seenMatchIds = new Set();

    // 5a. Check any embedded URLs/domains in the text against URLhaus/OpenPhish/PhishTank
    const embeddedUrls = extractUrlsFromText(raw);
    for (const u of embeddedUrls) {
      try {
        const normUrl = EntityNormalizer.normalizeUrlOrDomain(u);
        const found = await threatIntelRepo.findByUrlOrDomain({
          lookupHash: normUrl.lookupHash,
          domain: normUrl.domain,
          limit: 2,
        });
        for (const item of found) {
          if (!seenMatchIds.has(item.id)) {
            seenMatchIds.add(item.id);
            matches.push(formatMatchItem(item));
          }
        }
      } catch {
        // Skip invalid URL fragment
      }
    }

    // 5b. Check whether message mentions any indexed OJK Satgas PASTI entity name
    const lowerClean = ` ${raw.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
    const ojkIndex = await threatIntelRepo.listIllegalEntityIndex(1000).catch(() => []);
    for (const ojkItem of ojkIndex) {
      if (!ojkItem.normalizedName || ojkItem.normalizedName.length < 4) continue;
      if (lowerClean.includes(` ${ojkItem.normalizedName} `) && !seenMatchIds.has(ojkItem.id)) {
        seenMatchIds.add(ojkItem.id);
        matches.push(formatMatchItem(ojkItem));
        if (matches.length >= 6) break;
      }
    }

    const intelScore = matches.reduce((max, m) => Math.max(max, m.riskScore), 0);
    const combinedScore = Math.max(0, Math.min(100, Math.max(analysis.risk.score, intelScore)));
    const combinedLabel = scoreToRiskLabel(combinedScore);
    const displayMessage =
      matches.length > 0 && intelScore >= analysis.risk.score
        ? buildSourceAttributedMessage('MESSAGE', matches, combinedScore)
        : buildDisplayMessage(combinedLabel, 'NONE');

    const sourceAttribution = [
      { source: 'local_rule_engine', label: 'Mesin Aturan Lokal SELIDIKI', sourceType: 'local_engine' },
      ...Array.from(
        new Map(
          matches.map((m) => [
            m.source,
            { source: m.source, label: m.sourceLabel, sourceType: m.sourceType, externalRef: m.externalRef },
          ])
        ).values()
      ),
    ];

    const msgSe = SocialEngineeringService.analyze({
      text: raw,
      signals: analysis.signals || [],
      riskScore: combinedScore,
    });

    return {
      queryId: resolvedQueryId,
      detectedType: 'MESSAGE',
      matched: matches.length > 0 || (analysis.signals || []).length > 0,
      queryDisplay: raw.length > 90 ? `${raw.slice(0, 87)}...` : raw,
      entity: null,
      risk: {
        score: combinedScore,
        label: combinedLabel,
        displayMessage,
        breakdown: {
          base: analysis.risk.breakdown.base,
          content: analysis.risk.breakdown.content,
          reports: Math.max(analysis.risk.breakdown.reports, intelScore),
          velocity: analysis.risk.breakdown.velocity,
        },
      },
      matches,
      signals: analysis.signals || [],
      tactics: msgSe.tactics,
      nextSteps: msgSe.nextSteps,
      officialEscalationLinks: msgSe.officialEscalationLinks,
      extractedEntities: analysis.extractedEntities || [],
      sourceAttribution,
      dataFreshness: nowIso,
      actions: analysis.actions,
    };
  }
}

module.exports = UniversalSearchService;
