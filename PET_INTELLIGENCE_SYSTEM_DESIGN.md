# PET Intelligence System - Comprehensive Design

## Vision
Transform PET from a static companion into an **AI-driven revenue optimization engine** that:
- Analyzes individual user psychology & behavior in real-time
- Learns from collective behavior across ALL users (federated learning)
- Admin-controlled via CMS (messages, triggers, campaigns, A/B tests)
- Drives revenue: topups, paid contests, duels, tournaments, series purchases, referrals
- Continuously self-improves via behavioral analytics

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                      ADMIN PANEL (CMS)                          │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌───────────┐ │
│  │ Campaign    │ │ Message     │ │ A/B Tests   │ │ Analytics │ │
│  │ Builder     │ │ Templates   │ │ Manager     │ │ Dashboard │ │
│  └─────────────┘ └─────────────┘ └─────────────┘ └───────────┘ │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                    PET INTELLIGENCE ENGINE                      │
│  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────┐  │
│  │ Context Analyzer │  │ Decision Engine  │  │ Learning Hub │  │
│  │ (Real-time)      │  │ (Revenue-weighted)│  │ (Collective) │  │
│  └──────────────────┘  └──────────────────┘  └──────────────┘  │
└─────────────────────────────────────────────────────────────────┘
                              │
              ┌───────────────┼───────────────┐
              ▼               ▼               ▼
       ┌──────────┐    ┌──────────┐    ┌──────────┐
       │  User A  │    │  User B  │    │  User N  │
       │ Profile  │    │ Profile  │    │ Profile  │
       └──────────┘    └──────────┘    └──────────┘
              │               │               │
              └───────────────┼───────────────┘
                              ▼
                    ┌──────────────────┐
                    │ Behavioral Data  │
                    │ Lake (Anonymized)│
                    └──────────────────┘
                              │
                              ▼
                    ┌──────────────────┐
                    │ Model Training   │
                    │ (Periodic Batch) │
                    └──────────────────┘
```

---

## Core Components

### 1. Admin-Controlled Configuration (CMS)
All PET behaviors configurable without code deploy:

```typescript
interface PetAdminConfig {
  // Greeting & Personality
  personality: {
    archetype: 'coach' | 'friend' | 'mentor' | 'challenger';
    tone: 'encouraging' | 'competitive' | 'analytical' | 'playful';
    greetingTemplates: GreetingTemplate[];
    farewellTemplates: FarewellTemplate[];
  };
  
  // Revenue Campaigns
  campaigns: RevenueCampaign[];
  
  // Psychological Triggers
  triggers: PsychologicalTrigger[];
  
  // A/B Test Variants
  experiments: ABExperiment[];
  
  // Behavioral Rules
  behaviorRules: BehaviorRule[];
  
  // Learning Parameters
  learning: {
    enabled: boolean;
    retrainIntervalHours: number;
    minSamplesForUpdate: number;
    explorationRate: number; // ε-greedy
  };
}
```

### 2. User Psychology Profile (Per User)
```typescript
interface UserPsychologyProfile {
  userId: string;
  
  // Core Traits (Big Five + Gaming)
  traits: {
    openness: number;          // 0-1: tries new features
    conscientiousness: number; // 0-1: completes goals
    extraversion: number;      // 0-1: social features (duels, referral)
    agreeableness: number;     // 0-1: responds to social proof
    neuroticism: number;       // 0-1: anxiety about loss
    competitiveness: number;   // 0-1: driven by ranking
    lossAversion: number;      // 0-1: fears losing coins
    instantGratification: number; // 0-1: prefers immediate rewards
  };
  
  // Behavioral Segments (ML-derived)
  segments: string[]; // ['price_sensitive', 'social_learner', 'achievement_hunter', ...]
  
  // Revenue Propensity
  revenuePropensity: {
    topupProbability: number;
    contestEntryProbability: number;
    duelProbability: number;
    seriesPurchaseProbability: number;
    referralProbability: number;
    ltvPrediction: number;
  };
  
  // Contextual State
  currentState: {
    motivationLevel: 'low' | 'medium' | 'high';
    frustrationLevel: number; // 0-1
    confidenceLevel: number;  // 0-1
    urgencySignals: string[]; // ['contest_ending', 'streak_at_risk', ...]
  };
  
  // Interaction History (compressed)
  interactionEmbedding: number[]; // 128-dim vector for similarity
  
  // Last Updated
  updatedAt: number;
  version: number;
}
```

### 3. Collective Learning Hub (Cross-User)
```typescript
interface CollectiveLearningModel {
  // Global patterns discovered
  globalPatterns: {
    // What works for which segments
    segmentResponseRates: Map<string, Map<string, number>>; // segment → action → conversion
    // Optimal timing
    optimalTiming: Map<string, TimingPattern>; // action → {hour, dayOfWeek, frequency}
    // Message effectiveness
    messageEffectiveness: Map<string, MessageStats>; // templateId → {shown, clicked, converted}
    // Revenue drivers
    revenueDrivers: RevenueDriver[]; // {condition, action, lift, confidence}
  };
  
