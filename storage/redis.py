from .store import *
import json
import redis

class RedisStorage(Storage):

    PROFILE_TTL = 30

    def __init__(self, host="localhost", port=6379):
        self.r = redis.Redis(
            host=host,
            port=port,
            decode_responses=True,
            socket_connect_timeout=0.9,  # connection timeout
    		socket_timeout=0.9  
        )
        self.r.ping()

    def set_profile(self, profile):

        pid = profile["profileId"]

        self.r.set(
            f"profile:{pid}",
            json.dumps(profile),
            ex=self.PROFILE_TTL
        )

    def get_profiles(self):

        profiles = []

        for key in self.r.scan_iter("profile:*"):
            value = self.r.get(key)

            if value:
                profiles.append(json.loads(value))

        return profiles

    def set_order(self, order):

        self.r.set(
            "order:latest",
            json.dumps(order)
        )

    def get_order(self):

        value = self.r.get("order:latest")

        if not value:
            return {}

        return json.loads(value)