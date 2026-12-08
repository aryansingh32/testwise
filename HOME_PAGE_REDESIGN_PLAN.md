# Testwise Home Page Redesign Plan

## Current State Analysis

The current home.tsx (42,574 bytes) has:
1. Header with logo, coin pill, notifications
2. Greeting with XP chip
3. LearningProgress (daily mission bar)
4. EventAds carousel (hidden until activated)
5. ContinueLearning card
6. QuickActions grid (4 tiles)
7. PetHelpButton
8. HomeReferralCard
9. Banners carousel
10. RewardsCard (compact)
11. HomeGoal (next reward)
12. PushPrompt
13. Dynamic sections from CMS (tournaments, exams, missions, leaderboard/spotlight)

## Required Changes

### 1. New Interactive Hero Carousel (Top Priority)
- Position: Below header, above LearningProgress
- Hidden until activated from admin panel (like EventAds)
- When active, hides the ContinueLearning card (too big)
- Supports: images, videos, interactive content
- Use cases: ongoing tournaments, referral promotions, ads, video content, any page promotion
- Navigation: dots, play/pause, swipe, auto-rotate
- Click-through to target (tournament, series, URL, exam)

### 2. Wallet/Topup/Redeem Access on Home Page
- Add prominent wallet access in header area (already has CoinPill)
- Add "Top Up" quick action in QuickActions or new wallet strip
- Add "Rewards" quick access (redeem coins)
- Show current balance + worth in rupees
- Quick link to wallet, topup, rewards, referral

### 3. Improve PET on Home Page
- Add PetAnchor to all key interactive elements
- Ensure pet can point to: tournaments, duels, practice, wallet, topup, rewards, referral
- Add contextual pet nudges for: daily claim, contest entry, referral, topup
- Pet should greet new users and guide them

### 4. UX Clarity Improvements
- Clear visual hierarchy: Primary actions → Secondary → Info
- Tournaments section: clear "Test Wars" branding
- Duels section: clear "1v1 Battle" branding
- Practice/Store: clear "Test Series" branding
- Friends/Referral: clear "Invite & Earn"
- How to win: XP, coins, rewards explanation
- Topup: clear CTA with coin packs
- Redeem: show nearest reward goal

## Admin Panel Integration

The CMS page already supports:
- Banners with placement: 'HOME_CAROUSEL' | 'EVENT_AD'
- Sort order, active flag, start/end dates
- Link types: NONE, TOURNAMENT, SERIES, EXAM, URL
- Image upload

Need to add:
- New carousel type: 'HERO_CAROUSEL' 
- Video support (videoUrl field)
- Auto-play video muted, tap to unmute
- Interactive overlay support

## Implementation Approach

### Phase 1: New Hero Carousel Component
- Create `HeroCarousel` component (similar to Banners but enhanced)
- Support video playback
- Admin-controlled visibility
- Hides ContinueLearning when active

### Phase 2: Wallet Strip on Home
- Add wallet balance display with rupee worth
- Quick actions: Top Up, Rewards, Referral
- Compact design integrated into home flow

### Phase 3: PET Enhancement
- Add missing PetAnchors
- Improve pet decision engine for home context
- Add contextual nudges

### Phase 4: UX Polish
- Visual hierarchy
- Clear section labels
- Animation polish
- Accessibility

## Data Types Needed

Extend BannerDto with:
```typescript
interface HeroBannerDto extends BannerDto {
  videoUrl?: string;
  placement: 'HERO_CAROUSEL';
  autoPlayVideo?: boolean;
  interactiveOverlay?: {
    type: 'COUNTDOWN' | 'CTA' | 'PROGRESS';
    config: Record<string, unknown>;
  };
}
```

## Migration Strategy

1. Add new placement type to admin CMS
2. Create HeroCarousel component
3. Integrate into home.tsx with conditional rendering
4. Add wallet strip component
5. Enhance PET anchors and intelligence
6. Test and iterate