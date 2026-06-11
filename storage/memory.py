from .store import *
import time

class MemoryStorage(Storage):

    PROFILE_TTL = 30

    def __init__(self):
        self.latest_order = {}
        self.profiles = {}

    def _prune(self):
        now = time.time()

        expired = [
            pid
            for pid, data in self.profiles.items()
            if now - data["last_seen"] > self.PROFILE_TTL
        ]

        for pid in expired:
            del self.profiles[pid]

    def set_profile(self, profile):
        self.profiles[profile["profileId"]] = {
            "data": profile,
            "last_seen": time.time()
        }

    def get_profiles(self):
        self._prune()

        return [
            v["data"]
            for v in self.profiles.values()
        ]

    def set_order(self, order):
        self.latest_order = order

    def get_order(self):
        return self.latest_order
    