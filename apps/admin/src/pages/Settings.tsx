import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, History } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { CrmCopyEditor } from '../components/CrmCopyEditor';
import { NotebookConfigEditor } from '../components/NotebookConfigEditor';
import { ProgressionConfigEditor } from '../components/ProgressionConfigEditor';
import { Badge, Button, Card, CsvInput, DraftNumberInput, ErrorBox, Field, fmtDate, Input, Modal, PageHeader, Select, Toggle } from '../components/ui';
import { FLAG_TYPES, PROCTOR_FLAG_TYPES } from '@testwise/shared';
import { ApiError, api, can } from '../lib/api';

interface ConfigEntry {
  key: string;
  label: string;
  description: string;
  public: boolean;
  value: Record<string, unknown>;
  default: Record<string, unknown>;
  version: number;
  updatedAt: string | null;
}

/** Friendly labels, enum options and warnings for individual fields. */
const FIELD_META: Record<string, { label?: string; options?: string[]; hint?: string; percent?: boolean }> = {
  'wallet.settings.enabled': { label: 'Wallet on', hint: 'Shows the wallet, top-ups and rewards in the app.' },
  'wallet.settings.automaticCoinGrantsEnabled': { label: 'Allow automatic coin rewards', hint: 'Off by default. Applies to welcome, study, referral and casual-duel rewards and to bonuses on new coin pack purchases. Base pack coins, admin adjustments and approved settlements are separate.' },
  'wallet.settings.newcomerBonusCoins': { label: 'Welcome bonus coins', hint: 'Set to 0 for no welcome bonus. A positive amount also requires automatic coin rewards to be on.' },
  'wallet.settings.coinNameEn': { label: 'Coin name (English)' },
  'wallet.settings.coinNameHi': { label: 'Coin name (Hindi)' },
  'wallet.settings.coinValuePaise': { label: 'Value of 1 coin (paise)', hint: 'Used for accounting (coin liability) and margins. Changing it later revalues outstanding coins.' },
  'wallet.settings.topUpCoinsPerRupee': { label: 'Top-up: Coins per ₹1 (Rupee)', hint: 'Conversion rate when students purchase coin packs from top-up screen.' },
  'wallet.settings.withdrawalCoinValuePaise': { label: 'Withdrawal: Coin value in paise (₹1 = 100 paise)', hint: 'e.g. 10 paise means 10 coins = ₹1 when students cash out to UPI.' },
  'wallet.settings.topUpEnabled': { label: 'Allow coin top-ups' },
  'wallet.settings.maxTopUpPaisePerDay': { label: 'Max top-up per student per day (paise)' },
  'wallet.settings.minorTopUpAllowed': { label: 'Allow under-18 accounts to top up' },
  'wallet.settings.redemptionsEnabled': { label: 'Allow reward redemptions' },
  'wallet.settings.upiPayoutsEnabled': { label: 'Allow UPI payouts', hint: 'Also needs “Allow cash rewards” in Money model. Earned coins only, adults only, always manually approved. Get legal advice first.' },
  'wallet.settings.maxRedemptionsPerDay': { label: 'Max redemptions per student per day' },
  'wallet.settings.minRedemptionCoins': { label: 'Minimum coins for redemption', hint: 'Students must hold at least this many available coins before redeeming rewards (0 = no minimum).' },
  'wallet.settings.duelWinCoins': { label: 'Coins for winning a duel against a real student (0 = off)', hint: 'Never paid for bot duels. Update the duel FAQ if you turn this on.' },
  'wallet.settings.tournamentPrizesAsCoins': { label: 'Allow paying tournament prizes as coins' },
  'wallet.settings.autoApproveBelowCoins': { label: 'Auto-approve non-UPI redemptions up to this many coins (0 = off)' },
  'referral.settings.enabled': { label: 'Multi-tier referral program active', hint: 'Enables 3-tier withdrawal commissions and student invite codes.' },
  'referral.settings.tierAPercent': { label: 'Tier A commission % (Direct friends)', hint: 'Rate on a direct friend’s UPI withdrawal. Defaults to 0%.' },
  'referral.settings.tierBPercent': { label: 'Tier B commission % (Level 2 network)', hint: 'Rate on a second-tier friend’s UPI withdrawal. Defaults to 0%.' },
  'referral.settings.tierCPercent': { label: 'Tier C commission % (Level 3 network)', hint: 'Rate on a third-tier friend’s UPI withdrawal. Defaults to 0%.' },
  'referral.settings.signupBonusCoins': { label: 'Welcome bonus coins for new student using invite code' },
  'referral.settings.referrerSignupBonusCoins': { label: 'Referrer bonus coins when a friend joins with their code' },
  'referral.settings.minWithdrawalForCommissionPaise': { label: 'Minimum withdrawal amount to trigger commissions (paise)', hint: '1000 paise = ₹10' },
  'features.flags.leaderboards': { label: 'Show Leaderboards on Home & Arena', hint: 'When disabled, a high-converting Spotlight of Offers, Quizzes, Series & Tournaments is shown instead.' },
  'duels.paid.enabled': { label: 'Coin duels on', hint: 'Master switch for admin-created coin duels. Needs the wallet to be enabled too.' },
  'duels.paid.entrySource': { label: 'Which coins can pay the entry fee', options: ['EARNED_ONLY', 'EARNED_FIRST', 'ANY'], hint: 'ANY uses purchased coins first. EARNED_FIRST uses earned coins first. EARNED_ONLY excludes purchased coins. Purchased stakes remain non-withdrawable in prizes. Underage accounts and accounts without a birth date can only use earned coins.' },
  'duels.paid.minorsAllowed': { label: 'Allow under-18 students (earned coins only, guardian consent required)' },
  'duels.paid.waitMinutes': { label: 'Refund a waiting player after (minutes)' },
  'duels.paid.readySeconds': { label: 'Both players must connect within (seconds) or the duel is cancelled and refunded' },
  'duels.paid.maxActiveRoomsPerUser': { label: 'Coin duels a student can hold at once' },
  'duels.paid.maxEntriesPerDay': { label: 'Max coin duels per student per day' },
  'duels.paid.maxEntryCoinsPerDay': { label: 'Max coins a student can stake per day' },
  'gamification.coins.enabled': { label: 'Study coin rewards on', hint: 'Requires automatic coin rewards to be on. Set the individual rewards and a daily cap to start granting coins.' },
  'gamification.coins.dailyRewards': { label: 'Daily check-in coins for day 1…7 of a streak' },
  'gamification.coins.levelUpCoinsBase': { label: 'Level-up coins per level (level 5 pays 5× this)' },
  'gamification.coins.levelUpCoinsMax': { label: 'Maximum coins for a single level-up' },
  'gamification.coins.missionCoins': { label: 'Coins for each completed daily mission' },
  'gamification.coins.xpPerLevel': { label: 'XP for level 2 (each next level needs this much more)' },
  'gamification.coins.dailyEarnCap': { label: 'Most coins a student can earn from rewards per day' },
  'ai.settings.enabled': { label: 'AI features enabled', hint: 'Master toggle for Coarena Model API features.' },
  'ai.settings.model': { label: 'Model ID', options: ['gemini-3-8-flash', 'deepseek-v4-1-flash-1017', 'gpt-6-1-sol', 'gpt-6-astra', 'gemini-4-carbon'], hint: 'Model from https://coarena.ai/api/v1/models' },
  'ai.settings.provider': { label: 'Provider mode', options: ['coarena', 'openai', 'anthropic'] },
  'ai.settings.temperature': { label: 'Temperature (0.0 to 1.0)', hint: 'Lower is more deterministic/factual.' },
  'ai.settings.maxTokens': { label: 'Max output tokens' },
  'ai.settings.studentHintsEnabled': { label: 'Allow student hints during practice' },
  'ai.settings.studentExplanationEnabled': { label: 'Allow student AI doubt explanation' },
  'proctoring.policy.enabled': { label: 'Proctoring on', hint: 'Off = every proctored test runs unproctored.' },
  'proctoring.policy.consentVersion': { label: 'Consent version', hint: 'Change this when you change what is monitored; every student must accept again.' },
  'proctoring.policy.allowMinors': { label: 'Allow under-18s in camera/mic proctored tests', hint: 'Off by default (DPDP Act: no behavioural monitoring of children). Enable only with legal advice and verified guardian consent.' },
  'proctoring.policy.requireNativeApp': { label: 'Require the mobile app (block web & Expo Go)' },
  'proctoring.policy.faceCheckIntervalSeconds': { label: 'Face check every (seconds)' },
  'proctoring.policy.wallSnapshotSeconds': { label: 'Send a snapshot to the monitor wall every (seconds)' },
  'proctoring.policy.faceMissingSeconds': { label: 'Flag “face not visible” after (seconds)' },
  'proctoring.policy.lookAwayDegrees': { label: 'Head turned more than (degrees) counts as looking away' },
  'proctoring.policy.lookAwaySeconds': { label: 'Flag looking away after (seconds)' },
  'proctoring.policy.speechDetection': { label: 'Detect speech and spoken answers' },
  'proctoring.policy.speechLocale': { label: 'Speech language', options: ['en-IN', 'hi-IN'] },
  'proctoring.policy.voiceMinWords': { label: 'Flag talking after this many words' },
  'proctoring.policy.noiseLevel': { label: 'Background noise level that counts as loud (0–10)' },
  'proctoring.policy.noiseSeconds': { label: 'Flag loud noise after (seconds)' },
  'proctoring.policy.audioClipSeconds': { label: 'Audio clip attached to speech flags (seconds, 0 = none)' },
  'proctoring.policy.blockRooted': { label: 'Block rooted / jailbroken phones' },
  'proctoring.policy.blockEmulator': { label: 'Block emulators' },
  'proctoring.policy.blockUsbDebugging': { label: 'Block when USB debugging is on (otherwise warn)' },
  'proctoring.policy.blockUnknownAccessibility': { label: 'Block unknown accessibility services (otherwise warn)', hint: 'Remote-control apps use accessibility services, but so do password managers and assistive tools.' },
  'proctoring.policy.blockHeadphones': { label: 'Block when headphones are connected (otherwise warn)' },
  'proctoring.policy.autoSubmitRules': { label: 'Automatic submission rules', hint: 'Only these repeated violations submit a test on their own. flag = APP_SWITCH or MULTIPLE_FACES, count = how many times, minConfidence = detector confidence needed to count. Every other flag waits for an admin.' },
  'proctoring.policy.trustReviewBelow': { label: 'Flag a student for review when trust falls below (0–100)', hint: 'Trust starts at 100 and drops with each flag. Admin-only; students never see it.' },
  'proctoring.policy.objectDetection': { label: 'Master switch: phone / object detection', hint: 'Off = no exam can use it, whatever its own settings say.' },
  'proctoring.policy.objectConfidence': { label: 'Object detection confidence needed to flag (0.3–0.95)', hint: 'Lower catches more phones but flags more innocent objects.' },
  'proctoring.policy.requireScreenShare': { label: 'Master switch: screen sharing to proctors (Android)', hint: 'While sharing, the black-screen protection is lifted so the proctor can see the screen.' },
  'proctoring.policy.instantDisqualifyFlags': { label: 'Flags that disqualify instantly (for exams that enable it)', hint: 'Ends the test at once and queues a disqualification that a reviewer can reverse. Start with PHONE_DETECTED and MULTIPLE_FACES only after testing false-positive rates.' },
  'proctoring.policy.instantDisqualifyConfidence': { label: 'Minimum detector confidence for instant disqualification (0.5–1)' },
  'proctoring.policy.minDownMbps': { label: 'Connection check: minimum download speed (Mbps)' },
  'proctoring.policy.maxRttMs': { label: 'Connection check: maximum delay (ms)' },
  'proctoring.policy.requireAttestation': { label: 'Require Play Integrity / App Attest', hint: 'Students must prove the official, unmodified app is running on a genuine, certified phone. Needs the server keys and the fields below; without them every proctored start is blocked unless “fail open” is on.' },
  'proctoring.policy.requireStrongIntegrity': { label: 'Require STRONG integrity (hardware-backed, recently patched)', hint: 'Stricter than “device integrity”. Blocks older phones that are not rooted; raise only if you accept that.' },
  'proctoring.policy.blockRiskyApps': { label: 'Block when Google reports a screen-capture, remote-control or overlay app running' },
  'proctoring.policy.attestationAndroidPackage': { label: 'Android package name', hint: 'Must match the app build, e.g. app.testwise.student.' },
  'proctoring.policy.attestationCertDigests': { label: 'Android signing-certificate SHA-256 digests (base64url)', hint: 'From Play Console → App integrity. Rejects re-signed copies of the app.' },
  'proctoring.policy.attestationIosAppId': { label: 'iOS App ID (TEAMID.bundleId)', hint: 'Needed to verify App Attest.' },
  'proctoring.policy.attestationCloudProjectNumber': { label: 'Google Cloud project number', hint: 'The project linked to the app in Play Console; used by the app to request integrity tokens.' },
  'proctoring.policy.reattestMinutes': { label: 'Re-verify the phone every (minutes, 0 = only at start)' },
  'proctoring.policy.attestationFailOpen': { label: 'Let students start when verification is unreachable (flags it for review)', hint: 'Off = a Google/Apple/server outage blocks proctored tests. On = outage weakens the check.' },
  'proctoring.policy.collusionMinSharedWrong': { label: 'Collusion: minimum identical wrong answers' },
  'proctoring.policy.collusionMinRatio': { label: 'Collusion: share of the smaller wrong-answer set that must match (0.3–1)' },
  'proctoring.policy.minSecondsPerAnswer': { label: 'Answer speed: seconds under which an answer counts as implausibly fast' },
  'proctoring.policy.heartbeatSeconds': { label: 'Heartbeat every (seconds)' },
  'proctoring.policy.offlineFlagSeconds': { label: 'Flag lost connection after (seconds)' },
  'proctoring.policy.warningCooldownSeconds': { label: 'Minimum gap between automatic warnings of the same kind (seconds)' },
  'proctoring.policy.autoTerminateAtPoints': { label: 'End the test automatically at this risk score (0 = never)' },
  'proctoring.policy.autoTerminateOnCritical': { label: 'End the test automatically on any critical flag', hint: 'Accounts are never blocked automatically.' },
  'proctoring.policy.liveEnabled': { label: 'Allow live camera/voice viewing (LIVE mode)' },
  'proctoring.policy.evidenceRetentionDays': { label: 'Delete snapshots and clips after (days)' },
  'proctoring.policy.confirmedEvidenceRetentionDays': { label: 'Keep evidence of confirmed flags for (days)' },
  'auth.methods.emailPassword': { label: 'Email & password' },
  'auth.methods.google': { label: 'Continue with Google', hint: 'Needs the Firebase project to be connected; until then students see "not available yet".' },
  'auth.methods.phoneOtp': { label: 'Mobile OTP', hint: 'No SMS provider chosen yet. Keep off until one is configured.' },
  'payments.gateway.provider': { label: 'Active gateway', options: ['MOCK', 'RAZORPAY', 'PAYTM'], hint: 'Select Razorpay to use hosted checkout. If Razorpay is inactive and Manual UPI is enabled, coin top-ups use the UPI QR.' },
  'payments.manualUpi.enabled': { label: 'Enable manual UPI fallback', hint: 'When Razorpay is inactive, students can pay by QR and submit a UTR. Finance must match the bank transfer before any coins are credited.' },
  'payments.manualUpi.upiId': { label: 'Receiving UPI ID', hint: 'The exact merchant UPI ID for the receiving account. Testwise generates a QR using this ID and each order’s amount.' },
  'payments.manualUpi.payeeName': { label: 'Payee name', hint: 'Shown beside the QR so students can match the payee in their UPI app.' },
  'payments.manualUpi.reviewHours': { label: 'Review estimate in hours', hint: 'Displayed to students after they submit a UTR. This is an estimate, not an automatic approval deadline.' },
  'payments.gateway.upiEnabled': { label: 'UPI' },
  'payments.gateway.cardsEnabled': { label: 'Cards' },
  'payments.gateway.netbankingEnabled': { label: 'Net banking' },
  'payments.gateway.razorpayKeyId': { label: 'Razorpay Key ID', hint: 'From Razorpay Dashboard → Settings → API Keys. Leave blank to fall back to RAZORPAY_KEY_ID in server .env.' },
  'payments.gateway.razorpayKeySecret': { label: 'Razorpay Key Secret', hint: 'From Razorpay Dashboard → Settings → API Keys. Keep secure. Leave blank to fall back to RAZORPAY_KEY_SECRET in server .env.' },
  'payments.gateway.razorpayWebhookSecret': { label: 'Razorpay Webhook Secret', hint: 'Set in Razorpay Dashboard → Webhooks. Used to verify webhook signatures. Leave blank to fall back to RAZORPAY_WEBHOOK_SECRET in server .env.' },
  'policy.money.paidEntryEnabled': { label: 'Allow paid-entry tournaments', hint: 'Get legal advice first (Online Gaming Act 2025).' },
  'policy.money.cashRewardsEnabled': { label: 'Allow cash rewards' },
  'policy.money.entryFundedPrizesEnabled': { label: 'Allow prizes funded by entry fees' },
  'policy.age.adultAge': { label: 'Adult age' },
  'policy.age.minorPaidEntryAllowed': { label: 'Minors may pay entry fees' },
  'policy.age.minorRequiresGuardianConsent': { label: 'Minors need guardian consent' },
  'policy.age.minorHideRealName': { label: 'Hide minors\' real names on leaderboards' },
  'policy.age.ageVerificationEnabled': { label: 'Age verification enabled', hint: 'When OFF (default), DOB is not collected and age-based restrictions are not enforced on exams/series. When ON, DOB is required and age rules apply.' },
  'app.status.maintenance': { label: 'Maintenance mode', hint: 'Students see the message below instead of the app.' },
  'app.status.maintenanceMessageEn': { label: 'Maintenance message (English)' },
  'app.status.maintenanceMessageHi': { label: 'Maintenance message (Hindi)' },
  'app.status.minAppVersion': { label: 'Minimum app version', hint: 'Older apps are asked to update.' },
  'exam.integrity.gracePeriodSeconds': { label: 'Grace period after time ends (seconds)', hint: 'Answers sent during this window still count (covers slow networks).' },
  'exam.integrity.autosaveIntervalSeconds': { label: 'Autosave interval (seconds)' },
  'exam.integrity.warnOnAppBackground': { label: 'Warn students when they leave the app during a test' },
  'exam.integrity.autoSubmitAfterBackgroundCount': { label: 'Auto-submit after this many app switches (0 = never)', hint: 'App switches are always logged for review.' },
  'exam.integrity.cameraPreviewEnabled': { label: 'Require camera preview during exams', hint: 'Students must consent and grant camera permission. The current app does not transmit or save video, run face detection, or show a live feed to admins.' },
  'exam.integrity.preventScreenshots': { label: 'Block screenshots while taking exams', hint: 'Supported on Android and iOS. This does not detect all third-party screen recording, mirroring, or external cameras.' },
  'exam.integrity.microphoneLevelMonitoringEnabled': { label: 'Monitor microphone level during exams', hint: 'Students must grant microphone permission. Only coarse loudness events are sent; raw audio and transcripts are not stored.' },
  'exam.integrity.microphoneNoiseThresholdDb': { label: 'Background-noise threshold (dBFS)', hint: 'Lower values are more sensitive. This is a review signal and cannot identify speech or cheating.' },
  'results.policy.multiSelectScoring': { label: 'Multiple-answer scoring', options: ['ALL_OR_NOTHING', 'PARTIAL'], hint: 'Partial: proportional marks when only correct options are picked.' },
  'results.policy.showLiveLeaderboard': { label: 'Show live leaderboard while a tournament runs' },
  'results.policy.leaderboardSize': { label: 'Leaderboard rows shown to students' },
  'results.policy.autoPublishProvisional': { label: 'Publish provisional results automatically when the window closes' },
  'results.policy.appealWindowHours': { label: 'Appeal window (hours) after provisional results' },
  'results.policy.hideMinorNames': { label: 'Shorten names of under-18 students on leaderboards' },
  'payments.policy.orderExpiryMinutes': { label: 'Checkout expires after (minutes)', hint: 'Unpaid seats are released after this.' },
  'payments.policy.gatewayFeePercent': { label: 'Gateway fee % (for the ledger)' },
  'payments.policy.refundDualApprovalAbovePaise': { label: 'Two approvers needed above (paise)', hint: '50000 = ₹500' },
  'payments.policy.allowStudentCancelPaidEntry': { label: 'Students may cancel paid entries (auto-refund) while registration is open' },
  'payments.policy.waitlistEnabled': { label: 'Waitlist when free tournaments are full' },
  'gamification.xp.perTestCompleted': { label: 'XP per completed test' },
  'gamification.xp.perCorrectAnswer': { label: 'XP per correct answer' },
  'gamification.xp.perTournamentJoined': { label: 'XP for joining a tournament' },
  'gamification.xp.top10TournamentBonus': { label: 'Bonus XP for a top-10 finish' },
  'gamification.xp.perDailyLogin': { label: 'XP for opening the app each day' },
  'gamification.xp.homeLeaderboardSize': { label: 'Leaderboard size on Home' },
  'support.contact.email': { label: 'Support email' },
  'support.contact.hoursEn': { label: 'Support hours (English)' },
  'support.contact.hoursHi': { label: 'Support hours (Hindi)' },
  'support.contact.ticketsEnabled': { label: 'Students can raise tickets in the app' },
  'duels.settings.questionCount': { label: 'Questions per duel' },
  'duels.settings.secondsPerQuestion': { label: 'Seconds per question' },
  'duels.settings.pointsCorrect': { label: 'Points for a correct answer' },
  'duels.settings.maxSpeedBonus': { label: 'Max speed bonus points' },
  'duels.settings.startingRating': { label: 'Starting rating for new players' },
  'duels.settings.ratingK': { label: 'Rating change speed (Elo K)' },
  'duels.settings.ratingWindow': { label: 'Matchmaking rating range (±)' },
  'duels.settings.ratingWindowGrowthPerSecond': { label: 'Range widens per second of waiting' },
  'duels.settings.xpWin': { label: 'XP for a win' },
  'duels.settings.xpDraw': { label: 'XP for a draw' },
  'duels.settings.xpLoss': { label: 'XP for a loss' },
  'duels.settings.xpFromBotDuels': { label: 'Give XP in duels against bots' },
  'duels.settings.rematchWindowSeconds': { label: 'Rematch window (seconds)' },
  'notifications.schedule.tournamentStartReminders': { label: 'Start reminders (minutes before; comma separated)' },
  'notifications.schedule.tournamentEndingReminderMinutes': { label: '"Window closing" reminder (minutes before end, 0 = off)' },
  'notifications.schedule.registrationClosingReminderMinutes': { label: '"Last call" before registration closes (minutes, 0 = off)' },
  'notifications.schedule.seatsFillingPercent': { label: '"Join fast" alert when seats are this % full (0 = off)' },
  'notifications.schedule.newTournamentAlerts': { label: 'Alert followers of an exam about new tournaments' },
  'notifications.schedule.streakReminderHourIst': { label: 'Streak reminder hour, IST (-1 = off)' },
  'notifications.schedule.accessExpiringDays': { label: 'Warn before series access expires (days, 0 = off)' },
  'notifications.schedule.quietHoursStartIst': { label: 'Quiet hours start (IST hour) — promotions wait' },
  'notifications.schedule.quietHoursEndIst': { label: 'Quiet hours end (IST hour)' },
  'notifications.schedule.maxPromotionsPerDay': { label: 'Max promotional pushes per student per day' },
  'duels.bots.enabled': { label: 'Use bots when no opponent is found' },
  'duels.bots.waitSecondsBeforeBot': { label: 'Wait before bot joins (seconds)' },
  'duels.bots.knowsAnswers': { label: 'Bot knows the answer key', hint: 'On: answers correctly at the accuracy below. Off: guesses only.' },
  'duels.bots.adaptiveToPlayerRating': { label: 'Match bot skill to player rating' },
  'duels.bots.accuracyEasy': { label: 'Accuracy – easy questions', percent: true },
  'duels.bots.accuracyMedium': { label: 'Accuracy – medium questions', percent: true },
  'duels.bots.accuracyHard': { label: 'Accuracy – hard questions', percent: true },
  'duels.bots.minAnswerSeconds': { label: 'Fastest answer (seconds)' },
  'duels.bots.maxAnswerSeconds': { label: 'Slowest answer (seconds)' },
  'duels.bots.skipProbability': { label: 'Chance of skipping a question', percent: true },
  'duels.bots.paidEnabled': { label: 'Allow bots in paid coin duels', hint: 'When on, bots fill seats in paid duels only when live users are missing' },
  'duels.bots.paidWaitSecondsBeforeBot': { label: 'Paid duels: wait before bot joins (seconds)', hint: 'How long a student waits in a paid room before a bot can join' },
  'duels.bots.paidFrequencyPercent': { label: 'Paid duels: bot appearance frequency', hint: 'Chance of bot joining when wait time passes (0% = never, 100% = always)', percent: true },
  'duels.bots.paidAccuracyEasy': { label: 'Paid duels: accuracy – easy questions', percent: true },
  'duels.bots.paidAccuracyMedium': { label: 'Paid duels: accuracy – medium questions', percent: true },
  'duels.bots.paidAccuracyHard': { label: 'Paid duels: accuracy – hard questions', percent: true },
  'duels.bots.paidMinAnswerSeconds': { label: 'Paid duels: fastest answer (seconds)' },
  'duels.bots.paidMaxAnswerSeconds': { label: 'Paid duels: slowest answer (seconds)' },
  'duels.bots.paidSkipProbability': { label: 'Paid duels: chance of skipping', percent: true },
  'duels.bots.paidAdaptiveToPlayerRating': { label: 'Paid duels: match bot skill to player rating' },
  'duels.bots.paidWinLossMode': {
    label: 'Paid duels: win/loss control mode',
    hint: 'AUTO_TARGET: aims for target win rate; FORCE_HUMAN_WIN: guarantees student victory; FORCE_BOT_WIN: bot wins; SKILL_ONLY: pure skill',
    options: ['AUTO_TARGET', 'FORCE_HUMAN_WIN', 'FORCE_BOT_WIN', 'SKILL_ONLY'],
  },
  'duels.bots.paidTargetWinRate': { label: 'Paid duels: target bot win rate', hint: 'Fraction of matches bots win (e.g. 40% bot wins / 60% human wins)', percent: true },
  'duels.bots.paidMaxConsecutiveWins': { label: 'Paid duels: max consecutive bot wins', hint: 'Bot will yield to prevent frustrating student loss streaks' },
  'duels.bots.defaultPaidBalance': { label: 'Paid duels: default starting balance for bots (coins)' },
  'compete.hub.enabled': { label: 'Compete hub enabled' },
  'compete.hub.defaultMode': { label: 'Default Compete mode tab', options: ['quiz_battle', 'stake_duel', 'test_wars', 'leaderboard'] },
  'compete.twi.enabled': { label: 'Twi companion enabled on Compete' },
  'compete.eligibility.defaultCountry': { label: 'Default jurisdiction country code (e.g. IN)' },
  'rewards.compete.seasonPassCoinsCost': { label: 'Season Pass price (coins)' },
  'gamification.progression.divisionsEnabled': {
    label: 'Enable competitive divisions (III → II → I)',
    hint: 'Splits each rank tier into descending Roman sub-divisions between rating boundaries.',
  },
  'gamification.progression.divisionsPerTier': {
    label: 'Divisions per tier (1–4)',
    hint: 'Number of sub-divisions per tier (e.g. 3 renders III → II → I).',
  },
  'gamification.progression.demotionProtectionMatches': {
    label: 'Demotion protection matches (0–5)',
    hint: 'Shield matches granted immediately after promoting into a new tier or division.',
  },
  'gamification.progression.heroicMinRating': {
    label: 'Heroic minimum rating',
    hint: 'Rating floor required to qualify for top-tier Heroic / Grandmaster contender status.',
  },
  'gamification.progression.grandmasterTopN': {
    label: 'Grandmaster top-N cutoff',
    hint: 'Top N ranked players above Heroic minimum rating receive the Grandmaster crown.',
  },
  'gamification.progression.tournamentRpEnabled': {
    label: 'Enable tournament RP bridge',
    hint: 'Grants competitive Rank Points from eligible Test Wars / tournament completions.',
  },
  'gamification.progression.tournamentRpParticipation': {
    label: 'Tournament participation RP',
    hint: 'Base Rank Points awarded when a student completes an eligible tournament.',
  },
  'gamification.progression.tournamentRpTop10Bonus': {
    label: 'Tournament top-10 bonus RP',
    hint: 'Extra Rank Points awarded for finishing inside the top 10 of a tournament.',
  },
  'gamification.progression.dailyGoalSources': {
    label: 'Unified daily goal sources',
    hint: 'Choose which activity types increment a student’s daily goal question counter.',
  },
  'gamification.progression.levelTitles': {
    label: 'Career level titles & badge colors',
    hint: 'Milestones applied by computeLevelProgress(xp) across mobile, compete & admin.',
  },
};