  // Bandit arms for exploration
  banditArms: Map<string, BanditArm>; // context → {arms: [{action, reward, pulls}]}
  
  // Model version
  version: number;
  trainedAt: number;
  trainingSamples: number;
}
```

### 4. Real-Time Decision Engine
```typescript
interface DecisionContext {
  user: UserPsychologyProfile;
  petContext: PetContextDto;
  currentRoute: string;
  timeContext: TimeContext;
  adminConfig: PetAdminConfig;
  collectiveModel: CollectiveLearningModel;
  activeExperiments: ABExperiment[];
}

interface DecisionOutput {
  action: PetAction;
  confidence: number;
  reasoning: string[];
  expectedRevenue: number;
  explorationBonus: number;
}
```

---

## Revenue Optimization Strategies

### 1. Topup Conversion Funnel
```
Trigger → Need Detection → Pack Recommendation → Urgency → Social Proof → CTA
```
- **Need Detection**: Coin shortfall, contest entry, reward gap
- **Pack Recommendation**: ML selects optimal pack (price sensitivity + value perception)
- **Urgency**: Countdown, limited seats, streak risk
- **Social Proof**: "50 students bought this pack today"

### 2. Contest/Duel Entry Optimization
```
Skill Assessment → Match Confidence → Entry Fee Sensitivity → Format Preference → CTA
```
- **Skill Assessment**: Accuracy, rating, recent performance
- **Match Confidence**: Win probability estimation
- **Entry Fee Sensitivity**: Free vs paid, coin cost tolerance
- **Format Preference**: Quick 1v1 vs tournament vs series

### 3. Series Purchase Optimization
```
Exam Match → Content Gap → Free Preview → Value Demonstration → Price Anchor → CTA
```
- **Exam Match**: User's target exam alignment
- **Content Gap**: Weak topics covered in series
- **Free Preview**: Hook with free test
- **Value Demonstration**: "Students improved 23% after this series"

### 4. Referral Viral Loop
```
Social Motivation → Incentive Clarity → Sharing Ease → Tracking → Reward Delivery
```
- **Social Motivation**: Altruism, competition, status
- **Incentive Clarity**: Exact coin amounts, tier structure
- **Sharing Ease**: One-tap share, pre-filled message
- **Tracking**: Real-time referral dashboard

---

## Admin Panel Features

### Campaign Builder (Visual)
- Drag-drop campaign flow
- Condition builder (user traits, behavior, context)
- Message template editor (bilingual, variables)
- A/B test setup (traffic split, success metrics)
- Schedule & frequency caps

### Message Template System
```typescript
interface MessageTemplate {
  id: string;
  name: string;
  category: 'greeting' | 'topup' | 'contest' | 'duel' | 'series' | 'referral' | 'retention' | 'celebration';
  variants: MessageVariant[];
  variables: string[]; // {{name}}, {{coins}}, {{streak}}, {{contestName}}, etc.
  conditions: Condition[];
  priority: number;
  cooldownHours: number;
}

interface MessageVariant {
  id: string;
  textEn: string;
  textHi: string;
  animation: AnimationName;
  actionLabelEn: string;
  actionLabelHi: string;
  actionRoute: string;
  secondaryAction?: SecondaryAction;
  weight: number; // for bandit allocation
}
```

### A/B Test Manager
- Define hypothesis
- Create variants (messages, timing, triggers)
- Traffic allocation (percentage, segments)
- Success metrics (conversion, revenue, engagement)
- Statistical significance calculator
- Auto-promote winner

### Analytics Dashboard
- **Real-time**: Active users, PET interactions, conversions
- **Funnel**: Trigger → Impression → Click → Action → Revenue
- **Segments**: Performance by psychology segment
- **Campaigns**: ROI, lift, statistical significance
- **Learning**: Model accuracy, new patterns discovered
- **Revenue Attribution**: PET-influenced vs organic

---

## Behavioral Analytics Pipeline

### 1. Event Collection (Client → Server)
```typescript
interface PetAnalyticsEvent {
  userId: string;
  sessionId: string;
  timestamp: number;
  eventType: 'impression' | 'click' | 'dismiss' | 'conversion' | 'revenue';
  context: {
    route: string;
    petState: string;
    triggerId: string;
    variantId: string;
    experimentId?: string;
  };
  userPsychology: UserPsychologyProfile; // snapshot
  outcome?: {
    action: string;
    revenue?: number;
    coinsSpent?: number;
    timeToAction?: number;
  };
}
```

### 2. Feature Engineering (Server)
```typescript
// User-level features (computed daily)
interface UserFeatures {
  // Recency, Frequency, Monetary
  rfm: { recencyDays: number; frequencyPerWeek: number; monetaryLifetime: number };
  
  // Engagement
  engagement: { sessionLengthAvg: number; petInteractionRate: number; featureAdoption: number };
  
  // Skill
  skill: { accuracyTrend: number; ratingTrend: number; contestWinRate: number };
  
  // Social
  social: { referralCount: number; duelFrequency: number; sharingRate: number };
  
  // Psychology (from profile)
  psychology: UserPsychologyProfile['traits'];
  
