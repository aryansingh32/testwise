import { ForbiddenException, Injectable } from '@nestjs/common';
import type { User } from '@prisma/client';
import { AppConfigService } from '../app-config/app-config.service';
import { ageOn, isMinor } from '../auth/user-mapper';
import { PrismaService } from '../common/prisma.service';
import { TtlCache } from '../common/ttl-cache';

export interface CompeteEligibilityEvaluation {
  quizBattleAllowed: boolean;
  quizBattleReasonEn: string | null;
  quizBattleReasonHi: string | null;
  stakeDuelAllowed: boolean;
  stakeDuelReasonEn: string | null;
  stakeDuelReasonHi: string | null;
  tournamentsAllowed: boolean;
  tournamentsReasonEn: string | null;
  tournamentsReasonHi: string | null;
  jurisdictionCode: string;
  ageVerified: boolean;
  isMinor: boolean;
  activePolicies: {
    policyKey: string;
    jurisdictionCode: string;
    version: number;
    titleEn: string;
    summaryEn: string;
    emergencyDisabled: boolean;
  }[];
}

interface ParsedPolicyRules {
  quizBattleAllowed?: boolean;
  stakeDuelAllowed?: boolean;
  tournamentsAllowed?: boolean;
  minAgeQuizBattle?: number;
  minAgeStakeDuel?: number;
  minorsAllowedStake?: boolean;
  blockedReasonEn?: string;
  blockedReasonHi?: string;
}

/**
 * Centralized server-authoritative Compete eligibility & regulatory policy engine.
 * Combines Feature Flags, Compete Hub config, Jurisdiction defaults, Age/Money policies,
 * and approved `LegalPolicyVersion` records (with emergency disable controls).
 * Evaluated consistently across REST APIs, WebSocket matchmaking, and paid settlement.
 */