const humanize = (k: string) => k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
const isPlainObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const PET_MANAGED_KEYS = new Set(['pet.published', 'pet.draft', 'compete.draft']);
const SECRET_FIELDS = new Set(['razorpayKeySecret', 'razorpayWebhookSecret']);
const SECRET_MASK = '••••••••';

function SecretInput({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled: boolean;
  onChange: (next: string) => void;
}) {
  const [revealed, setRevealed] = useState(false);
  const isSentinel = value === SECRET_MASK;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <Input
          type={revealed ? 'text' : 'password'}
          autoComplete="new-password"
          value={value}
          disabled={disabled}
          placeholder={isSentinel ? 'Stored secret on server' : 'Enter secret key'}
          onFocus={() => {
            if (isSentinel && !disabled) {
              // Keep masked until user edits or clicks Replace
            }
          }}
          onChange={(e) => {
            const raw = e.target.value;
            if (isSentinel && raw.startsWith(SECRET_MASK)) {
              onChange(raw.slice(SECRET_MASK.length));
            } else {
              onChange(raw);
            }
          }}
          className="flex-1 font-mono"
        />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setRevealed((r) => !r)}
          aria-label={revealed ? 'Hide secret' : 'Reveal secret'}
        >
          {revealed ? <EyeOff size={14} /> : <Eye size={14} />}
        </Button>
        {!disabled && isSentinel && (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange('')}>
            Rotate
          </Button>
        )}
      </div>
      {isSentinel && (
        <p className="text-[11px] text-emerald-700 dark:text-[#8ee5c0]">
          Configured on server (unchanged unless rotated).
        </p>
      )}
    </div>
  );
}