  // PET-specific
  pet: { dismissalRate: number; clickThroughRate: number; conversionRate: number; preferredActions: string[] };
}
```

### 3. Model Training (Periodic Batch)
```python
# Pseudocode for training pipeline
def train_models():
    # 1. Load events from data lake
    events = load_events(last_n_days=30)
    
    # 2. Build user features
    features = build_user_features(events)
    
    # 3. Train psychology classifier (semi-supervised)
    psychology_model = train_psychology_classifier(features)
    
    # 4. Train conversion predictors per action
    for action in ['topup', 'contest_entry', 'duel', 'series_purchase', 'referral']:
        model = train_conversion_model(features, action)
        save_model(action, model)
    
    # 5. Discover global patterns (association rules, clustering)
    patterns = discover_patterns(features, events)
    
    # 6. Update bandit arms
    update_bandits(events)
    
    # 7. Version & deploy
    deploy_model_version(patterns, models)
```

### 4. Real-Time Inference (Edge)
```typescript
// Lightweight model runs on client (TensorFlow.js / ONNX Runtime)
// Updates from server daily via config sync
class OnDeviceInference {
  predictPsychology(behaviorVector: number[]): PsychologyTraits;
  predictConversion(context: DecisionContext, action: string): number;
  selectBestAction(context: DecisionContext): PetAction;
}
```

---

## Implementation Phases

### Phase 1: Foundation (Week 1-2)
- [ ] Extend admin CMS with PET configuration
- [ ] Define message template system
- [ ] Build user psychology profile schema
- [ ] Create analytics event pipeline
- [ ] Basic decision engine with admin rules

### Phase 2: Intelligence (Week 2-3)
- [ ] Implement psychological segmentation
- [ ] Build revenue propensity models
- [ ] Create collective learning hub
- [ ] Add bandit exploration (ε-greedy)
- [ ] A/B test framework

### Phase 3: Optimization (Week 3-4)
- [ ] Revenue campaign builder
- [ ] Advanced triggers (urgency, social proof, loss aversion)
- [ ] Predictive timing optimization
- [ ] Cross-user pattern discovery
- [ ] Model retraining pipeline

### Phase 4: Scale (Week 4+)
- [ ] On-device inference (TensorFlow.js)
- [ ] Real-time personalization
- [ ] Automated campaign optimization
- [ ] Advanced analytics dashboard
- [ ] Privacy-compliant federated learning

---

## Key Metrics to Track

### PET Performance
- Interaction Rate (impressions / active users)
- Click-Through Rate (clicks / impressions)
- Conversion Rate (actions / clicks)
- Dismissal Rate (dismisses / impressions)
- Session Interactions (avg per session)

### Revenue Attribution
- PET-Influenced Revenue (last-touch 24h)
- Incremental Revenue (A/B test lift)
- Revenue Per Interaction
- CAC Reduction via Referral
- LTV Improvement by Segment

### Learning Effectiveness
- Model Accuracy (AUC per action)
- Pattern Discovery Rate (new patterns/week)
- Bandit Regret (vs optimal)
- Experiment Win Rate
- Time to Statistical Significance

### User Psychology
- Segment Distribution
- Trait Stability (correlation over time)
- Motivation Trend
- Frustration Indicators

---

## Privacy & Ethics

1. **Data Minimization**: Only collect behavioral features, no PII in analytics
2. **Anonymization**: User IDs hashed, psychology profiles detached from identity
3. **Consent**: Opt-in for behavioral analytics (GDPR/DPDP compliant)
4. **Transparency**: User can view their psychology profile & data
5. **Guardrails**: 
   - Max 3 unsolicited PET interactions/hour
   - No targeting vulnerable users (minors, high neuroticism)
   - Revenue optimization capped at ethical thresholds
   - Dark pattern detection in messages
6. **Audit Trail**: All PET decisions logged for review

---

## Technical Stack

- **Admin CMS**: React + TypeScript (existing)
- **Mobile PET Engine**: React Native + TypeScript (existing)
- **Analytics Pipeline**: 
  - Events: Kafka / Redis Streams
  - Processing: Python (pandas, scikit-learn, xgboost)
  - Storage: PostgreSQL (features) + ClickHouse (events)
  - Model Serving: ONNX Runtime / TensorFlow Serving
- **Real-time**: WebSocket for config sync, local inference
- **Federated Learning**: TensorFlow Federated (future)

---

## Integration Points

### Existing Systems
- `PetProvider.tsx` → Enhanced decision engine
- `intelligence.ts` → Message templates + campaign logic
- `decisionEngine.ts` → Revenue-weighted scoring
- `segments.ts` → Psychology-based segmentation
- `tracker.ts` → Psychology profile persistence
- `CmsPage.tsx` → Campaign builder UI
- `PetStudio.tsx` → Visual campaign builder

### New Systems
- `PetAnalyticsEngine` - Event processing
- `PsychologyProfiler` - Trait inference
- `RevenueOptimizer` - Campaign optimization
- `CollectiveLearningHub` - Cross-user patterns
- `ABTestManager` - Experiment framework
- `PetAdminConfig` - CMS configuration types