@Injectable()
export class CompetePolicyService {
  /** Global active legal policy rows shared across users (30s single-flight TTL). */
  private readonly policyCache = new TtlCache(30_000, 64);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
  ) {}

  invalidateCache() {
    this.policyCache.clear();
  }

  async evaluateUser(
    userOrId:
      | string
      | Pick<
          User,
          'id' | 'dateOfBirth' | 'audience' | 'guardianConsent' | 'countryCode' | 'stateCode' | 'email' | 'onboardedAt' | 'status'
        >,
  ): Promise<CompeteEligibilityEvaluation> {
    const user =
      typeof userOrId === 'string'
        ? await this.prisma.user.findUniqueOrThrow({
            where: { id: userOrId },
            select: {
              id: true,
              dateOfBirth: true,
              audience: true,
              guardianConsent: true,
              countryCode: true,
              stateCode: true,
              email: true,
              onboardedAt: true,
              status: true,
            },
          })
        : userOrId;

    const [flags, hub, eligCfg, ageCfg, paidCfg] = await Promise.all([
      this.config.get('features.flags').catch(() => null),
      this.config.get('compete.hub').catch(() => null),
      this.config.get('compete.eligibility').catch(() => null),
      this.config.get('policy.age').catch(() => null),
      this.config.get('duels.paid').catch(() => null),
    ]);

    const countryCode = (user.countryCode || eligCfg?.defaultCountry || 'IN').toUpperCase();
    const stateSuffix = user.stateCode ? user.stateCode.toUpperCase() : null;
    const rawJurisdiction = stateSuffix ? `${countryCode}-${stateSuffix}` : countryCode;
    const now = new Date();

    const legalRows = this.prisma.legalPolicyVersion
      ? await this.policyCache
          .get(`${rawJurisdiction}:${countryCode}`, () =>
            this.prisma.legalPolicyVersion.findMany({
              where: {
                jurisdiction: { in: [rawJurisdiction, countryCode, 'DEFAULT', 'GLOBAL'] },
                status: { in: ['APPROVED', 'ACTIVE', 'EMERGENCY_DISABLED'] },
                effectiveFrom: { lte: new Date() },
                OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date() } }],
              },
              orderBy: [{ jurisdiction: 'desc' }, { version: 'desc' }],
            }),
          )
          .catch(() => [])
      : [];

    // Take latest version per (policyKey, jurisdiction)
    const latestPolicies = new Map<string, (typeof legalRows)[number]>();
    for (const p of legalRows) {
      const k = `${p.policyKey}:${p.jurisdiction}`;
      if (!latestPolicies.has(k)) latestPolicies.set(k, p);
    }
    const activePolicies = [...latestPolicies.values()];

    const adultAge = ageCfg?.adultAge ?? 18;
    const minorFlag = isMinor(user, adultAge);
    const userAge = user.dateOfBirth ? ageOn(user.dateOfBirth, now) : null;
    const ageVerified = user.dateOfBirth != null;

    let quizBattleAllowed =
      Boolean(flags?.duels ?? true) &&
      Boolean(hub?.enabled ?? true) &&
      Boolean(hub?.modeVisibility?.quiz_battle ?? true);
    let quizBattleReasonEn: string | null = quizBattleAllowed
      ? null
      : 'Quiz Battle is currently disabled by administrators.';
    let quizBattleReasonHi: string | null = quizBattleAllowed
      ? null
      : 'क्विज़ बैटल अभी व्यवस्थापक द्वारा बंद है।';

    let stakeDuelAllowed =
      quizBattleAllowed &&
      Boolean(hub?.modeVisibility?.stake_duel ?? true) &&
      Boolean(paidCfg?.enabled ?? false);
    let stakeDuelReasonEn: string | null = stakeDuelAllowed ? null : 'Stake Duel is currently unavailable.';
    let stakeDuelReasonHi: string | null = stakeDuelAllowed ? null : 'स्टेक ड्यूल अभी उपलब्ध नहीं है।';

    let tournamentsAllowed =
      Boolean(flags?.tournaments ?? true) && Boolean(hub?.modeVisibility?.test_wars ?? true);
    let tournamentsReasonEn: string | null = tournamentsAllowed
      ? null
      : 'Test Wars are currently unavailable.';
    let tournamentsReasonHi: string | null = tournamentsAllowed
      ? null
      : 'टेस्ट वॉर्स अभी उपलब्ध नहीं हैं।';

    if (user.status !== 'ACTIVE') {
      quizBattleAllowed = false;
      stakeDuelAllowed = false;
      tournamentsAllowed = false;
      quizBattleReasonEn = 'Your account is currently restricted from competing.';
      quizBattleReasonHi = 'आपका खाता अभी प्रतियोगिताओं के लिए प्रतिबंधित है।';
      stakeDuelReasonEn = quizBattleReasonEn;
      stakeDuelReasonHi = quizBattleReasonHi;
      tournamentsReasonEn = quizBattleReasonEn;
      tournamentsReasonHi = quizBattleReasonHi;
    }

    if (eligCfg) {
      if (eligCfg.blockedCountries.includes(countryCode) || eligCfg.blockedRegions.includes(rawJurisdiction)) {
        quizBattleAllowed = false;
        stakeDuelAllowed = false;
        quizBattleReasonEn = `Competitions are not offered in ${rawJurisdiction} under regional compliance rules.`;
        quizBattleReasonHi = `${rawJurisdiction} क्षेत्र में नियामक नियमों के कारण प्रतियोगिताएँ उपलब्ध नहीं हैं।`;
        stakeDuelReasonEn = quizBattleReasonEn;
        stakeDuelReasonHi = quizBattleReasonHi;
      }
      if (
        stakeDuelAllowed &&
        eligCfg.stakeDuelAllowedCountries.length > 0 &&
        !eligCfg.stakeDuelAllowedCountries.includes(countryCode)
      ) {
        stakeDuelAllowed = false;
        stakeDuelReasonEn = `Stake Duels are not permitted in ${countryCode}.`;
        stakeDuelReasonHi = `${countryCode} में स्टेक ड्यूल की अनुमति नहीं है।`;
      }
      if (eligCfg.requireOnboardingForCompete && !user.onboardedAt) {
        quizBattleAllowed = false;
        stakeDuelAllowed = false;
        quizBattleReasonEn = 'Complete onboarding before entering ranked battles.';
        quizBattleReasonHi = 'रैंक्ड बैटल शुरू करने से पहले ऑनबोर्डिंग पूरी करें।';
        stakeDuelReasonEn = quizBattleReasonEn;
        stakeDuelReasonHi = quizBattleReasonHi;
      }
      if (stakeDuelAllowed && eligCfg.requireEmailVerifiedForStake && !user.email) {
        stakeDuelAllowed = false;
        stakeDuelReasonEn = 'Add and verify your email address before joining Stake Duels.';
        stakeDuelReasonHi = 'स्टेक ड्यूल में शामिल होने से पहले ईमेल जोड़ें।';
      }
      if (
        quizBattleAllowed &&
        eligCfg.ageGateEnforcement === 'STRICT' &&
        userAge !== null &&
        userAge < eligCfg.minAgeQuizBattle
      ) {
        quizBattleAllowed = false;
        quizBattleReasonEn = `Students must be at least ${eligCfg.minAgeQuizBattle} years old for Quiz Battles.`;
        quizBattleReasonHi = `क्विज़ बैटल के लिए न्यूनतम आयु ${eligCfg.minAgeQuizBattle} वर्ष होनी चाहिए।`;
      }
      if (stakeDuelAllowed) {
        if (
          eligCfg.ageGateEnforcement === 'STRICT' &&
          (userAge === null ? !paidCfg?.minorsAllowed : userAge < eligCfg.minAgeStakeDuel)
        ) {
          if (minorFlag && !paidCfg?.minorsAllowed) {
            stakeDuelAllowed = false;
            stakeDuelReasonEn = `Stake Duels require minimum age ${eligCfg.minAgeStakeDuel}.`;
            stakeDuelReasonHi = `स्टेक ड्यूल के लिए न्यूनतम आयु ${eligCfg.minAgeStakeDuel} वर्ष आवश्यक है।`;
          }
        }
        if (minorFlag && ageCfg?.minorRequiresGuardianConsent && !user.guardianConsent) {
          stakeDuelAllowed = false;
          stakeDuelReasonEn = 'Guardian consent is required for under-18 Stake Duel entries.';
          stakeDuelReasonHi = '18 वर्ष से कम आयु के लिए अभिभावक की सहमति आवश्यक है।';
        }
      }
    }

    for (const policy of activePolicies) {
      const key = policy.policyKey.toUpperCase();
      if (policy.emergencyDisabled || policy.status === 'EMERGENCY_DISABLED') {
        if (key.includes('STAKE') || key === 'ALL_COMPETE' || key === 'PAID_ENTRY_COMPLIANCE') {
          stakeDuelAllowed = false;
          stakeDuelReasonEn =
            policy.emergencyReason || `Stake Duel paused by compliance policy (${policy.jurisdiction}).`;
          stakeDuelReasonHi = 'अनुपालन नीति के कारण स्टेक ड्यूल अस्थायी रूप से बंद है।';
        }
        if (key.includes('QUIZ') || key === 'ALL_COMPETE') {
          quizBattleAllowed = false;
          quizBattleReasonEn =
            policy.emergencyReason || `Quiz Battle paused by compliance policy (${policy.jurisdiction}).`;
          quizBattleReasonHi = 'अनुपालन नीति के कारण क्विज़ बैटल अस्थायी रूप से बंद है।';
        }
        continue;
      }

      const rules = (policy.rules ?? {}) as ParsedPolicyRules;
      if (rules.quizBattleAllowed === false) {
        quizBattleAllowed = false;
        quizBattleReasonEn = rules.blockedReasonEn ?? `Restricted in ${policy.jurisdiction} (${policy.titleEn}).`;
        quizBattleReasonHi = rules.blockedReasonHi ?? `${policy.jurisdiction} में प्रतिबंधित।`;
      }
      if (rules.stakeDuelAllowed === false) {
        stakeDuelAllowed = false;
        stakeDuelReasonEn =
          rules.blockedReasonEn ?? `Stake Duels are restricted in ${policy.jurisdiction} (${policy.titleEn}).`;
        stakeDuelReasonHi = rules.blockedReasonHi ?? `${policy.jurisdiction} में स्टेक ड्यूल प्रतिबंधित हैं।`;
      }
      if (rules.tournamentsAllowed === false) {
        tournamentsAllowed = false;
        tournamentsReasonEn = rules.blockedReasonEn ?? `Test Wars are restricted in ${policy.jurisdiction}.`;
        tournamentsReasonHi = rules.blockedReasonHi ?? `${policy.jurisdiction} में टेस्ट वॉर्स प्रतिबंधित हैं।`;
      }
      if (typeof rules.minAgeQuizBattle === 'number' && userAge !== null && userAge < rules.minAgeQuizBattle) {
        quizBattleAllowed = false;
        quizBattleReasonEn =
          rules.blockedReasonEn ?? `Jurisdiction policy requires age ${rules.minAgeQuizBattle}+ for Quiz Battles.`;
        quizBattleReasonHi =
          rules.blockedReasonHi ?? `स्थानीय नीति के अनुसार न्यूनतम आयु ${rules.minAgeQuizBattle}+ आवश्यक है।`;
      }
      if (typeof rules.minAgeStakeDuel === 'number' && (userAge === null || userAge < rules.minAgeStakeDuel)) {
        stakeDuelAllowed = false;
        stakeDuelReasonEn =
          rules.blockedReasonEn ?? `Jurisdiction policy requires age ${rules.minAgeStakeDuel}+ for Stake Duels.`;
        stakeDuelReasonHi =
          rules.blockedReasonHi ?? `स्थानीय नीति के अनुसार न्यूनतम आयु ${rules.minAgeStakeDuel}+ आवश्यक है।`;
      }
      if (rules.minorsAllowedStake === false && minorFlag) {
        stakeDuelAllowed = false;
        stakeDuelReasonEn =
          rules.blockedReasonEn ??
          `Under-18 accounts cannot participate in Stake Duels under ${policy.jurisdiction} policy.`;
        stakeDuelReasonHi =
          rules.blockedReasonHi ?? `${policy.jurisdiction} नीति के अनुसार नाबालिग स्टेक ड्यूल नहीं खेल सकते।`;
      }
    }

    return {
      quizBattleAllowed,
      quizBattleReasonEn,
      quizBattleReasonHi,
      stakeDuelAllowed,
      stakeDuelReasonEn,
      stakeDuelReasonHi,
      tournamentsAllowed,
      tournamentsReasonEn,
      tournamentsReasonHi,
      jurisdictionCode: rawJurisdiction,
      ageVerified,
      isMinor: minorFlag,
      activePolicies: activePolicies.map((p) => ({
        policyKey: p.policyKey,
        jurisdictionCode: p.jurisdiction,
        version: p.version,
        titleEn: p.titleEn,
        summaryEn: p.summaryEn,
        emergencyDisabled: p.emergencyDisabled,
      })),
    };
  }

  async assertQuizBattleAllowed(userId: string): Promise<CompeteEligibilityEvaluation> {
    const res = await this.evaluateUser(userId);
    if (!res.quizBattleAllowed) throw new ForbiddenException(res.quizBattleReasonEn || 'Quiz Battle is restricted');
    return res;
  }

  async assertStakeDuelAllowed(userId: string): Promise<CompeteEligibilityEvaluation> {
    const res = await this.evaluateUser(userId);
    if (!res.stakeDuelAllowed) throw new ForbiddenException(res.stakeDuelReasonEn || 'Stake Duel is restricted');
    return res;
  }
}
