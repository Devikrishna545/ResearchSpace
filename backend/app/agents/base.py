from abc import ABC
from typing import Generic, TypeVar
InT=TypeVar('InT'); OutT=TypeVar('OutT')
class Agent(ABC,Generic[InT,OutT]): name:str='agent'
