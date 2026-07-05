from .memory import MemoryStorage

def create_storage():
    try:
        print("[Storage] Trying Redis...")

        # Imported lazily so the `redis` package is OPTIONAL. On a single
        # machine we don't need Redis at all — if the package isn't installed
        # (or no Redis server is running) we quietly fall back to memory.
        from .redis import RedisStorage

        storage = RedisStorage()

        return storage

    except Exception as e:
        print(f"[Storage] Redis unavailable: {e}")
        print("[Storage] Using MemoryStorage")

        return MemoryStorage()