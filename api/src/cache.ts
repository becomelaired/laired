interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

/**
 * Lightweight TTL in-memory cache with in-flight promise deduplication.
 * Prevents concurrent HTTP requests from hammering public Solana RPC endpoints.
 */
export class TtlCache {
  private readonly store = new Map<string, CacheEntry<unknown>>();
  private readonly inflight = new Map<string, Promise<unknown>>();

  constructor(private readonly defaultTtlMs: number) {}

  async getOrSet<T>(
    key: string,
    loader: () => Promise<T>,
    ttlMs: number = this.defaultTtlMs
  ): Promise<T> {
    if (ttlMs <= 0) {
      return loader();
    }

    const now = Date.now();
    const hit = this.store.get(key);
    if (hit && hit.expiresAt > now) {
      return hit.value as T;
    }

    const pending = this.inflight.get(key);
    if (pending) {
      return pending as Promise<T>;
    }

    const promise = loader()
      .then((value) => {
        this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
        this.inflight.delete(key);
        return value;
      })
      .catch((err) => {
        this.inflight.delete(key);
        throw err;
      });

    this.inflight.set(key, promise);
    return promise;
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }
}