function NumberCsvInput({
  values,
  onChange,
  disabled,
  maxItems,
  allowZero,
  ariaLabel,
}: {
  values: number[];
  onChange: (next: number[]) => void;
  disabled?: boolean;
  maxItems?: number;
  allowZero?: boolean;
  ariaLabel?: string;
}) {
  const joined = values.join(', ');
  const [text, setText] = useState(joined);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(joined);
  }, [joined]);
  const commit = (raw: string) => {
    const parsed = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => Number(s))
      .filter((n) => Number.isFinite(n) && (allowZero ? n >= 0 : n > 0));
    onChange(maxItems ? parsed.slice(0, maxItems) : parsed);
  };
  return (
    <Input
      disabled={disabled}
      aria-label={ariaLabel}
      value={text}
      onFocus={() => {
        focused.current = true;
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        if (!raw.trimEnd().endsWith(',')) commit(raw);
      }}
      onBlur={() => {
        focused.current = false;
        commit(text);
      }}
    />
  );
}

export function SettingsPage() {
  const { data, error, isLoading, refetch, isFetching } = useQuery({ queryKey: ['config'], queryFn: () => api<ConfigEntry[]>('/v1/admin/config') });
  const { hash } = useLocation();
  const writable = can('config.write');

  useEffect(() => {
    if (!hash || !data) return;
    const frame = requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(frame);
  }, [hash, data]);

  return (
    <>
      <PageHeader title="Settings" subtitle="Every switch here changes the live app without a release. Each save is versioned and recorded in the audit log." />
      {!writable && (
        <div role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Read-only access: your role can view settings (<span className="font-mono">config.read</span>) but cannot save changes.
        </div>
      )}
      {isLoading && <p role="status" className="text-sm text-gray-600">Loading settings…</p>}
      {error && <div className="mb-4 space-y-3"><ErrorBox error={error} /><Button variant="secondary" disabled={isFetching} onClick={() => void refetch()}>Retry loading settings</Button></div>}
      {data && data.length > 0 && (
        <nav aria-label="Jump to settings section" className="mb-5 flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-2.5 dark:border-slate-700 dark:bg-[#142039]">
          {data.map((c) => (
            <a
              key={c.key}
              href={`#${c.key}`}
              className="inline-flex min-h-9 items-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-amber-400 hover:bg-amber-50/70 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
            >
              {c.label}
            </a>
          ))}
        </nav>
      )}
      <div className="space-y-6">
        {data?.map((c, index) =>
          PET_MANAGED_KEYS.has(c.key) ? (
            <PetManagedCard key={c.key} entry={c} />
          ) : (
            <ConfigCard
              key={c.key}
              entry={c}
              hash={hash}
              initiallyExpanded={index === 0 || c.key === 'notebook.config' || c.key === 'gamification.progression'}
            />
          ),
        )}
      </div>
    </>
  );
}

