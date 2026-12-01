/** Renderer-independent state machine. Tokens invalidate stale completion callbacks. */
export type PetState =
  | 'HIDDEN'
  | 'GREETING'
  | 'IDLE'
  | 'WALKING'
  | 'JUMPING'
  | 'LANDING'
  | 'PEEKING'
  | 'HIDING'
  | 'POINTING_LEFT'
  | 'POINTING_RIGHT'
  | 'THINKING'
  | 'CELEBRATING'
  | 'PAUSED';

export interface PetSnapshot {
  state: PetState;
  token: number;
  priority: number;
}

export const animationForState: Partial<Record<PetState, string>> = {
  GREETING: 'Greetings',
  IDLE: 'Idle_and_Blinking',
  JUMPING: 'Jump_and_Landing',
  LANDING: 'Jump_and_Landing',
  WALKING: 'Walking',
  PEEKING: 'Corner_Peeking',
  HIDING: 'Corner_Hiding',
  POINTING_LEFT: 'Pointing_Left',
  POINTING_RIGHT: 'Pointing_Right',
  THINKING: 'Thinking',
  CELEBRATING: 'Celebration',
};

const completion: Partial<Record<PetState, PetState>> = {
  GREETING: 'JUMPING',
  JUMPING: 'LANDING',
  LANDING: 'IDLE',
  PEEKING: 'IDLE',
  IDLE: 'IDLE',
  HIDING: 'HIDDEN',
  WALKING: 'IDLE',
  POINTING_LEFT: 'IDLE',
  POINTING_RIGHT: 'IDLE',
  CELEBRATING: 'IDLE',
};

export class PetBehaviorEngine {
  private snapshot: PetSnapshot = { state: 'HIDDEN', token: 0, priority: 0 };
  private listeners = new Set<() => void>();
  private blocked = false;

  getSnapshot = () => this.snapshot;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private commit(state: PetState, priority = 0) {
    this.snapshot = { state, priority, token: this.snapshot.token + 1 };
    this.listeners.forEach((listener) => listener());
  }

  /** Active gameplay, persistent hide, and backgrounding always win. */
  setBlocked(blocked: boolean) {
    this.blocked = blocked;
    if (blocked) this.commit('HIDDEN');
  }

  request(state: PetState, priority = 0) {
    if (this.blocked) return false;
    if (priority < this.snapshot.priority && !['IDLE', 'HIDDEN', 'PAUSED', 'PEEKING'].includes(this.snapshot.state)) {
      return false;
    }
    if (state === 'HIDDEN' || state === 'PAUSED') this.commit(state);
    else this.commit(state, priority);
    return true;
  }

  complete(token: number) {
    if (token !== this.snapshot.token || this.blocked) return;
    const next = completion[this.snapshot.state];
    if (next) this.commit(next);
  }

  /** Thinking waits until the request owner resolves it. */
  resolveThinking(token: number) {
    if (token === this.snapshot.token && this.snapshot.state === 'THINKING') {
      this.commit('IDLE');
    }
  }

  dispose() {
    this.listeners.clear();
    this.blocked = true;
  }
}
