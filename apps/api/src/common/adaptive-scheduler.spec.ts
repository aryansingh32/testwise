import { AdaptiveScheduler } from './adaptive-scheduler';
import { lifecycle } from './lifecycle';
import { wakeBackgroundJob } from './runtime-metrics';

describe('AdaptiveScheduler & event-driven wakeups', () => {
  afterEach(() => {
    AdaptiveScheduler.stopAll();
    lifecycle.draining = false;
    jest.useRealTimers();
  });

  it('backs off exponentially when idle and wakes immediately when work arrives', async () => {
    jest.useFakeTimers();
    let runs = 0;
    let active = false;

    const scheduler = new AdaptiveScheduler({
      name: 'test-backoff',
      baseIntervalMs: 1_000,
      maxIdleIntervalMs: 8_000,
      initialDelayMs: 1_000,
      wakeKey: 'test-job',
      run: async () => (active ? 1 : 0),
    });

    const origRun = (scheduler as any).opts.run;
    (scheduler as any).opts.run = async () => {
      runs++;
      return origRun();
    };

    scheduler.start();
    // 1st run at 1000ms (idle -> next delay 1000ms, idle doubles to 2000ms)
    await jest.advanceTimersByTimeAsync(1_000);
    expect(runs).toBe(1);

    // 2nd run after +1000ms (idle -> next delay 2000ms, idle doubles to 4000ms)
    await jest.advanceTimersByTimeAsync(1_000);
    expect(runs).toBe(2);

    // Advancing 2000ms triggers 3rd run
    await jest.advanceTimersByTimeAsync(2_000);
    expect(runs).toBe(3);

    // Now idle delay is 4000ms; wake immediately without waiting 4000ms
    active = true;
    wakeBackgroundJob('test-job');
    await jest.advanceTimersByTimeAsync(60);
    expect(runs).toBe(4);

    scheduler.stop();
  });

  it('prevents overlapping runs and drains in-flight work cleanly', async () => {
    let activeRuns = 0;
    let maxConcurrent = 0;
    let release!: () => void;
    let markStarted!: () => void;
    const started = new Promise<void>((r) => {
      markStarted = r;
    });

    const scheduler = new AdaptiveScheduler({
      name: 'test-drain',
      baseIntervalMs: 100,
      maxIdleIntervalMs: 1_000,
      initialDelayMs: 5,
      wakeKey: 'test-drain-job',
      run: async () => {
        activeRuns++;
        maxConcurrent = Math.max(maxConcurrent, activeRuns);
        const done = new Promise<void>((resolve) => {
          release = resolve;
        });
        markStarted();
        await done;
        activeRuns--;
        return 1;
      },
    });

    scheduler.start();
    await started;
    expect(activeRuns).toBe(1);

    // Wake while running must not launch an overlapping second execution
    scheduler.wake(1);
    await new Promise((r) => setTimeout(r, 15));
    expect(maxConcurrent).toBe(1);

    let drained = false;
    const drainPromise = AdaptiveScheduler.drainAll(2_000).then(() => {
      drained = true;
    });
    expect(drained).toBe(false);
    release();
    await drainPromise;
    expect(drained).toBe(true);
    expect(activeRuns).toBe(0);
  }, 15_000);
});