function PetManagedCard({ entry }: { entry: ConfigEntry }) {
  const [showHistory, setShowHistory] = useState(false);
  return (
    <div id={entry.key} className="min-w-0 scroll-mt-[72px] lg:scroll-mt-6">
      <Card
        title={
          <span className="flex flex-wrap items-center gap-2">
            {entry.label}
            {entry.public && <Badge tone="blue">sent to app</Badge>}
            <Badge tone="violet">Managed in Pet Studio</Badge>
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/pet-studio"
              className="inline-flex min-h-11 items-center rounded-xl bg-brand-500 px-3.5 py-2 text-xs font-semibold text-ink hover:bg-brand-600"
            >
              Open Pet Growth Studio →
            </Link>
            <Button size="sm" variant="secondary" onClick={() => setShowHistory(true)}>
              <History size={14} /> v{entry.version}
              {entry.updatedAt ? ` · ${fmtDate(entry.updatedAt)}` : ''}
            </Button>
          </div>
        }
      >
        <p className="text-sm text-gray-500">
          {entry.description} Use Pet Growth Studio to edit animations, bilingual copy, tutorials, campaigns, and simulator safely without schema corruption.
        </p>
      </Card>
      {showHistory && <HistoryModal configKey={entry.key} currentVersion={entry.version} onClose={() => setShowHistory(false)} />}
    </div>
  );
}

