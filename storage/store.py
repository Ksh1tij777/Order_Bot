from abc import ABC, abstractmethod


class Storage(ABC):

    @abstractmethod
    def set_profile(self, profile):
        pass

    @abstractmethod
    def get_profiles(self):
        pass

    @abstractmethod
    def set_order(self, order):
        pass

    @abstractmethod
    def get_order(self):
        pass
    