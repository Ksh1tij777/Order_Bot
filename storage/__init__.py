from .memory import MemoryStorage
from .redis import RedisStorage

def create_storage():
    try:
        print("[Storage] Trying Redis...")

        storage = RedisStorage()

        return storage

    except Exception as e:
        print(f"[Storage] Redis unavailable: {e}")
        print("[Storage] Using MemoryStorage")

        return MemoryStorage()