function ConfigCard({ entry, hash, initiallyExpanded }: { entry: ConfigEntry; hash: string; initiallyExpanded: boolean }) {
  const qc = useQueryClient();
  const [value, setValue] = useState(entry.value);
  const [expanded, setExpanded] = useState(initiallyExpanded || hash === `#${entry.key}`);
  const baseValue = useRef(entry.value);
  const [showHistory, setShowHistory] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState<unknown>(null);
  const writable = can('config.write');
  useEffect(() => {
    if (hash === `#${entry.key}`) setExpanded(true);
  }, [hash, entry.key]);
  useEffect(() => {
    const previous = baseValue.current;
    baseValue.current = entry.value;
    setValue((draft) => JSON.stringify(draft) === JSON.stringify(previous) ? entry.value : draft);
  }, [entry.value]);
  const dirty = JSON.stringify(value) !== JSON.stringify(entry.value);

  const save = useMutation({
    mutationFn: () => api(`/v1/admin/config/${entry.key}`, { method: 'PUT', json: { value, expectedVersion: entry.version } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['config'] });
      void qc.invalidateQueries({ queryKey: ['pet-config'] });
      void qc.invalidateQueries({ queryKey: ['bot-config'] });
    },
  });
  const staleConfig = save.error instanceof ApiError && save.error.status === 409;
  async function reloadCurrentConfig() {
    setReloading(true);
    setReloadError(null);
    try {
      const rows = await qc.fetchQuery({
        queryKey: ['config'],
        queryFn: () => api<ConfigEntry[]>('/v1/admin/config'),
        staleTime: 0,
      });
      const latest = rows.find((row) => row.key === entry.key);
      if (!latest) throw new Error('The current setting was not returned by the server.');
      setValue(latest.value);
      baseValue.current = latest.value;
      save.reset();
    } catch (error) {
      setReloadError(error);
    } finally {
      setReloading(false);
    }
  }

  const preview = useMutation({
    mutationFn: async () => {
      const source = JSON.stringify(value);
      const result = await api<{ value: Record<string, unknown> }>(`/v1/admin/config/${entry.key}/preview`, { method: 'POST', json: { value } });
      return { ...result, source };
    },
  });
  const previewReset = preview.reset;
  useEffect(() => { previewReset(); }, [value, previewReset]);

  return (
    <div id={entry.key} className="min-w-0 scroll-mt-[72px] lg:scroll-mt-6">
      <Card
        className="min-w-0"
        title={
          <span className="flex flex-wrap items-center gap-2">
            {entry.label} {entry.public && <Badge tone="blue">sent to app</Badge>}
            {dirty && <Badge tone="amber">Unsaved changes</Badge>}
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setExpanded((open) => !open)} aria-expanded={expanded} aria-controls={`${entry.key}-fields`} className="min-h-11 rounded-lg px-3 text-sm font-semibold text-brand-700 hover:bg-gray-100">
              {expanded ? 'Hide fields' : 'Show fields'}
            </button>
            <button type="button" onClick={() => setShowHistory(true)} aria-label={`Version history for ${entry.label} (v${entry.version})`} className="flex min-h-11 items-center gap-1 rounded-lg px-2.5 text-xs text-gray-600 hover:bg-gray-100 hover:text-ink">
              <History size={14} /> v{entry.version}
              {entry.updatedAt && ` · ${fmtDate(entry.updatedAt)}`}
            </button>
          </div>
        }
      >
        <p className="-mt-2 mb-4 text-sm text-gray-500">{entry.description}</p>
        <div id={`${entry.key}-fields`}>
        {expanded && <div className="tw-motion-feedback">
        {entry.key === 'notebook.config' ? (
          <NotebookConfigEditor
            value={value}
            defaultValue={entry.default}
            writable={writable}
            onChange={(next) => setValue(next)}
          />
        ) : entry.key === 'crm.copy' ? (
          <CrmCopyEditor
            value={value}
            defaultValue={entry.default}
            writable={writable}
            onChange={(next) => setValue(next)}
          />
        ) : entry.key === 'gamification.progression' ? (
          <ProgressionConfigEditor
            value={value}
            defaultValue={entry.default}
            fieldMeta={FIELD_META}
            writable={writable}
            onChange={(next) => setValue(next)}
          />
        ) : (
        <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
          {Object.entries(value).map(([field, v]) => {
            const meta = FIELD_META[`${entry.key}.${field}`] ?? {};
            const label = meta.label ?? humanize(field);
            const setField = (nv: unknown) => setValue({ ...value, [field]: nv });
            const defField = entry.default[field];

            if (field === 'dailyRewards') {
              return (
                <Field key={field} label={label} hint={meta.hint}>
                  <NumberCsvInput values={(v as number[]) ?? []} allowZero maxItems={7} disabled={!writable} onChange={setField} />
                </Field>
              );
            }
            if (field === 'instantDisqualifyFlags' || field === 'strictFlags') {
              const chosen = new Set((v as string[]) ?? []);
              return (
                <Field key={field} label={label} hint={meta.hint} className="md:col-span-2">
                  <div className="grid gap-2 rounded-xl border border-gray-200 p-3 sm:grid-cols-2 lg:grid-cols-3">
                    {PROCTOR_FLAG_TYPES.filter((t) => t !== 'ADMIN_NOTE').map((t) => (
                      <label key={t} className="flex min-h-10 items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          disabled={!writable}
                          checked={chosen.has(t)}
                          onChange={(e) => setField(e.target.checked ? [...chosen, t] : [...chosen].filter((x) => x !== t))}
                        />
                        {FLAG_TYPES[t].labelEn}
                      </label>
                    ))}
                  </div>
                </Field>
              );
            }
            if (field === 'attestationCertDigests') {
              return (
                <Field key={field} label={label} hint={meta.hint}>
                  <CsvInput values={(v as string[]) ?? []} disabled={!writable} onChange={setField} />
                </Field>
              );
            }
            if (field === 'streakMilestones' && Array.isArray(v)) {
              return <ArrayEditor key={field} label={label} rows={v as Record<string, unknown>[]} template={{ days: 7, coins: 1 }} onChange={setField} disabled={!writable} />;
            }
            const isNumArray = Array.isArray(defField) ? defField.length === 0 ? false : typeof defField[0] === 'number' : Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'number');
            if (isNumArray || (Array.isArray(v) && field.toLowerCase().includes('reminders'))) {
              return (
                <Field key={field} label={label} hint={meta.hint}>
                  <NumberCsvInput values={(v as number[]) ?? []} disabled={!writable} onChange={setField} />
                </Field>
              );
            }
            if (Array.isArray(v)) {
              const rowTemplate = Array.isArray(defField) && isPlainObj(defField[0]) ? (defField[0] as Record<string, unknown>) : {};
              return <ArrayEditor key={field} label={label} rows={v as Record<string, unknown>[]} template={rowTemplate} onChange={setField} disabled={!writable} />;
            }
            if (isPlainObj(v)) {
              return (
                <div key={field} className="space-y-3 rounded-xl border border-gray-200 p-4 md:col-span-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-gray-600">{label}</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {Object.entries(v).map(([subKey, subVal]) => (
                      <Field key={subKey} label={humanize(subKey)}>
                        {typeof subVal === 'boolean' ? (
                          <Toggle checked={subVal} onChange={(nv) => setField({ ...v, [subKey]: nv })} label={humanize(subKey)} disabled={!writable} />
                        ) : typeof subVal === 'number' ? (
                          <DraftNumberInput value={subVal} disabled={!writable} onCommit={(nv) => setField({ ...v, [subKey]: nv })} />
                        ) : (
                          <Input
                            className={subKey.endsWith('Hi') ? 'hindi' : ''}
                            value={String(subVal ?? '')}
                            disabled={!writable}
                            onChange={(e) => setField({ ...v, [subKey]: e.target.value })}
                          />
                        )}
                      </Field>
                    ))}
                  </div>
                </div>
              );
            }
            if (typeof v === 'boolean') {
              return (
                <div key={field} className="rounded-xl bg-gray-50 p-3">
                  <Toggle checked={v} onChange={setField} label={label} disabled={!writable} />
                  {meta.hint && <p className="mt-1 pl-[52px] text-xs text-gray-500">{meta.hint}</p>}
                </div>
              );
            }
            if (meta.options) {
              return (
                <Field key={field} label={label} hint={meta.hint}>
                  <Select value={String(v)} onChange={(e) => setField(e.target.value)} disabled={!writable}>
                    {meta.options.map((o) => <option key={o}>{o}</option>)}
                  </Select>
                </Field>
              );
            }
            if (typeof v === 'number') {
              return (
                <Field key={field} label={meta.percent ? `${label} (%)` : label} hint={meta.hint}>
                  <DraftNumberInput
                    step={meta.percent ? 0.5 : 'any'}
                    disabled={!writable}
                    value={meta.percent ? Math.round(v * 1000) / 10 : v}
                    onCommit={(num) => setField(meta.percent ? num / 100 : num)}
                  />
                </Field>
              );
            }
            if (SECRET_FIELDS.has(field)) {
              return (
                <Field key={field} label={label} hint={meta.hint}>
                  <SecretInput value={String(v ?? '')} disabled={!writable} onChange={setField} />
                </Field>
              );
            }
            return (
              <Field key={field} label={label} hint={meta.hint} className={String(v ?? '').length > 40 ? 'md:col-span-2' : ''}>
                <Input className={field.endsWith('Hi') ? 'hindi' : ''} value={String(v ?? '')} onChange={(e) => setField(e.target.value)} disabled={!writable} />
              </Field>
            );
          })}
        </div>
        )}
        <div className="mt-4 space-y-2">
          <ErrorBox error={save.error} />
          <ErrorBox error={preview.error} />
          <ErrorBox error={reloadError} />
          {staleConfig && (
            <Button size="sm" variant="secondary" disabled={reloading} onClick={() => void reloadCurrentConfig()}>
              {reloading ? 'Reloading current version…' : 'Reload current version'}
            </Button>
          )}
        </div>
        {preview.data && preview.data.source === JSON.stringify(value) && <div className="mt-3 rounded-xl border border-gray-200 p-3">
          <p className="text-sm font-semibold" role="status">Valid configuration preview — not saved</p>
          <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(preview.data.value, null, 2)}</pre>
        </div>}
        {writable && (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={preview.isPending || save.isPending} onClick={() => preview.mutate()}>Validate & preview</Button>
            <Button size="sm" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>Save</Button>
            {dirty && <Button size="sm" variant="ghost" onClick={() => setValue(entry.value)}>Discard</Button>}
            <Button size="sm" variant="ghost" onClick={() => setValue(entry.default)}>Reset to defaults</Button>
          </div>
        )}
        </div>}
        </div>
      </Card>
      {showHistory && <HistoryModal configKey={entry.key} currentVersion={entry.version} onClose={() => setShowHistory(false)} />}
    </div>
  );
}

function HistoryModal({ configKey, currentVersion, onClose }: { configKey: string; currentVersion: number; onClose: () => void }) {
  const qc = useQueryClient();
  const [selectedVersion, setSelectedVersion] = useState<number | null>(null);
  const restore = useMutation({
    mutationFn: (version: number) => api(`/v1/admin/config/${configKey}/restore`, { method: 'POST', json: { version, expectedVersion: currentVersion } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['config'] });
      void qc.invalidateQueries({ queryKey: ['pet-config'] });
      void qc.invalidateQueries({ queryKey: ['bot-config'] });
      void qc.invalidateQueries({ queryKey: ['config-history', configKey] });
      onClose();
    },
  });
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['config-history', configKey],
    queryFn: () => api<{ id: string; version: number; oldValue: unknown; newValue: unknown; changedById: string; createdAt: string }[]>(`/v1/admin/config/${configKey}/history`),
  });
  return (
    <Modal open onClose={onClose} title={`History · ${configKey}`} wide>
      <ErrorBox error={restore.error} />
      {restore.error instanceof ApiError && restore.error.status === 409 && (
        <Button size="sm" variant="secondary" className="mt-2" onClick={() => { restore.reset(); void qc.invalidateQueries({ queryKey: ['config'] }); void refetch(); }}>
          Reload latest version
        </Button>
      )}
      {isLoading ? <p role="status">Loading history…</p> : error ? <div className="space-y-3"><ErrorBox error={error} /><Button variant="secondary" onClick={() => void refetch()}>Retry loading history</Button></div> : !data?.length ? (
        <p className="text-sm text-gray-500">Never changed — using defaults.</p>
      ) : (
        <ul className="space-y-3">
          {data.map((h) => (
            <li key={h.id} className="rounded-xl bg-gray-50 p-3 text-xs">
              <p className="mb-1 font-semibold">v{h.version} · {fmtDate(h.createdAt)}</p>
              <pre className="overflow-x-auto whitespace-pre-wrap text-gray-600">{JSON.stringify(h.newValue, null, 1)}</pre>
              {can('config.write') && h.version !== currentVersion && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {selectedVersion === h.version ? <>
                    <p className="w-full">Restore these values as a new version? Existing history is retained and current validation still applies.</p>
                    <Button size="sm" disabled={restore.isPending} onClick={() => restore.mutate(h.version)}>Restore version {h.version}</Button>
                    <Button size="sm" variant="ghost" disabled={restore.isPending} onClick={() => setSelectedVersion(null)}>Cancel</Button>
                  </> : <Button size="sm" variant="secondary" disabled={restore.isPending} onClick={() => setSelectedVersion(h.version)}>Review restore</Button>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

const MISSION_TYPES = [
  'COMPLETE_TESTS',
  'CORRECT_ANSWERS',
  'JOIN_TOURNAMENT',
  'DAILY_LOGIN',
  'COMPLETE_PRACTICE',
  'COMPLETE_DUELS',
];
const COLOR_FIELDS = new Set(['color']);

/** Editable table for list settings (e.g. daily missions). Columns come from the default's first row. */
function ArrayEditor({ label, rows, template, onChange, disabled }: { label?: string; rows: Record<string, unknown>[]; template: Record<string, unknown>; onChange: (rows: Record<string, unknown>[]) => void; disabled: boolean }) {
  const cols = Object.keys(template.id ? template : rows[0] ?? template);
  const update = (i: number, k: string, v: unknown) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div className="min-w-0 md:col-span-2">
      {label && <p className="mb-1 text-xs font-semibold text-gray-600">{label}</p>}
      <div className="overflow-x-auto rounded-xl border border-gray-100">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-xs text-gray-500"><tr>{cols.map((c) => <th key={c} className="px-2 py-2 text-left whitespace-nowrap">{humanize(c)}</th>)}<th /></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-gray-50">
                {cols.map((c) => {
                  const t = c in template ? template[c] : r[c];
                  return (
                    <td key={c} className="px-2 py-1">
                      {typeof t === 'boolean' ? (
                        <Toggle checked={!!r[c]} ariaLabel={`${humanize(c)} row ${i + 1}`} onChange={(v) => update(i, c, v)} disabled={disabled} />
                      ) : COLOR_FIELDS.has(c) ? (
                        <Input type="color" aria-label={`${humanize(c)} row ${i + 1}`} className="h-9 w-14 p-1" value={String(r[c] ?? '#000000')} onChange={(e) => update(i, c, e.target.value)} disabled={disabled} />
                      ) : c === 'flag' ? (
                        <Select aria-label={`${humanize(c)} row ${i + 1}`} className="min-w-[140px]" value={String(r[c] ?? '')} onChange={(e) => update(i, c, e.target.value)} disabled={disabled}>{PROCTOR_FLAG_TYPES.map((m) => <option key={m} value={m}>{FLAG_TYPES[m].labelEn}</option>)}</Select>
                      ) : c === 'severity' ? (
                        <Select aria-label={`${humanize(c)} row ${i + 1}`} className="min-w-[110px]" value={String(r[c] ?? '')} onChange={(e) => update(i, c, e.target.value)} disabled={disabled}>{['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((m) => <option key={m}>{m}</option>)}</Select>
                      ) : c === 'type' ? (
                        <Select aria-label={`${humanize(c)} row ${i + 1}`} className="min-w-[150px]" value={String(r[c] ?? '')} onChange={(e) => update(i, c, e.target.value)} disabled={disabled}>{MISSION_TYPES.map((m) => <option key={m}>{m}</option>)}</Select>
                      ) : typeof t === 'number' ? (
                        <DraftNumberInput ariaLabel={`${humanize(c)} row ${i + 1}`} className="w-24 min-w-[80px]" value={Number(r[c] ?? 0)} onCommit={(num) => update(i, c, num)} disabled={disabled} />
                      ) : (
                        <Input aria-label={`${humanize(c)} row ${i + 1}`} className={c.endsWith('Hi') ? 'hindi min-w-[130px]' : 'min-w-[130px]'} value={String(r[c] ?? '')} onChange={(e) => update(i, c, e.target.value)} disabled={disabled} />
                      )}
                    </td>
                  );
                })}
                <td className="px-2">{!disabled && <Button size="sm" variant="ghost" className="text-red-700" aria-label={`Remove row ${i + 1}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}>Remove</Button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!disabled && cols.length > 0 && (
        <Button
          size="sm"
          variant="secondary"
          className="mt-2"
          onClick={() => onChange([...rows, { ...template, ...('id' in template ? { id: `m${Date.now().toString(36)}` } : {}) }])}
        >
          Add row
        </Button>
      )}
    </div>
  );
}
